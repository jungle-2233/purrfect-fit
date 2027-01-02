import asyncio
import json
from contextlib import nullcontext
from dataclasses import replace
from datetime import date
from uuid import uuid4

import pytest
from pydantic_ai.messages import ModelResponse, StatePart, ToolCallPart, ToolReturnPart
from pydantic_ai.models.function import FunctionModel
from sqlalchemy import update

from app.pet_agent.registry import shopping_change_tools
from app.pet_agent.runtime import execution
from app.pet_changes.agent.reported import ReportedChange
from app.pets.models import Pet
from app.products.models import (
    IngredientAlias,
    Product,
    ProductIngredient,
    ProductOption,
    ProductSize,
)
from app.recommendations.io.product_evidence import _product_facts
from app.recommendations.policies.recommendation_selection.checks import (
    _item_candidates,
    _visible_candidates,
)
from app.recommendations.policies.recommendation_selection.selection import (
    _finish_items,
    _finish_turn,
)
from app.recommendations.policies.search_conditions.items import validate_search_args
from app.recommendations.policies.stock_replacement.approval import _propose_replacement
from app.recommendations.turn_state import _CHEST_QUESTION, _INITIAL_CHEST_QUESTION
from app.users.models import User


def last_tool_result_or_prompt(messages):
    # 모델 요청에서는 최신 상태 안내가 도구 결과 뒤에 붙을 수 있다.
    parts = messages[-1].parts
    return next((p for p in reversed(parts)
                 if isinstance(p, ToolReturnPart) and p.tool_name != "final_result"), parts[-1])


@pytest.fixture
def dog(db):
    db.execute(update(Product).values(is_active=False))
    db.merge(IngredientAlias(alias="연어", ingredient_code="salmon"))
    owner = User(email=f"{uuid4()}@example.com", display_name="보호자")
    db.add(owner)
    db.flush()
    pet = Pet(user_id=owner.id, name="콩이", neck_cm=25, chest_cm=40, back_cm=27,
              allergy_status="none")
    db.add(pet)
    db.flush()
    return pet


def product_option(db, name, *, stock=3, price=28000, extra=0, category="food",
                   ingredient="salmon", chest=None, tags=None):
    product = Product(name=name, category=category, price=price, brand="예시",
                      s3_key="sample", tags=tags or [],
                      size_measure_type="garment" if chest else None)
    db.add(product)
    db.flush()
    size = None
    if chest:
        size = ProductSize(product_id=product.id, size_label="M", neck_cm=28,
                           chest_cm=chest, back_cm=29, sort_order=0)
        db.add(size)
        db.flush()
    if category == "food":
        raw = {"chicken": "닭고기", "salmon": "연어", None: "동물성 단백질"}[ingredient]
        db.add(ProductIngredient(product_id=product.id, raw_name=raw, ingredient_code=ingredient))
    option = ProductOption(product_id=product.id, name="기본", stock=stock, extra_price=extra,
                           sort_order=0, size_id=size.id if size else None)
    db.add(option)
    db.flush()
    return option


def search(db, dog, original, **kwargs):
    from app.recommendations.policies.stock_replacement import candidates as stock_alternatives

    return stock_alternatives.find_stock_alternatives(
        db, dog.user_id, dog.id, original.product_id, original.id, **kwargs,
    )


def test_stock_entry_requires_positive_quantity_and_returns_session(client, db, dog, monkeypatch):
    from app.auth.security import create_access_token
    from app.recommendations import agent
    from app.recommendations.io import chat_store

    original = product_option(db, "전연령 원본 1kg", stock=0)
    product_option(db, "전연령 연어 1kg")
    monkeypatch.setattr(agent, "Session", lambda _: nullcontext(db))
    token = create_access_token(user_id=dog.user_id, family_id=uuid4(), token_version=0)
    client.headers["Authorization"] = f"Bearer {token}"
    body = {"petId": str(dog.id), "productId": str(original.product_id),
            "optionId": str(original.id), "quantity": 0}
    url = "/api/pet-agent/stock"
    assert client.post(url, json=body).status_code == 422
    response = client.post(url, json={**body, "quantity": 1})
    assert response.is_success, response.text
    session = response.json()["sessionId"]

    async def verify():
        async with chat_store._open_store(write=True) as store:
            record = await store.read_record(session)
            assert record.metadata["stock"]["pending"] == "view"
            await store.delete(session, scope=f"{dog.user_id}:{dog.id}")

    asyncio.run(verify())


def test_rechecks_same_cards_then_adds_only_new_recommendations(db, dog):
    original = product_option(db, "전연령 사료 1.3kg", stock=0)
    chicken = product_option(db, "전연령 닭 1300g", ingredient="chicken")
    salmon = product_option(db, "전연령 연어 1.2kg")
    unclear = product_option(db, "전연령 혼합 1.1kg", ingredient=None)
    first = search(db, dog, original)
    assert [c.option.option_id for c in first] == [chicken.id, salmon.id, unclear.id]
    assert first[2].product.bucket == "needs_check"

    other = product_option(db, "전연령 다른 연어 1.3kg")
    product_option(db, "전연령 닭 1.4kg", ingredient="chicken")
    result = search(db, dog, original, shown=first, excluded_ingredients=["닭"])
    assert [c.option.option_id for c in result] == [chicken.id, salmon.id, unclear.id, other.id]
    assert [c.product.bucket for c in result] == [
        "excluded", "recommended", "needs_check", "recommended",
    ]
    assert result[0].product.conflict_reasons
    assert dog.allergy_status == "none"


def test_balances_relative_pack_and_option_price_and_requires_enough_stock(db, dog):
    original = product_option(db, "성견용 사료 1.3kg", stock=0, extra=2000)
    product_option(db, "전연령 부족 1.3kg", stock=1)
    product_option(db, "퍼피용 사료 1.3kg")
    product_option(db, "다른 분류", category="living")
    small = product_option(db, "전연령 1.2kg", price=30000)
    close = product_option(db, "전연령 1300g", extra=2000)
    costly = product_option(db, "전연령 1.3kg", extra=8000)
    product_option(db, "전연령 500g")
    rows = search(db, dog, original, quantity=2)
    assert [c.option.option_id for c in rows] == [close.id, small.id, costly.id]
    assert rows[0].unit_price == 30000


def test_only_sold_out_option_triggers_search_and_clothing_needs_fit(db, dog):
    def coat(name, chest, stock=3):
        return product_option(db, name, category="clothes", chest=chest,
                              stock=stock, tags=["padded_jacket"])

    original = coat("패딩", 44, stock=1)
    db.add(ProductOption(product_id=original.product_id, size_id=original.size_id,
                         name="다른 색", stock=5, sort_order=1))
    coat("작은 패딩", 35)
    fit = coat("여유 있는 패딩", 44)
    product_option(db, "다른 용도", category="clothes", chest=44, tags=["neck_warmer"])
    assert search(db, dog, original, quantity=2) == []

    original.stock = 0
    db.flush()
    assert [c.option.option_id for c in search(db, dog, original)] == [fit.id]


def test_recheck_does_not_replace_a_removed_option_or_guess_missing_age(db, dog):
    original = product_option(db, "성견용 사료 1kg", stock=0)
    first = product_option(db, "전연령 연어 1kg")
    product_option(db, "연어 1kg")
    cards = search(db, dog, original)
    assert [c.product.bucket for c in cards] == ["recommended", "needs_check"]

    first.is_active = False
    db.add(ProductOption(product_id=first.product_id, name="다른 옵션", stock=4, sort_order=1))
    db.flush()
    checked = search(db, dog, original, shown=cards)
    assert checked[0].option.option_id == first.id
    assert [c.product.bucket for c in checked] == ["excluded", "needs_check"]


def test_food_age_uses_dog_not_sold_out_label(db, dog):
    dog.birth_date = date(2022, 1, 1)
    original = product_option(db, "퍼피용 사료 1kg", stock=0)
    adult = product_option(db, "12개월 이상 연어 1kg")
    product_option(db, "12개월 미만 퍼피용 1kg")
    product_option(db, "성견용 1kg")
    cards = search(db, dog, original)
    assert cards[0].option.option_id == adult.id
    assert [c.product.bucket for c in cards] == ["recommended", "needs_check"]


@pytest.mark.parametrize(
    ("birth_date", "is_estimated"), [(None, False), (date(2022, 1, 1), True)]
)
def test_unknown_or_estimated_age_needs_check(db, dog, birth_date, is_estimated):
    dog.birth_date, dog.is_birth_date_estimated = birth_date, is_estimated
    original = product_option(db, "성견용 사료 1kg", stock=0)
    product_option(db, "12개월 이상 연어 1kg")
    cards = search(db, dog, original)
    assert [c.product.bucket for c in cards] == ["needs_check"]


def test_same_condition_does_not_refill_again_after_empty_search(db, dog):
    original = product_option(db, "전연령 1kg", stock=0)
    product_option(db, "전연령 닭 1kg", ingredient="chicken")
    first = search(db, dog, original)
    checked = search(db, dog, original, shown=first, excluded_ingredients=["닭"])
    product_option(db, "전연령 연어 1kg")
    again = search(db, dog, original, shown=checked, excluded_ingredients=["닭고기"])
    assert [c.product.bucket for c in again] == ["excluded"]


def test_unknown_ingredient_explains_what_to_check_before_replacement(dog, monkeypatch):
    from app.recommendations import agent

    stock = agent.StockSearch(product_id=uuid4(), option_id=uuid4(), quantity=1)
    context = agent.TurnContext(dog.user_id, dog.id, dog.name, "교체해 줘", set(), {})
    monkeypatch.setattr(agent, "_unknown_ingredients", lambda names: names)

    answer = agent._stock_reply(
        context, stock, agent.ShoppingAnswer(action="reply", stock_action="accept"),
        new_allergies=["미확인 원료"],
    )

    assert "원료명" in answer.reply and "보류" not in answer.reply
    assert stock.approved is None and stock.approval_id is None


def test_no_new_approval_after_change_of_topic_or_decline(db, dog, monkeypatch):
    from app.recommendations import agent

    original = product_option(db, "전연령 1kg", stock=0)
    product_option(db, "전연령 연어 1kg")
    monkeypatch.setattr(agent, "Session", lambda _: nullcontext(db))
    stock = agent.StockSearch(product_id=original.product_id, option_id=original.id, quantity=1)

    def respond(message, action):
        context = agent.TurnContext(dog.user_id, dog.id, dog.name, message, set(), {})
        output = agent.ShoppingAnswer(action="reply", stock_action=action)
        return agent._stock_reply(context, stock, output)

    assert "바꿀까요" in respond("응", "accept").reply
    assert respond("패딩도 찾아줘", None) is None
    assert stock.pending is None and stock.proposed is None
    assert "바꿀까요" not in respond("응", "accept").reply
    respond("아니", "decline")
    assert "바꿀까요" not in respond("응", "view").reply

    assert "바꿀까요" in respond("교체 조건 다시 보여줘", "reoffer").reply
    assert respond("얼마 더 내야 해?", None) is None
    assert stock.proposed is None and stock.approval_id is None
    assert "바꿀까요" in respond("교체안 다시 보여줘", "reoffer").reply
    assert stock.approval_id is None
    respond("응, 바꿔 줘", "accept")
    assert stock.approval_id is not None


@pytest.mark.parametrize("first", ["weight_loss", "chest_cm"])
@pytest.mark.parametrize("today", [True, False])
def test_turn_remeasurement_matches_reloaded_changes(db, dog, monkeypatch, first, today):
    from types import SimpleNamespace

    from app.recommendations import agent

    monkeypatch.setattr(agent, "Session", lambda _: nullcontext(db))
    pet = agent.get_pet(db, dog.user_id, dog.id)
    context = agent.TurnContext(dog.user_id, dog.id, "콩이", "살 빠졌고 가슴은 34", set(), {},
                                session_pet=pet)
    turn = agent.ShoppingConversation(context, agent.SearchState(), 0, session_id=uuid4())
    changes = [ReportedChange(kind="weight_loss"),
               ReportedChange(kind="chest_cm", value=34, measured_today=today)]
    if first == "chest_cm":
        changes.reverse()

    tools = shopping_change_tools(session_factory=lambda: agent.Session)
    result = asyncio.run(tools.record_pet_changes(SimpleNamespace(deps=turn), changes))
    agent.pet_changes.record_chat_changes(
        db, dog.user_id, dog.id, turn.session_id, turn.change.changes,
    )
    restored = agent.pet_changes.read_changes(db, dog.user_id, dog.id, turn.session_id)

    assert result["remeasure"] == restored.remeasure == ([] if today else ["chest_cm"])
    assert result["chest_cm"] == (34 if today else None)


@pytest.mark.parametrize("action", ["ask", "results"])
def test_valid_chest_rejects_redundant_measurement_request(db, dog, action):
    from types import SimpleNamespace

    from app.recommendations import agent

    pet = agent.get_pet(db, dog.user_id, dog.id)
    context = agent.TurnContext(dog.user_id, dog.id, "콩이", "산책할 옷", set(), {},
                                session_pet=pet)
    turn = agent.ShoppingConversation(context, agent.SearchState(), 0)
    turn.search.answer = agent.TurnDraft("조회 완료")
    output = agent.ShoppingAnswer(action=action, measurement_target="chest_cm")

    with pytest.raises(agent.ModelRetry, match="가슴둘레"):
        agent.validate_product_ids(SimpleNamespace(deps=turn), output)


def test_weight_change_blocks_old_clothing_verdict_even_if_model_skips_question(
    db, dog, monkeypatch,
):
    from app.recommendations import agent

    product_option(db, "패딩", category="clothes", chest=42)
    monkeypatch.setattr(agent, "Session", lambda _: nullcontext(db))
    profile = agent.get_pet(db, dog.user_id, dog.id).model_copy(update={"chest_cm": None})
    context = agent.TurnContext(dog.user_id, dog.id, "콩이", "패딩도 골라줘", set(), {},
                                session_pet=profile)
    context = replace(context, remeasure=("chest_cm",))
    stock = agent.StockSearch(
        product_id=uuid4(), option_id=uuid4(), quantity=1,
    )
    state = agent.SearchState(scope=agent.SearchScope(category_code="clothes", query="패딩"))
    turn = agent.ShoppingTurn(context, state, 0, stock=stock)
    observation = asyncio.run(agent._observe_search(turn, turn.search, state.scope))
    assert observation["missing"] == "chest_cm" and not observation["available_ids"]
    output = agent.ShoppingAnswer(action="results", reply="맞는 패딩이 없어요.")
    answer = _finish_turn(turn, output)
    assert answer.result is None and "가슴둘레" in answer.reply
    assert state.scope.query == "패딩"
    assert answer.asked_measurement == "chest_cm"


def test_progress_counts_only_observed_recommendations_by_item(db, dog, monkeypatch):
    from app.recommendations import agent

    for i in range(3):
        product_option(db, f"겨울 외투 {i}", category="clothes", chest=42, tags=["padded_jacket"])
    product_option(db, "패딩 품절", category="clothes", chest=42, stock=0)
    product_option(db, "연어 한 끼")
    product_option(db, "연어 한 팩")
    product_option(db, "여행 담요", category="living")
    monkeypatch.setattr(agent, "Session", lambda _: nullcontext(db))
    context = agent.TurnContext(dog.user_id, dog.id, dog.name, "여행 준비", set(),
                                agent.catalog_categories(db))
    progress = []
    turn = agent.ShoppingTurn(context, agent.SearchState(), 0, on_progress=progress.append)
    for category, query in [("clothes", "패딩"), ("food", ""), ("living", "담요"), ("toy", "")]:
        scope = agent.SearchScope(category_code=category, query=query)
        asyncio.run(agent._observe_search(turn, turn.search, scope))

    assert progress == [
        {"kind": "catalogChecked", "target": "패딩", "count": 3},
        {"kind": "catalogChecked", "target": "사료", "count": 2},
        {"kind": "catalogChecked", "target": "담요", "count": 1},
    ]


def test_previous_chest_preview_never_authorizes_stock_replacement(db, dog, monkeypatch):
    from app.pet_changes.schemas import ChangeInput
    from app.recommendations import agent

    original = product_option(db, "품절 조끼", category="clothes", chest=44, stock=0)
    vest = product_option(db, "새 조끼", category="clothes", chest=44)
    monkeypatch.setattr(agent, "Session", lambda _: nullcontext(db))
    session_id = uuid4()
    stock = agent.StockSearch(product_id=original.product_id, option_id=original.id, quantity=1)
    cards = agent._read_stock_cards(dog.user_id, dog.id, stock)
    assert cards[0].product.product_id == vest.product_id
    stock.remember_cards(cards)
    _propose_replacement(stock, cards[0], 0)

    agent._record_changes(dog.user_id, dog.id, session_id, [
        ChangeInput(session_id=session_id, kind="weight_loss", quote="살 빠졌어"),
    ])
    pet, categories, _, previous = agent._read_shopping_context(
        dog.user_id, dog.id, session_id,
    )
    assert previous == 40 and pet.chest_cm is None
    context = agent.TurnContext(dog.user_id, dog.id, dog.name, "응", set(), categories,
                                session_pet=pet, previous_chest_cm=previous)
    scope = agent.SearchScope(category_code="clothes", query="조끼")
    preview = agent._read_shopping_result(db, context, scope)
    assert any(card.product_id == vest.product_id for card in preview.needs_check)
    assert not preview.recommended

    agent._stock_reply(context, stock, agent.ShoppingAnswer(action="reply", stock_action="accept"))
    assert not stock.approved and not stock.approval_id and not stock.proposed


def test_no_search_or_detail_round_trip_for_unmeasured_size(monkeypatch):
    from app.recommendations import agent

    context = agent.TurnContext(uuid4(), uuid4(), "콩이", "패딩도 골라줘", set(), {})
    context = replace(context, remeasure=("chest_cm",))
    stock = agent.StockSearch(
        product_id=uuid4(), option_id=uuid4(), quantity=1,
    )
    monkeypatch.setattr(agent, "Session", lambda *_: pytest.fail("기존 치수 조회"))
    scope = agent.SearchScope(category_code="clothes", query="패딩")
    turn = agent.ShoppingTurn(context, agent.SearchState(scope=scope), 0, stock=stock,
                              on_progress=lambda _: pytest.fail("미조회 진행 표시"))
    observed = asyncio.run(agent._observe_search(turn, turn.search, scope))
    assert observed["missing"] == "chest_cm" and turn.state.scope == scope


def test_early_measurement_question_retains_original_request():
    from app.recommendations import agent

    message = "병원 갈 때 입힐 패딩도 골라 줘"
    context = agent.TurnContext(uuid4(), uuid4(), "콩이", message, set(), {})
    context = replace(context, remeasure=("chest_cm",))
    stock = agent.StockSearch(
        product_id=uuid4(), option_id=uuid4(), quantity=1,
    )
    turn = agent.ShoppingTurn(context, agent.SearchState(), 0, stock=stock)
    answer = _finish_turn(turn, agent.ShoppingAnswer(
        action="ask", reply="가슴둘레 외에 불편한 곳은요?",
    ))
    assert not answer.asked_measurement
    answer = _finish_turn(turn, agent.ShoppingAnswer(
        action="ask", measurement_target="chest_cm", reply="앞다리 뒤쪽을 재 주실래요?",
    ))
    assert answer.asked_measurement == "chest_cm"


def test_measured_chest_only_applies_to_current_search(db, dog):
    from app.recommendations import agent

    coat = product_option(db, "패딩", category="clothes", chest=42, tags=["padded_jacket"])
    context = agent.TurnContext(dog.user_id, dog.id, dog.name, "38cm야", set(), {},
                                chest_cm=38)
    scope = agent.SearchScope(category_code="clothes", query="패딩")
    result = agent._read_shopping_result(db, context, scope)
    assert [p.product_id for p in result.recommended] == [coat.product_id]
    assert dog.chest_cm == 40


def record_changes(*changes):
    return ModelResponse(parts=[ToolCallPart("record_pet_changes", {"changes": list(changes)})])


def test_snack_search_distinguishes_missing_pet_status_from_missing_ingredients(db, dog):
    from app.recommendations import agent

    snack = product_option(db, "연어 트릿", category="snack")
    scope = agent.SearchScope(category_code="snack", query="트릿")
    dog.allergy_status = "unknown"
    db.flush()
    result = agent.evaluate_shopping_turn(db, dog.user_id, dog.id, scope)
    assert not result.recommended
    assert _product_facts(result.needs_check[0])["allergy_reason"] == "pet_allergy_unknown"

    dog.allergy_status = "none"
    db.flush()
    result = agent.evaluate_shopping_turn(db, dog.user_id, dog.id, scope)
    assert [item.product_id for item in result.recommended] == [snack.product_id]


def test_required_ingredient_uses_verified_ingredients_and_keeps_exclusions(db, dog):
    from app.recommendations import agent

    salmon = product_option(db, "전연령 사료")
    product_option(db, "전연령 연어맛 사료", ingredient="chicken")
    product_option(db, "전연령 연어맛 사료 원료 불명", ingredient=None)
    context = agent.TurnContext(dog.user_id, dog.id, dog.name, "연어 사료", set(), {"food": "사료"})
    request = agent.SearchRequest(category="food", conditions=[{
        "kind": "ingredient", "priority": "required", "negated": False,
        "value": "연어", "quote": "연어",
    }])
    previous = agent.SearchState(scope=agent.SearchScope(category_code="clothes", query="조끼"))
    state = agent.prepare_search(context, request, previous)
    assert not state.unresolved_constraint
    result = agent.evaluate_shopping_turn(db, dog.user_id, dog.id, state.scope)
    assert [item.product_id for item in result.recommended] == [salmon.product_id]

    state.scope.excluded_ingredients = ["연어"]
    result = agent.evaluate_shopping_turn(db, dog.user_id, dog.id, state.scope)
    assert not result.recommended


@pytest.mark.parametrize(("measure", "explicit", "ask_only"), [
    (False, True, False), (True, True, False), (True, False, False), (True, False, True),
])
def test_independent_items_keep_separate_budgets_and_resume_measurement(
    db, dog, monkeypatch, measure, explicit, ask_only,
):
    from app.recommendations import agent
    from app.recommendations.io import chat_store
    from app.recommendations.schemas import ShoppingTurnRequest

    coat = product_option(db, "패딩", category="clothes", chest=42, price=18000)
    food = product_option(db, "전연령 사료", price=28000)
    extra_food = [product_option(db, f"사료 {i}", price=27000) for i in range(2)]
    monkeypatch.setattr(agent, "Session", lambda _: nullcontext(db))
    message = "패딩 2만원, 사료 3만원 이내로 찾아줘"
    if measure:
        message = "살 빠졌어. " + message
    first = True

    def respond(messages, info):
        if not any(isinstance(part, ToolReturnPart) and part.tool_name == "search_products"
                   for part in messages[-1].parts):
            if not first:
                change = record_changes({"kind": "chest_cm", "value": 38,
                                         "answers_current_measurement": True})
                change.parts.append(ToolCallPart("search_products", {}))
                return change
            parts = []
            for item, code, price in [("패딩", "clothes", 2), ("사료", "food", 3)]:
                parts.append(ToolCallPart("search_products", {
                    "target": "new",
                    "category": code,
                    "keywords": item if explicit or code == "clothes" else None, "conditions": [{
                        "kind": "budget", "quote": f"{price}만원", "negated": False,
                        "priority": "required", "value": str(price * 10000),
                    }],
                }))
            if measure:
                if ask_only:
                    parts.reverse()
                parts.extend(record_changes({"kind": "weight_loss"}).parts)
            return ModelResponse(parts=parts)
        ids = [str(p.product_id) for p in [food, *extra_food]] if first else []
        if not first or not measure:
            ids.append(str(coat.product_id))
        output = {"action": "results", "product_ids": ids, "reply": "조건에 맞아요."}
        if first and measure:
            output.update(measurement_target="chest_cm", reply="사료는 찾았어요. 가슴둘레는요?")
            if ask_only:
                output.update(action="ask", product_ids=[], reply="가슴둘레는요?")
        return ModelResponse(parts=[ToolCallPart(info.output_tools[0].name, output)])

    async def replay():
        nonlocal first
        chat = await chat_store.load_chat(dog.user_id, dog.id, None)
        await chat_store.save_chat(chat, {})
        try:
            for text in ([message, "38cm야"] if measure else [message]):
                response = await agent.run_shopping_turn(dog.user_id, ShoppingTurnRequest(
                    pet_id=dog.id, session_id=chat.session_id, message=text,
                ), model=FunctionModel(respond))
                rows = {row.label: [c.product_id for c in row.cards] for row in response.table}
                if first and not ask_only:
                    assert response.panel_target.key == "all"
                if not first and not ask_only:
                    assert response.panel_target.key == next(
                        row.key for row in response.table if row.label == "패딩"
                    )
                assert set(rows["사료"]) == {p.product_id for p in [food, *extra_food]}
                if first and ask_only:
                    assert not response.result.recommended
                elif first:
                    assert [p.product_id for p in response.result.recommended[:3]] == [
                        p.product_id for p in [food, *extra_food]
                    ]
                if first and measure:
                    assert rows["패딩"] == [coat.product_id]
                    assert response.result.needs_check[0].product_id == coat.product_id
                    assert "40cm" in response.reply
                    # 모델의 본문은 그대로 두고 서버가 확인한 실측 질문은 마지막에 보인다.
                    model_reply = "가슴둘레는요?" if ask_only else "사료는 찾았어요. 가슴둘레는요?"
                    assert model_reply in response.reply.splitlines()
                    assert response.reply.splitlines()[-1] == _CHEST_QUESTION
                else:
                    assert rows["패딩"] == [coat.product_id]
                first = False
            saved = await chat_store.load_chat(dog.user_id, dog.id, chat.session_id)
            scopes = saved.metadata["table"]["searches"].values()
            assert len(scopes) == 2
            expected = {"clothes": 20000, "food": 30000}
            assert {s["category_code"]: s["budget"] for s in scopes} == expected
        finally:
            async with chat_store._open_store(write=True) as store:
                await store.delete(str(chat.session_id), scope=chat.scope)

    asyncio.run(replay())


def test_independent_inferred_items_keep_their_own_conditions(db, dog, monkeypatch):
    from types import SimpleNamespace

    from app.recommendations import agent

    mat = product_option(db, "현관 미끄럼 매트", category="living", price=20000)
    cup = product_option(db, "발 세척컵", category="living", price=9000)
    monkeypatch.setattr(agent, "Session", lambda _: nullcontext(db))
    context = agent.TurnContext(dog.user_id, dog.id, dog.name, "바닥에서 넘어지고 발도 더러워",
                                set(), {"living": "생활"})
    turn = agent.ShoppingTurn(context, agent.SearchState(), float("inf"))
    ctx = SimpleNamespace(deps=turn)

    async def send(**args):
        request = agent.SearchRequest(**args)
        validate_search_args(ctx, request)
        return await agent.tools.search_products(ctx, request)

    async def run():
        budget = dict(kind="budget", value="10000", priority="required", negated=False)
        first = await send(target="new", query="매트", conditions=[budget])
        second = await send(target="new", query="세척컵")
        assert first["available_ids"] == []
        assert second["available_ids"] == [str(cup.product_id)]
        assert first["item_key"] != second["item_key"]
        retry = await send(target=first["item_key"], query="미끄럼")
        assert retry["available_ids"] == []
        assert all(mat.product_id not in item.candidates for item in turn.items.values())
        for invalid in ({"target": "request:99"}, {"query": "세척컵"},
                        {"target": first["item_key"], "conditions": [dict(budget, value="50000")]}):
            with pytest.raises(agent.ModelRetry):
                await send(**invalid)

    asyncio.run(run())


@pytest.fixture
def item_chat(db, dog, monkeypatch):
    from app.recommendations import agent
    from app.recommendations.io import chat_store
    from app.recommendations.schemas import ShoppingTurnRequest

    monkeypatch.setattr(agent, "Session", lambda _: nullcontext(db))
    session_id = None
    events = []

    async def send(message, *searches, selections=None):
        nonlocal session_id
        calls = list(searches)
        events.clear()

        def respond(messages, info):
            if calls:
                return ModelResponse(parts=[ToolCallPart("search_products", args)
                                            for args in calls.pop(0)])
            return ModelResponse(parts=[ToolCallPart(info.output_tools[0].name, {
                "action": "reply", "headline": "조건을 확인했어요.",
            })])

        result = await agent.run_shopping_turn(dog.user_id, ShoppingTurnRequest(
            pet_id=dog.id, session_id=session_id, message=message, selections=selections,
        ), model=FunctionModel(respond), on_progress=events.append)
        session_id = result.session_id
        assert not calls
        restored = await agent.read_chat_session(dog.user_id, dog.id, session_id)
        assert restored.table == result.table
        assert restored.active_conditions == result.active_conditions
        return result

    async def cleanup():
        async with chat_store._open_store(write=True) as store:
            await store.delete(str(session_id), scope=f"{dog.user_id}:{dog.id}")

    yield send, events
    if session_id:
        asyncio.run(cleanup())


def test_untargeted_exploration_does_not_inherit_or_replace_an_independent_item(db, item_chat):
    send, events = item_chat
    bowl = product_option(db, "물그릇", category="living", price=9000).product_id
    mat = product_option(db, "쿨링 매트", category="living", price=20000).product_id
    budget = dict(kind="budget", value="10000", priority="required", negated=False)

    async def replay():
        first = await send("담요랑 만 원 이하 물그릇", [
            {"target": "new", "query": "담요"},
            {"target": "new", "query": "물그릇", "conditions": [budget]},
        ])
        blanket, bowl_row = first.table
        result = await send("더워 보여", [{"query": "매트", "preferred_category": "living"}],
                            [{"query": "쿨링"}], selections={bowl_row.key: [bowl]})
        assert result.table[:2] == [blanket, bowl_row.model_copy(update={"selected_ids": [bowl]})]
        assert len(result.table) == 3
        assert [c.product_id for c in result.table[2].cards] == [mat]
        assert not any("10,000" in label for label in result.active_conditions)
        previews = [e["table"] for e in events if e["kind"] == "tablePreview"]
        assert len(previews) == 2
        assert all([r["key"] for r in rows] == [r.key for r in result.table] for rows in previews)

    asyncio.run(replay())


def test_untargeted_empty_item_survives_another_search_and_can_be_retried(db, item_chat):
    send, _ = item_chat
    bowl = product_option(db, "물그릇", category="living").product_id
    coat = product_option(db, "패딩", category="clothes", chest=42).product_id

    async def replay():
        first = await send("담요와 물그릇", [{"target": "new", "query": name}
                                         for name in ("담요", "물그릇")])
        blanket, water = first.table
        added = await send("옷도 볼까?", [{"query": "방한복"}],
                           selections={water.key: [bowl]})
        _, _, empty = added.table
        assert not empty.cards

        other = await send("담요 다시 찾아줘.", [{"target": blanket.key, "query": "담요"}])
        rows = {row.key: row for row in other.table}
        assert empty.key in rows
        assert rows[empty.key] == empty and empty.label == "방한복"

        result = await send("패딩으로 찾아줘.", [{"target": empty.key, "query": "패딩"}])
        retried = {row.key: row for row in result.table}
        assert retried.keys() == rows.keys()
        assert [card.product_id for card in retried[empty.key].cards] == [coat]
        assert retried[water.key].selected_ids == [bowl]

    asyncio.run(replay())


def test_budget_without_item_does_not_change_the_last_of_multiple_rows(db, item_chat):
    send, events = item_chat
    product_option(db, "물그릇", category="living")
    budget = dict(kind="budget", value="10000", priority="required", negated=False)

    async def replay():
        first = await send("담요와 물그릇", [{"target": "new", "keywords": name}
                                        for name in ("담요", "물그릇")])
        result = await send("만 원 이하로", [{"conditions": [budget]}])
        assert result.table == first.table
        assert result.active_conditions == first.active_conditions
        assert not any(e["kind"] == "tablePreview" for e in events)

    asyncio.run(replay())


@pytest.mark.parametrize("correct_target", [False, True])
def test_missing_target_after_rejected_budget_never_replaces_another_item(
    db, dog, item_chat, correct_target,
):
    from app.recommendations.io import chat_store

    bowl = product_option(db, "물그릇", category="living").product_id
    send, events = item_chat
    budget = dict(kind="budget", value="30000", priority="required", negated=False)

    async def replay():
        first = await send("눈밭에서 오래 놀 거야.",
                           [{"target": "new", "query": name} for name in ("방한복", "물그릇")])
        coat, other = first.table
        assert not coat.cards and other.cards[0].product_id == bowl
        result = await send(
            "옷만 3만 원 이하로 다시 찾아줘.",
            [{"target": coat.key, "conditions": [budget]}],
            [{"keywords": "방한복", "conditions": [budget]}],
            [{"target": coat.key, "query": "겨울옷", "conditions": [budget]}
             if correct_target else {"keywords": "겨울옷", "conditions": [budget]}],
            selections={other.key: [bowl]},
        )
        rows = {row.key: row for row in result.table}
        assert set(rows) == {coat.key, other.key}
        assert rows[other.key].label == other.label
        assert rows[other.key].cards == other.cards
        assert rows[other.key].selected_ids == [bowl]
        assert rows[coat.key].label == coat.label and not rows[coat.key].cards
        assert sum(e["kind"] == "tablePreview" for e in events) == int(correct_target)
        saved = await chat_store.load_chat(dog.user_id, dog.id, first.session_id)
        scopes = saved.metadata["table"]["searches"]
        assert scopes[other.key]["budget"] is None
        assert scopes[coat.key]["budget"] == (30000 if correct_target else None)

    asyncio.run(replay())


@pytest.mark.parametrize(("initial", "retry", "trait"), [
    ({"query": "장난감", "preferred_category": "toy"}, {}, "rustling"),
    ({"query": "장난감"}, {"query": "장난감"}, "rustling"),
    ({"category": "toy"}, {}, "thickness_thick"),
])
def test_incompatible_exclusion_keeps_saved_item_and_selection(
    db, item_chat, initial, retry, trait,
):
    toy = product_option(db, "장난감", category="toy").product_id
    product_option(db, "패딩", category="clothes", chest=42)
    send, events = item_chat

    async def replay():
        first = await send("혼자 놀 장난감을 찾아줘.", [{"target": "new", **initial}])
        row, = first.table
        assert [c.product_id for c in row.cards] == [toy]
        result = await send("이 소재는 안 돼.", [{"target": row.key, **retry, "conditions": [
            dict(kind="product_tag", value=trait, priority="required", negated=True),
        ]}], selections={row.key: [toy]})
        assert not any(e["kind"] in {"catalogChecked", "tablePreview"} for e in events)
        assert result.active_conditions == first.active_conditions
        assert result.table == [row.model_copy(update={"selected_ids": [toy]})]

    asyncio.run(replay())


@pytest.mark.parametrize("initial_query", ["방한복", "겨울", "패딩"])
def test_clothing_exclusion_can_narrow_empty_mixed_or_clothing_rows(db, item_chat, initial_query):
    send, events = item_chat
    product_option(db, "겨울 담요", category="living")
    coat = product_option(db, "겨울 패딩", category="clothes", chest=42,
                          tags=["thickness_thin"]).product_id

    async def replay():
        first = await send("겨울에 쓸 거야.", [{"target": "new", "query": initial_query}])
        row, = first.table
        assert len(row.cards) == {"방한복": 0, "겨울": 2, "패딩": 1}[initial_query]
        result = await send("패딩 중 두꺼운 건 빼줘.", [{
            "target": row.key, "query": "패딩", "conditions": [
                dict(kind="product_tag", value="thickness_thick",
                     priority="required", negated=True),
            ],
        }])
        assert any(e["kind"] == "catalogChecked" for e in events)
        narrowed, = result.table
        assert narrowed.key == row.key
        assert [c.product_id for c in narrowed.cards] == [coat]
        assert "두꺼운 옷 제외" in result.active_conditions

    asyncio.run(replay())


@pytest.mark.parametrize("with_candidate", [True, False])
def test_implicit_single_item_exclusion_cannot_switch_to_all_clothes(
    db, item_chat, with_candidate,
):
    send, events = item_chat
    if with_candidate:
        product_option(db, "장난감", category="toy")
    product_option(db, "패딩", category="clothes", chest=42, tags=["thickness_thin"])

    async def replay():
        first = await send("혼자 놀 거 찾아줘.", [{"target": "new", "query": "장난감"}])
        row, = first.table
        assert bool(row.cards) == with_candidate
        result = await send("두꺼운 건 제외해 줘.", [{"conditions": [
            dict(kind="product_tag", value="thickness_thick", priority="required", negated=True),
        ]}])
        assert result.table == first.table
        assert result.active_conditions == first.active_conditions
        assert not any(e["kind"] == "tablePreview" for e in events)

    asyncio.run(replay())


def test_saved_item_retry_identifies_which_argument_to_correct():
    from types import SimpleNamespace

    from app.recommendations import agent

    context = agent.TurnContext(uuid4(), uuid4(), "콩이", "그중 조끼", set(), {"clothes": "옷"})
    turn = agent.ShoppingTurn(context, agent.SearchState(), float("inf"))
    turn.saved_scopes["request:1"] = agent.SearchScope(category_code="clothes", query="조끼")
    ctx = SimpleNamespace(deps=turn)

    with pytest.raises(agent.ModelRetry, match="category"):
        validate_search_args(ctx, agent.SearchRequest(target="request:1", category="clothes"))
    with pytest.raises(agent.ModelRetry, match="confirm_override"):
        request = agent.SearchRequest(target="request:1", confirm_override=True)
        validate_search_args(ctx, request)
    turn.saved_scopes["request:2"] = agent.SearchScope(category_code="", query="")
    budget = dict(kind="budget", value="30000", priority="required", negated=False)
    with pytest.raises(agent.ModelRetry, match="확정 품목"):
        request = agent.SearchRequest(target="request:2", conditions=[budget])
        validate_search_args(ctx, request)
    turn.items["request:1"] = agent.ItemSearch(agent.SearchState())
    with pytest.raises(agent.ModelRetry, match="target"):
        validate_search_args(ctx, agent.SearchRequest())


def test_retry_cannot_restore_replaced_keyword_in_same_turn():
    from types import SimpleNamespace

    from app.recommendations import agent

    context = agent.TurnContext(uuid4(), uuid4(), "콩이", "패딩 말고 조끼", set(),
                                {"clothes": "옷"})
    old = agent.SearchState(scope=agent.SearchScope(category_code="clothes", query="패딩"))
    turn = agent.ShoppingTurn(context, old, float("inf"))
    ctx = SimpleNamespace(deps=turn)
    request = agent.SearchRequest(keywords="조끼", conditions=[
        dict(kind="search_term", value="패딩", priority="required", negated=True),
    ])
    turn.search.state = agent.prepare_search(context, request, old)
    turn.search.requirements = request.requirements()

    validate_search_args(ctx, agent.SearchRequest(keywords="베스트"))
    with pytest.raises(agent.ModelRetry, match="keywords"):
        validate_search_args(ctx, agent.SearchRequest(keywords="패딩 조끼"))
    assert turn.search.state.scope.query == "조끼"


def test_retry_may_repeat_a_subset_of_confirmed_conditions_only():
    from types import SimpleNamespace

    from app.recommendations import agent

    context = agent.TurnContext(uuid4(), uuid4(), "콩이", "옷", set(), {"clothes": "옷"})
    turn = agent.ShoppingTurn(context, agent.SearchState(), float("inf"))
    ctx = SimpleNamespace(deps=turn)
    budget = dict(kind="budget", value="30000", priority="required", negated=False)
    trait = dict(kind="product_tag", value="no_leg_insertion", priority="required", negated=False)
    turn.search.requirements = agent.SearchRequest(
        category="clothes", keywords="패딩 베스트", conditions=[budget, trait],
    ).requirements()
    validate_search_args(ctx, agent.SearchRequest(keywords="패딩 조끼", conditions=[budget]))
    for change in (dict(budget, value="40000"), dict(trait, negated=True),
                   dict(trait, priority="preferred")):
        with pytest.raises(agent.ModelRetry):
            validate_search_args(ctx, agent.SearchRequest(conditions=[change]))


def test_explicit_new_item_cannot_hide_an_unsupported_requirement(db, dog, monkeypatch):
    from types import SimpleNamespace

    from app.recommendations import agent

    monkeypatch.setattr(agent, "Session", lambda _: nullcontext(db))
    context = agent.TurnContext(dog.user_id, dog.id, dog.name, "순면 조끼만", set(),
                                {"clothes": "의류"})
    previous = agent.SearchState(scope=agent.SearchScope(category_code="food", query="사료"))
    turn = agent.ShoppingConversation(context, previous, float("inf"))
    ctx = SimpleNamespace(deps=turn)

    async def run():
        request = agent.SearchRequest(target="new", keywords="조끼", conditions=[
            dict(kind="other", value=None, label="순면", priority="required", negated=False),
        ])
        validate_search_args(ctx, request)
        result = await agent.tools.search_products(ctx, request)
        assert "순면" in result["error"]
        answer = await agent._apply_shopping_answer(
            turn, agent.ShoppingAnswer(action="results", reply="검색했어요."),
            agent.ShoppingTable(),
        )
        assert answer.result is None and answer.reply == result["error"]
        assert previous.scope.query == "사료"

    asyncio.run(run())


@pytest.mark.parametrize("initial", ["패딩조끼", "패딩 베스트"])
def test_reworded_search_restores_only_verified_candidates(db, dog, monkeypatch, initial):
    from app.recommendations import agent
    from app.recommendations.schemas import ShoppingTurnRequest

    vest = product_option(db, "패딩 조끼", category="clothes", chest=42, price=29000)
    product_option(db, "비싼 패딩 조끼", category="clothes", chest=42, price=31000)
    monkeypatch.setattr(agent, "Session", lambda _: nullcontext(db))
    seen = []

    def respond(messages, info):
        seen.extend(p.content for p in messages[-1].parts if isinstance(p, ToolReturnPart))
        if not seen:
            return ModelResponse(parts=[ToolCallPart("search_products", {
                "keywords": initial, "category": "clothes", "conditions": [
                    dict(kind="budget", value="30000", priority="required", negated=False),
                ],
            })])
        if len(seen) == 1:
            return ModelResponse(parts=[ToolCallPart("search_products", {"keywords": "패딩 조끼"})])
        return ModelResponse(parts=[ToolCallPart(info.output_tools[0].name, {
            "action": "results", "product_ids": seen[-1]["available_ids"], "reply": "찾았어요.",
        })])

    async def run():
        answer = await agent.run_shopping_turn(dog.user_id, ShoppingTurnRequest(
            pet_id=dog.id, message=f"{initial} 삼만원 이하",
        ), model=FunctionModel(respond))
        assert seen[0]["available_ids"] == []
        assert seen[1]["available_ids"] == [str(vest.product_id)]
        restored = await agent.read_chat_session(dog.user_id, dog.id, answer.session_id)
        assert restored.table == answer.table
        assert [c.product_id for row in restored.table for c in row.cards] == [vest.product_id]

    asyncio.run(run())


def test_item_retry_keeps_other_candidates_and_uses_turn_deadline(db, dog, monkeypatch):
    from types import SimpleNamespace

    from app.recommendations import agent

    coat = product_option(db, "패딩", category="clothes", chest=42)
    food = product_option(db, "전연령 사료")
    monkeypatch.setattr(agent, "Session", lambda _: nullcontext(db))
    context = agent.TurnContext(dog.user_id, dog.id, dog.name, "패딩과 사료", set(),
                                {"clothes": "의류", "food": "사료"})
    turn = agent.ShoppingTurn(context, agent.SearchState(), float("inf"))
    ctx = SimpleNamespace(deps=turn)

    async def run():
        for name, category, product in [("패딩", "clothes", coat), ("사료", "food", food)]:
            observed = await agent.tools.search_products(ctx, agent.SearchRequest(
                target="new", category=category, keywords=name,
            ))
            assert observed["available_ids"] == [str(product.product_id)]

        turn.retry_deadline = 0
        request = agent.SearchRequest(target="item:1", keywords="조끼")
        retry = await agent.tools.search_products(ctx, request)
        assert retry == {"error": "추가 검색 없이 직전 판정으로 답하세요.", "item_key": "item:1"}
        assert turn.items["item:1"].state.scope.query == "패딩"
        assert {key: set(ids) for key, ids in _item_candidates(turn).items()} == {
            "item:1": {coat.product_id}, "item:2": {food.product_id},
        }
        assert _visible_candidates(turn)[0].product_id == coat.product_id

    asyncio.run(run())


def test_empty_retry_withdraws_preview_without_saving_it(db, dog, monkeypatch):
    from types import SimpleNamespace

    from app.recommendations import agent
    from app.recommendations.io.search_result import publish_table_preview
    from app.recommendations.policies.shopping_table.rows import ShoppingTable

    product_option(db, "물그릇", category="living")
    monkeypatch.setattr(agent, "Session", lambda _: nullcontext(db))
    context = agent.TurnContext(dog.user_id, dog.id, dog.name, "물그릇", set(), {"living": "생활"})
    journey = ShoppingTable()
    events = []
    turn = agent.ShoppingTurn(
        context, agent.SearchState(), float("inf"), session_id=uuid4(), on_progress=events.append,
        publish_table=lambda current: publish_table_preview(current, journey, []),
    )
    ctx = SimpleNamespace(deps=turn)

    async def run():
        await agent.tools.search_products(ctx, agent.SearchRequest(target="new", keywords="물그릇"))
        retry = agent.SearchRequest(target="item:1", keywords="급수기")
        await agent.tools.search_products(ctx, retry)

    asyncio.run(run())
    previews = [event["table"] for event in events if event["kind"] == "tablePreview"]
    assert [len(rows) for rows in previews] == [1, 0]
    assert journey == ShoppingTable()


def test_item_limit_does_not_let_another_item_expand_a_single_selection():
    from types import SimpleNamespace

    from pydantic_ai import ModelRetry

    from app.recommendations import agent

    ids = [uuid4() for _ in range(4)]
    first = SimpleNamespace(candidates=dict.fromkeys(ids))
    second = SimpleNamespace(candidates={uuid4(): None})
    context = agent.TurnContext(uuid4(), uuid4(), "콩이", "옷과 사료", set(), {})
    turn = agent.ShoppingConversation(context, agent.SearchState(), 0)
    turn.items = {"옷": first, "사료": second}
    output = agent.ShoppingAnswer(action="results", product_ids=ids)
    with pytest.raises(ModelRetry, match="3개"):
        agent.validate_product_ids(SimpleNamespace(deps=turn), output)


@pytest.mark.parametrize("price", [22000, 25000, 28000])
def test_prompt_uses_current_option_and_quantity_for_replacement_cost(db, dog, price):
    from app.recommendations import agent
    from app.recommendations.policies.stock_replacement.candidates import StockSearch

    source = product_option(db, "전연령 품절 사료 1kg", stock=0, price=24000, extra=1000)
    product_option(db, "전연령 새 사료 1kg", price=price - 500, extra=500)
    stock = StockSearch(product_id=source.product_id, option_id=source.id, quantity=2, opened=True)
    cards = search(db, dog, source, quantity=2)
    stock.proposed = cards[0].replacement_target
    prompt = json.loads(agent._turn_prompt(
        agent.SearchState(), "얼마 차이야?", stock, stock_cards=cards,
    ))
    cost = prompt["stock"]["replacement_costs"][0]
    assert cost["original_total"] == 50000
    assert cost["replacement_total"] == price * 2
    assert cost["difference"] == (price - 25000) * 2
    assert cost["proposed"] is True


def test_medical_guidance_keeps_quoted_restrictions_without_recommending(db, dog, monkeypatch):
    from app.recommendations import agent
    from app.recommendations.io import chat_store
    from app.recommendations.schemas import ShoppingTurnRequest

    original = product_option(db, "전연령 1kg", stock=0)
    product_option(db, "전연령 닭 1kg", ingredient="chicken")
    monkeypatch.setattr(agent, "Session", lambda _: nullcontext(db))

    def respond(messages, info):
        if not isinstance(last_tool_result_or_prompt(messages), ToolReturnPart):
            return record_changes(
                {"kind": "allergy", "name": "닭"},
                {"kind": "weight_loss"},
            )
        return ModelResponse(parts=[ToolCallPart(info.output_tools[0].name, {
            "action": "reply", "safety": "medical", "stock_action": "view",
        })])

    monkeypatch.setattr(agent, "resolve_model", lambda: (FunctionModel(respond), "test"))

    async def replay():
        session = await agent.prepare_stock_chat(
            dog.user_id, dog.id, original.product_id, original.id, 1,
        )
        try:
            answer = await agent.run_shopping_turn(dog.user_id, ShoppingTurnRequest(
                pet_id=dog.id, session_id=session, message="닭 알레르기 생겼고 살 빠졌어. 약 줄까?",
            ))
            assert "수의사" in answer.reply and answer.result is None
            chat = await chat_store.load_chat(dog.user_id, dog.id, session)
            stock = chat.metadata["stock"]
            from app.pet_changes.service import read_changes

            assert [c.name for c in read_changes(db, dog.user_id, dog.id, session).changes
                    if c.kind == "allergy"] == ["닭"]
            assert "weight_change" not in stock
            assert read_changes(db, dog.user_id, dog.id, session).remeasure == ["chest_cm"]
            assert stock["pending"] is None
        finally:
            async with chat_store._open_store(write=True) as store:
                await store.delete(str(session), scope=f"{dog.user_id}:{dog.id}")

    asyncio.run(replay())


def test_approval_requires_unchanged_offer_and_unambiguous_intent(db, dog, monkeypatch):
    from app.recommendations import agent

    source = product_option(db, "전연령 원본 1kg", stock=0)
    product_option(db, "전연령 연어 1kg")
    monkeypatch.setattr(agent, "Session", lambda _: nullcontext(db))
    stock = agent.StockSearch(product_id=source.product_id, option_id=source.id, quantity=1)

    def respond(text, **details):
        context = agent.TurnContext(dog.user_id, dog.id, dog.name, text, set(), {})
        output = agent.ShoppingAnswer(stock_action="accept", **details)
        return agent._stock_reply(context, stock, output)

    offer = respond("보여줘", action="reply")
    assert stock.proposed and not stock.approved
    assert agent._replacement_view(stock, offer.stock_cards, None).approval_id is None
    respond("응", action="ask")
    assert not stock.approved
    respond("그 제안대로 바꿔 줘", action="reply")
    assert stock.approved and not stock.pending
    first_id = agent._replacement_view(stock, [], None).approval_id
    assert first_id
    restored = agent.StockSearch.model_validate_json(stock.model_dump_json())
    assert agent._replacement_view(restored, [], None).approval_id == first_id
    respond("그 제안대로 바꿔 줘", action="reply")
    assert not stock.approved
    assert stock.approval_id is None
    stock.pending = "view"
    respond("보여줘", action="reply")
    respond("응", action="reply")
    assert stock.approval_id and stock.approval_id != first_id


@pytest.fixture
def approval_messages(monkeypatch):
    from app.recommendations import agent

    seen = []

    def respond(messages, info):
        prompt = json.loads(messages[-1].parts[-1].content)
        seen.append(prompt["message"])
        action = "view" if prompt["stock"]["pending"] == "view" else "accept"
        return ModelResponse(parts=[ToolCallPart(info.output_tools[0].name, {
            "action": "reply", "stock_action": action,
        })])

    monkeypatch.setattr(agent, "resolve_model", lambda: (FunctionModel(respond), "test"))
    return seen


def test_short_yes_is_scoped_to_last_question_and_rechecks_price(
    db, dog, monkeypatch, approval_messages,
):
    from app.recommendations import agent
    from app.recommendations.io import chat_store
    from app.recommendations.schemas import ShoppingTurnRequest

    original = product_option(db, "전연령 1kg", stock=0)
    salmon = product_option(db, "전연령 연어 1kg")
    monkeypatch.setattr(agent, "Session", lambda _: nullcontext(db))

    async def replay():
        session = await agent.prepare_stock_chat(
            dog.user_id, dog.id, original.product_id, original.id, 1,
        )
        payload = ShoppingTurnRequest(pet_id=dog.id, session_id=session, message="응")
        try:
            first = await agent.run_shopping_turn(
                dog.user_id, payload.model_copy(update={"message": "후보 보기"}),
            )
            assert first.replacement.source_option_id == original.id
            assert first.replacement.option_id == salmon.id
            assert not first.replacement.approved
            assert "바꿀까요" in first.reply and "28,000" in first.reply
            assert "전연령 1kg" in first.reply
            salmon.extra_price = 2000
            db.flush()
            second = await agent.run_shopping_turn(dog.user_id, payload)
            assert approval_messages == ["후보 보기", "응"]
            assert "바꿀까요" in second.reply and "30,000" in second.reply
            assert "28,000원 → 30,000원" in second.reply
            third = await agent.run_shopping_turn(
                dog.user_id, payload.model_copy(update={"message": "교체하기"}),
            )
            assert third.replacement.approved and third.replacement.unit_price == 30000
            assert third.replacement.model_dump(mode="json", by_alias=True)["approvalId"]
            assert "아직 장바구니는 바뀌지 않았어요" in third.reply
            chat = await chat_store.load_chat(dog.user_id, dog.id, session)
            assert chat.metadata["stock"]["pending"] is None
            assert chat.metadata["stock"]["approved"] == [
                str(salmon.product_id), str(salmon.id), 30000,
            ]
        finally:
            async with chat_store._open_store(write=True) as store:
                await store.delete(str(session), scope=f"{dog.user_id}:{dog.id}")

    asyncio.run(replay())


def test_restore_and_confirm_share_the_current_offer(db, dog, monkeypatch, approval_messages):
    from fastapi import HTTPException

    from app.recommendations import agent
    from app.recommendations.io import chat_store
    from app.recommendations.schemas import ShoppingTurnRequest

    source = product_option(db, "전연령 원본 1kg", stock=0)
    candidate = product_option(db, "전연령 연어 1kg")
    monkeypatch.setattr(agent, "Session", lambda _: nullcontext(db))

    async def replay():
        sid = await agent.prepare_stock_chat(dog.user_id, dog.id, source.product_id, source.id, 2)
        request = ShoppingTurnRequest(pet_id=dog.id, session_id=sid, message="후보 보기")

        async def read():
            return await agent.read_chat_session(dog.user_id, dog.id, sid)

        async def approve(offer):
            return await agent.run_shopping_turn(dog.user_id, ShoppingTurnRequest(
                pet_id=dog.id, session_id=sid, message="교체 승인",
                replacement_confirmation=offer,
            ))

        try:
            first = await agent.run_shopping_turn(dog.user_id, request)
            assert (await read()).replacement == first.replacement
            previous = first.replacement.model_dump()
            assert previous["offer_revision"]
            candidate.extra_price = 2000
            db.flush()
            invalid = await read()
            assert invalid.replacement is None and invalid.replacement_unavailable
            assert invalid.table[0].cards[0].price == 30000
            assert (await read()).messages == invalid.messages

            changed = await approve(previous)
            assert not changed.replacement.approved and changed.replacement.unit_price == 30000
            assert changed.replacement == (await read()).replacement
            with pytest.raises(HTTPException) as error:
                await approve(previous)
            assert error.value.status_code == 409
            approved = await approve(changed.replacement.model_dump())
            assert approved.replacement.approved and approved.replacement.approval_id
            candidate.stock = 0
            db.flush()
            assert (await read()).replacement == approved.replacement
            assert approval_messages == ["후보 보기"]
        finally:
            async with chat_store._open_store(write=True) as store:
                await store.delete(str(sid), scope=f"{dog.user_id}:{dog.id}")

    asyncio.run(replay())


def test_price_question_and_empty_candidates_replace_stale_display(
    db, dog, monkeypatch, approval_messages,
):
    from app.recommendations import agent
    from app.recommendations.io import chat_store
    from app.recommendations.schemas import ShoppingTurnRequest

    source = product_option(db, "전연령 원본 1kg", stock=0)
    candidate = product_option(db, "전연령 연어 1kg")
    monkeypatch.setattr(agent, "Session", lambda _: nullcontext(db))
    facts = []

    def reply(messages, info):
        prompt = json.loads(messages[-1].parts[-1].content)
        facts.append(prompt["stock"]["replacement_costs"])
        return ModelResponse(parts=[ToolCallPart(info.output_tools[0].name, {
            "action": "reply", "reply": "대체 옵션은 개당 30,000원이에요.",
        })])

    async def replay():
        sid = await agent.prepare_stock_chat(dog.user_id, dog.id, source.product_id, source.id, 2)
        request = ShoppingTurnRequest(pet_id=dog.id, session_id=sid, message="후보 보기")
        try:
            await agent.run_shopping_turn(dog.user_id, request)
            request.message = "지금 얼마예요?"
            candidate.extra_price = 2000
            db.flush()
            changed = await agent.run_shopping_turn(
                dog.user_id, request, model=FunctionModel(reply),
            )
            assert "30,000원" in changed.reply and facts[-1][0]["replacement_total"] == 60000
            assert changed.table[0].cards[0].price == 30000
            assert changed.replacement_unavailable and changed.replacement is None

            candidate.stock = 1
            db.flush()
            empty = await agent.run_shopping_turn(dog.user_id, request, model=FunctionModel(reply))
            assert not facts[-1] and "교체할 수 있는 후보가 없어요" in empty.reply
            assert empty.replacement is None and empty.replacement_unavailable
        finally:
            async with chat_store._open_store(write=True) as store:
                await store.delete(str(sid), scope=f"{dog.user_id}:{dog.id}")

    asyncio.run(replay())


def test_stock_conversation_preserves_restrictions(db, dog, monkeypatch):
    from app.recommendations import agent
    from app.recommendations.io import chat_store
    from app.recommendations.schemas import ShoppingTurnRequest

    original = product_option(db, "와이즈테일 전연령 1kg", stock=0)
    product_option(db, "전연령 닭 1kg", ingredient="chicken")
    salmon = product_option(db, "전연령 연어 1kg")
    product_option(db, "전연령 혼합 1kg", ingredient=None)
    monkeypatch.setattr(agent, "Session", lambda _: nullcontext(db))
    prompts = []

    def respond(messages, info):
        last = last_tool_result_or_prompt(messages)
        if not isinstance(last, ToolReturnPart):
            prompts.append(json.loads(last.content))
            assert "[품절 교체]" in info.instructions
            assert "instructions" not in prompts[-1]["stock"]
            if len(prompts) == 1:
                return record_changes(
                    {"kind": "allergy", "name": "닭"},
                    {"kind": "weight_loss"},
                )
            if len(prompts) == 2:
                return record_changes(
                    {"kind": "allergy", "name": "연어"},
                )
        args = {"action": "reply", "reply": "교체 완료"}
        if len(prompts) == 1:
            args.update(stock_action="view")
        elif len(prompts) == 2:
            args.update(stock_action="accept")
        else:
            args.update(action="ask", measurement_target="chest_cm", reply="다시 재 주시겠어요?")
        return ModelResponse(parts=[ToolCallPart(info.output_tools[0].name, args)])

    monkeypatch.setattr(agent, "resolve_model", lambda: (FunctionModel(respond), "test"))

    async def replay():
        session = await agent.prepare_stock_chat(
            dog.user_id, dog.id, original.product_id, original.id, 1,
        )
        assert not prompts

        async def send(message):
            return await agent.run_shopping_turn(dog.user_id, ShoppingTurnRequest(
                pet_id=dog.id, session_id=session, message=message,
            ))

        try:
            answer = await send("응. 닭 알레르기 생겼고 살 빠졌어")
            from app.pet_changes.service import read_changes

            changes = read_changes(db, dog.user_id, dog.id, session)
            assert {c.kind for c in changes.changes} == {"weight_loss", "allergy"}
            assert changes.remeasure == ["chest_cm"]
            assert [p.product_id for p in answer.result.recommended] == [salmon.product_id]
            assert len(answer.result.excluded) == len(answer.result.needs_check) == 1
            assert "28,000" in answer.reply and "교체 완료" not in answer.reply
            assert "닭" in answer.reply and "확인" in answer.reply
            assert "보류" not in answer.reply and "바꿀까요" in answer.reply
            changed = await send("응. 근데 연어도 알레르기야")
            assert not changed.result.recommended and "교체 완료" not in changed.reply
            await send("병원 갈 때 입을 패딩도 골라 줘")
            chat = await chat_store.load_chat(dog.user_id, dog.id, session)
            profiles = [json.loads(p.text) for m in chat.conversation.messages for p in m.parts
                        if isinstance(p, StatePart) and p.key == "profile"]
            assert profiles[-1]["remeasure"] == ["chest_cm"]
            assert profiles[-1]["allergies"] == ["닭", "연어"]
        finally:
            async with chat_store._open_store(write=True) as store:
                await store.delete(str(session), scope=f"{dog.user_id}:{dog.id}")
        assert prompts[0]["stock"]["pending"] == "view"
        assert prompts[1]["stock"]["pending"] == "replace"
        assert prompts[2]["stock"]["allergies"] == ["닭", "연어"]
        assert len(prompts) == 3

    asyncio.run(replay())


@pytest.mark.parametrize("change", [
    {"kind": "weight_loss", "measured_today": True},
    {"kind": "allergy"},
    {"kind": "chest_cm", "value": 0},
    {"kind": "weight_kg", "value": -1},
    {"kind": "chest_cm", "answers_current_measurement": True, "value": 38},
])
def test_change_requires_valid_fields_and_question_context(change):
    from app.pet_changes.agent.reported import ReportedChange

    with pytest.raises(ValueError):
        ReportedChange(**change).verified(uuid4(), "38cm야")


@pytest.mark.parametrize("message", ["40", "40이야", "마흔이야", "방금 재니 40"])
def test_current_chest_answer_keeps_original_message(message):
    from datetime import datetime

    from app.pet_changes.agent.reported import ReportedChange
    from app.pets.service import KST

    change = ReportedChange(kind="chest_cm", value=40, answers_current_measurement=True)
    result = change.verified(uuid4(), message, asked_measurement="chest_cm")
    assert result.quote == message and result.happened_on == datetime.now(KST).date()


@pytest.mark.parametrize("kind,label", [
    ("neck_cm", "목둘레"), ("back_cm", "등길이"), ("weight_kg", "체중"),
])
def test_measurement_target_round_trip(kind, label):
    from app.recommendations import agent
    from app.recommendations.io.chat_store import previous_measurement, turn_metadata
    from app.recommendations.policies.shopping_table.rows import ShoppingTable

    context = agent.TurnContext(uuid4(), uuid4(), "콩이", "뭘 재야 해?", set(), {})
    turn = agent.ShoppingTurn(context, agent.SearchState(), 0)
    draft = _finish_turn(turn, agent.ShoppingAnswer(action="ask", measurement_target=kind))
    assert label in draft.reply and "가슴둘레" not in draft.reply
    target = previous_measurement(turn_metadata(turn, ShoppingTable(), draft))
    assert target == kind
    assert previous_measurement({"asked_chest": True}) == "chest_cm"
    change = ReportedChange(kind=kind, value=20, answers_current_measurement=True)
    assert change.verified(uuid4(), "20", asked_measurement=target).happened_on
    with pytest.raises(ValueError):
        change.verified(uuid4(), "20", asked_measurement="chest_cm")


def test_chest_question_does_not_date_unrelated_measurements():
    from app.pet_changes.agent.reported import ReportedChange

    old = ReportedChange(kind="chest_cm", value=38)
    assert old.verified(uuid4(), "예전에 38", asked_measurement="chest_cm").happened_on is None
    change = ReportedChange(kind="weight_kg", value=5, answers_current_measurement=True)
    with pytest.raises(ValueError):
        change.verified(uuid4(), "5kg", asked_measurement="chest_cm")


def test_empty_change_alone_does_not_block_a_followup_reply(db, dog, monkeypatch):
    from app.recommendations import agent
    from app.recommendations.io import chat_store
    from app.recommendations.schemas import ShoppingTurnRequest

    monkeypatch.setattr(agent, "Session", lambda _: nullcontext(db))
    calls = []

    def respond(messages, info):
        calls.append(messages[-1])
        if len(calls) == 1:
            return record_changes()
        return ModelResponse(parts=[ToolCallPart(info.output_tools[0].name, {
            "action": "reply", "reply": "사이즈와 재고를 확인해요.",
        })])

    async def replay():
        chat = await chat_store.load_chat(dog.user_id, dog.id, None)
        await chat_store.save_chat(chat, {})
        try:
            response = await agent.run_shopping_turn(dog.user_id, ShoppingTurnRequest(
                pet_id=dog.id, session_id=chat.session_id, message="어떤 기준으로 골라?",
            ), model=FunctionModel(respond))
            assert response.reply == "사이즈와 재고를 확인해요."
            assert not response.table
            assert response.measurements.chest_cm == dog.chest_cm
            restored = await agent.read_chat_session(dog.user_id, dog.id, chat.session_id)
            assert restored.measurements == response.measurements
            assert len(calls) == 2
        finally:
            async with chat_store._open_store(write=True) as store:
                await store.delete(str(chat.session_id), scope=chat.scope)

    asyncio.run(replay())


@pytest.mark.parametrize("valid", [False, True])
def test_stream_change_persistence_and_retry_exhaustion(db, dog, monkeypatch, valid):
    from app.recommendations import agent, router
    from app.recommendations.io import chat_store

    dog.chest_cm = None
    monkeypatch.setattr(agent, "Session", lambda _: nullcontext(db))
    read = agent._read_shopping_result

    def checked_read(db, context, scope, **kwargs):
        assert valid and context.session_pet.chest_cm is None and context.chest_cm is None
        return read(db, context, scope, **kwargs)

    monkeypatch.setattr(agent, "_read_shopping_result", checked_read)
    attempts = []

    def respond(messages, info):
        attempts.append(1)
        if valid and len(attempts) > 1:
            return ModelResponse(parts=[ToolCallPart(info.output_tools[0].name, {
                "action": "ask", "measurement_target": "chest_cm",
            })])
        change = record_changes({"kind": "weight_loss"} if valid else {"kind": "allergy"})
        change.parts.append(ToolCallPart("search_products", {
            "category": "clothes", "keywords": "패딩",
        }))
        return change

    monkeypatch.setattr(agent, "resolve_model", lambda: (FunctionModel(respond), "test"))

    async def replay():
        chat = await chat_store.load_chat(dog.user_id, dog.id, None)
        await chat_store.save_chat(chat, {})
        committed, release = asyncio.Event(), asyncio.Event()

        async def pause_after_commit(*args, **kwargs):
            await chat_store.store_turn(*args, **kwargs)
            committed.set()
            await release.wait()

        monkeypatch.setattr(execution, "store_turn", pause_after_commit)
        payload = router.ShoppingTurnRequest(
            pet_id=dog.id, session_id=chat.session_id, message="살 빠졌어. 패딩 찾아줘",
        )
        stream = router._stream_turn(dog.user_id, payload)
        try:
            event = json.loads((await asyncio.wait_for(anext(stream), 3)).removeprefix("data: "))
            if valid:
                assert event == {"kind": "changeChecked", "target": "콩이의 체중 변화"}
                await asyncio.wait_for(committed.wait(), 3)
                closing = asyncio.create_task(stream.aclose())
                await asyncio.sleep(0)
                release.set()
                await asyncio.wait_for(closing, 3)
            else:
                assert event["kind"] == "error" and event["status"] == 503
                assert event["code"] == "validation_error" and len(attempts) == 2
                assert not committed.is_set()
            changes = agent.pet_changes.read_changes(db, dog.user_id, dog.id, chat.session_id)
            assert [c.kind for c in changes.changes] == (["weight_loss"] if valid else [])
        finally:
            release.set()
            await stream.aclose()
            async with chat_store._open_store(write=True) as store:
                await store.delete(str(chat.session_id), scope=chat.scope)

    asyncio.run(replay())


@pytest.mark.parametrize(("measurement", "timing"), [
    ("방금 재보니 38cm야", "measured_today"),
    ("38", "answers_current_measurement"),
])
def test_verified_changes_survive_when_model_keeps_breaking_rules(
    db, dog, monkeypatch, measurement, timing,
):
    from pydantic_ai.exceptions import ModelHTTPError

    from app.core.ai import AiCallError
    from app.recommendations import agent
    from app.recommendations.io import chat_store
    from app.recommendations.schemas import ShoppingTurnRequest

    vest = product_option(db, "산책 조끼", category="clothes", chest=42, tags=["vest"])
    product_option(db, "연어 사료")
    monkeypatch.setattr(agent, "Session", lambda _: nullcontext(db))
    sent = []
    both = [{"kind": "weight_loss"}, {"kind": "allergy", "name": "닭"}]

    def respond(messages, info):
        text = sent[-1]
        parts = [p for m in messages if m.run_id == messages[-1].run_id for p in m.parts]
        called = {p.tool_name for p in parts if isinstance(p, ToolReturnPart)}
        if "조끼" in text:  # 옛 치수로 본 상품은 고를 수 없는데 계속 고른다
            if "search_products" in called:
                return ModelResponse(parts=[ToolCallPart(info.output_tools[0].name, {
                    "action": "results", "reply": "추천해요", "product_ids": [str(vest.product_id)],
                })])
            return ModelResponse(parts=[ToolCallPart("search_products", {
                "category": "clothes", "keywords": "조끼",
            })])
        if "record_pet_changes" not in called:
            if text == measurement:
                return record_changes({"kind": "chest_cm", "value": 38, timing: True})
            return record_changes(*(both if "살이" in text else both[1:]))
        if "사료" in text:  # 검색은 맞게 했지만 없는 상품을 고른다
            if "search_products" in called:
                return ModelResponse(parts=[ToolCallPart(info.output_tools[0].name, {
                    "action": "results", "reply": "추천해요", "product_ids": [str(uuid4())],
                })])
            return ModelResponse(parts=[ToolCallPart("search_products", {
                "category": "food", "keywords": "사료",
            })])
        if "접속" in text:
            raise ModelHTTPError(503, "test")
        # 변화 기록은 성공했지만 조회하지 않은 상품을 계속 추천한다.
        return ModelResponse(parts=[ToolCallPart(info.output_tools[0].name, {
            "action": "results", "reply": "추천해요", "product_ids": [str(vest.product_id)],
        })])

    async def replay():
        sessions = []

        async def send(message, sid):
            sent.append(message)
            return await agent.run_shopping_turn(dog.user_id, ShoppingTurnRequest(
                pet_id=dog.id, session_id=sid, message=message,
            ), model=FunctionModel(respond))

        async def start():
            chat = await chat_store.load_chat(dog.user_id, dog.id, None)
            await chat_store.save_chat(chat, {})
            sessions.append(chat)
            return chat.session_id

        def kinds(sid):
            known = agent.pet_changes.read_changes(db, dog.user_id, dog.id, sid)
            return [c.kind for c in known.changes]

        try:
            sid = await start()
            told = await send("살이 빠졌고 닭 알레르기도 생겼어", sid)
            assert kinds(sid) == ["weight_loss", "allergy"]
            assert "반영했어요" in told.reply and "가슴둘레" in told.reply and told.result is None

            shown = await send("조끼도 보여줘", sid)
            assert [p.product_id for p in shown.result.needs_check] == [vest.product_id]
            assert shown.result.recommended == []
            assert "이전 가슴둘레 40cm" in shown.reply and "추천해요" not in shown.reply
            restored = await agent.read_chat_session(dog.user_id, dog.id, sid)
            assert [m.text for m in restored.messages] == [
                "살이 빠졌고 닭 알레르기도 생겼어", told.reply, "조끼도 보여줘", shown.reply,
            ]

            # 답을 못 내도 보여 준 조끼는 새 치수로 다시 판정한다
            measured = await send(measurement, sid)
            assert measured.measurements.chest_cm == 38 and "가슴둘레" not in measured.reply
            assert not measured.table[0].previous_chest
            assert [c.bucket for c in measured.table[0].cards] == ["recommended"]
            known = agent.pet_changes.read_changes(db, dog.user_id, dog.id, sid)
            chest = next(c for c in known.changes if c.kind == "chest_cm")
            assert chest.value == 38 and chest.quote == measurement and not chest.is_saved
            assert not known.remeasure and dog.chest_cm == 40

            sid = await start()
            told = await send("닭 알레르기도 생겼어", sid)
            assert kinds(sid) == ["allergy"] and "가슴둘레" not in told.reply

            # 검색까지 하고 실패하면 요청 조건만 잇고, 고르지 못한 상품은 목록에 남기지 않는다
            sid = await start()
            told = await send("닭 알레르기도 생겼어. 사료 찾아줘", sid)
            assert kinds(sid) == ["allergy"] and "추천해요" not in told.reply
            assert told.result is None and told.table == []
            chat = await chat_store.load_chat(dog.user_id, dog.id, sid)
            assert chat.metadata["scope"]["category_code"] == "food"
            assert "table" not in chat.metadata

            sid = await start()
            with pytest.raises(AiCallError, match="provider_error"):
                await send("접속 확인. 닭 알레르기도 생겼어", sid)
            assert kinds(sid) == []
        finally:
            async with chat_store._open_store(write=True) as store:
                for chat in sessions:
                    await store.delete(str(chat.session_id), scope=chat.scope)

    asyncio.run(replay())


@pytest.mark.parametrize("empty", [False, True])
def test_invalid_change_blocks_batched_search_until_corrected(db, dog, monkeypatch, empty):
    from app.recommendations import agent
    from app.recommendations.io import chat_store
    from app.recommendations.schemas import ShoppingTurnRequest

    dog.chest_cm = None
    monkeypatch.setattr(agent, "Session", lambda _: nullcontext(db))
    product_option(db, "패딩", category="clothes", chest=42)
    read = agent._read_shopping_result

    def checked_read(db, context, scope, **kwargs):
        assert len(attempts) == 2 and context.session_pet.chest_cm is None
        return read(db, context, scope, **kwargs)

    monkeypatch.setattr(agent, "_read_shopping_result", checked_read)
    attempts = []

    def respond(messages, info):
        attempts.append(messages[-1].parts)
        if len(attempts) == 2:
            assert attempts[-1][-1].tool_name == "search_products"
            assert attempts[-1][-1].content["searched"] is False
        if len(attempts) <= 2:
            kind = "allergy" if len(attempts) == 1 else "weight_loss"
            response = (record_changes() if empty and len(attempts) == 1
                        else record_changes({"kind": kind}))
            response.parts.insert(0, ToolCallPart("search_products", {
                "category": "clothes", "keywords": "패딩",
            }))
            return response
        search = next(p for p in attempts[-1] if isinstance(p, ToolReturnPart)
                      and p.tool_name == "search_products")
        assert search.content["missing"] == "chest_cm"
        return ModelResponse(parts=[ToolCallPart(info.output_tools[0].name, {
            "action": "ask", "measurement_target": "chest_cm",
        })])

    async def replay():
        chat = await chat_store.load_chat(dog.user_id, dog.id, None)
        await chat_store.save_chat(chat, {})
        try:
            response = await agent.run_shopping_turn(dog.user_id, ShoppingTurnRequest(
                pet_id=dog.id, session_id=chat.session_id, message="살 빠졌어. 패딩 찾아줘",
            ), model=FunctionModel(respond))
            assert "가슴둘레" in response.reply and response.result is None
        finally:
            async with chat_store._open_store(write=True) as store:
                await store.delete(str(chat.session_id), scope=chat.scope)

    asyncio.run(replay())


def test_missing_target_can_be_supplied_later_in_same_turn(db, dog, monkeypatch):
    from types import SimpleNamespace

    from app.recommendations import agent

    coat = product_option(db, "패딩", category="clothes", chest=42)
    monkeypatch.setattr(agent, "Session", lambda _: nullcontext(db))
    context = agent.TurnContext(dog.user_id, dog.id, dog.name, "38cm야", set(),
                                {"clothes": "의류"}, chest_cm=38)
    turn = agent.ShoppingTurn(context, agent.SearchState(), float("inf"))
    ctx = SimpleNamespace(deps=turn)
    missing = asyncio.run(agent.tools.search_products(ctx, agent.SearchRequest()))
    assert missing["missing"] == "search_target"
    result = asyncio.run(agent.tools.search_products(ctx, agent.SearchRequest(
        query="패딩", preferred_category="clothes",
    )))
    assert str(coat.product_id) in result["available_ids"]


@pytest.mark.parametrize("batch", ["separate", "changes_first", "search_first"])
@pytest.mark.parametrize("measurement", ["38cm야", "38"])
def test_chat_resumes_clothes_search_after_current_measurement(
    db, dog, monkeypatch, batch, measurement,
):
    from app.recommendations import agent
    from app.recommendations.io import chat_store
    from app.recommendations.schemas import ShoppingTurnRequest

    coat = product_option(db, "패딩", category="clothes", chest=41, tags=["padded_jacket"])
    monkeypatch.setattr(agent, "Session", lambda _: nullcontext(db))
    first = True
    requests = []
    question = "패딩 사이즈를 고르려면 지금 가슴둘레가 몇 cm인지 알려 주세요."

    def respond(messages, info):
        requests.append(first)
        last = last_tool_result_or_prompt(messages)
        args = {"category": "clothes",
                "keywords": "패딩"} if first else {}
        search = ToolCallPart("search_products", args)
        if not isinstance(last, ToolReturnPart):
            prompt = json.loads(last.content)
            assert prompt.get("measurement_target") == (None if first else "chest_cm")
            if not first:
                assert prompt["preview"]["size_label"] == "M"
                assert prompt["preview"]["verdict"] == "ambiguous"
                assert prompt["preview"]["chest_slack_cm"] == 1
            if first:
                change = record_changes({"kind": "weight_loss"})
            else:
                assert prompt["message"] == measurement
                change = record_changes({"kind": "chest_cm", "value": 38,
                                         "answers_current_measurement": True})
            if batch != "separate":
                change.parts.insert(0 if batch == "search_first" else 1, search)
            return change
        if last.tool_name == "record_pet_changes":
            assert batch == "separate"
            return ModelResponse(parts=[search])
        if first:
            assert last.content["previous_chest_cm"] == 40
            assert not last.content["available_ids"]
            assert last.content["needs_check"][0]["size_status"] == "ambiguous"
            answer = {"action": "ask", "measurement_target": "chest_cm", "reply": question}
        else:
            assert str(coat.product_id) in last.content["available_ids"]
            answer = {"action": "results", "product_ids": [str(coat.product_id)]}
        return ModelResponse(parts=[ToolCallPart(info.output_tools[0].name, answer)])

    async def replay():
        nonlocal first
        chat = await chat_store.load_chat(dog.user_id, dog.id, None)
        await chat_store.save_chat(chat, {})
        try:
            for message in ("콩이가 요즘 홀쭉해졌는데 패딩 찾아줘", measurement):
                progress = []
                response = await agent.run_shopping_turn(dog.user_id, ShoppingTurnRequest(
                    pet_id=dog.id, session_id=chat.session_id, message=message,
                    preview=None if first else {"productId": coat.product_id, "sizeLabel": "M"},
                ), model=FunctionModel(respond), on_progress=progress.append)
                expected = [{"kind": "changeChecked", "target": "콩이의 체중 변화"}] if first else [
                    {"kind": "changeChecked", "target": "콩이의 가슴둘레"},
                    {"kind": "catalogChecked", "target": "패딩", "count": 1},
                ]
                assert progress == expected
                assert len(response.table) == 1
                row = response.table[0]
                assert row.cards[0].product_id == coat.product_id
                size = row.fittings[coat.product_id].sizes[0]
                assert row.chest_cm == (40 if first else 38)
                assert size.chest.slack_cm == (1 if first else 3)
                assert size.verdict == ("ambiguous" if first else "fit")
                if first:
                    assert "40cm" in response.reply and "가슴둘레" in response.reply
                    assert row.cards[0].size.status == "ambiguous"
                    assert row.cards[0].bucket == "needs_check"
                    restored = await agent.read_chat_session(dog.user_id, dog.id, chat.session_id)
                    assert restored.table == response.table
                    key = row.key
                else:
                    assert row.key == key
                    assert row.cards[0].size.status == "fit"
                first = False
            assert len(requests) == (6 if batch == "separate" else 4)
            assert response.result.recommended[0].product_id == coat.product_id
            assert dog.chest_cm == 40
        finally:
            async with chat_store._open_store(write=True) as store:
                await store.delete(str(chat.session_id), scope=chat.scope)

    asyncio.run(replay())


def test_remeasurement_keeps_preview_and_direct_pick_when_new_shortlist_changes():
    from app.recommendations import agent

    scope = agent.SearchScope(category_code="clothes", query="조끼")
    worn, picked, other = uuid4(), uuid4(), uuid4()
    table = agent.ShoppingTable(searches={"request:1": scope}, active_key="request:1",
                                candidates={"request:1": [worn, picked, other]},
                                selected={"request:1": [picked]})
    table.remember_search(scope, [], previous_scope=scope, keep_preview=worn)
    assert table.candidates["request:1"] == [worn, picked]
    table.remember_search(scope, [], previous_scope=scope, keep_preview=uuid4())
    assert table.candidates["request:1"] == [picked]


@pytest.mark.parametrize("action", ["results", "reply", "ask"])
@pytest.mark.parametrize("multi", [False, True])
def test_table_keeps_eligible_products_independently_of_chat_picks(
    db, dog, monkeypatch, action, multi,
):
    from app.recommendations import agent
    from app.recommendations.io import chat_store
    from app.recommendations.schemas import ShoppingTurnRequest

    dog.chest_cm = None
    bags = [product_option(db, f"방수 파우치 {i}", category="living", price=1000 + i)
            for i in range(12)]
    coat = product_option(db, "방수 조끼", category="clothes", chest=42)
    food = product_option(db, "사료")
    picks = [bags[2].product_id, bags[1].product_id] if action == "results" else []
    monkeypatch.setattr(agent, "Session", lambda _: nullcontext(db))
    observed = []

    def respond(messages, info):
        searches = [p.content for p in messages[-1].parts if isinstance(p, ToolReturnPart)
                    and p.tool_name == "search_products"]
        if not searches:
            search = {"keywords": "방수", "prefer_cheaper": True}
            if multi:
                return ModelResponse(parts=[
                    ToolCallPart("search_products", {**search, "target": "new"}),
                    ToolCallPart("search_products", {"category": "food", "target": "new"}),
                ])
            return ModelResponse(parts=[ToolCallPart("search_products", search)])

        observed.extend(searches)
        return ModelResponse(parts=[ToolCallPart(info.output_tools[0].name, {
            "action": action, "reply": "방수 상품을 확인했어요.",
            "product_ids": [str(pid) for pid in picks],
        })])

    async def replay():
        chat = await chat_store.load_chat(dog.user_id, dog.id, None)
        await chat_store.save_chat(chat, {})
        try:
            response = await agent.run_shopping_turn(dog.user_id, ShoppingTurnRequest(
                pet_id=dog.id, session_id=chat.session_id, message="방수 상품 찾아줘",
            ), model=FunctionModel(respond))
            assert len(observed[0]["available_ids"]) == 8
            assert [p.product_id for p in response.result.recommended] == picks
            assert [p.product_id for p in response.result.needs_check] == [coat.product_id]
            rows = {r.label: r for r in response.table}
            expected = [bags[2], bags[1], bags[0], *bags[3:]] if picks else bags
            assert [c.product_id for c in rows["방수"].cards] == [
                *(p.product_id for p in expected), coat.product_id,
            ]
            assert not rows["방수"].selected_ids
            if multi:
                assert [c.product_id for c in rows["사료"].cards] == [food.product_id]
            restored = await agent.read_chat_session(dog.user_id, dog.id, chat.session_id)
            assert restored.table == response.table
        finally:
            async with chat_store._open_store(write=True) as store:
                await store.delete(str(chat.session_id), scope=chat.scope)

    asyncio.run(replay())


@pytest.mark.parametrize("action", ["ask", "reply", "urgent"])
def test_completed_search_without_measurements_preserves_only_valid_table_candidates(
    db, dog, monkeypatch, action,
):
    from types import SimpleNamespace

    from app.recommendations import agent

    bags = [product_option(db, f"산책 파우치 {i}", category="living") for i in range(10)]
    cup = product_option(db, "세척컵", category="living")
    monkeypatch.setattr(agent, "Session", lambda _: nullcontext(db))
    context = agent.TurnContext(dog.user_id, dog.id, dog.name, "외출 용품", set(), {})
    turn = agent.ShoppingConversation(context, agent.SearchState(), float("inf"))
    journey = agent.ShoppingTable()
    ctx = SimpleNamespace(deps=turn)

    async def replay():
        await agent.tools.search_products(ctx, agent.SearchRequest(query="파우치"))
        await agent.tools.search_products(ctx, agent.SearchRequest(query="세척컵"))
        output = (
            agent.ShoppingAnswer(action="reply", safety="urgent") if action == "urgent"
            else agent.ShoppingAnswer(action=action, reply="목적을 더 확인할게요.")
        )
        draft = await agent._apply_shopping_answer(turn, output, journey)
        assert draft.result is None
        if action == "urgent":
            assert not journey.searches
            return
        assert set(journey.candidates[journey.active_key]) == {
            *(bag.product_id for bag in bags), cup.product_id,
        }

    asyncio.run(replay())


def test_table_summary_includes_user_selection_outside_model_window(db, dog, monkeypatch):
    from app.recommendations import agent
    from app.recommendations.io import chat_store
    from app.recommendations.schemas import ShoppingTurnRequest

    ids = [product_option(db, f"사료 {i}").product_id for i in range(24)]
    scope = agent.SearchScope(category_code="food", query="사료", budget=30000)
    journey = agent.ShoppingTable(searches={"food": scope}, candidates={"food": ids})
    monkeypatch.setattr(agent, "Session", lambda _: nullcontext(db))
    prompts = []

    def respond(messages, info):
        prompts.append(json.loads(messages[-1].parts[-1].content))
        return ModelResponse(parts=[ToolCallPart(info.output_tools[0].name, {
            "action": "reply", "reply": "선택을 확인했어요.",
        })])

    async def replay():
        chat = await chat_store.load_chat(dog.user_id, dog.id, None)
        await chat_store.save_chat(chat, {"table": journey.model_dump(mode="json")})
        try:
            for selected in [ids[-2:], []]:
                response = await agent.run_shopping_turn(dog.user_id, ShoppingTurnRequest(
                    pet_id=dog.id, session_id=chat.session_id, message="고른 상품 알려줘",
                    selections={"food": [*selected, uuid4()]},
                ), model=FunctionModel(respond))
                assert response.table[0].selected_ids == selected
                assert len(response.table[0].cards) == 24
                prompt = prompts[-1]
                assert len(prompt["table"]) == 8 + len(selected)
                assert [c["name"] for c in prompt["table"] if c["selected"]] == (
                    ["사료 22", "사료 23"] if selected else []
                )
                summary = prompt["table_summary"]["food"]
                assert summary["counts"] == {"recommended": 24}
                assert "기본가 30,000원 이하" in summary["conditions"]

            # 복원 중 대량으로 제외된 상품을 모두 다음 발화에 싣지 않는다.
            response = await agent.run_shopping_turn(dog.user_id, ShoppingTurnRequest(
                pet_id=dog.id, session_id=chat.session_id, message="다시 확인해줘",
                selections={"food": ids[-2:]},
            ), model=FunctionModel(respond))
            assert response.table[0].selected_ids == ids[-2:]
            db.execute(update(ProductOption).where(ProductOption.product_id.in_(ids)).values(stock=0))
            response = await agent.run_shopping_turn(dog.user_id, ShoppingTurnRequest(
                pet_id=dog.id, session_id=chat.session_id, message="고른 상품 있어?",
            ), model=FunctionModel(respond))
            assert not response.table[0].selected_ids
            assert not any(c["selected"] for c in prompts[-1]["table"])
            assert prompts[-1]["table_summary"]["food"]["counts"] == {"excluded": 24}
            assert len(prompts[-1]["table"]) <= 3
        finally:
            async with chat_store._open_store(write=True) as store:
                await store.delete(str(chat.session_id), scope=chat.scope)

    asyncio.run(replay())


def test_regular_selections_are_validated_before_chat_and_restored(db, dog, monkeypatch, caplog):
    from app.recommendations import agent
    from app.recommendations.io import chat_store
    from app.recommendations.policies.shopping_table.rows import ShoppingTable
    from app.recommendations.schemas import ShoppingTurnRequest

    caplog.set_level("INFO", logger=agent.logger.name)
    food = product_option(db, "연어")
    monkeypatch.setattr(agent, "Session", lambda _: nullcontext(db))
    seen = []

    def respond(messages, info):
        prompt = json.loads(messages[-1].parts[-1].content)
        seen.append(prompt["table"][0]["selected"])
        return ModelResponse(parts=[ToolCallPart(info.output_tools[0].name, {
            "action": "reply", "reply": "확인했어요.",
        })])

    async def replay():
        chat = await chat_store.load_chat(dog.user_id, dog.id, None)
        table = ShoppingTable(
            searches={"food": agent.SearchScope(category_code="food", query="연어")},
            candidates={"food": [food.product_id]},
        )
        await chat_store.save_chat(chat, {"table": table.model_dump(mode="json")})
        try:
            for n, (choices, expected) in enumerate([
                ({"food": food.product_id}, food.product_id), (None, food.product_id),
                ({"food": food.product_id, "stale-key": uuid4()}, food.product_id),
                ({}, None), ({"food": uuid4(), "stock": food.product_id}, None),
            ], 1):
                await agent.run_shopping_turn(dog.user_id, ShoppingTurnRequest(
                    pet_id=dog.id, session_id=chat.session_id, message="고른 상품 확인",
                    selections=choices,
                ), model=FunctionModel(respond))
                restored = await agent.read_chat_session(dog.user_id, dog.id, chat.session_id)
                assert len(restored.messages) == 2 * n
                assert restored.table[0].selected_id == expected
                assert seen[-1] == bool(expected)
            assert caplog.text.count("ignored_selection_keys=1") == 2
            assert "stale-key" not in caplog.text
        finally:
            async with chat_store._open_store(write=True) as store:
                await store.delete(str(chat.session_id), scope=chat.scope)

    asyncio.run(replay())


def test_many_regular_picks_are_restored_and_only_unfit_ones_are_dropped(db, dog, monkeypatch):
    from app.recommendations import agent
    from app.recommendations.io import chat_store
    from app.recommendations.policies.shopping_table.rows import ShoppingTable
    from app.recommendations.schemas import ShoppingTurnRequest

    first, second = product_option(db, "연어"), product_option(db, "연어")
    ids = [first.product_id, second.product_id]
    monkeypatch.setattr(agent, "Session", lambda _: nullcontext(db))
    seen = []

    def respond(messages, info):
        prompt = json.loads(messages[-1].parts[-1].content)
        seen.append(sum(card["selected"] for card in prompt["table"]))
        return ModelResponse(parts=[ToolCallPart(info.output_tools[0].name, {
            "action": "reply", "reply": "확인했어요.",
        })])

    async def replay():
        chat = await chat_store.load_chat(dog.user_id, dog.id, None)
        table = ShoppingTable(
            searches={"food": agent.SearchScope(category_code="food", query="연어")},
            candidates={"food": ids},
        ).model_dump(mode="json")
        # 하나만 저장하던 때의 대화
        await chat_store.save_chat(chat, {"table": {**table, "selected": {"food": str(ids[0])}}})
        try:
            restored = await agent.read_chat_session(dog.user_id, dog.id, chat.session_id)
            assert restored.table[0].selected_ids == ids[:1]
            for choices, expected in [
                ({"food": [*ids, ids[0], uuid4()]}, ids), (None, ids),
                ({"food": ids[1]}, ids[1:]), ({"food": []}, []),
            ]:
                await agent.run_shopping_turn(dog.user_id, ShoppingTurnRequest(
                    pet_id=dog.id, session_id=chat.session_id, message="고른 상품 확인",
                    selections=choices,
                ), model=FunctionModel(respond))
                restored = await agent.read_chat_session(dog.user_id, dog.id, chat.session_id)
                assert restored.table[0].selected_ids == expected
                assert restored.table[0].selected_id == (expected[-1] if expected else None)
                assert seen[-1] == len(expected)
        finally:
            async with chat_store._open_store(write=True) as store:
                await store.delete(str(chat.session_id), scope=chat.scope)

    asyncio.run(replay())


def test_chat_records_weight_and_restores_cards_with_edited_measurement(db, dog, monkeypatch):
    from datetime import datetime

    from app.pet_changes.schemas import ChangeInput
    from app.pet_changes.service import add_change, read_changes
    from app.pets.service import KST
    from app.recommendations import agent
    from app.recommendations.io import chat_store
    from app.recommendations.policies.shopping_table.rows import ShoppingTable
    from app.recommendations.schemas import ShoppingTurnRequest

    coat = product_option(db, "패딩", category="clothes", chest=42, tags=["padded_jacket"])
    monkeypatch.setattr(agent, "Session", lambda _: nullcontext(db))

    def respond(messages, info):
        last = last_tool_result_or_prompt(messages)
        assert "record_pet_changes" in {t.name for t in info.function_tools}
        if not isinstance(last, ToolReturnPart):
            prompt = json.loads(last.content)
            if prompt["message"] == "요즘 홀쭉해졌어":
                return record_changes({"kind": "weight_loss"})
            if not prompt.get("measurement_target"):
                return record_changes({"kind": "chest_cm", "value": 38,
                                       "corrects_value": 50})
            assert "pet_changes" not in prompt
            assert prompt["measurement_target"] == "chest_cm"
            return record_changes({"kind": "chest_cm", "value": 38,
                                   "answers_current_measurement": True})
        assert last.content["remeasure"] == ([] if last.content["chest_cm"] == 38 else ["chest_cm"])
        return ModelResponse(parts=[ToolCallPart(info.output_tools[0].name, {
            "action": "ask",
            "measurement_target": "chest_cm" if last.content["remeasure"] else None,
            "reply": "다시 재 주시겠어요?",
        })])

    async def replay():
        chat = await chat_store.load_chat(dog.user_id, dog.id, None)
        sid = chat.session_id
        table = ShoppingTable(
            searches={"coat": agent.SearchScope(category_code="clothes", query="패딩")},
            candidates={"coat": [coat.product_id]}, selected={"coat": [coat.product_id]},
        )
        await chat_store.save_chat(chat, {"table": table.model_dump(mode="json")})
        try:
            waiting = await agent.run_shopping_turn(dog.user_id, ShoppingTurnRequest(
                pet_id=dog.id, session_id=sid, message="요즘 홀쭉해졌어",
            ), model=FunctionModel(respond))
            assert waiting.measurements.chest_cm is None
            assert waiting.table[0].previous_chest and waiting.table[0].chest_cm == 40
            assert (await agent.read_chat_session(dog.user_id, dog.id, sid)).measurements == (
                waiting.measurements
            )
            change, = read_changes(db, dog.user_id, dog.id, sid).changes
            assert change.kind == "weight_loss" and not change.is_saved
            assert change.quote == "요즘 홀쭉해졌어"
            measured = await agent.run_shopping_turn(dog.user_id, ShoppingTurnRequest(
                pet_id=dog.id, session_id=sid, message="38",
            ), model=FunctionModel(respond))
            assert measured.session_id == waiting.session_id == sid
            pending = read_changes(db, dog.user_id, dog.id, sid)
            assert sorted(c.kind for c in pending.changes) == ["chest_cm", "weight_loss"]
            assert not pending.remeasure
            resumed = await agent.read_chat_session(dog.user_id, dog.id, sid)
            assert resumed.measurements.chest_cm == measured.measurements.chest_cm == 38
            assert resumed.table == measured.table
            assert resumed.table[0].cards[0].bucket == "recommended"
            messages = [m.text for m in resumed.messages if m.role == "user"]
            assert messages == ["요즘 홀쭉해졌어", "38"]

            for chest in (38, 50):
                add_change(db, dog.user_id, dog.id, ChangeInput(
                    session_id=sid, kind="chest_cm", value=chest, quote=f"{chest}cm",
                    happened_on=datetime.now(KST).date(),
                ))
                result = await agent.read_chat_session(dog.user_id, dog.id, sid)
                assert result.measurements.chest_cm == chest
                assert (result.table[0].cards[0].bucket == "recommended") == (chest == 38)
            assert result.table[0].selected_id is None
            # 카드에서 입력한 실측을 대화로 정정해도 측정일과 복원 후 판정은 유지된다.
            corrected = await agent.run_shopping_turn(dog.user_id, ShoppingTurnRequest(
                pet_id=dog.id, session_id=sid, message="가슴둘레는 38cm로 정정할게",
            ), model=FunctionModel(respond))
            restored = await agent.read_chat_session(dog.user_id, dog.id, sid)
            assert corrected.table == restored.table
            assert corrected.measurements == restored.measurements
            assert restored.measurements.chest_cm == 38
            assert restored.table[0].chest_cm == 38 and not restored.table[0].previous_chest
            assert not read_changes(db, dog.user_id, dog.id, sid).remeasure
            assert dog.chest_cm == 40
            chat = await chat_store.load_chat(dog.user_id, dog.id, sid)
            # 첫 검색 → 체중 변화 → 현재 실측 → 카드 수정 → 발화 정정.
            # 다음 턴 시작 시 같은 값이 다시 들어가지 않아야 한다.
            profiles = [json.loads(p.text) for m in chat.conversation.messages for p in m.parts
                        if isinstance(p, StatePart) and p.key == "profile"]
            assert [(p["chest_cm"], p["remeasure"]) for p in profiles] == [
                (40, []), (None, ["chest_cm"]), (38, []), (50, []), (38, []),
            ]
            histories = [json.loads(p.text) for m in chat.conversation.messages for p in m.parts
                         if isinstance(p, StatePart) and p.key == "previous_changes" and p.text]
            assert histories[0] == [{"kind": "weight_loss", "is_saved": False}]
            assert any(c.get("value") == 50 for c in histories[-1])
        finally:
            async with chat_store._open_store(write=True) as store:
                await store.delete(str(sid), scope=chat.scope)

    asyncio.run(replay())


def test_unrelated_option_and_other_owners_pet_cannot_start_search(db, dog):
    from fastapi import HTTPException

    from app.recommendations.policies.stock_replacement.candidates import find_stock_alternatives

    original = product_option(db, "성견용 1kg", stock=0)
    other = product_option(db, "성견용 2kg", stock=0)
    product_option(db, "성견용 연어 1kg")
    assert not find_stock_alternatives(db, dog.user_id, dog.id, original.product_id, other.id)
    with pytest.raises(HTTPException) as error:
        find_stock_alternatives(db, uuid4(), dog.id, original.product_id, original.id)
    assert error.value.status_code == 404


def test_unverified_clothing_without_size_never_becomes_recommended(db, dog):
    original = product_option(db, "패딩", category="clothes", stock=0,
                              tags=["padded_jacket"], chest=44)
    product_option(db, "패딩 신발", category="clothes", tags=["padded_jacket", "shoes"])
    assert all(c.product.bucket != "recommended" for c in search(db, dog, original))


@pytest.mark.parametrize("case", [
    "missing", "outdoor_missing", "measured", "shoes_only", "empty",
    "allergy", "multi_allergy", "many", "no_question", "multi_no_question",
])
def test_warm_clothing_search_distinguishes_measurement_from_no_clothing(
    db, dog, monkeypatch, case,
):
    from app.recommendations import agent
    from app.recommendations.io import chat_store
    from app.recommendations.schemas import ShoppingTurnRequest

    dog.chest_cm = 36 if case == "measured" else None
    coat = None if case in {"shoes_only", "empty"} else product_option(
        db, "방한 조끼", category="outdoor" if case == "outdoor_missing" else "clothes",
        tags=["cold_protection"], chest=40,
    )
    if case != "empty":
        product_option(db, "방한 신발", category="clothes", tags=["cold_protection", "shoes"])
    if case == "many":
        for index in range(4):
            product_option(db, f"방한 코트 {index}", category="clothes",
                           tags=["cold_protection"], chest=40)
    monkeypatch.setattr(agent, "Session", lambda _: nullcontext(db))
    observation = {}
    measuring = False

    def respond(messages, info):
        assert "[품절 교체]" not in info.instructions
        assert {tool.name for tool in info.function_tools} == {
            "record_pet_changes", "search_products", "product_detail",
        }
        for part in messages[-1].parts:
            if isinstance(part, ToolReturnPart) and part.tool_name == "search_products":
                observation.update(part.content)
                ids = [str(coat.product_id)] if case == "measured" or measuring else []
                if case == "missing" and not measuring:
                    return ModelResponse(parts=[ToolCallPart(info.output_tools[0].name, {
                        "action": "ask", "measurement_target": "chest_cm",
                    })])
                return ModelResponse(parts=[ToolCallPart(info.output_tools[0].name, {
                    "action": "reply" if case == "no_question" else "results",
                    "reply": "방한 옷을 확인했어요.",
                    "product_ids": ids,
                    "measurement_target": (
                        "chest_cm" if not measuring and case in {
                            "outdoor_missing", "allergy", "multi_allergy", "shoes_only",
                        } else None
                    ),
                })])
        if measuring:
            change = record_changes({
                "kind": "chest_cm", "value": 36, "answers_current_measurement": True,
            })
            change.parts.append(ToolCallPart("search_products", {}))
            return change
        scope = {"keywords": "조끼"} if case == "outdoor_missing" else {"category": "clothes"}
        search_request = {
            **scope,
            "conditions": [
                {"kind": "product_tag", "value": "cold_protection", "priority": "preferred",
                 "negated": False},
            ],
        }
        if case in {"multi_allergy", "multi_no_question"}:
            search_request["target"] = "new"
        calls = [ToolCallPart("search_products", search_request)]
        if case in {"multi_allergy", "multi_no_question"}:
            calls.append(ToolCallPart("search_products", {"target": "new", "category": "food"}))
        if case in {"allergy", "multi_allergy"}:
            calls[:0] = record_changes({"kind": "allergy", "name": "연어"}).parts
        return ModelResponse(parts=calls)

    async def replay():
        nonlocal measuring
        chat = await chat_store.load_chat(dog.user_id, dog.id, None)
        await chat_store.save_chat(chat, {})
        try:
            message = "더 따뜻한 옷 찾아줘"
            if case == "allergy":
                message = "연어 알레르기가 있어. 더 따뜻한 옷 찾아줘"
            if case == "multi_allergy":
                message = "연어 알레르기가 있어. 더 따뜻한 옷이랑 사료 각각 찾아줘"
            if case == "multi_no_question":
                message = "더 따뜻한 옷이랑 사료 각각 찾아줘. 치수는 아직 못 재."
            response = await agent.run_shopping_turn(dog.user_id, ShoppingTurnRequest(
                pet_id=dog.id, session_id=chat.session_id, message=message,
            ), model=FunctionModel(respond))
            cards = [(c.product_id, c.bucket) for row in response.table for c in row.cards]
            saved = await chat_store.load_chat(dog.user_id, dog.id, chat.session_id)
            if case in {"no_question", "multi_no_question", "shoes_only"}:
                assert not saved.metadata.get("asked_measurement")
                assert _INITIAL_CHEST_QUESTION not in response.reply
            if case in {"no_question", "multi_no_question"}:
                assert cards == [(coat.product_id, "needs_check")]
                assert not response.result.recommended
                return
            if case in {"allergy", "multi_allergy"}:
                assert cards == [(coat.product_id, "needs_check")]
                assert "연어 알레르기" in response.reply
                assert response.reply.count(_INITIAL_CHEST_QUESTION) == 1
                return
            if case == "many":
                restored = await agent.read_chat_session(dog.user_id, dog.id, chat.session_id)
                immediate_ids = [card.product_id for card in response.result.needs_check]
                restored_ids = [card.product_id for row in restored.table for card in row.cards]
                assert immediate_ids == restored_ids and len(immediate_ids) == 3
                assert len(observation["awaiting_measurement"]) == 3
                return
            if case in {"missing", "outdoor_missing"}:
                assert observation.get("awaiting_measurement") == [
                    {"name": "방한 조끼", "missing": "chest_cm"},
                ]
                assert cards == [(coat.product_id, "needs_check")]
                assert not response.result.recommended
                assert response.reply.count(_INITIAL_CHEST_QUESTION) == 1
                assert saved.metadata.get("asked_measurement") == "chest_cm"
                restored = await agent.read_chat_session(dog.user_id, dog.id, chat.session_id)
                restored_cards = [(c.product_id, c.bucket)
                                  for row in restored.table for c in row.cards]
                assert restored_cards == cards
                measuring = True
                resumed = await agent.run_shopping_turn(dog.user_id, ShoppingTurnRequest(
                    pet_id=dog.id, session_id=chat.session_id, message="36cm야",
                ), model=FunctionModel(respond))
                assert [(c.product_id, c.bucket) for row in resumed.table for c in row.cards] == [
                    (coat.product_id, "recommended"),
                ]
            elif case == "measured":
                assert cards == [(coat.product_id, "recommended")]
            else:
                assert not cards
            if case not in {"missing", "outdoor_missing"}:
                assert "awaiting_measurement" not in observation
                assert "가슴둘레" not in response.reply
        finally:
            async with chat_store._open_store(write=True) as store:
                await store.delete(str(chat.session_id), scope=chat.scope)

    asyncio.run(replay())


def test_direct_selection_replaces_offer_and_requires_current_prices(
    db, dog, monkeypatch, approval_messages,
):
    from app.recommendations import agent
    from app.recommendations.io import chat_store
    from app.recommendations.schemas import ShoppingTurnRequest

    source = product_option(db, "전연령 원본 1kg", stock=0)
    first = product_option(db, "전연령 연어 1kg")
    other = product_option(db, "전연령 다른 사료 1kg", extra=1000)
    monkeypatch.setattr(agent, "Session", lambda _: nullcontext(db))

    async def replay():
        sid = await agent.prepare_stock_chat(dog.user_id, dog.id, source.product_id, source.id, 2)

        async def send(message, **kwargs):
            return await agent.run_shopping_turn(dog.user_id, ShoppingTurnRequest(
                pet_id=dog.id, session_id=sid, message=message, **kwargs,
            ))

        try:
            viewed = await send("후보 보기")
            assert viewed.replacement.option_id == first.id
            chat = await chat_store.load_chat(dog.user_id, dog.id, sid)
            await chat_store.save_chat(chat, {**chat.metadata, "asked_chest": True})
            picked = await send("선택", selection={"key": "stock", "productId": other.product_id})
            after = await chat_store.load_chat(dog.user_id, dog.id, sid)
            assert not after.metadata.get("asked_chest")
            assert picked.replacement and not picked.replacement.approved
            assert approval_messages == ["후보 보기"]
            assert picked.replacement.option_id == other.id
            assert picked.table[0].selected_option_id == other.id
            assert "56,000원 → 58,000원" in picked.reply

            source.extra_price = 500
            db.flush()
            changed = await send("응")
            assert not changed.replacement.approved
            assert "57,000원 → 58,000원" in changed.reply
            accepted = await send("응")
            assert accepted.replacement.approved and accepted.replacement.option_id == other.id
            cleared = await send("해제", selection={"key": "stock", "productId": None})
            assert cleared.replacement is None and cleared.table[0].selected_id is None
            assert approval_messages == ["후보 보기", "응", "응"]
        finally:
            async with chat_store._open_store(write=True) as store:
                await store.delete(str(sid), scope=f"{dog.user_id}:{dog.id}")

    asyncio.run(replay())


def test_table_selection_survives_stale_approval_and_restore(
    db, dog, monkeypatch, approval_messages,
):
    from pydantic_ai.conversation_store import ConversationConflict

    from app.recommendations import agent
    from app.recommendations.io import chat_store
    from app.recommendations.schemas import ShoppingTurnRequest

    source = product_option(db, "전연령 1kg", stock=0)
    salmon = product_option(db, "전연령 연어 1kg")
    monkeypatch.setattr(agent, "Session", lambda _: nullcontext(db))

    async def replay():
        sid = await agent.prepare_stock_chat(dog.user_id, dog.id, source.product_id, source.id, 2)

        async def send(message, **kwargs):
            return await agent.run_shopping_turn(dog.user_id, ShoppingTurnRequest(
                pet_id=dog.id, session_id=sid, message=message, **kwargs,
            ))

        # 승인 응답을 저장하기 직전에 같은 대화의 직접 선택이 먼저 저장된다.
        async def select_before_approval(chat, message, *args, **kwargs):
            nonlocal picked
            if message == "응":
                picked = await send(
                    "상품 선택", selection={"key": "stock", "productId": salmon.product_id},
                )
            await chat_store.store_turn(chat, message, *args, **kwargs)

        picked = None
        try:
            viewed = await send("후보 보기")
            assert viewed.table[0].selected_id is None
            monkeypatch.setattr(execution, "store_turn", select_before_approval)
            with pytest.raises(ConversationConflict):
                await send("응")

            assert approval_messages == ["후보 보기", "응"]
            assert picked and picked.session_id == viewed.session_id == sid
            assert picked.table[0].selected_id == salmon.product_id
            assert picked.table[0].quantity == 2
            restored = await agent.read_chat_session(dog.user_id, dog.id, sid)
            assert restored.table == picked.table
            assert restored.replacement and not restored.replacement.approved
            assert restored.replacement.approval_id is None
            assert restored.messages[-2].text == "상품 선택"
            assert "응" not in [m.text for m in restored.messages]
            salmon.stock = 0
            db.flush()
            restored = await agent.read_chat_session(dog.user_id, dog.id, sid)
            assert all(row.selected_id is None for row in restored.table)
        finally:
            async with chat_store._open_store(write=True) as store:
                await store.delete(str(sid), scope=f"{dog.user_id}:{dog.id}")

    asyncio.run(replay())


def test_stock_purchase_limits_are_derived_from_search_metadata():
    from app.recommendations import agent
    from app.recommendations.io.chat_store import turn_metadata

    stock = agent.StockSearch(product_id=uuid4(), option_id=uuid4(), quantity=1)
    state = agent.SearchState(ingredient_limits=["닭"])
    context = agent.TurnContext(uuid4(), uuid4(), "콩이", "", set(), {})
    turn = agent.ShoppingTurn(context, state, 0, stock=stock)
    restored = agent._load_journey(turn_metadata(turn, stock, agent.TurnDraft("")))
    assert restored.allergies == ["닭"]
    saved = turn_metadata(turn, restored, agent.TurnDraft(""))
    assert saved["ingredient_limits"] == ["닭"]
    assert not saved["stock"].get("allergies")
    saved["stock"]["allergies"] = ["연어"]
    turn.stock = agent._load_journey(saved)
    assert set(turn.stock.allergies) == {"닭", "연어"}
    scope = agent.SearchScope(category_code="food", query="")
    agent.prepare_evaluation(turn, turn.search, scope)
    assert set(scope.excluded_ingredients) == {"닭", "연어"}


def test_stock_correction_uses_change_card_and_preserves_purchase_limits(db, dog, monkeypatch):
    from types import SimpleNamespace

    from app.pets.schemas import Allergy
    from app.recommendations import agent

    monkeypatch.setattr(agent, "Session", lambda _: nullcontext(db))
    pet = agent.get_pet(db, dog.user_id, dog.id).model_copy(
        update={"allergies": [Allergy(name="닭")], "allergy_status": "has"},
    )
    context = agent.TurnContext(dog.user_id, dog.id, dog.name, "그게 아니라 오리야", set(), {},
                                session_pet=pet)
    stock = agent.StockSearch(product_id=uuid4(), option_id=uuid4(), quantity=1)
    state = agent.SearchState(ingredient_limits=["닭"])
    turn = agent.ShoppingConversation(context, state, 0, stock=stock, session_id=uuid4())
    tools = shopping_change_tools(session_factory=lambda: agent.Session)
    result = asyncio.run(tools.record_pet_changes(
        SimpleNamespace(deps=turn), [ReportedChange(kind="allergy", name="오리")], "닭",
    ))
    assert result["allergy_correction"]["status"] == "confirmation_required"
    assert set(result["allergies"]) == {"닭", "오리"}
    answer = asyncio.run(agent._apply_shopping_answer(
        turn, agent.ShoppingAnswer(action="reply", stock_action="accept"), stock,
    ))
    assert "제한 풀기" in answer.reply and not stock.approved and not stock.pending
    assert turn.state.retained_ingredients() == ["닭"]


def test_allergy_correction_needs_confirmation_and_keeps_other_limits(db, dog, monkeypatch):
    from app.recommendations import agent
    from app.recommendations.policies.search_conditions.scope import TurnContext
    from app.recommendations.policies.stock_replacement.candidates import StockSearch

    db.merge(IngredientAlias(alias="오리", ingredient_code="duck"))
    source = product_option(db, "전연령 사료 1kg", stock=0)
    product_option(db, "전연령 닭 1kg", ingredient="chicken")
    monkeypatch.setattr(agent, "Session", lambda _: nullcontext(db))
    stock = StockSearch(product_id=source.product_id, option_id=source.id, quantity=1,
                        allergies=["닭", "연어"])
    # 이전 계약에서 이미 해제 확인을 요청한 세션도 이어갈 수 있다.
    stock.pending = "correction"
    stock.correction = "닭"
    answer = agent._stock_reply(
        TurnContext(dog.user_id, dog.id, dog.name, "응", set(), {}), stock,
        agent.ShoppingAnswer(action="reply", stock_action="accept"),
    )
    assert stock.allergies == ["연어"] and stock.approved is None
    assert "바꿀까요" in answer.reply


def required_ingredient(name, *, negated=False):
    return {"kind": "ingredient", "priority": "required", "negated": negated,
            "value": name, "quote": name}


@pytest.mark.parametrize(("message", "args", "allergy", "expected"), [
    ("연어로 바꿔줘", {"replace_ingredients": True, "conditions": [required_ingredient("연어")]},
     None, ["연어"]),
    ("연어도 들어간 걸로", {"conditions": [required_ingredient("연어")]},
     None, ["닭고기", "연어"]),
    ("원료는 상관없어", {"replace_ingredients": True}, None, []),
    # 사전에서 같은 원료로 읽는 다른 이름도 함께 푼다.
    ("닭은 빼줘", {"conditions": [required_ingredient("닭", negated=True)]}, None, []),
    ("알레르기가 있대", {}, "닭", []),
])
def test_required_ingredient_can_be_replaced_or_excluded(
    db, dog, monkeypatch, message, args, allergy, expected,
):
    from types import SimpleNamespace

    from app.pets.schemas import Allergy
    from app.pets.service import get_pet
    from app.recommendations import agent

    salmon = product_option(db, "연어 사료")
    product_option(db, "닭 사료", ingredient="chicken")
    monkeypatch.setattr(agent, "Session", lambda _: nullcontext(db))
    pet = get_pet(db, dog.user_id, dog.id)
    if allergy:
        pet = pet.model_copy(update={
            "allergy_status": "has", "allergies": [Allergy(name=allergy, code="chicken")],
        })
    context = agent.TurnContext(dog.user_id, dog.id, dog.name, message, set(),
                                {"food": "사료"}, session_pet=pet)
    turn = agent.ShoppingTurn(context, agent.SearchState(scope=agent.SearchScope(
        category_code="food", query="", required_ingredients=["닭고기"],
    )), float("inf"))
    observed = asyncio.run(agent.tools.search_products(
        SimpleNamespace(deps=turn), agent.SearchRequest(**args),
    ))
    assert turn.state.scope.required_ingredients == expected
    if expected != ["닭고기", "연어"]:
        assert str(salmon.product_id) in observed["available_ids"]


@pytest.mark.parametrize("names", [("사료", "조끼"), ("조끼", "사료")])
def test_items_share_exclusions_and_reuse_rows_when_searched_again(db, dog, monkeypatch, names):
    from app.recommendations import agent
    from app.recommendations.io import chat_store
    from app.recommendations.schemas import ShoppingTurnRequest

    product_option(db, "조끼", category="clothes", chest=42)
    product_option(db, "사료")
    monkeypatch.setattr(agent, "Session", lambda _: nullcontext(db))
    codes = {"사료": "food", "조끼": "clothes"}
    keys = {}

    def respond(messages, info):
        found = [part.content for part in messages[-1].parts
                 if isinstance(part, ToolReturnPart) and part.tool_name == "search_products"]
        if found:
            return ModelResponse(parts=[ToolCallPart(info.output_tools[0].name, {
                "action": "results", "reply": "조건에 맞아요.",
                "product_ids": [pid for item in found for pid in item["available_ids"]],
            })])
        return ModelResponse(parts=[ToolCallPart("search_products", {
            "target": keys.get(name, "new"), "category": None if keys else codes[name],
            "keywords": name,
            "conditions": [required_ingredient("닭", negated=True)] if name == "사료" else [],
        }) for name in names])

    async def replay():
        chat = await chat_store.load_chat(dog.user_id, dog.id, None)
        await chat_store.save_chat(chat, {})
        try:
            for _ in range(2):
                response = await agent.run_shopping_turn(dog.user_id, ShoppingTurnRequest(
                    pet_id=dog.id, session_id=chat.session_id,
                    message=f"{names[0]}랑 {names[1]} 찾아줘. 닭은 빼줘",
                ), model=FunctionModel(respond))
                assert sorted(row.label for row in response.table) == ["사료", "조끼"]
                keys.update({row.label: row.key for row in response.table})
            saved = await chat_store.load_chat(dog.user_id, dog.id, chat.session_id)
            assert agent.SearchState.model_validate(saved.metadata).retained_ingredients() == ["닭"]
        finally:
            async with chat_store._open_store(write=True) as store:
                await store.delete(str(chat.session_id), scope=chat.scope)

    asyncio.run(replay())


def test_same_turn_items_with_identical_scope_keep_separate_rows(dog):
    from app.recommendations import agent
    from app.recommendations.schemas import RecommendationResultView

    context = agent.TurnContext(dog.user_id, dog.id, dog.name, "산책 옷이랑 비옷", set(), {})
    turn = agent.ShoppingTurn(context, agent.SearchState(), float("inf"))
    for name in ("산책 옷", "비옷"):
        turn.items[name] = agent.ItemSearch(
            agent.SearchState(scope=agent.SearchScope(category_code="clothes", query="")),
            answer=agent.TurnDraft("", result=RecommendationResultView(pet_id=dog.id)),
        )
    journey = agent.ShoppingTable(
        searches={"request:1": agent.SearchScope(category_code="food", query="")},
        candidates={"request:1": []}, active_key="request:1",
    )
    output = agent.ShoppingAnswer(action="results", reply="보류할게요.")
    _finish_items(turn, output, journey)
    assert list(journey.searches) == ["request:1", "request:2", "request:3"]
    turn.items = dict(zip(["request:2", "request:3"], turn.items.values(), strict=True))
    for key, item in turn.items.items():
        item.saved_key = key
    _finish_items(turn, output, journey)
    assert list(journey.searches) == ["request:1", "request:2", "request:3"]


def test_registered_shopping_alias_is_exact_and_preserves_catalog_filters(db, dog):
    from app.products.service import list_products
    from app.recommendations.policies.product_suitability import evaluate_shopping_turn
    from app.recommendations.policies.search_conditions.scope import SearchScope
    from app.seller.models import SellerProductConfig, SellerStore

    vest = product_option(db, "방한 조끼", category="clothes", chest=42, price=39000)
    product_option(db, "산책 조끼", category="clothes", chest=42)
    seller = SellerStore(store_name="별칭 테스트")
    db.add(seller)
    db.flush()
    db.add(SellerProductConfig(
        product_id=vest.product_id, store_id=seller.id, sale_status="on_sale",
        search_keywords=["패딩 베스트", "임의 검색어"],
    ))
    db.flush()

    def picks(query="패딩 베스트", **conditions):
        scope = SearchScope(category_code="", query=query).model_copy(update=conditions)
        result = evaluate_shopping_turn(db, dog.user_id, dog.id, scope)
        return [card.product_id for card in result.recommended]

    assert picks() == [vest.product_id]
    assert picks(query="", exploration_query="패딩 베스트") == [vest.product_id]
    assert not picks(budget=30000)
    assert not picks(category_code="hygiene")
    assert not picks("패딩베스트")
    assert not picks("임의 검색어")
    assert list_products(db, 1, "패딩 베스트", "", "latest").total == 0


@pytest.mark.parametrize("shared", [False, True])
def test_recommendations_are_bound_to_each_item_through_selection_and_restore(
    db, dog, monkeypatch, shared,
):
    from fastapi import HTTPException

    from app.recommendations import agent
    from app.recommendations.io import chat_store
    from app.recommendations.schemas import ShoppingTurnRequest, TableSelection

    cup = product_option(db, "발 세척컵", category="living", price=9000).product_id
    brush = product_option(db, "발 세척컵 교체용 솔", category="hygiene", price=4000).product_id
    monkeypatch.setattr(agent, "Session", lambda _: nullcontext(db))
    right_keywords = "발 세척컵" if shared else "교체용 솔"
    right_product = cup if shared else brush
    base = ShoppingTurnRequest(pet_id=dog.id, message="두 품목 찾아줘")
    retries = []

    def model(searches, output, *, ambiguous_product=None):
        def respond(messages, info):
            from pydantic_ai.messages import is_retry

            for part in messages[-1].parts:
                if is_retry(part):
                    retries.append(str(part.content))
                    return ModelResponse(parts=[ToolCallPart(info.output_tools[0].name, output)])
            observations = [
                part.content for part in messages[-1].parts
                if isinstance(part, ToolReturnPart) and part.tool_name == "search_products"
            ]
            if not observations:
                return ModelResponse(parts=[
                    ToolCallPart("search_products", args) for args in searches
                ])
            if ambiguous_product:
                return ModelResponse(parts=[ToolCallPart(info.output_tools[0].name, {
                    "product_ids": [str(ambiguous_product)],
                })])
            return ModelResponse(parts=[ToolCallPart(info.output_tools[0].name, output)])
        return FunctionModel(respond)

    async def replay():
        chat = await chat_store.load_chat(dog.user_id, dog.id, None)
        await chat_store.save_chat(chat, {})
        payload = base.model_copy(update={"session_id": chat.session_id})
        try:
            initial = await agent.run_shopping_turn(dog.user_id, payload, model=model(
                [{"target": "new", "keywords": "발 세척컵"},
                 {"target": "new", "keywords": right_keywords}],
                {"action": "results", "item_picks": [
                    {"item_key": "item:1", "product_ids": [str(cup)]},
                    {"item_key": "item:2", "product_ids": [str(right_product)]},
                ]}, ambiguous_product=right_product,
            ))
            assert len(retries) == 1 and "item_picks" in retries[0]
            left, right = initial.table
            # ‘발 세척컵’에는 교체용 솔도 검색된다. 대화 추천은 품목별 선택으로 한정한다.
            assert {card.product_id for card in left.cards} == {cup, brush}
            assert {card.product_id for card in right.cards} == (
                {cup, brush} if shared else {brush}
            )
            assert [c.product_id for c in initial.result.recommended] == (
                [cup] if shared else [cup, brush]
            )
            assert left.cards[0].product_id == cup
            assert right.cards[0].product_id == right_product

            def select_at(key, product_id):
                return agent.run_shopping_turn(dog.user_id, payload.model_copy(update={
                    "message": "선택", "selection": TableSelection(key=key, product_id=product_id),
                }))

            picked = await select_at(left.key, brush)
            assert picked.table[0].selected_ids == [brush]
            assert picked.table[0].cards[0].product_id == cup
            if not shared:
                with pytest.raises(HTTPException) as rejected:
                    await select_at(right.key, cup)
                assert rejected.value.status_code == 409
            await select_at(left.key, cup)
            await select_at(right.key, right_product)

            restored = await agent.read_chat_session(dog.user_id, dog.id, chat.session_id)
            assert [row.selected_ids for row in restored.table] == [[cup], [right_product]]
            changed = await agent.run_shopping_turn(dog.user_id, payload, model=model(
                [{"target": right.key, "conditions": [{
                    "kind": "budget", "value": "3000", "priority": "required", "negated": False,
                }]}], {"action": "results", "reply": "예산 내 상품이 없어요."},
            ))
            restored = await agent.read_chat_session(dog.user_id, dog.id, chat.session_id)
            assert changed.table == restored.table
            assert {row.key: row.selected_ids for row in restored.table} == {
                left.key: [cup], right.key: [],
            }
        finally:
            async with chat_store._open_store(write=True) as store:
                await store.delete(str(chat.session_id), scope=chat.scope)

    asyncio.run(replay())


@pytest.mark.parametrize(("label", "display"), [
    ("A/S 키트", "A/S 키트"),
    ("산책-하네스(소형)", "산책-하네스(소형)"),
    ("가" * 30, "가" * 30),
    ("가" * 31, "가" * 29 + "…"),
    ("- /()", None),
    ("담요\n다른 문장", None),
    ("담요를 챙길까요?", None),
])
def test_guidance_formats_item_names_without_changing_the_search(label, display):
    from app.recommendations import agent
    from app.recommendations.io.search_result import publish_search_guidance
    from app.recommendations.schemas import RecommendationResultView
    from app.recommendations.turn_state import ItemSearch

    events = []
    context = agent.TurnContext(uuid4(), uuid4(), "콩이", "여행 준비", set(), {})
    turn = agent.ShoppingTurn(context, agent.SearchState(), 0, on_progress=events.append)
    for key, query, name in [("item:1", "물그릇", "물그릇"), ("item:2", "", label)]:
        scope = agent.SearchScope(category_code="", query=query, item_label=name)
        turn.items[key] = ItemSearch(
            agent.SearchState(scope=scope), agent.TurnDraft("", result=RecommendationResultView()),
        )
        publish_search_guidance(turn)

    expected = f"먼저 살펴볼 품목: 물그릇, {display}." if display else ""
    assert turn.guidance == expected
    assert events == ([{"kind": "guidance", "text": expected}] if display else [])
    assert turn.items["item:2"].state.scope.item_label == label


@pytest.mark.parametrize(
    "recommends_product, asks_follow_up", [(True, False), (True, True), (False, True)],
)
def test_trip_guidance_and_read_only_rows_arrive_before_final_selection(
    db, dog, monkeypatch, recommends_product, asks_follow_up,
):
    from app.recommendations import agent
    from app.recommendations.io import chat_store
    from app.recommendations.schemas import ShoppingTurnRequest

    bowl = product_option(db, "접이식 물그릇", category="living").product_id
    blanket = product_option(db, "숙소 담요", category="living").product_id
    monkeypatch.setattr(agent, "Session", lambda _: nullcontext(db))
    events = []
    calls = []
    question = "제주도까지 어떤 교통편으로 가시나요?"
    choices = ["비행기", "배"]

    def respond(messages, info):
        calls.append(len(events))
        if len(calls) == 1:
            return ModelResponse(parts=[
                ToolCallPart("search_products", {"target": "new", "query": "물그릇"}),
                ToolCallPart("search_products", {"target": "new", "query": "담요"}),
            ])
        fields = info.output_tools[0].parameters_json_schema["properties"]
        assert "action" not in fields and "follow_up_question" in fields
        output = {"headline": "평소 마시는 물을 챙겨 주세요."}
        if recommends_product:
            output["item_picks"] = [{"item_key": "item:1", "product_ids": [str(bowl)]}]
        if asks_follow_up:
            output.update(follow_up_question=question, quick_replies=choices)
        return ModelResponse(parts=[ToolCallPart(info.output_tools[0].name, output)])

    async def replay():
        chat = await chat_store.load_chat(dog.user_id, dog.id, None)
        await chat_store.save_chat(chat, {})
        try:
            answer = await agent.run_shopping_turn(dog.user_id, ShoppingTurnRequest(
                pet_id=dog.id, session_id=chat.session_id,
                message="다음주에 제주도 가야하는데, 뭐 준비해야돼?",
            ), model=FunctionModel(respond), on_progress=events.append)
            updates = [e["text"] for e in events[:calls[1]] if e["kind"] == "guidance"]
            assert "물그릇" in updates[0] and "담요" not in updates[0]
            intro = updates[-1]
            assert "물그릇" in intro and "담요" in intro and "접이식" not in intro
            assert answer.reply.startswith(intro) and answer.reply.count(intro) == 1
            previews = [e for e in events[:calls[1]] if e["kind"] == "tablePreview"]
            assert [len(e["table"]) for e in previews] == [1, 2]
            assert [r["label"] for r in previews[-1]["table"]] == ["물그릇", "담요"]
            assert [r["key"] for r in previews[-1]["table"]] == [r.key for r in answer.table]
            assert [r["cards"][0]["productId"] for r in previews[-1]["table"]] == [
                str(bowl), str(blanket),
            ]
            assert len(calls) == 2
            recommendations = [p.product_id for p in answer.result.recommended]
            assert recommendations == ([bowl] if recommends_product else [])
            assert (question in answer.reply) == asks_follow_up
            assert answer.quick_replies == (choices if asks_follow_up else [])
            restored = await agent.read_chat_session(dog.user_id, dog.id, chat.session_id)
            assert restored.table == answer.table and restored.messages[-1].text == answer.reply
        finally:
            async with chat_store._open_store(write=True) as store:
                await store.delete(str(chat.session_id), scope=chat.scope)

    asyncio.run(replay())


@pytest.mark.parametrize("first_field", ["query", "keywords"])
def test_empty_trip_items_survive_followup_without_losing_other_tabs(
    db, dog, monkeypatch, first_field,
):
    from app.recommendations import agent
    from app.recommendations.io import chat_store
    from app.recommendations.schemas import ShoppingTurnRequest

    bowl = product_option(db, "물그릇", category="living").product_id
    monkeypatch.setattr(agent, "Session", lambda _: nullcontext(db))
    events = []
    names = ["이동장", "배변봉투", "물그릇", "인식표"]
    searches = [{"target": "new", "query": name} for name in names]
    searches[0] = {"target": "new", first_field: names[0]}

    def respond(messages, info):
        if searches:
            parts = [ToolCallPart("search_products", args) for args in searches]
            searches.clear()
            return ModelResponse(parts=parts)
        return ModelResponse(parts=[ToolCallPart(info.output_tools[0].name, {
            "action": "results", "headline": "이동장 규격은 항공사에 확인해 주세요.",
        })])

    async def replay():
        chat = await chat_store.load_chat(dog.user_id, dog.id, None)
        await chat_store.save_chat(chat, {})
        try:
            async def send(message):
                return await agent.run_shopping_turn(dog.user_id, ShoppingTurnRequest(
                    pet_id=dog.id, session_id=chat.session_id, message=message,
                ), model=FunctionModel(respond), on_progress=events.append)

            message = "내일 제주도가는데, 뭐가 필요할까"
            first = await send(message if first_field == "query" else message + " 이동장도 찾아줘")
            assert [r.label for r in first.table] == names
            preview = [e["table"] for e in events if e["kind"] == "tablePreview"][-1]
            assert [r["label"] for r in preview] == names
            assert [r["key"] for r in preview] == [r.key for r in first.table]
            assert all(name in first.reply for name in names)
            assert [p.product_id for r in first.table for p in r.cards] == [bowl]
            restored = await agent.read_chat_session(dog.user_id, dog.id, chat.session_id)
            assert restored.table == first.table

            searches.append({"target": first.table[0].key, "query": "기내용 이동장"})
            followup = await send("비행기로")
            assert {r.key: r for r in followup.table} == {r.key: r for r in first.table}
            restored = await agent.read_chat_session(dog.user_id, dog.id, chat.session_id)
            assert restored.table == followup.table
        finally:
            async with chat_store._open_store(write=True) as store:
                await store.delete(str(chat.session_id), scope=chat.scope)

    asyncio.run(replay())


def test_legacy_table_does_not_restore_unverified_cross_item_cards(db, dog, monkeypatch):
    from app.recommendations import agent

    cup = product_option(db, "발 세척컵", category="living").product_id
    brush = product_option(db, "발 세척컵 교체용 솔", category="hygiene").product_id
    monkeypatch.setattr(agent, "Session", lambda _: nullcontext(db))
    context = agent.TurnContext(dog.user_id, dog.id, dog.name, "", set(), {})
    body_key, brush_key = "request:1", "request:2"
    journey = agent._load_journey({"table": {
        "searches": {body_key: {"category_code": "", "query": "발 세척컵"},
                     brush_key: {"category_code": "", "query": "교체용 솔"}},
        "candidates": {body_key: [cup, brush], brush_key: [brush]},
        "selected": {body_key: [cup, brush], brush_key: [brush]},
        "active_key": brush_key,
    }})
    rows, _ = agent._read_table(context, journey, [])
    assert {row.key: [card.product_id for card in row.cards] for row in rows} == {
        body_key: [cup], brush_key: [],
    }
    assert journey.selected == {body_key: [cup]}


@pytest.mark.parametrize("measured_days_ago", [None, 2])
def test_correction_keeps_measurement_date_even_when_unknown(measured_days_ago):
    from datetime import UTC, datetime, timedelta

    from app.pet_changes.agent.reported import ReportedChange
    from app.pet_changes.schemas import ChangeRead
    from app.pets.service import KST

    now = datetime.now(UTC)
    day = None if measured_days_ago is None else (now - timedelta(days=measured_days_ago)).date()
    previous = ChangeRead(
        change_id=uuid4(), session_id=uuid4(), kind="weight_kg", before=6, value=5, name=None,
        quote="5kg", happened_on=day, created_at=now, is_saved=False,
    )
    change = ReportedChange(kind="weight_kg", value=5.5, corrects_value=5)
    corrected = change.verified(uuid4(), "아, 5.5kg야", previous=previous)
    assert corrected.value == 5.5 and corrected.happened_on == day
    with pytest.raises(ValueError):
        change.verified(uuid4(), "아, 5.5kg야")

    # 날짜를 모르던 값은 오늘 쟀다는 말을 따르고, 이미 아는 날짜와 다르면 되묻는다.
    today = ReportedChange(kind="weight_kg", value=5.5, measured_today=True, corrects_value=5)
    if day:
        with pytest.raises(ValueError):
            today.verified(uuid4(), "오늘 잰 건 5.5kg야", previous=previous)
    else:
        corrected = today.verified(uuid4(), "오늘 잰 건 5.5kg야", previous=previous)
        assert corrected.happened_on == datetime.now(KST).date()
