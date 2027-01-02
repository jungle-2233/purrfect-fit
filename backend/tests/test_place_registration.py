from uuid import UUID, uuid4

import pytest
from pydantic import ValidationError
from sqlalchemy import select

from app.auth.dependencies import get_current_user_strict
from app.auth.schemas import AuthUserResponse
from app.main import app
from app.places.models import Place, PlaceService, ServiceAvailability
from app.places.seed import seed_places
from app.places.seller_schemas import PlaceCreate, PlaceUpdate, ServiceInput
from app.places.seller_service import find_missing
from app.users.models import User


@pytest.mark.parametrize("schema", [PlaceCreate, PlaceUpdate])
def test_seller_rejects_hospital_category(schema):
    with pytest.raises(ValidationError) as error:
        schema(name="병원", categories=["hospital"])
    assert error.value.errors()[0]["loc"] == ("categories", 0)


def test_seller_rejects_hospital_service():
    with pytest.raises(ValidationError) as error:
        ServiceInput(name="진료", service_type="hospital", price=0, duration_minutes=30)
    assert error.value.errors()[0]["loc"] == ("service_type",)


URL = "/api/seller/places"
HOURS = {"hours": [{"weekday": 1, "open": "10:00", "close": "19:00"}]}
LOCATION = {"address": "서울 마포구", "latitude": 37.5, "longitude": 126.9}
CUT = {
    "serviceType": "grooming",
    "name": "전체 미용",
    "weightPricing": [
        {"overKg": 5, "maxKg": 10, "price": 60000, "durationMinutes": 120},
        {"maxKg": 5, "price": 45000, "durationMinutes": 90},
    ],
    "extraOptions": [
        {"name": "가위컷", "amountType": "fixed", "amount": 15000, "applyMode": "guardian"}
    ],
}
ROOM = {"serviceType": "hotel", "name": "스탠다드룸", "price": 40000, "capacity": 3}


@pytest.fixture
def login(db):
    def switch():
        user = User(email=f"{uuid4()}@example.com", display_name="사장님", account_type="seller")
        db.add(user)
        db.commit()
        me = AuthUserResponse(
            user_id=user.id, email=user.email, display_name="사장님", marketing_opt_in=False
        )
        app.dependency_overrides[get_current_user_strict] = lambda: me

    return switch


@pytest.fixture
def seller(client, login):
    login()
    return client


def create(seller, *categories):
    body = {"name": "포근살롱", "categories": categories or ["grooming"]}
    return seller.post(URL, json=body).json()


def open_salon(seller):
    url = f"{URL}/{create(seller)['placeId']}"
    body = {"businessHours": HOURS, "groomingCapacity": 1, "bookingMode": "auto"} | LOCATION
    assert seller.patch(url, json=body).status_code == 200
    assert seller.post(f"{url}/services", json=CUT).status_code == 201
    assert seller.post(f"{url}/publish").status_code == 200
    return url


def test_salon_is_registered_published_and_quoted(seller):
    created = create(seller)
    url = f"{URL}/{created['placeId']}"
    assert (created["isActive"], created["isDemo"]) == (False, True)
    assert created["missing"] == [
        "주소", "영업시간", "예약 확정 방식", "동시에 받는 마릿수", "미용 메뉴",
    ]  # fmt: skip
    refused = seller.post(f"{url}/publish")
    assert refused.status_code == 422
    assert "영업시간" in refused.json()["detail"]
    assert seller.get(url).json()["isActive"] is False

    body = {"businessHours": HOURS, "groomingCapacity": 1, "bookingMode": "auto"} | LOCATION
    seller.patch(url, json=body)
    service = seller.post(f"{url}/services", json=CUT).json()["services"][0]
    assert service["price"] == 45000
    assert [band["maxKg"] for band in service["weightPricing"]] == [5, 10]
    assert seller.post(f"{url}/publish").json()["isActive"] is True

    pet = seller.post("/api/pets", json={"name": "콩이", "weightKg": 4}).json()
    ask = {
        "petId": pet["petId"],
        "serviceId": service["serviceId"],
        "startAt": "2027-01-09T14:00:00+09:00",
        "selectedOptions": [{"optionId": service["extraOptions"][0]["id"]}],
    }
    quote = seller.post(f"/api/places/{created['placeId']}/quote", json=ask)
    assert quote.json()["estimatedPrice"] == 60000


def test_hotel_needs_rooms_and_times(seller):
    url = f"{URL}/{create(seller, 'hotel')['placeId']}"
    assert {"입실·퇴실 시각", "객실"} <= set(seller.get(url).json()["missing"])
    seller.patch(url, json={"checkInTime": "15:00", "checkOutTime": "11:00"})
    place = seller.post(f"{url}/services", json=ROOM).json()
    assert place["missing"] == ["주소", "영업시간", "예약 확정 방식"]


def test_published_place_cannot_lose_what_it_needs(seller):
    url = open_salon(seller)
    service_id = seller.get(url).json()["services"][0]["serviceId"]
    assert seller.patch(url, json={"businessHours": None}).status_code == 422
    off = CUT | {"isActive": False}
    assert seller.put(f"{url}/services/{service_id}", json=off).status_code == 422
    place = seller.get(url).json()
    assert place["businessHours"] is not None
    assert place["services"][0]["isActive"] is True

    assert seller.post(f"{url}/unpublish").json()["isActive"] is False
    assert seller.put(f"{url}/services/{service_id}", json=off).status_code == 200


def test_editing_a_service_keeps_the_option_id(seller):
    url = open_salon(seller)
    service = seller.get(url).json()["services"][0]
    option = service["extraOptions"][0]
    changed = CUT | {"extraOptions": [option | {"amount": 20000}]}
    place = seller.put(f"{url}/services/{service['serviceId']}", json=changed).json()
    assert len(place["services"]) == 1
    assert place["services"][0]["extraOptions"] == [option | {"amount": 20000}]


def test_place_has_one_category(seller):
    body = {"name": "포근살롱", "categories": ["grooming", "hotel"]}
    assert seller.post(URL, json=body).status_code == 422
    assert seller.get(URL).json() == []


def test_only_one_place_per_account(seller):
    create(seller)
    body = {"name": "두 번째", "categories": ["hotel"]}
    assert seller.post(URL, json=body).status_code == 409
    assert len(seller.get(URL).json()) == 1


def test_other_sellers_place_is_hidden(seller, login):
    url = open_salon(seller)
    service_id = seller.get(url).json()["services"][0]["serviceId"]
    login()
    assert seller.get(URL).json() == []
    assert seller.get(url).status_code == 404
    assert seller.patch(url, json={"name": "내 가게"}).status_code == 404
    assert seller.post(f"{url}/unpublish").status_code == 404
    assert seller.put(f"{url}/services/{service_id}", json=CUT).status_code == 404
    assert seller.get(f"{url}/availability").status_code == 404


def test_login_is_required(client):
    app.dependency_overrides.pop(get_current_user_strict, None)
    response = client.get(URL, headers={"Authorization": ""})
    assert response.status_code == 401


def test_availability_belongs_to_the_place(seller, login):
    url = open_salon(seller)
    period = {"startsAt": "2027-02-06T00:00:00+09:00", "endsAt": "2027-02-07T00:00:00+09:00"}
    closed = seller.post(f"{url}/availability", json=period | {"reason": "휴무"})
    assert closed.status_code == 201
    assert (closed.json()["capacity"], closed.json()["serviceId"]) == (0, None)
    assert len(seller.get(f"{url}/availability").json()) == 1

    # 업체 전체는 휴무만 저장한다. 수량까지 받으면 예약 쪽은 휴무로 읽어 모두 막는다
    assert seller.post(f"{url}/availability", json=period | {"capacity": 2}).status_code == 422

    backwards = {"startsAt": period["endsAt"], "endsAt": period["startsAt"]}
    assert seller.post(f"{url}/availability", json=backwards).status_code == 422

    login()
    mine = f"{URL}/{create(seller, 'hotel')['placeId']}"
    row = f"availability/{closed.json()['availabilityId']}"
    assert seller.delete(f"{mine}/{row}").status_code == 404
    rooms = period | {"capacity": 2}
    assert seller.post(f"{mine}/availability", json=rooms).status_code == 422
    room = seller.post(f"{mine}/services", json=ROOM).json()["services"][0]
    rooms["serviceId"] = room["serviceId"]
    saved = seller.post(f"{mine}/availability", json=rooms).json()
    assert seller.delete(f"{mine}/availability/{saved['availabilityId']}").status_code == 204
    assert seller.get(f"{mine}/availability").json() == []


def test_service_of_another_place_cannot_be_closed(seller, login):
    other = open_salon(seller)
    service_id = seller.get(other).json()["services"][0]["serviceId"]
    login()
    mine = f"{URL}/{create(seller)['placeId']}"
    body = {
        "serviceId": service_id,
        "startsAt": "2027-02-06T00:00:00+09:00",
        "endsAt": "2027-02-07T00:00:00+09:00",
    }
    assert seller.post(f"{mine}/availability", json=body).status_code == 404


@pytest.mark.parametrize(
    "wrong",
    [
        ROOM,  # 미용실에 객실
        CUT | {"capacity": 2},
        CUT | {"weightPricing": None},  # 가격이 없다
        CUT | {"unknown": 1},
        CUT | {"extraOptions": [{
            "name": "없는 견종", "amountType": "fixed", "amount": 1000,
            "applyMode": "auto", "autoRule": "breed", "breedCodes": ["dragon"],
        }]},
    ],
)  # fmt: skip
def test_wrong_services_are_rejected(seller, wrong):
    url = f"{URL}/{create(seller)['placeId']}"
    assert seller.post(f"{url}/services", json=wrong).status_code == 422
    assert seller.get(url).json()["services"] == []


def day(**values):
    return {"weekday": 1, "open": "10:00", "close": "19:00"} | values


@pytest.mark.parametrize(
    "wrong",
    [
        {"address": "주소만"},
        {"name": None},
        {"categories": []},
        {"categories": ["grooming", "hotel"]},
        {"isDemo": False},
        {"businessHours": {"hours": []}},
        {"businessHours": {"hours": [day(), day()]}},
        {"businessHours": {"hours": [day(close="09:00")]}},
        {"businessHours": {"hours": [day(open="9시")]}},
        {"businessHours": {"hours": [day(breaks=[{"start": "18:30", "end": "19:30"}])]}},
        {"businessHours": {"hours": [day(breaks=[{"start": "10:00", "end": "19:00"}])]}},
        {
            "businessHours": {
                "hours": [
                    day(
                        breaks=[
                            {"start": "14:00", "end": "19:00"},
                            {"start": "10:00", "end": "14:00"},
                        ]
                    )
                ]
            }
        },
    ],
)
def test_wrong_place_values_are_rejected(seller, wrong):
    url = f"{URL}/{create(seller)['placeId']}"
    assert seller.patch(url, json=wrong).status_code == 422


@pytest.mark.parametrize(
    "breaks",
    [
        [{"start": "10:00", "end": "18:59"}],
        [{"start": "10:01", "end": "19:00"}],
        [{"start": "10:00", "end": "12:00"}, {"start": "13:00", "end": "19:00"}],
    ],
)
def test_breaks_may_leave_a_short_opening(seller, breaks):
    url = f"{URL}/{create(seller)['placeId']}"
    body = {"businessHours": {"hours": [day(breaks=breaks)]}}
    assert seller.patch(url, json=body).status_code == 200


@pytest.mark.parametrize(
    ("categories", "is_demo"), [(["hospital"], False), (["hospital"], True), (["grooming"], False)]
)
def test_hospital_and_real_place_are_not_managed_here(seller, db, categories, is_demo):
    mine = db.get(Place, UUID(create(seller)["placeId"]))
    linked = Place(
        store_id=mine.store_id, name="연결된 곳", categories=categories,
        is_active=True, is_demo=is_demo,
    )  # fmt: skip
    db.add(linked)
    db.commit()
    url = f"{URL}/{linked.id}"
    period = {"startsAt": "2027-02-06T00:00:00+09:00", "endsAt": "2027-02-07T00:00:00+09:00"}
    assert [row["placeId"] for row in seller.get(URL).json()] == [str(mine.id)]
    assert seller.get(url).status_code == 404
    assert seller.patch(url, json={"name": "바꾼 이름"}).status_code == 404
    assert seller.post(f"{url}/unpublish").status_code == 404
    assert seller.post(f"{url}/availability", json=period).status_code == 404
    db.refresh(linked)
    assert (linked.name, linked.is_active) == ("연결된 곳", True)
    closed = select(ServiceAvailability).where(ServiceAvailability.place_id == linked.id)
    assert db.scalar(closed) is None


def test_linked_hospital_does_not_block_a_new_salon(seller, db):
    place = db.get(Place, UUID(create(seller, "hotel")["placeId"]))
    place.categories, place.is_demo = ["hospital"], False
    db.commit()
    body = {"name": "새 미용실", "categories": ["grooming"]}
    assert seller.post(URL, json=body).status_code == 201


def test_category_in_use_cannot_be_removed(seller):
    url = open_salon(seller)
    assert seller.patch(url, json={"categories": ["hotel"]}).status_code == 422
    assert seller.get(url).json()["categories"] == ["grooming"]


def test_demo_places_pass_the_publish_check(db):
    seed_places(db)
    for place in db.query(Place).filter(Place.is_demo, Place.store_id.is_(None)):
        services = db.query(PlaceService).filter_by(place_id=place.id).all()
        assert find_missing(place, services) == []
        PlaceUpdate.model_validate({"businessHours": place.business_hours})
