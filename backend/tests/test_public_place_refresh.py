from datetime import datetime
from uuid import uuid4

import pytest
from pydantic import ValidationError
from sqlalchemy import select

from app.pets.service import KST
from app.places.models import Place
from app.places.refresh import PublicPlace, refresh_places


def source(**changes):
    return PublicPlace.model_validate(
        dict(
            source_key=str(uuid4()),
            name="공공데이터 업체",
            address="서울",
            latitude=37.5,
            longitude=127.0,
            categories=["grooming", "hotel"],
            business_hours={"raw": "원본 영업시간"},
            is_active=True,
        )
        | changes
    )


def load(db, item):
    refresh_places(db, [item])
    db.commit()
    return db.scalar(select(Place).where(Place.source_key == item.source_key))


def test_refresh_rejects_duplicate_keys_and_protected_fields(db):
    item = source()
    with pytest.raises(ValueError, match="source_key"):
        refresh_places(db, [item, item])
    for key in ("id", "store_id", "is_demo", "booking_mode", "grooming_capacity"):
        with pytest.raises(ValidationError):
            source(**{key: True})


def test_refresh_preserves_omitted_fields_and_unlisted_places(db):
    item = source(phone="02-1234-1234")
    old = load(db, item)
    pid = old.id
    other = load(db, source())
    minimal = item.model_dump(exclude={"phone", "is_active", "business_hours"})
    updated = load(db, PublicPlace.model_validate(minimal | {"name": "새 이름"}))
    assert updated.id == pid and updated.is_active
    assert updated.phone == item.phone and updated.business_hours == item.business_hours
    assert other.is_active
    fresh = load(db, PublicPlace.model_validate(minimal | {"source_key": str(uuid4())}))
    assert not fresh.is_active


def test_refresh_only_updates_changed_places(db):
    item = source(phone="02-1234", description=None)
    other = source(phone="02-5678")
    first = load(db, item)
    second = load(db, other)
    past = datetime(2020, 1, 1, tzinfo=KST)
    first.updated_at = second.updated_at = past
    db.commit()

    partial = PublicPlace.model_validate(item.model_dump(exclude={"phone", "is_active"}))
    cleared = other.model_copy(update={"phone": None})
    refresh_places(db, [partial, cleared])
    db.commit()
    assert first.updated_at == past and first.phone == item.phone and first.is_active
    assert second.updated_at > past and second.phone is None

    second.updated_at = past
    db.commit()
    refresh_places(db, [item, cleared])
    assert first.updated_at == second.updated_at == past


def test_refresh_refuses_demo_collision(db):
    item = source()
    db.add(Place(source_key=item.source_key, name="가상 업체", categories=["hotel"], is_demo=True))
    db.commit()
    with pytest.raises(ValueError, match="가상 업체"):
        refresh_places(db, [item])
    assert db.scalar(select(Place.name).where(Place.source_key == item.source_key)) == "가상 업체"


@pytest.mark.parametrize("hours", [{"raw": "09:00-18:00"}, None])
def test_refresh_invalidates_verification_only_when_hours_change(db, hours):
    item = source(categories=["hospital"])
    place = load(db, item)
    verified = datetime.now(KST)
    place.verified_at = verified
    place.is_24_hours = True
    db.commit()

    for row in (PublicPlace.model_validate(item.model_dump(exclude={"business_hours"})), item):
        unchanged = load(db, row)
        assert unchanged.verified_at == verified and unchanged.is_24_hours is True

    changed = load(db, item.model_copy(update={"business_hours": hours}))
    assert changed.business_hours == hours
    assert changed.verified_at is None and changed.is_24_hours is None
