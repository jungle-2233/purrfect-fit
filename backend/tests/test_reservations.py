from datetime import datetime, time, timedelta
from uuid import UUID

import pytest
from sqlalchemy import func, select

from app.pets.service import KST
from app.places.models import Place, PlaceService
from app.reservations.models import Reservation


def setup_request(client, db, kind, mode):
    first = datetime.now(KST).date() + timedelta(days=2)
    place = Place(
        name="예약 테스트 업체",
        categories=[kind],
        is_active=True,
        is_demo=True,
        booking_mode=mode,
        business_hours={
            "hours": [{"weekday": day, "open": "09:00", "close": "20:00"} for day in range(7)]
        },
        requirements=["예방접종 확인"],
        cancel_policy="전날까지 무료 취소",
        grooming_capacity=1,
        check_in_time=time(15),
        check_out_time=time(12),
    )
    db.add(place)
    db.flush()
    service = PlaceService(
        place_id=place.id,
        name="서비스",
        service_type=kind,
        price=45000 if kind == "grooming" else 40000,
        duration_minutes=90 if kind == "grooming" else None,
        capacity=1,
    )
    db.add(service)
    db.flush()
    pet = client.post("/api/pets", json={"name": "콩이", "weightKg": 3.2}).json()
    schedule = (
        {"startAt": datetime.combine(first, time(14), tzinfo=KST).isoformat()}
        if kind == "grooming"
        else {
            "checkInDate": first.isoformat(),
            "checkOutDate": (first + timedelta(days=2)).isoformat(),
        }
    )
    request = {"petId": pet["petId"], "serviceId": str(service.id), **schedule}
    reviewed = client.post(f"/api/places/{place.id}/quote", json=request)
    assert reviewed.status_code == 200, reviewed.text
    return request | {
        "placeId": str(place.id),
        "reviewedQuote": reviewed.json(),
        "requirements": place.requirements,
        "cancelPolicy": place.cancel_policy,
        "requirementsAccepted": True,
        "cancelPolicyAccepted": True,
        "checkInTime": "15:00",
        "checkOutTime": "12:00",
    }


@pytest.mark.parametrize(
    ("kind", "mode", "status", "price"),
    [
        ("grooming", "auto", "confirmed", 45000),
        ("hotel", "manual", "pending", 80000),
    ],
)
def test_reservation_validates_and_stores_one_row(client, db, kind, mode, status, price):
    request = setup_request(client, db, kind, mode)
    missing_consent = client.post(
        "/api/reservations", json=request | {"requirementsAccepted": False}
    )
    assert missing_consent.status_code == 422
    stale_quote = request["reviewedQuote"] | {"estimatedPrice": 100}
    stale = client.post("/api/reservations", json=request | {"reviewedQuote": stale_quote})
    assert stale.status_code == 409

    result = client.post("/api/reservations", json=request)
    assert result.status_code == 201, result.text
    receipt = result.json()
    assert receipt["status"] == status
    assert receipt["totalPrice"] == price
    assert bool(receipt["approvalExpiresAt"]) == (mode == "manual")
    row = db.get(Reservation, UUID(receipt["reservationId"]))
    assert row.quote_snapshot["requirements"] == request["requirements"]
    assert row.quote_snapshot["cancelPolicyAccepted"] is True
    assert row.quote_snapshot["estimatedPrice"] == price
    assert row.booking_mode == mode
    retry = client.post("/api/reservations", json=request)
    assert retry.json()["reservationId"] == receipt["reservationId"]

    pet = client.post("/api/pets", json={"name": "두부", "weightKg": 3.2}).json()
    full = client.post("/api/reservations", json=request | {"petId": pet["petId"]})
    assert full.status_code == 409, full.text
    assert (
        db.scalar(
            select(func.count())
            .select_from(Reservation)
            .where(Reservation.service_id == UUID(request["serviceId"]))
        )
        == 1
    )
