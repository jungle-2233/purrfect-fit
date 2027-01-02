from contextlib import nullcontext
from datetime import datetime, time, timedelta
from urllib.parse import parse_qs, urlsplit
from uuid import UUID, uuid4

import pytest
from fastapi import HTTPException
from pydantic_ai import ModelResponse, ToolCallPart
from pydantic_ai.conversation_store import InMemoryConversationStore
from pydantic_ai.models.function import FunctionModel
from sqlalchemy import func, select

from app.notifications.models import Notification
from app.pet_agent.place_search import render_place_results, select_place_results
from app.pet_agent.runtime import conversation
from app.pets.models import Pet
from app.pets.service import KST
from app.place_sync.models import PlaceLicense, PlaceSyncLog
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
    assert reference["recommendationStatus"] == "needs_confirmation"
    assert "실제 요금과 예약 가능 여부는 업체 확인이 필요합니다." in reference["reason"]
    assert "인허가 상태는 확인이 필요합니다." in reference["reason"]
    assert trial["publicDataReference"] is None
    assert trial["quoteLabel"] == "체험용 예약 견적"
    assert trial["quote"]["estimatedPrice"] == 20000


def test_chat_shows_public_rule_reference_price_and_trial_quote(
    client, db, pet, monkeypatch, nearby_reference_places,
):
    _, limited = add_menu(db, "체중 제한 미용실", 37.002, "grooming", 15000)
    limited.weight_pricing = [{"maxKg": 3, "price": 15000, "durationMinutes": 60}]
    db.flush()
    memory = InMemoryConversationStore()
    monkeypatch.setattr(conversation, "_open_store", lambda **_: nullcontext(memory))
    monkeypatch.setattr(agent, "Session", lambda _: nullcontext(db))
    monkeypatch.setattr(place_search_tools, "Session", lambda _: nullcontext(db))
    day = datetime.now(KST).date() + timedelta(days=2)
    schedule = datetime.combine(day, time(14), tzinfo=KST).isoformat()
    actions = iter([
        ToolCallPart("search_nearby_services", {
            "service_type": "grooming",
            "pet_name": pet.name,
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
        "placeSearchLocation": {"latitude": 37, "longitude": 127, "label": "기본 배송지"},
    })
    assert response.status_code == 200, response.text
    answer = response.json()
    reply = answer["reply"]
    assert "검색 기준 · 기본 배송지" in reply
    assert "확인 필요 · 웃개 · 0m" in reply
    assert "확인된 이용 규정 · 사전예약 필수, 당일 예약 불가" in reply
    assert "공공데이터 참고 요금 · 3kg 미만 소형견 가위컷 110000원" in reply
    assert "실제 요금과 예약 가능 여부는 업체 확인이 필요합니다." in reply
    assert "추천 · 가상 미용실" in reply
    assert "불가 · 체중 제한 미용실" in reply
    assert "3.2kg 아이는 이용할 수 없는 서비스예요." in reply
    assert "체험용 예약 견적 · 20,000원" in reply
    links = [
        urlsplit(line.removeprefix("[견적 확인](").removesuffix(")"))
        for line in reply.splitlines() if line.startswith("[견적 확인](")
    ]
    for place in nearby_reference_places:
        link = next(link for link in links if link.path == f"/nearby/{place.id}/quote")
        params = parse_qs(link.query)
        assert params["petId"] == [str(pet.id)]
        assert params["startAt"] == [schedule]
    assert any("serviceId" in parse_qs(link.query) for link in links)
    restored = client.get(
        f"/api/pet-agent/sessions/{answer['sessionId']}", params={"petId": str(pet.id)},
    )
    assert restored.status_code == 200, restored.text
    assert restored.json()["messages"][-1]["text"] == reply


def test_chat_asks_to_confirm_other_pet_before_searching(client, db, pet, monkeypatch):
    pet.name = "콩이"
    db.flush()
    monkeypatch.setattr(agent, "Session", lambda _: nullcontext(db))
    monkeypatch.setattr(
        "app.pet_agent.place_search._search",
        lambda *args: pytest.fail("다른 반려견 이름으로 업체를 조회했어요."),
    )
    day = datetime.now(KST).date() + timedelta(days=2)
    arguments = {"service_type": "hotel", "check_in_date": day.isoformat(),
                 "check_out_date": (day + timedelta(days=1)).isoformat()}
    actions = iter([
        ToolCallPart("search_nearby_services", {**arguments, "pet_name": "노랑"}),
        ToolCallPart("search_nearby_services", {**arguments, "pet_name": None}),
        ToolCallPart("final_result", {"action": "reply", "headline": "호텔 후보를 찾았어요."}),
    ])
    monkeypatch.setattr(agent, "resolve_model", lambda: (FunctionModel(
        lambda *_: ModelResponse([next(actions)]),
    ), None))
    response = client.post("/api/pet-agent/turns", json={
        "petId": str(pet.id),
        "message": f"강남역 근처 호텔 찾아줘. 노랑이 {day}에 입실할 거야.",
        "placeSearchLocation": {"latitude": 37, "longitude": 127},
    })
    assert response.status_code == 200, response.text
    result = response.json()
    assert result["status"] == "clarification"
    assert result["reply"] == "지금은 콩이 기준으로 보고 있어요. 반려견을 확인해 주세요."
    assert result["petId"] == str(pet.id)


def test_only_quote_eligible_hotel_candidates_get_a_hotel_link():
    place_id = uuid4()
    reference_only_id = uuid4()
    unavailable_id = uuid4()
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
        "recommendationStatus": "needs_confirmation",
    }
    reference_only = {**hotel, "placeId": str(reference_only_id), "trialAvailable": False}
    unavailable = {
        **hotel, "placeId": str(unavailable_id), "recommendationStatus": "unavailable",
    }

    reply = render_place_results({"hotel": [hotel, reference_only, unavailable]})

    assert f"[견적 확인](/nearby/{place_id}/quote?service=hotel)" in reply
    assert str(reference_only_id) not in reply
    assert str(unavailable_id) not in reply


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


def search_reply(db, pet, monkeypatch, kind, *, budget=None):
    monkeypatch.setattr(place_search_tools, "Session", lambda _: nullcontext(db))
    day = datetime.now(KST).date() + timedelta(days=2)
    start = datetime.combine(day, time(14), tzinfo=KST) if kind == "grooming" else None
    check_in = day if kind == "hotel" else None
    check_out = day + timedelta(days=2) if kind == "hotel" else None
    rows = place_search_tools._search(
        place_search_tools.PlaceSearchContext(pet.user_id, pet.id, 37, 127),
        kind, start, check_in, check_out, budget,
    )
    return render_place_results({kind: select_place_results(rows)})


def test_peak_fee_is_included_in_candidate_budget(db, pet, monkeypatch):
    place, room = add_menu(db, "성수기 호텔", 37, "hotel", 40000)
    peak_day = datetime.now(KST).date() + timedelta(days=3)
    room.extra_options = [
        {
            "id": str(uuid4()),
            "name": "성수기",
            "applyMode": "auto",
            "amountType": "percent",
            "amount": 20,
            "autoRule": "date_range",
            "startsOn": peak_day.isoformat(),
            "endsOn": peak_day.isoformat(),
        }
    ]
    db.flush()

    eligible = search_reply(db, pet, monkeypatch, "hotel", budget=88000)
    assert "추천 · 성수기 호텔" in eligible
    assert (
        f"[견적 확인](/nearby/{place.id}/quote?service=hotel&petId={pet.id}&serviceId={room.id}"
        f"&checkInDate={peak_day - timedelta(days=1)}&checkOutDate={peak_day + timedelta(days=1)})"
    ) in eligible
    reply = search_reply(db, pet, monkeypatch, "hotel", budget=87999)
    assert "요청 조건을 충족한 업체를 확인하지 못했어요." in reply
    assert "불가 · 성수기 호텔" in reply
    assert "견적 88,000원이 예산 87,999원을 초과해요." in reply


@pytest.mark.parametrize("kind", ["grooming", "hotel"])
def test_existing_reservation_blocks_only_full_candidate(db, pet, monkeypatch, kind):
    full, service = add_menu(db, "만석 업체", 37, kind, 20000)
    add_menu(db, "빈자리 업체", 37.002, kind, 20000)
    other_pet = Pet(user_id=pet.user_id, name="두부", weight_kg=4)
    db.add(other_pet)
    db.flush()
    day = datetime.now(KST).date() + timedelta(days=2)
    if kind == "hotel":
        # 조회의 두 번째 숙박일만 채운다.
        start = datetime.combine(day + timedelta(days=1), full.check_in_time, tzinfo=KST)
        end = datetime.combine(day + timedelta(days=2), full.check_out_time, tzinfo=KST)
    else:
        start = datetime.combine(day, time(14), tzinfo=KST)
        end = start + timedelta(hours=1)
    db.add(
        Reservation(
            user_id=pet.user_id,
            pet_id=other_pet.id,
            service_id=service.id,
            start_at=start,
            end_at=end,
            total_price=20000,
            status="confirmed",
            booking_mode="auto",
            quote_snapshot={},
            selected_options=[],
        )
    )
    db.flush()

    reply = search_reply(db, pet, monkeypatch, kind)
    assert "추천 · 빈자리 업체" in reply
    assert "불가 · 만석 업체" in reply
    assert "선택한 일정에 남은 자리가 없어요." in reply


def test_candidate_distinguishes_unverified_vaccination_from_neuter_requirement(
    db,
    pet,
    monkeypatch,
):
    vaccinated, _ = add_menu(db, "접종 확인 호텔", 37, "hotel", 20000)
    neutered, _ = add_menu(db, "중성화 조건 호텔", 37.001, "hotel", 20000)
    ambiguous, _ = add_menu(db, "문의 필요 호텔", 37.002, "hotel", 20000)
    vaccinated.requirements = ["종합백신을 맞은 아이만 이용할 수 있어요"]
    neutered.requirements = ["중성화한 아이만 숙박할 수 있어요"]
    ambiguous.requirements = ["중성화하지 않았어도 숙박할 수 있어요"]
    pet.neuter_status = "intact"
    db.flush()

    reply = search_reply(db, pet, monkeypatch, "hotel")
    assert "확인 필요 · 접종 확인 호텔" in reply
    assert "예방접종 조건을 충족하는지 확인해 주세요." in reply
    assert "불가 · 중성화 조건 호텔" in reply
    assert "중성화한 반려견만 이용할 수 있어요." in reply
    assert "확인 필요 · 문의 필요 호텔" in reply

    pet.neuter_status = "neutered"
    db.flush()
    assert "추천 · 중성화 조건 호텔" in search_reply(db, pet, monkeypatch, "hotel")


def test_public_candidate_uses_license_for_requested_service(
    db,
    pet,
    monkeypatch,
    nearby_reference_places,
):
    place = db.scalar(select(Place).where(Place.name == "웃개"))
    place.categories = ["grooming", "hotel"]
    now = datetime.now(KST)
    snapshot = PlaceSyncLog(mode="apply", status="success", started_at=now)
    db.add(snapshot)
    db.flush()
    for license_type, status, match in [
        ("grooming", "suspended", "matched"),
        ("boarding", "closed", "pending"),
    ]:
        db.add(
            PlaceLicense(
                place_id=place.id,
                source="mois",
                license_type=license_type,
                management_no=license_type,
                status=status,
                match_status=match,
                last_seen_at=now,
                last_seen_run_id=snapshot.id,
                payload_hash="test",
            )
        )
    db.flush()

    assert "웃개" not in search_reply(db, pet, monkeypatch, "grooming")
    reply = search_reply(db, pet, monkeypatch, "hotel")
    assert "확인 필요 · 웃개" in reply
    assert "이 업종의 인허가 상태는 확인이 필요합니다." in reply

    boarding = db.scalar(select(PlaceLicense).where(PlaceLicense.license_type == "boarding"))
    boarding.status = "active"
    boarding.match_status = "matched"
    db.flush()
    reply = search_reply(db, pet, monkeypatch, "hotel")
    assert "확인 필요 · 웃개" in reply  # 실제 요금과 빈자리 확인은 별도로 필요하다.
    assert "이 업종의 인허가 상태는 확인이 필요합니다." not in reply
