from contextlib import nullcontext
from datetime import date
from uuid import uuid4

import pytest
from pydantic_ai.messages import ModelResponse, ToolCallPart
from pydantic_ai.models.function import FunctionModel

from app.auth.schemas import AuthUserResponse
from app.core.ai import AiCallError
from app.places import review, seller_router
from app.places.models import Place, PlaceService
from app.places.review import _is_quoted, check_values
from app.places.schemas import ExtraOption, WeightBand
from app.places.seller_schemas import PlaceRead, ServiceRead
from app.seller.models import SellerStore
from app.users.models import User


@pytest.fixture
def places(client, db, monkeypatch):
    """내 가게와 남의 가게의 점검 주소. 라우터가 직접 여는 DB 연결을 테스트 것으로 바꾼다."""
    owner, other = (User(email=f"{uuid4()}@example.com", display_name="사장님") for _ in range(2))
    db.add_all([owner, other])
    db.flush()
    rows = []
    for user in (owner, other):
        store = SellerStore(user_id=user.id, store_name="살롱")
        db.add(store)
        db.flush()
        place = Place(
            store_id=store.id, name="포근살롱", categories=["grooming"], is_demo=True,
            phone="02-000-0000", address="서울 마포구 비밀로 1",
        )  # fmt: skip
        db.add(place)
        db.flush()
        db.add(
            PlaceService(
                place_id=place.id, service_type="grooming", name="목욕",
                price=30000, duration_minutes=60,
            )
        )  # fmt: skip
        rows.append(place)
    db.commit()
    me = AuthUserResponse(
        user_id=owner.id, email=owner.email, display_name="사장님", marketing_opt_in=False
    )
    monkeypatch.setattr(seller_router, "Session", lambda _: nullcontext(db))
    monkeypatch.setattr(seller_router, "get_current_user_strict", lambda *_: me)
    return [f"/api/seller/places/{place.id}/review" for place in rows]


@pytest.fixture
def seen(monkeypatch):
    prompts = []

    def reply(messages, info):
        prompts.append(str(messages[0].parts[-1].content))
        findings = [
            {"quote": "30,000", "message": "목욕 요금을 확인해 주세요."},
            {"quote": "없는 글", "message": "지어낸 제안"},
            {"quote": "", "message": "문제가 없어요."},
        ]
        answer = {"findings": findings}
        return ModelResponse([ToolCallPart(info.output_tools[0].name, answer)])

    monkeypatch.setattr(review, "resolve_model", lambda: (FunctionModel(reply), "fake"))
    return prompts


def test_suggests_without_sending_contacts(client, places, seen):
    response = client.post(places[0])
    assert response.status_code == 200, response.text
    first, second = response.json()["suggestions"]
    assert "취소 규정" in first and second == "목욕 요금을 확인해 주세요."
    assert "목욕" in seen[0] and "30000" in seen[0]
    assert "02-000" not in seen[0] and "비밀로" not in seen[0]
    assert places[0].split("/")[-2] not in seen[0]


def test_other_store_and_no_login_never_reach_the_ai(client, places, seen):
    assert client.post(places[1]).status_code == 404
    client.headers.pop("Authorization")
    assert client.post(places[0]).status_code == 401
    assert seen == []


def test_ai_failure_still_returns_what_code_found(client, places, monkeypatch):
    def fail():
        raise AiCallError("unconfigured", "없음")

    monkeypatch.setattr(review, "resolve_model", fail)
    response = client.post(places[0])
    assert response.status_code == 200
    assert len(response.json()["suggestions"]) == 1


def make(prices, periods=(), cancel="전날까지 무료", active=True):
    limits = [None, 5, 10, None]
    service = ServiceRead(
        service_id=uuid4(), service_type="hotel", name="스탠다드", description=None,
        price=min(prices), duration_minutes=None, capacity=1, is_active=active,
        image_url=None, weight_pricing=[
            WeightBand(over_kg=limits[i], max_kg=limits[i + 1], price=price)
            for i, price in enumerate(prices)
        ],
        extra_options=[
            ExtraOption(
                id=uuid4(), name=name, amount_type="fixed", amount=10000, apply_mode="auto",
                auto_rule="date_range", starts_on=date(2027, 8, start), ends_on=date(2027, 8, end),
            )
            for name, start, end in periods
        ],
    )  # fmt: skip
    empty = dict.fromkeys(PlaceRead.model_fields)
    return PlaceRead(**empty | {
        "place_id": uuid4(), "name": "호텔", "categories": ["hotel"], "requirements": [],
        "cancel_policy": cancel, "is_active": False, "is_demo": True,
        "photos": [], "services": [service], "missing": [],
    })  # fmt: skip


@pytest.mark.parametrize(
    ("place", "words"),
    [
        (make([30000, 30000, 40000]), []),
        (make([45000, 40000, 80000]), ["5kg이 넘는"]),
        (make([30000], cancel=" "), ["취소 규정"]),
        (make([30000], [("성수기", 1, 20), ("연휴", 20, 22)]), ["기간이 겹쳐요"]),
        (make([30000], [("성수기", 1, 19), ("연휴", 20, 22)]), []),
        (make([45000, 40000], active=False), []),
    ],
)
def test_values_are_compared_by_code(place, words):
    found = check_values(place)
    assert len(found) == len(words)
    assert all(word in text for word, text in zip(words, found, strict=True))


@pytest.mark.parametrize(
    ("quote", "is_quoted"),
    [("30,000", True), ("30분이면 끝나요", True), ("3", False), ("300", False), ("", False)],
)
def test_quote_must_be_a_whole_value(quote, is_quoted):
    assert _is_quoted(quote, '{"소개": "30분이면 끝나요", "원": 30000}') is is_quoted
