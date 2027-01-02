from contextlib import nullcontext
from datetime import datetime, time, timedelta
from uuid import UUID, uuid4

import pytest
from fastapi import HTTPException
from pydantic_ai import ModelResponse, ToolCallPart
from pydantic_ai.conversation_store import InMemoryConversationStore
from pydantic_ai.models.function import FunctionModel
from sqlalchemy import func, select

from app.notifications.models import Notification
from app.pet_agent.place_search import render_place_results
from app.pet_agent.runtime import conversation
from app.pets.models import Pet
from app.pets.service import KST
from app.places.models import Place, PlaceService, ServiceAvailability
from app.places.public_reference import END, START
from app.recommendations import agent
from app.reservations import service as reservation_service
from app.reservations.agent import tools as place_search_tools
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


@pytest.fixture
def nearby_reference_places(db):
    public = Place(
        name="웃개",
        categories=["grooming"],
        address="경기도 안산시 상록구 본삼로 21",
        latitude=37,
        longitude=127,
        is_active=True,
        source_key="data-go-kr:15111389:20250324:44110",
        requirements=["사전예약 필수, 당일 예약 불가"],
        description=(
            f"{START}\n공공데이터 참고 · 자료 작성일 2022-11-30\n"
            f"요금 참고 · 3kg 미만 소형견 가위컷 110000원\n{END}"
        ),
    )
    db.add(public)
    sample, _ = add_menu(db, "가상 미용실", 37.001, "grooming", 20000)
    db.flush()
    return public, sample


def test_public_reference_and_trial_quote_are_separate_in_search_tool(
    db, pet, monkeypatch, nearby_reference_places,
):
    monkeypatch.setattr(place_search_tools, "Session", lambda _: nullcontext(db))
    day = datetime.now(KST).date() + timedelta(days=2)
    results = place_search_tools._search(
        place_search_tools.PlaceSearchContext(pet.user_id, pet.id, 37, 127),
        "grooming",
        datetime.combine(day, time(14), tzinfo=KST),
        None,
        None,
        40000,
    )
    reference, trial = results
    assert reference["placeName"] == "웃개"
    assert reference["confirmedRequirements"] == ["사전예약 필수, 당일 예약 불가"]
    assert reference["publicDataReference"]["priceText"] == "3kg 미만 소형견 가위컷 110000원"
    assert reference["quote"] is None and reference["serviceId"] is None
    assert reference["reason"] == "실제 요금과 예약 가능 여부는 업체 확인이 필요합니다."
    assert trial["publicDataReference"] is None
    assert trial["quoteLabel"] == "체험용 예약 견적"
    assert trial["quote"]["estimatedPrice"] == 20000


def test_chat_shows_public_rule_reference_price_and_trial_quote(
    client, db, pet, monkeypatch, nearby_reference_places,
):
    memory = InMemoryConversationStore()
    monkeypatch.setattr(conversation, "_open_store", lambda **_: nullcontext(memory))
    monkeypatch.setattr(agent, "Session", lambda _: nullcontext(db))
    monkeypatch.setattr(place_search_tools, "Session", lambda _: nullcontext(db))
    day = datetime.now(KST).date() + timedelta(days=2)
    schedule = datetime.combine(day, time(14), tzinfo=KST).isoformat()
    actions = iter([
        ToolCallPart("search_nearby_services", {
            "service_type": "grooming",
            "start_at": schedule,
        }),
        ToolCallPart("final_result", {
            "action": "reply", "headline": "주변 미용 업체를 확인했어요.",
        }),
    ])

    def respond(_, info):
        assert any(tool.name == "search_nearby_services" for tool in info.function_tools)
        return ModelResponse([next(actions)])

    monkeypatch.setattr(agent, "resolve_model", lambda: (FunctionModel(respond), None))
    response = client.post("/api/pet-agent/turns", json={
        "petId": str(pet.id),
        "message": "이 위치에서 모레 오후 2시에 갈 미용실을 추천해줘.",
        "placeSearchLocation": {"latitude": 37, "longitude": 127},
    })
    assert response.status_code == 200, response.text
    answer = response.json()
    reply = answer["reply"]
    assert "웃개 · 0m" in reply
    assert "확인된 이용 규정 · 사전예약 필수, 당일 예약 불가" in reply
    assert "공공데이터 참고 요금 · 3kg 미만 소형견 가위컷 110000원" in reply
    assert "실제 요금과 예약 가능 여부는 업체 확인이 필요합니다." in reply
    assert "체험용 예약 견적 · 20,000원" in reply
    for place in nearby_reference_places:
        assert f"[견적 확인](/nearby/{place.id}/quote)" in reply
    restored = client.get(
        f"/api/pet-agent/sessions/{answer['sessionId']}", params={"petId": str(pet.id)},
    )
    assert restored.status_code == 200, restored.text
    assert restored.json()["messages"][-1]["text"] == reply


def test_only_quote_eligible_hotel_candidates_get_a_hotel_link():
    place_id = uuid4()
    reference_only_id = uuid4()
    hotel = {
        "placeId": str(place_id),
        "placeName": "호텔",
        "distanceMeters": 200,
        "serviceId": None,
        "serviceName": None,
        "trialAvailable": True,
        "confirmedRequirements": [],
        "publicDataReference": None,
        "quote": None,
        "reason": "실제 요금과 예약 가능 여부는 업체 확인이 필요합니다.",
    }
    reference_only = {**hotel, "placeId": str(reference_only_id), "trialAvailable": False}

    reply = render_place_results({"hotel": [hotel, reference_only]})

    assert f"[견적 확인](/nearby/{place_id}/quote?service=hotel)" in reply
    assert str(reference_only_id) not in reply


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
