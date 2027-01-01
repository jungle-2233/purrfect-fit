import asyncio
from datetime import datetime, time, timedelta
from uuid import UUID, uuid4

import pytest
from fastapi import HTTPException
from sqlalchemy import func, select

from app.auth.security import create_access_token
from app.notifications.models import Notification
from app.notifications.service import create_notification
from app.pets.models import Pet
from app.pets.service import KST
from app.places.models import Place, PlaceService, ServiceAvailability
from app.places.schemas import QuoteRequest
from app.reservations import expiry
from app.reservations.expiry import expire_pending
from app.reservations.models import Reservation
from app.reservations.notifications import notify_reservation
from app.reservations.schemas import ReservationRead
from app.reservations.service import check_booking_conditions
from app.seller.models import SellerStore
from app.users.models import AuthSession, User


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
    assert client.get("/api/reservations").json() == []
    assert client.get("/api/notifications").json()["unreadCount"] == 0
    quote = client.post(url, json=ids | dates)
    assert quote.status_code == 200
    request = body | dates | {"reviewedQuote": quote.json()}
    receipt = client.post("/api/reservations", json=request)
    assert receipt.status_code == 201, receipt.text
    assert receipt.json()["totalPrice"] == (45000 if kind == "grooming" else 40000 * 30)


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


@pytest.mark.parametrize(("kind", "price"), [("grooming", 45000), ("hotel", 80000)])
def test_condition_check_uses_quote_total_without_writing(client, db, kind, price):
    body = setup_request(client, db, kind, "auto")
    fields = ("petId", "serviceId", "startAt", "checkInDate", "checkOutDate")
    data = QuoteRequest.model_validate({key: body[key] for key in fields if key in body})
    pet = db.get(Pet, data.pet_id)
    place_id = UUID(body["placeId"])
    quote = check_booking_conditions(db, pet.user_id, place_id, data, max_budget=price)
    assert quote.model_dump(by_alias=True, mode="json") == body["reviewedQuote"]

    with pytest.raises(HTTPException, match="예산") as over_budget:
        check_booking_conditions(db, pet.user_id, place_id, data, max_budget=price - 1)
    assert over_budget.value.status_code == 409
    assert db.scalar(select(func.count()).select_from(Reservation)) == 0
    assert db.scalar(select(func.count()).select_from(Notification)) == 0


def test_condition_check_keeps_weight_and_availability_reasons(client, db):
    body = setup_request(client, db, "grooming", "auto")
    data = QuoteRequest.model_validate(
        {key: body[key] for key in ("petId", "serviceId", "startAt")}
    )
    pet = db.get(Pet, data.pet_id)
    place_id = UUID(body["placeId"])
    service = db.get(PlaceService, data.service_id)
    service.weight_pricing = [{"maxKg": 5, "price": 45000, "durationMinutes": 90}]
    for weight, reason in [(None, "weight_unknown"), (6, "weight_not_accepted")]:
        pet.weight_kg = weight
        db.flush()
        quote = check_booking_conditions(db, pet.user_id, place_id, data)
        assert quote.estimated_price is None
        assert quote.unavailable_reason == reason

    pet.weight_kg = 5
    closed = data.model_copy(update={"start_at": data.start_at.replace(hour=20)})
    with pytest.raises(HTTPException, match="영업시간"):
        check_booking_conditions(db, pet.user_id, place_id, closed)

    response = client.post("/api/reservations", json=body)
    assert response.status_code == 201, response.text
    with pytest.raises(HTTPException, match="다른 예약"):
        check_booking_conditions(db, pet.user_id, place_id, data)
    second = client.post("/api/pets", json={"name": "두부", "weightKg": 4}).json()
    other_pet_data = data.model_copy(update={"pet_id": UUID(second["petId"])})
    with pytest.raises(HTTPException, match="남은 자리"):
        check_booking_conditions(db, pet.user_id, place_id, other_pet_data)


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
    assert receipt["totalPrice"] == request["reviewedQuote"]["estimatedPrice"] == price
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
    assert listing[0]["isTrial"] is False
    row = db.get(Reservation, UUID(reservation_id))
    assert row.canceled_at is not None
    assert client.patch(path + "/cancel").json()["canceledAt"] == canceled["canceledAt"]
    again = client.post("/api/reservations", json=request)
    assert again.status_code == 201, again.text
    assert again.json()["reservationId"] != reservation_id


def seller_headers(db):
    user = User(email=f"{uuid4()}@example.com", display_name="예약 판매자")
    db.add(user)
    db.flush()
    store = SellerStore(user_id=user.id, store_name="예약 스토어")
    family = uuid4()
    db.add_all(
        [
            store,
            AuthSession(
                user_id=user.id,
                family_id=family,
                token_hash=uuid4().hex,
                expires_at=datetime.now(KST) + timedelta(days=1),
            ),
        ]
    )
    db.flush()
    token = create_access_token(user_id=user.id, family_id=family, token_version=0)
    return store.id, {"Authorization": f"Bearer {token}"}


@pytest.fixture(params=["grooming", "hotel"])
def booking(client, db, request):
    def create(mode="manual"):
        body = setup_request(client, db, request.param, mode)
        store_id, headers = seller_headers(db)
        db.get(Place, UUID(body["placeId"])).store_id = store_id
        db.commit()
        receipt = client.post("/api/reservations", json=body)
        assert receipt.status_code == 201, receipt.text
        rid = receipt.json()["reservationId"]
        url = f"/api/seller/reservations/{rid}/status"

        def patch(status, **fields):
            return client.patch(url, headers=headers, json={"status": status, **fields})

        return patch, db.get(Reservation, UUID(rid)), body

    return create


@pytest.mark.parametrize("kind", ["grooming", "hotel"])
def test_seller_detail_pet_profile(client, db, kind):
    body = setup_request(client, db, kind, "manual")
    store_id, headers = seller_headers(db)
    db.get(Place, UUID(body["placeId"])).store_id = store_id
    db.commit()
    rid = client.post("/api/reservations", json=body).json()["reservationId"]
    url = f"/api/seller/reservations/{rid}"
    initial = {
        "breed": None,
        "weightKg": 3.2,
        "allergyStatus": "unknown",
        "allergies": [],
        "gender": "unknown",
        "birthDate": None,
        "isBirthDateEstimated": False,
        "neuterStatus": "unknown",
    }
    detail = client.get(url, headers=headers).json()
    assert {key: detail[key] for key in initial} == initial

    profile = {
        "breed": "maltese",
        "weightKg": 4.5,
        "allergyStatus": "has",
        "allergies": [{"name": "연어"}, {"name": "닭"}],
        "gender": "female",
        "birthDate": "2022-05-01",
        "isBirthDateEstimated": True,
        "neuterStatus": "neutered",
    }
    updated = client.patch(f"/api/pets/{body['petId']}", json=profile)
    assert updated.status_code == 200, updated.text
    response = client.get(url, headers=headers)
    assert response.headers["cache-control"] == "no-store"
    detail = response.json()
    assert {key: detail[key] for key in profile} == profile | {"allergies": ["닭", "연어"]}
    assert detail["petName"] == "콩이"
    (summary,) = client.get("/api/seller/reservations", headers=headers).json()
    assert profile.keys().isdisjoint(summary)
    assert profile.keys().isdisjoint(client.get(f"/api/reservations/{rid}").json())
    _, other = seller_headers(db)
    assert client.get(url, headers=other).status_code == 404


@pytest.mark.parametrize("kind", ["grooming", "hotel"])
def test_seller_history(client, db, kind):
    body = setup_request(client, db, kind, "manual")
    store_id, headers = seller_headers(db)
    db.get(Place, UUID(body["placeId"])).store_id = store_id
    db.commit()
    receipt = client.post("/api/reservations", json=body).json()
    url = "/api/seller/reservations"
    detail = f"{url}/{receipt['reservationId']}"
    _, other = seller_headers(db)
    assert client.get(url, headers=other).json() == []
    assert client.get(detail, headers=other).status_code == 404
    response = client.get(url, headers=headers)
    assert response.headers["cache-control"] == "no-store"
    (summary,) = response.json()
    assert summary["reservationId"] == receipt["reservationId"]
    assert summary["approvalExpiresAt"] == receipt["approvalExpiresAt"]
    assert summary["status"] == "pending"
    assert summary["canCancel"] is False
    data = client.get(detail, headers=headers).json()
    assert data["quoteSnapshot"]["serviceName"] == summary["serviceName"]
    assert "userId" not in data
    row = db.get(Reservation, UUID(receipt["reservationId"]))
    row.approval_expires_at = datetime.now(KST) - timedelta(seconds=1)
    db.commit()
    assert client.get(url, headers=headers).json()[0]["status"] == "canceled"
    assert client.get(detail, headers=headers).json()["cancellationReason"] == "approval_timeout"
    db.refresh(row)
    assert row.status == "pending"


def test_seller_history_pagination(client, db):
    store_id, headers = seller_headers(db)
    ids = []
    for kind in ("grooming", "hotel"):
        body = setup_request(client, db, kind, "auto")
        db.get(Place, UUID(body["placeId"])).store_id = store_id
        db.commit()
        ids.append(client.post("/api/reservations", json=body).json()["reservationId"])

    url = "/api/seller/reservations"
    rows = client.get(url, headers=headers).json()
    assert {item["reservationId"] for item in rows} == set(ids)
    assert all(item["canCancel"] for item in rows)
    for offset in range(3):
        page = client.get(url, headers=headers, params={"limit": 1, "offset": offset})
        assert page.json() == rows[offset : offset + 1]
    for params in ({"limit": 0}, {"limit": 201}, {"offset": -1}):
        assert client.get(url, headers=headers, params=params).status_code == 422


def test_seller_accept_and_cancel(client, db, booking):
    patch, row, body = booking()
    _, other = seller_headers(db)
    url = f"/api/seller/reservations/{row.id}/status"
    assert client.patch(url, headers=other, json={"status": "confirmed"}).status_code == 404
    assert patch("canceled", cancellationReason="휴무").status_code == 409
    accepted = patch("confirmed")
    assert accepted.status_code == 200, accepted.text
    assert accepted.json()["decidedAt"]
    assert patch("confirmed").json() == accepted.json()
    assert patch("rejected", rejectionReason="마감").status_code == 409
    assert patch("canceled", cancellationReason="  ").status_code == 422
    assert patch("canceled").status_code == 422
    pet = client.post("/api/pets", json={"name": "두부", "weightKg": 3.2}).json()
    retry = body | {"petId": pet["petId"]}
    assert client.post("/api/reservations", json=retry).status_code == 409
    canceled = patch("canceled", cancellationReason=" 휴무 ")
    assert canceled.status_code == 200
    assert canceled.json()["canceledBy"] == "seller"
    assert patch("canceled", cancellationReason="휴무").json() == canceled.json()
    assert patch("canceled", cancellationReason="변경").status_code == 409
    assert client.get(f"/api/reservations/{row.id}").json()["cancellationReason"] == "휴무"
    assert client.post("/api/reservations", json=retry).status_code == 201


def test_seller_reject(client, booking):
    patch, row, body = booking()
    assert patch("rejected", rejectionReason=" ").status_code == 422
    result = patch("rejected", rejectionReason="마감")
    assert result.status_code == 200, result.text
    assert result.json()["decidedAt"]
    assert row.rejection_reason == "마감"
    assert patch("confirmed").status_code == 409
    assert client.post("/api/reservations", json=body).status_code == 201


def test_seller_expired(db, booking):
    patch, row, _ = booking()
    row.approval_expires_at = datetime.now(KST)
    db.commit()
    assert patch("confirmed").status_code == 409
    assert patch("rejected", rejectionReason="마감").status_code == 409
    assert row.status == "pending" and row.decided_at is None


def test_seller_cannot_replace_guardian_cancel(client, booking):
    patch, row, _ = booking()
    assert client.patch(f"/api/reservations/{row.id}/cancel").status_code == 200
    assert patch("confirmed").status_code == 409
    assert patch("canceled", cancellationReason="휴무").status_code == 409
    assert row.canceled_by == "user"


@pytest.mark.parametrize(
    ("status", "stamp"), [("completed", "completedAt"), ("no_show", "noShowAt")]
)
def test_seller_terminal_status(db, booking, status, stamp):
    patch, row, _ = booking("auto")
    assert patch("confirmed").status_code == 409
    assert patch(status).status_code == 409
    row.start_at = datetime.now(KST) - timedelta(minutes=1)
    db.commit()
    assert patch("canceled", cancellationReason="휴무").status_code == 409
    if status == "completed":
        assert patch(status).status_code == 409
        row.end_at = datetime.now(KST)
        db.commit()
    result = patch(status)
    assert result.status_code == 200, result.text
    assert result.json()[stamp]
    assert patch(status).json() == result.json()
    assert patch("completed" if status == "no_show" else "no_show").status_code == 409


@pytest.mark.parametrize("run_first", [True, False], ids=["expired", "worker-delayed"])
def test_expiry_releases_one_slot(client, db, booking, run_first):
    patch, row, body = booking()
    rid = row.id
    assert abs((row.approval_expires_at - datetime.now(KST)).total_seconds() - 86400) < 60
    pet = client.post("/api/pets", json={"name": "두부", "weightKg": 3.2}).json()
    other = body | {"petId": pet["petId"]}
    url = "/api/reservations"
    expire_pending(db)
    assert row.status == "pending"
    assert client.post(url, json=other).status_code == 409

    row.approval_expires_at = datetime.now(KST) - timedelta(seconds=1)
    db.commit()
    if run_first:
        expire_pending(db)
    assert patch("confirmed").status_code == 409
    replacement = client.post(url, json=other)
    assert replacement.status_code == 201, replacement.text
    expire_pending(db)
    db.refresh(row)
    assert row.status == "canceled" and row.canceled_by == "system"
    assert row.cancellation_reason == "approval_timeout"
    assert row.canceled_at is not None and row.decided_at is None
    canceled_at = row.canceled_at
    expire_pending(db)
    assert row.canceled_at == canceled_at
    detail = client.get(f"{url}/{rid}").json()
    assert detail["canceledBy"] == "system" and detail["canCancel"] is False
    assert client.post(url, json=body).status_code == 409


@pytest.mark.parametrize("kind", ["grooming", "hotel"])
def test_timeout_inboxes_are_independent_and_capacity_is_reusable(client, db, kind):
    body = setup_request(client, db, kind, "manual")
    store_id, seller = seller_headers(db)
    db.get(Place, UUID(body["placeId"])).store_id = store_id
    db.commit()
    url = "/api/reservations"
    rid = client.post(url, json=body).json()["reservationId"]
    row = db.get(Reservation, UUID(rid))
    row.approval_expires_at = datetime.now(KST) - timedelta(seconds=1)
    db.commit()
    expire_pending(db)
    expire_pending(db)

    inbox = "/api/notifications"
    guardian_items = client.get(inbox).json()
    seller_items = client.get(inbox, headers=seller).json()
    assert guardian_items["unreadCount"] == 1
    assert seller_items["unreadCount"] == 2
    (notice,) = guardian_items["items"]
    assert notice["type"] == "reservation_approval_timeout"
    assert notice["link"] == f"/my-page/reservations/{rid}"
    assert sorted(item["type"] for item in seller_items["items"]) == [
        "reservation_approval_timeout",
        "reservation_pending",
    ]
    timeout = next(item for item in seller_items["items"] if item["type"] == notice["type"])
    assert timeout["link"] == "/seller"
    guardian_read = f"{inbox}/{notice['id']}/read"
    seller_read = f"{inbox}/{timeout['id']}/read"
    assert client.patch(guardian_read, headers=seller).status_code == 404
    assert client.patch(seller_read).status_code == 404
    for _ in range(2):
        assert client.patch(guardian_read).status_code == 200
    assert client.get(inbox).json()["unreadCount"] == 0
    assert client.get(inbox, headers=seller).json()["unreadCount"] == 2
    assert client.patch(seller_read, headers=seller).status_code == 200
    assert client.get(inbox, headers=seller).json()["unreadCount"] == 1

    # 만료 후 같은 반려견과 일정으로 다시 신청하면 새 승인 대기 건 한 개만 생긴다.
    replacement = client.post(url, json=body)
    assert replacement.status_code == 201, replacement.text
    assert replacement.json()["reservationId"] != rid
    assert replacement.json()["status"] == "pending"
    assert_same_receipt(replacement, client.post(url, json=body))
    assert client.get(inbox, headers=seller).json()["unreadCount"] == 2


def assert_same_receipt(first, retry):
    # 같은 시각이 최초 응답은 KST, DB 재조회는 UTC로 표현될 수 있다.
    assert retry.status_code == 201, retry.text
    assert ReservationRead.model_validate(first.json()) == ReservationRead.model_validate(
        retry.json()
    )


def test_expiry_ignores_accepted_booking(db, booking):
    patch, row, _ = booking()
    assert patch("confirmed").status_code == 200
    row.approval_expires_at = datetime.now(KST) - timedelta(seconds=1)
    db.commit()
    expire_pending(db)
    assert row.status == "confirmed" and row.canceled_at is None


def test_expiry_at_start_when_less_than_24_hours_remain(db, booking, monkeypatch):
    # 예약 테스트의 이용일은 이틀 뒤, 미용은 14시, 호텔은 15시다.
    morning = datetime.combine(datetime.now(KST).date() + timedelta(days=2), time(9), tzinfo=KST)

    class Clock(datetime):
        current = morning

        @classmethod
        def now(cls, tz=None):
            return cls.current.astimezone(tz)

    monkeypatch.setattr("app.reservations.service.datetime", Clock)
    monkeypatch.setattr("app.reservations.expiry.datetime", Clock)
    _, row, _ = booking()
    assert row.approval_expires_at == row.start_at
    Clock.current = row.start_at - timedelta(microseconds=1)
    expire_pending(db)
    assert row.status == "pending"
    Clock.current = row.start_at
    expire_pending(db)
    assert row.status == "canceled" and row.canceled_at == row.start_at


@pytest.mark.parametrize("kind", ["grooming", "hotel"])
@pytest.mark.parametrize(
    ("mode", "action", "guardian_events", "seller_events"),
    [
        ("manual", "seller_cancel", ["confirmed", "canceled"], ["pending"]),
        ("manual", "reject", ["rejected"], ["pending"]),
        ("manual", "withdraw", [], ["pending", "canceled"]),
        ("manual", "timeout", ["approval_timeout"], ["pending", "approval_timeout"]),
        ("auto", "user_cancel", ["confirmed"], ["confirmed", "canceled"]),
        ("auto", "completed", ["confirmed"], ["confirmed"]),
        ("auto", "no_show", ["confirmed"], ["confirmed"]),
    ],
)
def test_notification_recipients_and_retries(
    client, db, kind, mode, action, guardian_events, seller_events
):
    body = setup_request(client, db, kind, mode)
    store_id, headers = seller_headers(db)
    db.get(Place, UUID(body["placeId"])).store_id = store_id
    db.commit()
    seller_id = db.get(SellerStore, store_id).user_id
    url = "/api/reservations"
    rid = client.post(url, json=body).json()["reservationId"]
    assert client.post(url, json=body).json()["reservationId"] == rid
    row = db.get(Reservation, UUID(rid))
    path = f"/api/seller/reservations/{rid}/status"

    def change(**data):
        for _ in range(2):
            response = client.patch(path, json=data, headers=headers)
            assert response.status_code == 200, response.text

    if action == "seller_cancel":
        change(status="confirmed")
        change(status="canceled", cancellationReason="시설 점검")
    elif action == "reject":
        change(status="rejected", rejectionReason="담당자 부재")
    elif action in ("withdraw", "user_cancel"):
        for _ in range(2):
            assert client.patch(f"{url}/{rid}/cancel").status_code == 200
    elif action == "timeout":
        row.approval_expires_at = datetime.now(KST)
        db.commit()
        expire_pending(db)
        expire_pending(db)
    else:
        row.start_at = datetime.now(KST) - timedelta(days=3)
        row.end_at = datetime.now(KST) - timedelta(days=1)
        db.commit()
        change(status=action)

    # 상태 변경 API의 재시도 방어와 별개로 같은 이벤트를 다시 저장해 본다.
    notify_reservation(db, row)
    db.commit()
    records = db.scalars(
        select(Notification).where(Notification.event_key.like(f"reservation:{rid}:%"))
    ).all()
    expected = [(row.user_id, e) for e in guardian_events] + [(seller_id, e) for e in seller_events]
    assert len(records) == len(expected)
    assert {(n.user_id, n.event_key) for n in records} == {
        (uid, f"reservation:{rid}:{event}") for uid, event in expected
    }

    for auth, events, link in [
        ({}, guardian_events, f"/my-page/reservations/{rid}"),
        (headers, seller_events, "/seller"),
    ]:
        inbox = client.get("/api/notifications", headers=auth).json()
        assert inbox["unreadCount"] == len(events)
        items = inbox["items"]
        assert sorted(n["type"] for n in items) == sorted(f"reservation_{e}" for e in events)
        assert all(n["link"] == link for n in items)
        if items:
            read = f"/api/notifications/{items[0]['id']}/read"
            assert client.patch(read, headers={} if auth else headers).status_code == 404
            if action == "seller_cancel" and not auth:
                assert any("시설 점검" in n["message"] for n in items)
            if action == "reject" and not auth:
                assert "담당자 부재" in items[0]["message"]
            if action == "withdraw" and auth:
                assert any("철회" in n["message"] for n in items)


@pytest.mark.parametrize("batch_size", [1, 100])
@pytest.mark.parametrize("failure", ["database", "application"])
def test_expiry_isolates_failed_notification(
    booking, client, db, monkeypatch, caplog, batch_size, failure
):
    _, failed, body = booking()
    failed.approval_expires_at = datetime.now(KST) - timedelta(minutes=1)
    db.commit()
    # 첫 신청은 이미 기한이 지나 같은 일정에 새 신청을 받을 수 있다.
    receipt = client.post("/api/reservations", json=body)
    other = db.get(Reservation, UUID(receipt.json()["reservationId"]))
    assert other.id != failed.id
    other.approval_expires_at = datetime.now(KST)
    db.commit()
    failed_key = f"reservation:{failed.id}:approval_timeout"
    other_key = f"reservation:{other.id}:approval_timeout"
    guardian_id = failed.user_id
    attempts = []

    def fail_seller(session, **kwargs):
        if kwargs["event_key"] == failed_key and kwargs["user_id"] != guardian_id:
            attempts.append(failed_key)
            if failure == "application":
                raise RuntimeError("판매자 알림 저장 실패")
            # 실제 PostgreSQL 외래 키 오류를 발생시킨다.
            kwargs["user_id"] = uuid4()
        return create_notification(session, **kwargs)

    def recipients(key):
        return db.scalars(select(Notification.user_id).where(Notification.event_key == key)).all()

    monkeypatch.setattr(expiry, "BATCH_SIZE", batch_size)
    with monkeypatch.context() as patch:
        patch.setattr("app.reservations.notifications.create_notification", fail_seller)
        assert expire_pending(db) == 1
        assert attempts == [failed_key]
        assert str(failed.id) in caplog.text
        assert failed.status == "pending" and failed.canceled_at is None
        assert recipients(failed_key) == []
        assert other.status == "canceled" and other.canceled_by == "system"
        canceled_at = other.canceled_at
        delivered = recipients(other_key)
        assert len(delivered) == 2 and guardian_id in delivered
        assert expire_pending(db) == 0
        assert attempts == [failed_key, failed_key]

    assert expire_pending(db) == 1
    assert expire_pending(db) == 0
    assert failed.status == "canceled" and failed.canceled_by == "system"
    assert other.canceled_at == canceled_at
    assert sorted(recipients(failed_key)) == sorted(delivered)
    assert sorted(recipients(other_key)) == sorted(delivered)


def test_expiry_watcher_retries_after_unexpected_error(monkeypatch, caplog):
    calls = []

    def run():
        calls.append(1)
        if len(calls) == 1:
            raise KeyError("placeName")
        raise asyncio.CancelledError

    monkeypatch.setattr(expiry, "_run_cycle", run)
    monkeypatch.setattr(expiry, "POLL_SECONDS", 0)
    with pytest.raises(asyncio.CancelledError):
        asyncio.run(expiry.watch())
    assert len(calls) == 2
    assert "예약 만료 처리 실패" in caplog.text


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


@pytest.mark.parametrize("kind", ["grooming", "hotel"])
def test_invalid_pricing_after_quote(client, db, kind):
    body = setup_request(client, db, kind, "auto")
    service = db.get(PlaceService, UUID(body["serviceId"]))
    original_duration = service.duration_minutes
    # DB는 nullable이지만 미용은 소요 시간이 필요하고 호텔은 없어야 한다.
    service.duration_minutes = None if kind == "grooming" else 90
    db.commit()
    fields = ("serviceId", "petId", "startAt", "checkInDate", "checkOutDate")
    request = {key: body[key] for key in fields if key in body}
    quote = client.post(f"/api/places/{body['placeId']}/quote", json=request)
    result = client.post("/api/reservations", json=body)
    assert quote.status_code == 409, quote.text
    assert result.status_code == 409, result.text
    assert (
        quote.json()
        == result.json()
        == {"detail": "업체의 요금이나 소요 시간 설정을 확인할 수 없습니다."}
    )
    assert not client.get("/api/reservations").json()
    assert client.get("/api/notifications").json()["items"] == []

    # 설정을 복구하면서 가격도 바뀌면 이전 견적은 여전히 사용할 수 없다.
    service.duration_minutes = original_duration
    service.price += 1000
    db.commit()
    assert client.post("/api/reservations", json=body).status_code == 409
    assert client.get("/api/reservations").json() == []
    assert client.get("/api/notifications").json()["items"] == []
    fresh = client.post(f"/api/places/{body['placeId']}/quote", json=request)
    assert fresh.status_code == 200, fresh.text
    retry = body | {"reviewedQuote": fresh.json()}
    created = client.post("/api/reservations", json=retry)
    assert created.status_code == 201, created.text
    assert created.json()["totalPrice"] == fresh.json()["estimatedPrice"]
    assert created.json()["totalPrice"] == (46000 if kind == "grooming" else 82000)
    assert_same_receipt(created, client.post("/api/reservations", json=retry))
    assert len(client.get("/api/reservations").json()) == 1
    assert client.get("/api/notifications").json()["unreadCount"] == 1


@pytest.mark.parametrize("change", ["real", "hospital", "inactive"])
def test_ineligible_place_after_quote(client, db, change):
    body = setup_request(client, db, "grooming", "manual")
    place = db.get(Place, UUID(body["placeId"]))
    if change == "real":
        place.is_demo = False
    elif change == "hospital":
        place.categories = ["hospital", "grooming"]
    else:
        place.is_active = False
    db.commit()
    quote = {key: body[key] for key in ("serviceId", "petId", "startAt")}
    assert client.post(f"/api/places/{place.id}/quote", json=quote).status_code == 404
    assert client.post("/api/reservations", json=body).status_code == 404
    assert not client.get("/api/reservations").json()


def test_hotel_cancel_releases_each_night_without_touching_checkout_booking(client, db):
    body = setup_request(client, db, "hotel", "auto")
    url = "/api/reservations"
    original = client.post(url, json=body)
    assert original.status_code == 201, original.text
    first = datetime.fromisoformat(body["checkInDate"]).date()
    pet = client.post("/api/pets", json={"name": "두부", "weightKg": 3.2}).json()

    def one_night(offset):
        start = first + timedelta(days=offset)
        fields = {
            "petId": pet["petId"],
            "serviceId": body["serviceId"],
            "checkInDate": str(start),
            "checkOutDate": str(start + timedelta(days=1)),
        }
        quote = client.post(f"/api/places/{body['placeId']}/quote", json=fields)
        assert quote.status_code == 200, quote.text
        return body | fields | {"reviewedQuote": quote.json()}

    nights = [one_night(offset) for offset in range(2)]
    for night in nights:
        assert client.post(url, json=night).status_code == 409
    checkout = client.post(url, json=one_night(2))
    assert checkout.status_code == 201, checkout.text
    assert client.patch(f"{url}/{original.json()['reservationId']}/cancel").status_code == 200
    for night in nights:
        result = client.post(url, json=night)
        assert result.status_code == 201, result.text
        assert result.json()["totalPrice"] == 40000
    adjacent = client.get(f"{url}/{checkout.json()['reservationId']}")
    assert adjacent.json()["status"] == "confirmed"


def test_hotel_middle_night_and_checkout_boundary(client, db):
    body = setup_request(client, db, "hotel", "auto")
    start = datetime.fromisoformat(body["checkInDate"]).replace(tzinfo=KST)
    closed = ServiceAvailability(
        place_id=UUID(body["placeId"]),
        service_id=UUID(body["serviceId"]),
        starts_at=start + timedelta(days=1),
        ends_at=start + timedelta(days=2),
        capacity=0,
    )
    db.add(closed)
    db.commit()
    result = client.post("/api/reservations", json=body)
    assert result.status_code == 409, result.text
    assert not client.get("/api/reservations").json()
    # 퇴실일 밤의 객실 수량은 이번 숙박에 영향을 주지 않는다.
    closed.starts_at = start + timedelta(days=2)
    closed.ends_at = start + timedelta(days=3)
    db.commit()
    result = client.post("/api/reservations", json=body)
    assert result.status_code == 201, result.text


@pytest.mark.parametrize("booking", ["grooming"], indirect=True)
def test_shared_grooming_capacity_recovers_on_seller_cancel(client, db, booking):
    patch, _, body = booking()
    other = PlaceService(
        place_id=UUID(body["placeId"]),
        name="다른 메뉴",
        service_type="grooming",
        price=45000,
        duration_minutes=90,
    )
    db.add(other)
    db.commit()
    pet = client.post("/api/pets", json={"name": "두부", "weightKg": 3.2}).json()
    second = body | {"petId": pet["petId"], "serviceId": str(other.id)}
    assert client.post("/api/reservations", json=second).status_code == 409
    assert patch("confirmed").status_code == 200
    assert client.post("/api/reservations", json=second).status_code == 409
    assert patch("canceled", cancellationReason="휴무").status_code == 200
    result = client.post("/api/reservations", json=second)
    assert result.status_code == 201, result.text


@pytest.mark.parametrize("kind", ["grooming", "hotel"])
def test_place_closure_overrides_service_capacity(client, db, kind):
    body = setup_request(client, db, kind, "auto")
    start = (
        datetime.fromisoformat(body["startAt"])
        if kind == "grooming"
        else datetime.fromisoformat(body["checkInDate"]).replace(hour=15, tzinfo=KST)
    )
    period = dict(
        place_id=UUID(body["placeId"]),
        starts_at=start + timedelta(minutes=30),
        ends_at=start + timedelta(minutes=60),
    )
    closed = ServiceAvailability(**period, capacity=0)
    extra = ServiceAvailability(**period, service_id=UUID(body["serviceId"]), capacity=2)
    db.add_all([closed, extra])
    db.commit()
    result = client.post("/api/reservations", json=body)
    assert result.status_code == 409, result.text
    assert "휴무" in result.json()["detail"]
    db.delete(closed)
    db.commit()
    result = client.post("/api/reservations", json=body)
    assert result.status_code == 201, result.text
