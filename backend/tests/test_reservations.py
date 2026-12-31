from datetime import datetime, time, timedelta
from uuid import UUID, uuid4

import pytest
from sqlalchemy import func, select

from app.auth.security import create_access_token
from app.pets.service import KST
from app.places.models import Place, PlaceService
from app.reservations.models import Reservation
from app.users.models import User


@pytest.mark.parametrize("kind", ["grooming", "hotel"])
def test_booking_window_for_quote_and_reservation(client, db, kind):
    body = setup_request(client, db, kind, "auto")
    today = datetime.now(KST).date()
    url = f"/api/places/{body['placeId']}/quote"

    def schedule(offset, nights=30):
        day = today + timedelta(days=offset)
        if kind == "grooming":
            return {"startAt": datetime.combine(day, time(14), tzinfo=KST).isoformat()}
        return {"checkInDate": str(day), "checkOutDate": str(day + timedelta(days=nights))}

    ids = {key: body[key] for key in ("serviceId", "petId")}
    invalid = [(schedule(91), "90일")]
    if kind == "hotel":
        invalid.extend((schedule(1, nights), "30박") for nights in (31, 3000, 80000))
    for dates, reason in invalid:
        for path, fields in [(url, ids), ("/api/reservations", body)]:
            response = client.post(path, json=fields | dates)
            assert response.status_code == 422
            assert reason in response.json()["detail"]

    dates = schedule(90)
    quote = client.post(url, json=ids | dates)
    assert quote.status_code == 200
    request = body | dates | {"reviewedQuote": quote.json()}
    assert client.post("/api/reservations", json=request).status_code == 201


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


@pytest.mark.parametrize("kind", ["grooming", "hotel"])
def test_reservation_history_and_cancellation_restore_capacity(client, db, kind):
    request = setup_request(client, db, kind, "auto")
    result = client.post("/api/reservations", json=request)
    assert result.status_code == 201, result.text
    reservation_id = result.json()["reservationId"]
    path = f"/api/reservations/{reservation_id}"
    listing = client.get("/api/reservations").json()
    assert [item["reservationId"] for item in listing] == [reservation_id]
    detail = client.get(path)
    assert detail.status_code == 200
    assert detail.json()["quoteSnapshot"]["cancelPolicyAccepted"] is True

    stranger = User(email=f"{uuid4()}@example.com", display_name="다른 보호자")
    db.add(stranger)
    db.flush()
    foreign_token = create_access_token(user_id=stranger.id, family_id=uuid4(), token_version=0)
    headers = {"Authorization": f"Bearer {foreign_token}"}
    assert client.get(path, headers=headers).status_code == 404
    assert client.patch(path + "/cancel", headers=headers).status_code == 404

    cancel = client.patch(path + "/cancel")
    assert cancel.status_code == 200, cancel.text
    canceled = cancel.json()
    assert canceled["status"] == "canceled"
    assert canceled["canceledBy"] == "user"
    assert canceled["canCancel"] is False
    row = db.get(Reservation, UUID(reservation_id))
    assert row.canceled_at is not None
    assert client.patch(path + "/cancel").json()["canceledAt"] == canceled["canceledAt"]
    again = client.post("/api/reservations", json=request)
    assert again.status_code == 201, again.text
    assert again.json()["reservationId"] != reservation_id


@pytest.mark.parametrize("kind", ["grooming", "hotel"])
@pytest.mark.parametrize("mode", ["manual", "auto"])
def test_pet_overlap_and_adjacent_schedule(client, db, kind, mode):
    body = setup_request(client, db, kind, mode)
    url = "/api/reservations"
    db.get(Place, UUID(body["placeId"])).grooming_capacity = 3
    db.get(PlaceService, UUID(body["serviceId"])).capacity = 3
    db.commit()
    assert client.post(url, json=body).status_code == 201
    if kind == "grooming":
        start = datetime.fromisoformat(body["startAt"])
        overlap = {"startAt": (start + timedelta(minutes=30)).isoformat()}
        adjacent = {"startAt": (start + timedelta(minutes=90)).isoformat()}
    else:
        start = datetime.fromisoformat(body["checkInDate"]).date()
        overlap = {
            "checkInDate": str(start + timedelta(days=1)),
            "checkOutDate": str(start + timedelta(days=3)),
        }
        adjacent = {
            "checkInDate": str(start + timedelta(days=2)),
            "checkOutDate": str(start + timedelta(days=4)),
        }
    assert client.post(url, json=body | overlap).status_code == 409
    assert client.post(url, json=body | adjacent).status_code == 201


@pytest.mark.parametrize("kind", ["grooming", "hotel"])
def test_expired_pending_is_read_as_canceled_without_writing(client, db, kind):
    body = setup_request(client, db, kind, "manual")
    url = "/api/reservations"
    rid = client.post(url, json=body).json()["reservationId"]
    row = db.get(Reservation, UUID(rid))
    row.approval_expires_at = datetime.now(KST)
    db.commit()
    summary = client.get(url).json()[0]
    detail = client.get(f"{url}/{rid}").json()
    for item in (summary, detail):
        assert item["status"] == "canceled" and not item["canCancel"]
    assert detail["canceledBy"] == "system"
    assert detail["cancellationReason"] == "approval_timeout"
    assert detail["canceledAt"] is None
    assert row.status == "pending"
    assert client.post(url, json=body).json()["reservationId"] != rid


def test_same_pet_overlaps_across_stores_and_services(client, db):
    salon = setup_request(client, db, "grooming", "auto")
    hotel = setup_request(client, db, "hotel", "manual")
    hotel["petId"] = salon["petId"]
    url = "/api/reservations"
    receipt = client.post(url, json=salon).json()
    assert client.post(url, json=hotel).status_code == 409
    assert client.patch(f"{url}/{receipt['reservationId']}/cancel").status_code == 200
    assert client.post(url, json=hotel).status_code == 201
    assert client.post(url, json=salon).status_code == 409


@pytest.mark.parametrize("kind", ["grooming", "hotel"])
def test_reservation_with_selected_option(client, db, kind):
    body = setup_request(client, db, kind, "auto")
    service = db.get(PlaceService, UUID(body["serviceId"]))
    option_id = str(uuid4())
    hotel = kind == "hotel"
    service.extra_options = [
        {
            "id": option_id,
            "name": "단독 케어" if hotel else "가위컷",
            "amountType": "fixed",
            "applyMode": "guardian",
            "amount": 10000 if hotel else 15000,
            "isPerNight": hotel,
            "extraMinutes": None if hotel else 30,
        }
    ]
    db.commit()
    selected = [{"optionId": option_id}]
    schedule = {
        k: body[k]
        for k in ("petId", "serviceId", "startAt", "checkInDate", "checkOutDate")
        if k in body
    }
    response = client.post(
        f"/api/places/{body['placeId']}/quote", json=schedule | {"selectedOptions": selected}
    )
    assert response.status_code == 200, response.text
    quote = response.json()
    assert quote["estimatedPrice"] == (100000 if hotel else 60000)
    assert quote["durationMinutes"] == (None if hotel else 120)
    assert client.post("/api/reservations", json=body | {"reviewedQuote": quote}).status_code == 409
    receipt = client.post(
        "/api/reservations", json=body | {"reviewedQuote": quote, "selectedOptions": selected}
    )
    assert receipt.status_code == 201, receipt.text
    row = db.get(Reservation, UUID(receipt.json()["reservationId"]))
    assert row.selected_options[0]["optionId"] == option_id
    assert row.total_price == quote["estimatedPrice"]
