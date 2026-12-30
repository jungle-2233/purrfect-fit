from contextlib import nullcontext
from datetime import date
from uuid import uuid4

import pytest
from pydantic_ai.messages import BinaryContent, ModelResponse, ToolCallPart
from pydantic_ai.models.function import FunctionModel

from app.auth.schemas import AuthUserResponse
from app.core.ai import AiCallError
from app.places import price_photo, seller_router
from app.places.models import Place
from app.places.price_photo import ReadPrices, to_draft
from app.places.seller_schemas import ServiceInput
from app.seller.models import SellerStore
from app.users.models import User

TODAY = date(2026, 12, 30)
BREEDS = {"비숑": "bichon", "푸들": "poodle"}
JPG = {"file": ("price.jpg", b"\xff\xd8\xff", "image/jpeg")}


def band(label=None, start=None, end=None, price=45000, minutes=None, text="45,000"):
    limits = {"label": label, "min_kg": start, "max_kg": end}
    return limits | {"price_text": text, "price": price, "minutes": minutes}


def menu(*bands, name="전체 미용", kind="grooming", breeds=None):
    bands = list(bands or [band()])
    return {"service_type": kind, "name": name, "breed_group": breeds, "bands": bands}


def extra(**values):
    base = {
        "name": "추가금", "service_type": "grooming", "applies_to": [], "amount_type": "fixed",
        "amount": 10000, "is_per_night": False, "minutes": None, "when": "guardian",
        "breeds": [], "starts_on": None, "ends_on": None,
    }  # fmt: skip
    return base | values


def answer(services=(), extras=(), notes=(), legible=True):
    return {"is_legible": legible, "services": services, "extras": extras, "notes": notes}


def draft(*services, extras=(), notes=(), categories=("grooming",), today=TODAY):
    read = ReadPrices.model_validate(
        answer(services or [menu()], extras, notes)
    )
    return to_draft(read, categories, BREEDS, today)


def test_bands_are_joined_and_can_be_saved_once_filled():
    result = draft(
        menu(
            band("10kg 이상", start=10, price=80000, minutes=150),
            band("~5kg", end=5, minutes=90),
            band("5.1~10kg", start=5.1, end=10, price=60000, minutes=120),
        ),
        extras=[extra(name="가위컷", minutes=30)],
    )
    service = result.services[0]
    limits = [(row.over_kg, row.max_kg, row.price) for row in service.weight_pricing]
    assert limits == [(None, 5, 45000), (5, 10, 60000), (10, None, 80000)]
    assert result.notes == []
    body = service.model_dump(mode="json", by_alias=True)
    for row in body["weightPricing"]:
        del row["label"]
    ServiceInput.model_validate(body)


def test_unread_cells_stay_empty_instead_of_guessed():
    result = draft(menu(band(price=None, text="문의")))
    service = result.services[0]
    assert "'문의'" in result.notes[0]
    assert (service.price, service.duration_minutes, service.weight_pricing) == (None, None, None)


@pytest.mark.parametrize(
    ("bands", "note"),
    [
        ([band("~5kg", end=5), band("10~15kg", start=10, end=15)], "5kg와 10kg 사이"),
        ([band("5kg 미만", end=5)], "딱 5kg인"),
        ([band("~5kg", end=5), band("5kg까지", end=5)], "두 번"),
        ([band(text="4.5~")], "45,000원으로"),
        ([band("소형견"), band("중형견")], "'중형견'이 몇 kg"),
    ],
)
def test_doubtful_bands_are_reported(bands, note):
    assert note in " ".join(draft(menu(*bands)).notes)


def test_size_names_keep_their_order_and_label():
    rows = draft(menu(band("소형견"), band("중형견"), band("대형견"))).services[0].weight_pricing
    assert [row.label for row in rows] == ["소형견", "중형견", "대형견"]


def test_service_outside_the_store_is_left_out():
    result = draft(menu(), menu(name="디럭스룸", kind="hotel"))
    assert [service.name for service in result.services] == ["전체 미용"]
    assert "디럭스룸" in result.notes[0]


def test_extra_goes_to_named_menus_or_all_of_its_type():
    result = draft(
        menu(), menu(name="목욕"),
        extras=[extra(name="가위컷", applies_to=["전체 미용"]), extra(name="엉킴"),
                extra(name="스파", applies_to=["없는 메뉴"])],
    )  # fmt: skip
    names = [[option.name for option in service.extra_options] for service in result.services]
    assert names == [["가위컷", "엉킴"], ["엉킴"]]
    assert "스파" in result.notes[0]


def test_breed_groups_become_separate_menus_with_shared_extras():
    result = draft(
        menu(breeds="푸들·비숑"), menu(breeds="말티즈"), menu(name="목욕"),
        extras=[extra(applies_to=["전체 미용"])],
    )  # fmt: skip
    names = [(service.name, len(service.extra_options)) for service in result.services]
    assert names == [("전체 미용 (푸들·비숑)", 1), ("전체 미용 (말티즈)", 1), ("목욕", 0)]
    assert len([note for note in result.notes if "다른 견종도" in note]) == 1


def test_extra_rules_follow_the_saving_rules():
    result = draft(extras=[
        extra(when="breed", breeds=["비숑", "도베르만"]),
        extra(name="도베르만", when="breed", breeds=["도베르만"]),
        extra(when="guardian", amount_type="hourly"),
        extra(when="double_coat", is_per_night=True),
    ])  # fmt: skip
    rows = result.services[0].extra_options
    assert [(row.apply_mode, row.auto_rule, row.breed_codes) for row in rows] == [
        ("auto", "breed", ["bichon"]), ("onsite", None, []),
        ("onsite", None, []), ("auto", "double_coat", []),
    ]  # fmt: skip
    assert not rows[3].is_per_night
    assert "도베르만" in result.notes[0]


@pytest.mark.parametrize(
    ("start", "end", "today", "period"),
    [
        ("07-20", "08-20", TODAY, (date(2027, 7, 20), date(2027, 8, 20))),
        ("07-20", "08-20", date(2027, 8, 20), (date(2027, 7, 20), date(2027, 8, 20))),
        ("12-20", "01-05", TODAY, (date(2026, 12, 20), date(2027, 1, 5))),
        ("02-20", "02-30", TODAY, (None, None)),
        (None, None, TODAY, (None, None)),
    ],
)
def test_period_without_a_year_is_the_next_one(start, end, today, period):
    result = draft(
        menu(kind="hotel"),
        extras=[extra(service_type="hotel", when="date_range", starts_on=start, ends_on=end)],
        categories=["hotel"], today=today,
    )  # fmt: skip
    row = result.services[0].extra_options[0]
    assert (row.starts_on, row.ends_on) == period
    assert len(result.notes) == 1


@pytest.fixture
def ai(monkeypatch):
    """정해 둔 답을 돌려주는 가짜 AI. 받은 메시지를 남긴다."""
    answers, seen = [], []

    def reply(messages, info):
        seen.append(messages)
        return ModelResponse([ToolCallPart(info.output_tools[0].name, answers.pop(0))])

    monkeypatch.setattr(price_photo, "resolve_photo_model", lambda: (FunctionModel(reply), "fake"))
    return answers, seen


@pytest.fixture
def shop(client, db, monkeypatch):
    """로그인한 사장님의 미용실. 라우터가 직접 여는 DB 연결을 테스트 것으로 바꾼다."""
    owner, other = (User(email=f"{uuid4()}@example.com", display_name="사장님") for _ in range(2))
    db.add_all([owner, other])
    db.flush()
    places = []
    for user in (owner, other):
        store = SellerStore(user_id=user.id, store_name="살롱")
        db.add(store)
        db.flush()
        place = Place(store_id=store.id, name="살롱", categories=["grooming"], is_demo=True)
        db.add(place)
        places.append(place)
    db.commit()
    me = AuthUserResponse(
        user_id=owner.id, email=owner.email, display_name="사장님", marketing_opt_in=False
    )
    monkeypatch.setattr(seller_router, "Session", lambda _: nullcontext(db))
    monkeypatch.setattr(seller_router, "get_current_user_strict", lambda *_: me)
    return [f"/api/seller/places/{place.id}/price-photo" for place in places]


def test_photo_becomes_a_draft_without_saving(client, ai, shop):
    answers, seen = ai
    answers.append(answer([menu(band(minutes=60))], notes=["상담 필요"]))
    response = client.post(shop[0], files=JPG)
    assert response.status_code == 200, response.text
    body = response.json()
    assert body["services"][0]["durationMinutes"] == 60
    assert body["notes"] == ["상담 필요"]
    names, photo = seen[0][0].parts[0].content
    assert "비숑" in names and "믹스" not in names
    assert isinstance(photo, BinaryContent)


@pytest.mark.parametrize(
    ("reply", "message"),
    [(answer(), "찾지 못했습니다"), (answer([menu()], legible=False), "흐려")],
)
def test_nothing_is_returned_without_a_readable_price_list(client, ai, shop, reply, message):
    ai[0].append(reply)
    response = client.post(shop[0], files=JPG)
    assert response.status_code == 422
    assert message in response.json()["detail"]


def test_ai_failure_tells_to_type_it(client, ai, shop, monkeypatch):
    calls = []

    async def fail(*_, timeout_seconds, **__):
        calls.append(timeout_seconds)
        raise AiCallError("provider_error", "HTTP 503")

    monkeypatch.setattr(price_photo, "run_agent_guarded", fail)
    monkeypatch.setattr(price_photo, "RETRY_SECONDS", 0)
    response = client.post(shop[0], files=JPG)
    first, second = calls
    assert second <= first <= price_photo.TIMEOUT_SECONDS
    assert response.status_code == 503
    assert "직접 입력" in response.json()["detail"]


def test_other_store_and_wrong_file_never_reach_the_ai(client, ai, shop):
    assert client.post(shop[1], files=JPG).status_code == 404
    assert client.post(shop[0], files={"file": ("a.jpg", b"text")}).status_code == 415
    client.headers.pop("Authorization")
    assert client.post(shop[0], files=JPG).status_code == 401
    assert ai[1] == []
