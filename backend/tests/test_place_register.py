import json
from collections import Counter
from datetime import UTC, datetime, timedelta
from uuid import uuid4

import pytest
from sqlalchemy import select

from app.place_sync import guard, register, scheduler
from app.place_sync.models import PlaceLicense, PlaceSyncLog
from app.place_sync.normalize import normalize
from app.places.models import Place
from app.places.search import list_nearby


def record(number, kind="grooming", **values):
    row = normalize(
        kind,
        dict(
            MNG_NO=number,
            BPLC_NM="업체" + number,
            ROAD_NM_ADDR="서울길 " + number,
            SALS_STTS_CD="01",
        ),
    )
    return row | dict(latitude=37.51, longitude=127.01) | values


@pytest.fixture
def feed(db, tmp_path, monkeypatch):
    monkeypatch.setenv("DISCORD_WEBHOOK_DATA_ALERT", "")
    monkeypatch.setattr(scheduler, "JOB", str(uuid4()))
    monkeypatch.setattr(scheduler, "Keys", lambda: None)
    rows = [record(kind, kind) for kind in ("grooming", "boarding", "hospital")]

    def collect(path, keys):
        counts = dict(Counter(row["licenseType"] for row in rows))
        path.write_text(json.dumps(dict(counts=counts, licenses=rows)), encoding="utf-8")
        return counts

    monkeypatch.setattr(scheduler, "collect", collect)
    now = datetime.now(UTC) - timedelta(hours=1)

    def run(*more, enabled=True):
        nonlocal now
        rows.extend(more)
        now += timedelta(seconds=1)
        return scheduler.run(db, tmp_path, now, daily=False, register=enabled)

    assert run() == "success"
    assert not list_nearby(db, 37.51, 127.01)
    return run


def links(db):
    return {item.management_no: item for item in db.scalars(select(PlaceLicense))}


def test_default_keeps_dry_run(db, feed):
    assert feed(record("100"), enabled=False) == "pending_review"
    assert not links(db)
    assert not list_nearby(db, 37.51, 127.01)


def test_publication_and_replay(db, tmp_path, feed):
    assert feed(record("001"), record("002", "hospital")) == "pending_review"
    items = links(db)
    assert set(items) == {"001", "002"}
    assert all(item.match_status == "matched" for item in items.values())
    nearby = list_nearby(db, 37.51, 127.01)
    assert {item.place_id for item in nearby} == {item.place_id for item in items.values()}
    assert {tuple(item.categories) for item in nearby} == {("grooming",), ("hospital",)}
    assert guard.inspect_latest(db, tmp_path)["deltaCounts"]["added"] == 2
    assert feed() == "success"
    assert list_nearby(db, 37.51, 127.01) == nearby
    audit = db.scalars(select(PlaceSyncLog).where(PlaceSyncLog.mode == "apply")).one()
    assert audit.counts == {"published": 2}


def test_duplicate_and_incomplete_rechecked_without_new_delta(db, feed):
    hidden = Place(name="기존", categories=["grooming"], phone="02-1234-5678", is_active=False)
    db.add(hidden)
    db.commit()
    duplicate = record("003", phone="0212345678")
    incomplete = record("004", latitude=None)
    assert (
        feed(duplicate, incomplete, record("005", "boarding"), record("006", name="기존"))
        == "pending_review"
    )
    assert {n: item.match_reason for n, item in links(db).items()} == {
        "003": "new-place:duplicate",
        "004": "new-place:incomplete",
        "005": "new-place:lodging_unverified",
        "006": "new-place:duplicate",
    }
    assert not list_nearby(db, 37.51, 127.01)
    incomplete["latitude"] = 37.51
    duplicate["phone"] = "0211112222"
    feed()
    result = links(db)
    assert {n for n, item in result.items() if item.place_id} == {"003", "004"}
    assert not hidden.is_active
    assert len(list_nearby(db, 37.51, 127.01)) == 2
    assert not list_nearby(db, 37.51, 127.01, "hotel")


def test_held_inactive_manual_exclusion_and_same_batch(db, feed):
    row = record("010", address="서울 **")
    feed(
        row,
        record("011", name="같은 상호"),
        record("012", "boarding", name="같은 상호"),
        record("013", longitude=0),
    )
    assert all(not link.place_id for link in links(db).values())
    item = links(db)["013"]
    item.match_status = "excluded"
    db.commit()
    row.update(address="보완 주소", status="closed")
    feed()
    assert links(db)["010"].match_reason == "new-place:inactive"
    assert links(db)["013"].match_status == "excluded"
    assert not list_nearby(db, 37.51, 127.01)


def test_manual_review_is_not_claimed_and_stale_data_cannot_publish(db, feed):
    before = "2027-01-01T00:00:00+09:00"
    after = "2027-01-02T00:00:00+09:00"
    stale = record("031", longitude=None, sourceUpdatedAt=after)
    manual = record("032", address=None)
    feed(stale, manual)
    item = links(db)["032"]
    item.match_reason = "manual-review"
    db.commit()
    manual["address"] = "서울길 32"
    stale.update(longitude=127.01, sourceUpdatedAt=before)
    feed()
    assert links(db)["031"].match_reason == "new-place:stale"
    assert links(db)["032"].match_reason == "manual-review"
    assert not list_nearby(db, 37.51, 127.01)
    stale["sourceUpdatedAt"] = after
    feed()
    assert links(db)["031"].match_status == "matched"
    assert links(db)["032"].place_id is None


def test_five_percent_blocks_then_rechecks(db, feed):
    feed(*(record(str(n)) for n in range(19)))
    feed(record("020"))
    assert links(db)["020"].match_reason == "new-place:blocked"
    assert "1/20" in scheduler.latest_snapshot(db).error_summary
    assert len(list_nearby(db, 37.51, 127.01)) == 19
    feed()
    assert links(db)["020"].place_id is None


def test_mass_registration_holds_all(db, feed):
    feed(*(record(str(n)) for n in range(100)))
    assert len(links(db)) == 100
    assert all(item.match_reason == "new-place:blocked" for item in links(db).values())
    assert "대량 변경" in scheduler.latest_snapshot(db).error_summary
    assert not list_nearby(db, 37.51, 127.01)


def test_failure_rolls_back_registration(db, feed, monkeypatch):
    original = register.register_new

    def fail(*args):
        original(*args)
        raise ValueError("injected")

    with monkeypatch.context() as patch:
        patch.setattr(scheduler, "register_new", fail)
        assert feed(record("008")) == "failed"
    assert not links(db)
    assert not list_nearby(db, 37.51, 127.01)
    assert db.scalar(select(PlaceSyncLog.id).where(PlaceSyncLog.mode == "apply")) is None
    feed()
    assert len(list_nearby(db, 37.51, 127.01)) == 1
