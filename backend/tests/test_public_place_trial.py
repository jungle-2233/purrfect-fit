from datetime import datetime, time, timedelta
from uuid import UUID, uuid4

import pytest
from pydantic import ValidationError
from sqlalchemy import func, select

from app.auth.security import create_access_token
from app.notifications.models import Notification
from app.pets.service import KST
from app.place_favorites.models import PlaceFavorite
from app.places.models import Place, PlaceService
from app.places.refresh import PublicPlace, refresh_places
from app.reservations.models import Reservation
from app.seller.models import SellerStore
from app.users.models import User


def test_trial_capacity_is_per_user(client, db):
    place = load(db, source(categories=["grooming"]))
    path = f"/api/places/{place.id}"
    detail = client.get(path).json()
    day = datetime.now(KST).date() + timedelta(days=3)

    def reserve(headers):
        pet = client.post("/api/pets", json={"name": "콩이", "weightKg": 4}, headers=headers)
        args = {
            "petId": pet.json()["petId"],
            "serviceId": detail["services"][0]["serviceId"],
            "startAt": datetime.combine(day, time(13), tzinfo=KST).isoformat(),
        }
        quote = client.post(path + "/quote", json=args, headers=headers)
        assert quote.status_code == 200, quote.text
        return client.post(
            "/api/reservations",
            headers=headers,
            json={
                **args,
                "placeId": str(place.id),
                "reviewedQuote": quote.json(),
                "requirements": detail["requirements"],
                "cancelPolicy": detail["cancelPolicy"],
                "requirementsAccepted": True,
                "cancelPolicyAccepted": True,
                "checkInTime": detail["checkInTime"],
                "checkOutTime": detail["checkOutTime"],
            },
        )

    assert reserve({}).status_code == 201
    assert reserve({}).status_code == 409
    other = User(email=f"{uuid4()}@example.com", display_name="다른 보호자")
    db.add(other)
    db.commit()
    token = create_access_token(user_id=other.id, family_id=uuid4(), token_version=0)
    assert reserve({"Authorization": f"Bearer {token}"}).status_code == 201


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


@pytest.mark.parametrize("kind", ["grooming", "hotel"])
def test_trial_survives_refresh_and_closure(client, db, kind):
    item = source()
    place = load(db, item)
    pid = place.id
    # 판매자 계정이 연결돼 있어도 체험 신청·취소를 전송하지 않는다.
    owner = User(email=f"{uuid4()}@example.com", display_name="업체")
    db.add(owner)
    db.flush()
    store = SellerStore(user_id=owner.id, store_name="업체")
    db.add(store)
    db.flush()
    place.store_id = store.id
    db.commit()
    path = f"/api/places/{pid}"
    detail = client.get(path).json()
    assert detail["trialAvailable"] and not detail["isDemo"]
    assert "체험" not in str(detail)
    assert "실제 업체에 전달" not in str(detail)
    assert detail["hoursNote"] == "원본 영업시간"
    assert len(detail["services"]) == 2
    service = next(s for s in detail["services"] if s["serviceType"] == kind)
    sid = UUID(service["serviceId"])
    assert db.get(PlaceService, sid) is None
    assert client.put(f"/api/me/place-favorites/{pid}").status_code == 204
    pet = client.post("/api/pets", json={"name": "콩이", "weightKg": 4}).json()
    day = datetime.now(KST).date() + timedelta(days=3)
    schedule = (
        {"startAt": datetime.combine(day, time(13), tzinfo=KST).isoformat()}
        if kind == "grooming"
        else {"checkInDate": str(day), "checkOutDate": str(day + timedelta(days=2))}
    )
    args = {"petId": pet["petId"], "serviceId": str(sid), **schedule}
    quote = client.post(path + "/quote", json=args)
    assert quote.status_code == 200, quote.text
    assert quote.json()["bookingMode"] == "auto"
    assert db.get(PlaceService, sid) is None
    body = {
        **args,
        "placeId": str(pid),
        "reviewedQuote": quote.json(),
        "requirements": detail["requirements"],
        "cancelPolicy": detail["cancelPolicy"],
        "requirementsAccepted": True,
        "cancelPolicyAccepted": True,
        "checkInTime": detail["checkInTime"],
        "checkOutTime": detail["checkOutTime"],
    }
    url = "/api/reservations"
    assert client.post(url, json=body | {"requirementsAccepted": False}).status_code == 422
    result = client.post(url, json=body)
    assert result.status_code == 201, result.text
    receipt = result.json()
    assert receipt["status"] == "confirmed" and receipt["approvalExpiresAt"] is None
    assert receipt["totalPrice"] == (45000 if kind == "grooming" else 80000)
    rid = receipt["reservationId"]
    assert client.get(url).json()[0]["isTrial"] is True
    assert client.post(url, json=body).json()["reservationId"] == rid
    assert db.get(Place, pid).booking_mode is None
    assert db.get(Place, pid).business_hours == item.business_hours
    assert not db.get(Place, pid).is_demo
    changed = source(source_key=item.source_key, name="이전 후 업체", address="경기", latitude=37.6)
    for _ in range(2):
        assert load(db, changed).id == pid
    retry = client.post(url, json=body)
    assert retry.status_code == 201, retry.text
    assert retry.json()["reservationId"] == rid
    assert client.post(url, json=body | {"requestNote": "changed"}).status_code == 409
    current = client.get(path).json()
    assert current["name"] == changed.name and current["address"] == changed.address
    assert str(sid) in {s["serviceId"] for s in current["services"]}
    assert db.get(Place, pid).store_id == store.id
    fav = "/api/me/place-favorites"
    assert str(pid) in {p["placeId"] for p in client.get(fav).json()}
    assert (
        db.scalar(
            select(func.count()).select_from(PlaceService).where(PlaceService.place_id == pid)
        )
        == 1
    )
    assert db.get(Reservation, UUID(rid)).service_id == sid
    info = client.get(f"{url}/{rid}").json()
    assert info["placeName"] == item.name and info["quoteSnapshot"]["isTrial"]
    assert info["isTrial"] is True
    notice = db.scalar(
        select(Notification).where(Notification.event_key == f"reservation:{rid}:confirmed")
    )
    assert notice is not None and notice.user_id == db.get(Reservation, UUID(rid)).user_id
    assert notice.message.endswith(
        "[체험 예약] 실제 업체에 전달되지 않습니다. 예약이 확정됐어요."
    )
    assert info["totalPrice"] == receipt["totalPrice"]
    load(db, changed.model_copy(update={"is_active": False}))
    assert client.get(path).status_code == 404
    assert client.post(path + "/quote", json=args).status_code == 404
    assert client.post(url, json=body).status_code == 404
    assert db.scalar(select(PlaceFavorite).where(PlaceFavorite.place_id == pid))
    assert client.patch(f"{url}/{rid}/cancel").json()["status"] == "canceled"
    assert db.scalar(select(Notification).where(Notification.user_id == owner.id)) is None
    load(db, changed)
    assert str(pid) in {p["placeId"] for p in client.get(fav).json()}
    assert client.post(url, json=body).status_code == 201


def test_trial_cannot_use_another_place_or_hospital(client, db):
    item = source(categories=["grooming"])
    place = load(db, item)
    path = f"/api/places/{place.id}"
    service = client.get(path).json()["services"][0]
    args = {
        "serviceId": service["serviceId"],
        "petId": str(uuid4()),
        "startAt": "2030-01-01T10:00:00+09:00",
    }
    other = load(db, source())
    assert client.post(f"/api/places/{other.id}/quote", json=args).status_code == 404
    load(db, source(source_key=item.source_key, categories=["hospital"]))
    detail = client.get(path).json()
    assert not detail["trialAvailable"] and not detail["services"]
    assert client.post(path + "/quote", json=args).status_code == 404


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
