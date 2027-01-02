from datetime import datetime, time, timedelta
from uuid import UUID, uuid4

import pytest
from fastapi import HTTPException
from sqlalchemy import func, select

from app.notifications.models import Notification
from app.pets.models import Pet
from app.pets.service import KST
from app.places.models import Place, PlaceService, ServiceAvailability
from app.reservations import service as reservation_service
from app.reservations.candidates import list_booking_candidates
from app.reservations.models import Reservation


@pytest.fixture
def pet(client, db):
    response = client.post("/api/pets", json={"name": "콩이", "weightKg": 3.2})
    return db.get(Pet, UUID(response.json()["petId"]))


def add_menu(db, name, latitude, kind, price):
    place = Place(
        name=name,
        categories=[kind],
        address="서울",
        latitude=latitude,
        longitude=127,
        is_active=True,
        is_demo=True,
        booking_mode="auto",
        grooming_capacity=1,
        check_in_time=time(15),
        check_out_time=time(12),
        business_hours={
            "hours": [{"weekday": i, "open": "09:00", "close": "20:00"} for i in range(7)]
        },
    )
    db.add(place)
    db.flush()
    service = PlaceService(
        place_id=place.id,
        name="기본",
        service_type=kind,
        price=price,
        duration_minutes=60 if kind == "grooming" else None,
        capacity=1,
    )
    db.add(service)
    db.flush()
    return place, service


@pytest.mark.parametrize("kind", ["grooming", "hotel"])
def test_nearby_menu_checks_keep_distance_order_and_failures(db, pet, kind):
    day = datetime.now(KST).date() + timedelta(days=2)
    schedule = (
        {"start_at": datetime.combine(day, time(14), tzinfo=KST)}
        if kind == "grooming"
        else {"check_in_date": day, "check_out_date": day + timedelta(days=2)}
    )
    add_menu(db, "먼 곳", 37.01, kind, 90000)
    near, service = add_menu(db, "가까운 곳", 37.001, kind, 20000)
    add_menu(db, "반경 밖", 37.04, kind, 20000)
    hidden, _ = add_menu(db, "비공개", 37, kind, 20000)
    hidden.is_active = False
    public, _ = add_menu(db, "공공데이터", 37, kind, 20000)
    public.is_demo = False
    public.source_key = str(uuid4())
    _, inactive = add_menu(db, "메뉴 중단", 37, kind, 20000)
    inactive.is_active = False
    db.flush()

    def search():
        return list_booking_candidates(
            db,
            pet.user_id,
            pet.id,
            latitude=37,
            longitude=127,
            service_type=kind,
            max_budget=40000,
            **schedule,
        )

    results = search()
    assert [item.place.name for item in results] == ["가까운 곳", "먼 곳"]
    assert results[0].service_id == service.id
    assert results[0].quote.estimated_price == (20000 if kind == "grooming" else 40000)
    assert results[0].reason is None
    assert "예산" in results[1].reason

    start = datetime.combine(day, time(12), tzinfo=KST)
    db.add(
        ServiceAvailability(
            place_id=near.id,
            starts_at=start,
            ends_at=start + timedelta(days=1),
            capacity=0,
        )
    )
    db.flush()
    assert "휴무" in search()[0].reason
    pet.weight_kg = None
    db.flush()
    assert all(row.quote.unavailable_reason == "weight_unknown" for row in search())
    assert db.scalar(select(func.count()).select_from(Reservation)) == 0
    assert db.scalar(select(func.count()).select_from(Notification)) == 0


def test_today_hotel_search_keeps_candidates_with_later_check_in(db, pet, monkeypatch):
    class Afternoon(datetime):
        @classmethod
        def now(cls, tz=None):
            return datetime(2027, 1, 2, 14, 30, tzinfo=KST).astimezone(tz)

    monkeypatch.setattr(reservation_service, "datetime", Afternoon)
    early, _ = add_menu(db, "입실 시각이 지난 곳", 37.001, "hotel", 20000)
    early.check_in_time = time(14)
    add_menu(db, "입실 가능한 곳", 37.01, "hotel", 20000)
    db.flush()
    day = Afternoon.now(KST).date()

    results = list_booking_candidates(
        db,
        pet.user_id,
        pet.id,
        latitude=37,
        longitude=127,
        service_type="hotel",
        check_in_date=day,
        check_out_date=day + timedelta(days=1),
    )

    assert len(results) == 2
    assert results[0].quote is None
    assert results[0].reason == "현재보다 늦은 이용 일정을 선택해 주세요."
    assert results[1].quote.estimated_price == 20000
    assert results[1].reason is None


@pytest.mark.parametrize(("offset", "nights", "reason"), [(91, 1, "90일"), (1, 31, "30박")])
def test_hotel_search_rejects_invalid_dates_for_all_candidates(db, pet, offset, nights, reason):
    add_menu(db, "호텔", 37.001, "hotel", 20000)
    day = datetime.now(KST).date() + timedelta(days=offset)
    with pytest.raises(HTTPException, match=reason) as error:
        list_booking_candidates(
            db,
            pet.user_id,
            pet.id,
            latitude=37,
            longitude=127,
            service_type="hotel",
            check_in_date=day,
            check_out_date=day + timedelta(days=nights),
        )
    assert error.value.status_code == 422


def test_invalid_pet_is_not_treated_as_an_empty_search(db, pet):
    def search(user_id):
        return list_booking_candidates(
            db,
            user_id,
            pet.id,
            latitude=37,
            longitude=127,
            service_type="grooming",
            start_at=datetime.now(KST) + timedelta(days=1),
        )

    assert search(pet.user_id) == []
    with pytest.raises(HTTPException) as error:
        search(uuid4())
    assert error.value.status_code == 404
