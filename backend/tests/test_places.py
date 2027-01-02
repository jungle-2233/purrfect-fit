from datetime import UTC, datetime, timedelta
from uuid import uuid4

import pytest
from sqlalchemy import select
from sqlalchemy.exc import IntegrityError

from app.places.models import Place, PlaceService, ServiceAvailability

NOW = datetime(2027, 1, 4, tzinfo=UTC)


def add(db, row):
    db.add(row)
    db.flush()
    return row


@pytest.fixture
def place(db):
    return add(db, Place(name="포근살롱", categories=["grooming", "hotel"]))


def service(place, **values):
    defaults = {"service_type": "grooming", "name": "전체 미용", "price": 45000}
    return PlaceService(place_id=place.id, **(defaults | values))


def test_new_place_is_a_hidden_draft(db, place):
    """이름과 업종만 있어도 저장되지만, 공개하기 전에는 보이지 않는다."""
    db.refresh(place)
    assert (place.is_active, place.is_demo) == (False, False)
    assert (place.requirements, place.image_keys, place.tags) == ([], [], [])
    assert db.scalar(select(Place).where(Place.id == place.id, Place.business_hours.is_(None)))


def test_source_key_is_unique_but_can_be_empty(db, place):
    add(db, Place(name="직접 등록한 가게", categories=["hotel"]))  # 둘 다 비어 있어도 된다
    key = f"test:{uuid4()}"
    add(db, Place(name="병원", categories=["hospital"], source_key=key))
    with pytest.raises(IntegrityError):
        add(db, Place(name="같은 병원", categories=["hospital"], source_key=key))


@pytest.mark.parametrize("wrong", [{"booking_mode": "instant"}, {"grooming_capacity": 0}])
def test_place_rejects_wrong_values(db, wrong):
    with pytest.raises(IntegrityError):
        add(db, Place(name="포근살롱", categories=["grooming"], **wrong))


def test_service_keeps_prices_by_weight(db, place):
    bands = [{"overKg": None, "maxKg": 5, "price": 45000, "durationMinutes": 90}]
    row = add(db, service(place, weight_pricing=bands))
    flat = add(db, service(place))
    db.refresh(row)
    db.refresh(flat)
    assert (row.weight_pricing, row.extra_options, row.is_active) == (bands, [], True)
    assert flat.weight_pricing is None


def test_hospital_accepts_consultation_service(db):
    hospital = add(db, Place(name="동물병원", categories=["hospital"]))
    row = add(db, service(hospital, service_type="hospital", name="진료 예약", price=0))
    db.refresh(row)
    assert (row.place_id, row.service_type) == (hospital.id, "hospital")


@pytest.mark.parametrize(
    "wrong",
    [{"service_type": "unknown"}, {"price": -1}, {"duration_minutes": 0}, {"capacity": 0}],
)
def test_service_rejects_wrong_values(db, place, wrong):
    with pytest.raises(IntegrityError):
        add(db, service(place, **wrong))


def test_exception_without_service_closes_the_whole_place(db, place):
    row = add(
        db, ServiceAvailability(place_id=place.id, starts_at=NOW, ends_at=NOW + timedelta(days=1))
    )
    db.refresh(row)
    assert (row.service_id, row.capacity) == (None, 0)


@pytest.mark.parametrize("wrong", [{"ends_at": NOW}, {"capacity": -1}])
def test_exception_rejects_wrong_values(db, place, wrong):
    values = {"starts_at": NOW, "ends_at": NOW + timedelta(hours=1)} | wrong
    with pytest.raises(IntegrityError):
        add(db, ServiceAvailability(place_id=place.id, **values))
