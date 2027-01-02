import json
from datetime import UTC, datetime, timedelta
from uuid import uuid4

import pytest
from fastapi import HTTPException
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.db import engine, import_models
from app.notifications.models import Notification
from app.pets.models import Pet
from app.place_sync import policy, scheduler
from app.place_sync.closure import apply_statuses
from app.place_sync.models import PlaceLicense, PlaceSyncLog
from app.place_sync.normalize import normalize
from app.places.models import Place
from app.places.trial import booking_service, trial_services
from app.reservations.models import Reservation
from app.users.models import User


@pytest.fixture
def isolated_session():
    import_models()
    with engine.connect() as connection, connection.begin() as transaction:
        with Session(connection, join_transaction_mode="create_savepoint") as session:
            yield session
        transaction.rollback()


def test_closure_and_reopening(isolated_session, tmp_path, monkeypatch):
    db = isolated_session
    now = datetime.now(UTC)
    monkeypatch.setattr(scheduler, "JOB", str(uuid4()))
    monkeypatch.setattr(scheduler, "Keys", lambda: None)
    monkeypatch.setattr(policy, "notify", lambda _: None)
    user = User(email=f"{uuid4()}@example.com", display_name="보호자")
    place = Place(
        name="겸업 업체",
        source_key="data-go-kr:closure-test",
        address="주소",
        categories=["grooming", "hotel"],
        latitude=37.0,
        longitude=127.0,
        is_active=True,
    )
    seed = PlaceSyncLog(mode="apply", status="success", started_at=now)
    db.add_all([user, place, seed])
    db.flush()
    services = {s.service_type: s for s in trial_services(place)}
    db.add_all(services.values())
    db.flush()
    for kind in ("grooming", "boarding"):
        db.add(
            PlaceLicense(
                place_id=place.id,
                source="mois",
                license_type=kind,
                management_no=kind,
                status="active",
                match_status="matched",
                last_seen_at=now,
                last_seen_run_id=seed.id,
                payload_hash="old",
            )
        )
    pet = Pet(user_id=user.id, name="테스트")
    db.add(pet)
    db.flush()
    bookings = []
    for kind, status, start in (
        ("grooming", "confirmed", now + timedelta(hours=2)),
        ("grooming", "pending", now + timedelta(hours=3)),
        ("grooming", "confirmed", now - timedelta(minutes=5)),
        ("hotel", "confirmed", now + timedelta(hours=4)),
    ):
        row = Reservation(
            user_id=user.id,
            pet_id=pet.id,
            service_id=services[kind].id,
            start_at=start,
            end_at=start + timedelta(hours=1),
            status=status,
            booking_mode="auto",
            total_price=100,
            selected_options=[],
            quote_snapshot={"placeName": place.name, "serviceName": kind},
        )
        bookings.append(row)
        db.add(row)
    db.commit()

    def collect(code, *, missing=False):
        def write(path, _):
            records = [
                normalize(
                    kind,
                    dict(
                        MNG_NO=kind,
                        BPLC_NM=place.name,
                        ROAD_NM_ADDR=place.address,
                        SALS_STTS_CD=code if kind == "grooming" else "01",
                    ),
                )
                for kind in ("grooming", "boarding", "hospital")
                if not (missing and kind == "grooming")
            ]
            records.append(
                normalize("grooming", dict(MNG_NO="other", BPLC_NM="Other", SALS_STTS_CD="01"))
            )
            counts = dict(grooming=1 if missing else 2, boarding=1, hospital=1)
            path.write_text(json.dumps(dict(counts=counts, licenses=records)), encoding="utf-8")
            return counts

        monkeypatch.setattr(scheduler, "collect", write)
        assert scheduler.run(db, tmp_path, datetime.now(UTC), daily=False) in (
            "success",
            "pending_review",
        )
        return scheduler.latest_snapshot(db).id

    missing = collect("01", missing=True)
    with pytest.raises(ValueError, match="인허가 누락"):
        apply_statuses(db, tmp_path, missing)
    db.rollback()
    assert bookings[0].status == "confirmed"
    run = collect("02")
    assert apply_statuses(db, tmp_path, run) == {"license_updates": 1, "canceled": 2}
    db.commit()
    assert [row.status for row in bookings] == ["canceled", "canceled", "confirmed", "confirmed"]
    assert all(row.canceled_by == "system" for row in bookings[:2])
    with pytest.raises(HTTPException) as error:
        booking_service(db, place, services["grooming"].id)
    assert error.value.status_code == 409
    assert booking_service(db, place, services["hotel"].id)
    assert apply_statuses(db, tmp_path, run) == {"license_updates": 0, "canceled": 0}
    assert (
        len(
            db.scalars(
                select(Notification).where(Notification.type == "reservation_license_unavailable")
            ).all()
        )
        == 2
    )
    place.is_active = False
    db.commit()
    assert apply_statuses(db, tmp_path, collect("01")) == {"license_updates": 1, "canceled": 0}
    assert not place.is_active
    assert bookings[0].status == "canceled"
