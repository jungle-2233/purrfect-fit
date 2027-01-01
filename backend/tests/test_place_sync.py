from datetime import UTC, datetime, timedelta
from uuid import uuid4

import pytest
from sqlalchemy.exc import IntegrityError

from app.place_sync.models import PlaceLicense, PlaceSyncLog
from app.places.models import Place


@pytest.fixture
def run(db):
    log = PlaceSyncLog(mode="apply", status="running", started_at=datetime.now(UTC))
    db.add(log)
    db.flush()
    return log


def license_row(run, **changes):
    values = dict(
        source="mois",
        license_type="grooming",
        management_no="00123",
        status="active",
        match_status="pending",
        last_seen_at=run.started_at,
        last_seen_run_id=run.id,
        payload_hash="a" * 64,
    )
    return PlaceLicense(**(values | changes))


def test_multiple_licenses_preserve_place_and_run(db, run):
    place = Place(name="겸업", categories=["grooming", "hotel"], is_active=True)
    db.add(place)
    db.flush()
    link = {"place_id": place.id, "match_status": "matched"}
    grooming = license_row(run, **link)
    boarding = license_row(run, **link, license_type="boarding", status="closed")
    db.add_all([grooming, boarding, license_row(run, source="other")])
    run.status = "success"
    run.finished_at = run.started_at + timedelta(seconds=1)
    run.counts = {"updated": 1}
    db.flush()
    db.expire_all()
    assert grooming.management_no == "00123"
    assert grooming.place_id == boarding.place_id == place.id
    assert grooming.status == "active" and place.is_active
    assert db.get(PlaceSyncLog, boarding.last_seen_run_id).counts == {"updated": 1}
    for parent in (place, run):
        with pytest.raises(IntegrityError), db.begin_nested():
            db.delete(parent)
            db.flush()


def test_repeated_license_key_is_rejected(db, run):
    first = license_row(run)
    db.add(first)
    db.flush()
    assert first.place_id is None
    with pytest.raises(IntegrityError), db.begin_nested():
        db.add(license_row(run, status="closed"))
        db.flush()


@pytest.mark.parametrize(
    "changes",
    [
        {"management_no": ""},
        {"management_no": " 00123"},
        {"source": ""},
        {"match_status": "matched"},
        {"match_status": "invalid"},
        {"status": "invalid"},
        {"license_type": "invalid"},
        {"place_id": uuid4(), "match_status": "matched"},
        {"last_seen_run_id": uuid4()},
    ],
)
def test_invalid_license(db, run, changes):
    with pytest.raises(IntegrityError), db.begin_nested():
        db.add(license_row(run, **changes))
        db.flush()


@pytest.mark.parametrize("field", ["mode", "status", "finished_at"])
def test_invalid_run(db, run, field):
    with pytest.raises(IntegrityError), db.begin_nested():
        value = run.started_at - timedelta(seconds=1) if field == "finished_at" else "invalid"
        setattr(run, field, value)
        db.flush()
