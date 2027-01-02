import json
from collections import Counter
from datetime import UTC, datetime, timedelta
from uuid import uuid4

import pytest
from sqlalchemy import select

from app.place_sync import scheduler
from app.place_sync.duplicates import check_duplicates
from app.place_sync.models import PlaceLicense, PlaceSyncLog
from app.place_sync.normalize import normalize
from app.places.models import Place
from app.seller.models import SellerStore


def license_row(number, name, address, kind="grooming", status="01", phone=None):
    return normalize(
        kind,
        dict(MNG_NO=number, BPLC_NM=name, ROAD_NM_ADDR=address, SALS_STTS_CD=status, TELNO=phone),
    )


@pytest.fixture
def collect_again(db, tmp_path, monkeypatch):
    rows = [license_row("001", kind, kind, kind) for kind in ("grooming", "boarding", "hospital")]
    monkeypatch.setattr(scheduler, "JOB", str(uuid4()))
    monkeypatch.setattr(scheduler, "Keys", lambda: None)
    monkeypatch.setenv("DISCORD_WEBHOOK_DATA_ALERT", "")

    def collect(path, keys):
        counts = dict(Counter(row["licenseType"] for row in rows))
        path.write_text(json.dumps(dict(counts=counts, licenses=rows)), encoding="utf-8")
        return counts

    monkeypatch.setattr(scheduler, "collect", collect)
    now = datetime.now(UTC)
    assert scheduler.run(db, tmp_path, now - timedelta(days=1), daily=False) == "success"
    initial = check_duplicates(db, tmp_path)
    assert initial["baseline"] and initial["candidates"] == []

    def run(*more):
        nonlocal now
        rows.extend(more)
        assert scheduler.run(db, tmp_path, now, daily=False) in ("success", "pending_review")
        now = datetime.now(UTC)
        return check_duplicates(db, tmp_path)

    return run


def test_multiple_matches_and_next_collection(db, collect_again):
    shops = [
        Place(name="겸업", address="서울 1", categories=["grooming"], is_active=visible)
        for visible in (True, False)
    ]
    db.add_all(shops)
    db.commit()
    row = license_row("0002", "겸업", "서울 1", "boarding")
    report = collect_again(row)
    assert report["counts"] == {"duplicate_review": 1}
    (item,) = report["candidates"]
    assert item["managementNo"] == "0002"
    assert {match["placeId"] for match in item["places"]} == {str(shop.id) for shop in shops}
    assert collect_again()["candidates"] == []


def test_hidden_seller_and_demo(db, tmp_path, collect_again):
    seller = SellerStore(store_name="판매자")
    db.add(seller)
    db.flush()
    hidden = Place(
        name="콩 이",
        address="서울로 1",
        categories=["grooming"],
        is_active=False,
        source_key="data-go-kr:old",
    )
    owned = Place(
        name="판매자",
        phone="02-1234-5678",
        categories=["grooming"],
        store_id=seller.id,
        is_active=True,
    )
    demo = Place(
        name="예시", address="서울로 2", categories=["hotel"], is_demo=True, is_active=True
    )
    db.add_all([hidden, owned, demo])
    db.commit()
    ids = set(db.scalars(select(Place.id)))
    report = collect_again(
        license_row("002", "콩이", "서울로1", "boarding"),
        license_row("003", "판매자", None, phone="0212345678"),
        license_row("004", "예시", "서울로 2"),
    )
    first, second, third = report["candidates"]
    assert first["places"] == [
        dict(
            placeId=str(hidden.id),
            isActive=False,
            categories=["grooming"],
            evidence=["name", "address"],
            distanceM=None,
        )
    ]
    assert second["places"][0]["placeId"] == str(owned.id)
    assert third["action"] == "new_candidate"
    assert report["counts"] == {"duplicate_review": 2, "new_candidate": 1}
    assert "0212345678" not in json.dumps(report)
    logs = set(db.scalars(select(PlaceSyncLog.id)))
    assert check_duplicates(db, tmp_path) == report
    assert set(db.scalars(select(PlaceSyncLog.id))) == logs
    assert set(db.scalars(select(Place.id))) == ids
    assert not hidden.is_active and hidden.categories == ["grooming"]


def test_same_batch_and_earlier_licenses(collect_again):
    report = collect_again(
        license_row("002", "봄", "서울 1", "grooming"),
        license_row("002", "봄", "서울 1", "boarding"),
        license_row("003", "hospital", "hospital"),
        license_row("004", "보류", "서울 **"),
        license_row("005", "폐업", "서울 1", status="03"),
        license_row("006", "미정", "서울 1", status="04"),
    )
    assert report["counts"] == {"duplicate_review": 3, "insufficient_evidence": 1}
    boarding, grooming, prior, insufficient = report["candidates"]
    assert boarding["licenses"][0]["licenseType"] == "grooming"
    assert grooming["licenses"][0]["licenseType"] == "boarding"
    assert prior["licenses"][0]["managementNo"] == "001"
    assert insufficient["action"] == "insufficient_evidence"
    assert "hotel" not in json.dumps(report)


def test_position_alone_does_not_link(db, collect_again):
    db.add(
        Place(
            name="봄",
            address="서울 1",
            latitude=37.5,
            longitude=127.0,
            categories=["grooming"],
            is_active=True,
        )
    )
    db.commit()
    coords = dict(latitude=37.5001, longitude=127.0)
    report = collect_again(
        license_row("002", "봄", "다른 길") | coords, license_row("003", "여름", "서울 1") | coords
    )
    nearby, same_building = report["candidates"]
    assert nearby["places"][0]["evidence"] == ["name", "nearby"]
    assert same_building["action"] == "new_candidate"


def test_known_keys_and_tampering(db, tmp_path, collect_again):
    log = scheduler.latest_snapshot(db)
    place = Place(name="기존", categories=["grooming"])
    db.add(place)
    db.flush()
    for number, state in [("002", "pending"), ("003", "excluded"), ("004", "matched")]:
        db.add(
            PlaceLicense(
                source="mois",
                license_type="grooming",
                management_no=number,
                match_status=state,
                place_id=place.id if state == "matched" else None,
                last_seen_at=log.started_at,
                last_seen_run_id=log.id,
                payload_hash="x",
                status="active",
            )
        )
    db.commit()
    report = collect_again(*(license_row(n, n, n) for n in ("002", "003", "004")))
    assert not report["baseline"] and report["candidates"] == []
    (tmp_path / report["runId"] / "licenses.json").write_bytes(b"{}")
    with pytest.raises(ValueError, match="손상"):
        check_duplicates(db, tmp_path)
