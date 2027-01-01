from datetime import UTC, datetime, timedelta
from uuid import UUID, uuid4

import pytest

from app.auth.security import create_access_token
from app.pets.models import Pet
from app.places.models import Place, PlaceService
from app.reservations.models import Reservation
from app.seller.models import SellerStore
from app.users.models import AuthSession, User


def seller(db):
    user = User(email=f"{uuid4()}@example.com", display_name="판매자")
    db.add(user)
    db.flush()
    store = SellerStore(user_id=user.id, store_name="후기 업체")
    family = uuid4()
    db.add_all(
        [
            store,
            AuthSession(
                user_id=user.id,
                family_id=family,
                token_hash=uuid4().hex,
                expires_at=datetime.now(UTC) + timedelta(days=1),
            ),
        ]
    )
    db.flush()
    token = create_access_token(user_id=user.id, family_id=family, token_version=0)
    return store.id, {"Authorization": f"Bearer {token}"}


@pytest.fixture
def visit(client, db):
    pet_id = client.post("/api/pets", json={"name": "콩이", "weightKg": 3.2}).json()["petId"]
    pet = db.get(Pet, UUID(pet_id))
    store_id, headers = seller(db)
    place = Place(
        store_id=store_id,
        name="미용과 호텔",
        categories=["grooming", "hotel"],
        is_active=True,
        is_demo=True,
    )
    db.add(place)
    db.flush()

    def reserve(kind="grooming", status="completed"):
        service = PlaceService(place_id=place.id, service_type=kind, name="서비스", price=10000)
        db.add(service)
        db.flush()
        now = datetime.now(UTC)
        row = Reservation(
            user_id=pet.user_id,
            pet_id=pet.id,
            service_id=service.id,
            start_at=now - timedelta(days=2),
            end_at=now - timedelta(days=1),
            total_price=10000,
            status=status,
            booking_mode="auto",
            quote_snapshot={"serviceName": "예약 당시 서비스"},
            selected_options=[],
        )
        db.add(row)
        db.commit()
        return f"/api/reservations/{row.id}/review"

    return place, headers, reserve


BODY = {"rating": 5, "content": "  좋았어요  "}
MINE = "/api/me/place-reviews"


def test_review_access_and_validation(client, db, visit):
    place, seller_headers, reserve = visit
    url = reserve()
    for status in ("pending", "confirmed", "rejected", "canceled", "no_show"):
        assert client.post(reserve(status=status), json=BODY).status_code == 409
    assert client.post(url, headers=seller_headers, json=BODY).status_code == 404
    assert (
        client.post(url, headers={"Origin": "https://invalid.example"}, json=BODY).status_code
        == 403
    )
    for invalid in [{"rating": r} for r in (0, 6, True, 4.5, "5")] + [
        {"content": "   "},
        {"content": "x" * 1001},
        {"content": "x\x00"},
        {"userId": str(uuid4())},
    ]:
        assert client.post(url, json=BODY | invalid).status_code == 422
    posted = client.post(url, json=BODY)
    assert posted.status_code == 201, posted.text
    assert posted.json()["petName"] == "콩이"
    assert posted.json()["serviceName"] == "예약 당시 서비스"
    assert posted.json()["content"] == "좋았어요"
    assert client.post(url, json=BODY).status_code == 409
    assert client.get(MINE).json() == {"reviewCount": 1, "reviews": [posted.json()]}
    assert client.get(MINE, headers=seller_headers).json()["reviews"] == []
    client.headers.pop("Authorization")
    assert client.get(MINE).status_code == 401
    assert client.post(url, json=BODY).status_code == 401
    assert client.get(f"/api/seller/places/{place.id}/reviews").status_code == 401
    assert client.get(f"/api/places/{place.id}/reviews").status_code == 200


def test_review_summary_and_privacy(client, db, visit):
    place, headers, reserve = visit
    url = f"/api/places/{place.id}/reviews"
    owner_url = f"/api/seller/places/{place.id}/reviews"
    empty = client.get(url).json()
    assert empty["averageRating"] is None and empty["reviewCount"] == 0
    assert empty["pageSize"] == 10 and empty["reviews"] == []
    for rating, kind in [(1, "hotel"), (5, "grooming")]:
        assert (
            client.post(reserve(kind), json={"rating": rating, "content": "가" * 1000}).status_code
            == 201
        )
    result = client.get(url + "?sort=high&pageSize=1").json()
    assert result["reviewCount"] == 2 and result["averageRating"] == 3
    assert result["ratingDistribution"] == {"1": 1, "2": 0, "3": 0, "4": 0, "5": 1}
    assert [r["rating"] for r in result["reviews"]] == [5]
    assert set(result["reviews"][0]) == {
        "placeReviewId",
        "serviceName",
        "serviceType",
        "content",
        "rating",
        "createdAt",
    }
    assert client.get(url + "?sort=low&pageSize=1").json()["reviews"][0]["rating"] == 1
    assert client.get(url + "?sort=high&page=2&pageSize=1").json()["reviews"][0]["rating"] == 1
    assert client.get(MINE + "?serviceType=hotel").json()["reviewCount"] == 1
    assert client.get(MINE + "?serviceType=hospital").status_code == 422
    for query in ("sort=bad", "page=0", "pageSize=0"):
        assert client.get(url + "?" + query).status_code == 422
    assert client.get(owner_url + "?sort=high&pageSize=1", headers=headers).json() == result
    _, other = seller(db)
    assert client.get(owner_url, headers=other).status_code == 404
    place.is_active = False
    db.commit()
    assert client.get(url).status_code == 404
    assert client.get(owner_url, headers=headers).status_code == 200


def test_average_rounds_half_up_across_pages(client, visit):
    place, _, reserve = visit
    for rating in (4, 4, 4, 5):
        assert client.post(reserve(), json=BODY | {"rating": rating}).status_code == 201
    result = client.get(f"/api/places/{place.id}/reviews?pageSize=1").json()
    assert result["averageRating"] == 4.3


def test_excluded_places(client, db, visit):
    place, headers, reserve = visit
    url = reserve()
    for demo, categories in [
        (False, ["grooming"]),
        (True, ["hospital"]),
        (True, ["hospital", "hotel"]),
    ]:
        place.is_demo = demo
        place.categories = categories
        db.commit()
        assert client.post(url, json=BODY).status_code == 404
        assert client.get(f"/api/places/{place.id}/reviews").status_code == 404
        assert (
            client.get(f"/api/seller/places/{place.id}/reviews", headers=headers).status_code == 404
        )
