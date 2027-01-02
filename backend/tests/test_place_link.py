import hashlib
import json
from datetime import UTC, datetime
from uuid import uuid4

import pytest
from sqlalchemy import select

from app.place_sync import scheduler
from app.place_sync.link import candidates, link
from app.place_sync.models import PlaceLicense, PlaceSyncLog
from app.place_sync.normalize import normalize
from app.places.models import Place


def test_partial_evidence_skips_whole_place():
    def record(kind, evidence):
        return dict(
            source="mois",
            licenseType=kind,
            managementNo="001",
            sourceKey="A",
            action="unchanged",
            candidates=[{"evidence": evidence}],
        )

    rows = [record("grooming", ["name", "phone"]), record("boarding", ["name", "nearby"])]
    report = {"places": [{"sourceKey": "A", "action": "unchanged"}], "licenses": rows}
    assert candidates(report, set()) == []
    rows[1] = record("boarding", ["name", "address"])
    assert len(candidates(report, set())) == 2
    assert not candidates(report, {("mois", "boarding", "001")})


@pytest.fixture
def baseline(db, tmp_path, monkeypatch):
    monkeypatch.setattr(scheduler, "JOB", str(uuid4()))
    place = Place(
        source_key="data-go-kr:" + str(uuid4()),
        name="산책",
        address="서울 길 1",
        categories=["grooming"],
        is_active=True,
        latitude=37,
        longitude=127,
    )
    counts = dict(grooming=1, boarding=1, hospital=1)
    rows = [
        normalize(
            kind,
            dict(
                MNG_NO="000013",
                BPLC_NM="산책" if kind == "grooming" else kind,
                ROAD_NM_ADDR="서울 길 1",
                SALS_STTS_CD="01",
            ),
        )
        for kind in counts
    ]
    raw = json.dumps(dict(counts=counts, licenses=rows)).encode()
    now = datetime.now(UTC)
    log = PlaceSyncLog(
        mode="dry_run",
        status="pending_review",
        started_at=now,
        finished_at=now,
        input_manifest={
            "job": scheduler.JOB,
            "baseline": True,
            "sha256": hashlib.sha256(raw).hexdigest(),
        },
        counts={"collected": counts},
    )
    db.add_all([place, log])
    db.flush()
    path = tmp_path / str(log.id) / "licenses.json"
    path.parent.mkdir()
    path.write_bytes(raw)
    return place, log, path


def test_preview_insert_and_retry(db, tmp_path, baseline):
    place, log, _ = baseline
    before = place.updated_at
    preview = link(db, tmp_path)
    assert preview["licenses"] == preview["places"] == 1
    assert not db.scalar(select(PlaceLicense).where(PlaceLicense.place_id == place.id))
    with pytest.raises(ValueError, match="불일치"):
        link(db, tmp_path, "bad")
    result = link(db, tmp_path, preview["receipt"])
    assert result["applied"] == 1
    assert link(db, tmp_path)["licenses"] == 0
    row = db.scalars(select(PlaceLicense).where(PlaceLicense.place_id == place.id)).one()
    assert row.last_seen_run_id == log.id
    assert row.management_no == "000013" and row.match_status == "pending"
    db.refresh(place)
    assert place.updated_at == before and place.is_active
    audit = db.scalar(
        select(PlaceSyncLog).where(
            PlaceSyncLog.mode == "apply",
            PlaceSyncLog.input_manifest["snapshotId"].astext == str(log.id),
        )
    )
    assert audit.finished_at and audit.counts == preview


@pytest.mark.parametrize("case", ["hidden", "demo", "category", "ambiguous", "corrupt", "excluded"])
def test_skip_unsafe_match(db, tmp_path, baseline, case):
    place, log, path = baseline
    if case == "hidden":
        place.is_active = False
    elif case == "demo":
        place.is_demo = True
    elif case == "category":
        place.categories = ["hospital"]
    elif case == "ambiguous":
        db.add(
            Place(
                source_key="data-go-kr:" + str(uuid4()),
                name=place.name,
                address=place.address,
                categories=place.categories,
                is_active=True,
            )
        )
    elif case == "excluded":
        db.add(
            PlaceLicense(
                source="mois",
                license_type="grooming",
                management_no="000013",
                status="active",
                match_status="excluded",
                last_seen_run_id=log.id,
                last_seen_at=log.finished_at,
                payload_hash="a" * 64,
            )
        )
    else:
        path.write_bytes(b"{}")
        with pytest.raises(ValueError, match="손상"):
            link(db, tmp_path)
        return
    db.flush()
    assert link(db, tmp_path)["licenses"] == 0
