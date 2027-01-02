import asyncio
from contextlib import nullcontext
from uuid import UUID, uuid4

import pytest
from sqlalchemy import select
from sqlalchemy.exc import SQLAlchemyError
from test_recheck import shop as shop_fixture  # noqa: F401
from test_recommendations import shopping_model

from app.orders.models import OrderItem
from app.recommendations import agent
from app.recommendations.schemas import ShoppingTurnRequest
from app.users.models import User


@pytest.fixture
def shop(request):
    return request.getfixturevalue("shop_fixture")


@pytest.fixture
def camping(shop, db, monkeypatch):
    monkeypatch.setattr(agent, "Session", lambda _: nullcontext(db))
    old, option = shop.product("living", ingredient="")
    other, _ = shop.product("living", ingredient="")
    old.name, other.name = "캠핑 담요", "여행 담요"
    db.commit()
    return old, option, other


def ask(shop, *, session_id=None, **args):
    observations = []
    action = "reply" if args.get("purchase") == "history" else "results"
    model = shopping_model(args, observations=observations,
                           final={"action": action, "reply": "확인했어요."})
    request = ShoppingTurnRequest(pet_id=shop.pet_id, message="준비물", session_id=session_id)
    response = asyncio.run(agent.run_shopping_turn(shop.user_id, request, model=model))
    return response, observations[-1]


def test_order_before_delivery_excludes_only_same_product(shop, camping):
    old, option, other = camping
    shop.buy(old, option)
    response, facts = ask(shop, keywords="담요")
    assert facts["available_ids"] == [str(other.id)]
    assert facts["purchase_history"]["orders"][0]["status"] == "new"
    assert response.result.excluded[0].product_id == old.id


@pytest.mark.parametrize(
    "change", ["unchanged", "sold_out", "delivered", "lookup_failed", "budget"],
)
def test_choose_from_current_table_without_new_search(shop, camping, db, change, monkeypatch):
    import json

    from pydantic_ai import ModelResponse, ToolCallPart
    from pydantic_ai.messages import UserPromptPart
    from pydantic_ai.models.function import FunctionModel

    old, option, other = camping
    first, _ = ask(shop, keywords="담요")
    if change == "sold_out":
        option.stock = 0
    if change == "delivered":
        shop.buy(old, option)
        db.scalar(select(OrderItem).where(OrderItem.option_id == option.id)).status = "delivered"
    if change == "lookup_failed":
        def fail_lookup(*args):
            raise SQLAlchemyError("lookup failed")

        monkeypatch.setattr("app.recommendations.policies.purchases.read_orders", fail_lookup)
    db.commit()

    calls = []

    def choose(messages, info):
        prompt = next(p for m in reversed(messages) for p in m.parts
                      if isinstance(p, UserPromptPart))
        calls.append(json.loads(prompt.content)["table"])
        output = ({"action": "reply", "headline": "다시 확인할게요."} if len(calls) > 1 else
                  {"action": "results", "headline": old.name, "product_ids": [str(old.id)]})
        if change == "budget" and len(calls) == 1:
            output["conditions"] = [
                {"kind": "budget", "value": "100", "priority": "required", "negated": False},
            ]
        return ModelResponse([ToolCallPart(info.output_tools[0].name, output)])

    request = ShoppingTurnRequest(
        pet_id=shop.pet_id, session_id=first.session_id, message="이 중에서 하나 골라줘",
    )
    model = FunctionModel(choose)
    result = asyncio.run(agent.run_shopping_turn(shop.user_id, request, model=model))
    public = {c.get("available_id") for c in calls[0]}
    if change == "unchanged":
        assert len(calls) == 1
        assert str(old.id) in public
        assert [c.product_id for c in result.result.recommended] == [old.id]
        assert result.table[0].cards[0].product_id == old.id
    else:
        if change != "budget":
            assert str(old.id) not in public
        assert len(calls) == 2
        assert not result.result or not result.result.recommended
        if change == "delivered":
            assert str(other.id) not in public


def test_reuse_holds_only_chat_picks_and_repeat_survives_restore(shop, camping, db):
    old, option, other = camping
    shop.buy(old, option)
    db.scalar(select(OrderItem).where(OrderItem.option_id == option.id)).status = "delivered"
    db.commit()
    response, facts = ask(shop, keywords="담요")
    assert facts["available_ids"] == []
    assert facts["purchase_history"]["ask_reuse"]
    assert [p["name"] for p in facts["recommended"]] == [other.name]
    assert "comparison_only" not in facts
    assert not facts["recommended"][0]["previously_ordered"]
    assert not response.result.recommended
    assert facts["excluded"][0]["previously_ordered"]
    assert other.id in [p.product_id for p in response.table[0].cards]
    second, facts = ask(shop, session_id=response.session_id, keywords="담요", purchase="replace")
    assert str(old.id) in facts["available_ids"]
    restored = asyncio.run(agent.read_chat_session(
        shop.user_id, UUID(shop.pet_id), second.session_id,
    ))
    assert any(c.product_id == old.id and c.bucket == "recommended"
               for row in restored.table for c in row.cards)


def test_other_owner_is_not_history(shop, camping, db):
    old, option, _ = camping
    other = User(email=f"{uuid4()}@example.com", display_name="다른 보호자")
    db.add(other)
    db.flush()
    shop.buy(old, option, user_id=other.id)
    _, facts = ask(shop, keywords="담요")
    assert str(old.id) in facts["available_ids"]
    assert "purchase_history" not in facts


def test_lookup_failure_is_not_empty(shop, camping, monkeypatch):
    from app.recommendations.policies import purchases

    def fail(*args, **kwargs):
        raise SQLAlchemyError("private")

    monkeypatch.setattr(purchases, "read_orders", fail)
    _, facts = ask(shop, keywords="담요")
    assert facts["purchase_history"] == {"error": "주문 이력 조회 실패"}


def test_previous_order_question_does_not_search_for_new_products(shop, camping):
    old, option, _ = camping
    shop.buy(old, option)
    response, facts = ask(shop, keywords="담요", purchase="history")
    assert facts["purchase_history"]["orders"][0]["name"] == old.name
    assert not response.table and not facts.get("recommended")


def test_delivered_clothing_is_reusable_only_for_the_matching_option(shop, camping, db):
    coat, option = shop.product("clothes", ingredient="", chest=44)
    coat.name = "겨울 패딩"
    shop.buy(coat, option)
    db.scalar(select(OrderItem).where(OrderItem.option_id == option.id)).status = "delivered"
    db.commit()
    _, facts = ask(shop, keywords="패딩")
    assert facts["purchase_history"]["ask_reuse"]
    assert facts["recommended"][0]["own_size_experience"] == []
    assert facts["available_ids"] == []
    option.name = "변경된 옵션"
    db.commit()
    _, facts = ask(shop, keywords="패딩")
    assert facts["purchase_history"]["orders"][0]["current_fit"] == "unknown"
    assert str(coat.id) in facts["available_ids"]


@pytest.mark.parametrize("category", ["snack", "food"])
def test_edible_order_does_not_suppress_repeat(shop, camping, category):
    product, option = shop.product(category)
    shop.buy(product, option)
    _, facts = ask(shop, category=category)
    assert str(product.id) in facts["available_ids"]
    assert "purchase_history" not in facts


def test_no_current_listing_still_has_order_evidence(shop, camping, db):
    old, option, _ = camping
    shop.buy(old, option)
    old.is_active = False
    db.commit()
    _, facts = ask(shop, keywords="캠핑 담요")
    assert facts["purchase_history"]["orders"][0]["current_fit"] == "unknown"
    assert not facts["purchase_history"]["ask_reuse"]


def test_direct_selection_is_preserved_after_an_order(shop, camping):
    old, option, _ = camping
    response, _ = ask(shop, keywords="담요")
    payload = ShoppingTurnRequest(
        pet_id=shop.pet_id, session_id=response.session_id, message="선택",
        selection={"key": response.table[0].key, "productId": old.id},
    )
    asyncio.run(agent.run_shopping_turn(shop.user_id, payload))
    shop.buy(old, option)
    restored = asyncio.run(agent.read_chat_session(
        shop.user_id, UUID(shop.pet_id), response.session_id,
    ))
    assert restored.table[0].selected_ids == [old.id]


def test_order_lookup_not_repeated_during_table_restore(shop, camping, db):
    from sqlalchemy import event

    old, option, _ = camping
    shop.buy(old, option)
    reads = []

    def track(state):
        if "FROM order_items JOIN orders" in str(state.statement):
            reads.append(state.statement)

    event.listen(db, "do_orm_execute", track)
    try:
        ask(shop, keywords="담요")
    finally:
        event.remove(db, "do_orm_execute", track)
    assert len(reads) == 1


def test_history_question_does_not_inherit_an_unrelated_search(shop, camping):
    old, option, _ = camping
    shop.buy(old, option)
    first, _ = ask(shop, keywords="여행")
    response, facts = ask(shop, session_id=first.session_id, keywords="담요", purchase="history")
    assert facts["purchase_history"]["orders"][0]["name"] == old.name
    assert response.table == first.table


def test_confirm_and_pick_existing_row_without_new_search(shop, camping, db, monkeypatch):
    old, option, other = camping
    shop.buy(old, option)
    db.scalar(select(OrderItem).where(OrderItem.option_id == option.id)).status = "delivered"
    coat, _ = shop.product("clothes", ingredient="", chest=44)
    coat.name = "패딩"
    db.commit()
    first, _ = ask(shop, target="new", query="담요")
    second, _ = ask(shop, session_id=first.session_id, target="new", keywords="패딩")
    blanket_key = first.table[0].key
    coat_key = next(row.key for row in second.table if row.key != blanket_key)
    monkeypatch.setattr(agent, "_evaluate_search", lambda *a, **kw: pytest.fail("재검색"))
    model = shopping_model(
        {"target": blanket_key, "purchase": "reuse"},
        final={"action": "results", "item_picks": [
            {"item_key": coat_key, "product_ids": [str(coat.id)]},
        ], "headline": "패딩을 골랐어요."},
    )
    request = ShoppingTurnRequest(
        pet_id=shop.pet_id, session_id=first.session_id, message="담요는 집에 있어. 패딩만 골라줘",
        selections={blanket_key: [other.id]},
    )
    result = asyncio.run(agent.run_shopping_turn(shop.user_id, request, model=model))
    assert [c.product_id for c in result.result.recommended] == [coat.id]
    saved = asyncio.run(agent.load_chat(shop.user_id, shop.pet_id, result.session_id))
    table = agent._load_journey(saved.metadata)
    assert table.searches[blanket_key].purchase == "reuse"
    assert table.selected[blanket_key] == [other.id]
    assert table.searches[coat_key].purchase is None


def test_reuse_only_holds_the_confirmed_item(shop, camping, db):
    old, option, other = camping
    shop.buy(old, option)
    db.scalar(select(OrderItem).where(OrderItem.option_id == option.id)).status = "delivered"
    coat, _ = shop.product("clothes", ingredient="", chest=44)
    coat.name = "패딩"
    db.commit()
    first, _ = ask(shop, target="new", query="담요")
    observations = []
    model = shopping_model(
        {"target": first.table[0].key, "purchase": "reuse"},
        retry={"target": "new", "keywords": "패딩"}, observations=observations,
        final={"action": "results", "item_picks": [
            {"item_key": "item:2", "product_ids": [str(coat.id)]},
        ], "reply": "패딩을 추천해요."},
    )
    payload = ShoppingTurnRequest(
        message="담요는 빼고 패딩 추천해줘", pet_id=shop.pet_id, session_id=first.session_id,
    )
    result = asyncio.run(agent.run_shopping_turn(shop.user_id, payload, model=model))
    assert observations[0]["purchase_history"]["reuse_confirmed"]
    assert [p["name"] for p in observations[0]["recommended"]] == [other.name]
    assert not observations[0]["available_ids"]
    assert [p.product_id for p in result.result.recommended] == [coat.id]
    assert other.id in [p.product_id for p in result.table[0].cards]
    assert coat.id not in [p.product_id for p in result.table[0].cards]


def test_eligible_product_cannot_be_picked_while_asking_about_reuse(shop, camping, db):
    old, option, other = camping
    shop.buy(old, option)
    db.scalar(select(OrderItem).where(OrderItem.option_id == option.id)).status = "delivered"
    db.commit()

    observations = []
    # 이 모델은 recommended의 상품을 그대로 고른 뒤 검증에서 거절되면 선택을 철회한다.
    model = shopping_model({"keywords": "담요"}, observations=observations)
    request = ShoppingTurnRequest(pet_id=shop.pet_id, message="담요 추천해줘")
    response = asyncio.run(agent.run_shopping_turn(shop.user_id, request, model=model))
    assert observations[0]["recommended"][0]["product_id"] == str(other.id)
    assert "available_ids" in observations[-1]
    assert not response.result or not response.result.recommended


@pytest.mark.parametrize(("tags", "trait", "negated", "can_reuse"), [
    ([], "waterproof", False, False),
    (["waterproof"], "waterproof", False, True),
    (["all_in_one"], "leg_insertion", True, False),
    (["waterproof"], "leg_insertion", True, False),
    (["no_leg_insertion"], "leg_insertion", True, True),
])
def test_reuse_requires_confirmed_traits(shop, camping, db, tags, trait, negated, can_reuse):
    old, option = shop.product("clothes", ingredient="", chest=44, tags=tags)
    new, _ = shop.product("clothes", ingredient="", chest=44,
                          tags=["waterproof", "no_leg_insertion"])
    old.name, new.name = "기존 패딩", "새 패딩"
    shop.buy(old, option)
    db.scalar(select(OrderItem).where(OrderItem.option_id == option.id)).status = "delivered"
    db.commit()

    _, facts = ask(shop, category="clothes", keywords="패딩", conditions=[
        {"kind": "product_tag", "value": trait, "priority": "required", "negated": negated},
    ])
    history = facts["purchase_history"]
    assert history["orders"][0]["current_fit"] == "fit"
    assert history["ask_reuse"] is can_reuse
    assert history["orders"][0]["ask_reuse"] is can_reuse
    assert facts["available_ids"] == ([] if can_reuse else [str(new.id)])


def test_reorder_for_another_pet_obeys_current_size_and_stock(shop, camping, db):
    from app.pets.models import Pet

    coat, option = shop.product("clothes", ingredient="", chest=44)
    coat.name = "겨울 패딩"
    shop.buy(coat, option)
    db.scalar(select(OrderItem).where(OrderItem.option_id == option.id)).status = "delivered"
    second = Pet(user_id=shop.user_id, name="보리", chest_cm=40, neck_cm=24, back_cm=30)
    db.add(second)
    db.commit()
    shop.pet_id = str(second.id)
    _, facts = ask(shop, keywords="패딩", purchase="replace")
    assert facts["available_ids"] == [str(coat.id)]
    assert not facts["purchase_history"]["ask_reuse"]
    assert facts["recommended"][0]["own_size_experience"] == []

    second.chest_cm = 60
    db.commit()
    _, facts = ask(shop, keywords="패딩", purchase="replace")
    assert not facts["available_ids"]
    assert facts["purchase_history"]["orders"][0]["current_fit"] == "unfit"

    second.chest_cm = 40
    option.stock = 0
    db.commit()
    _, facts = ask(shop, keywords="패딩", purchase="replace")
    assert not facts["available_ids"]


def test_replacement_still_respects_budget(shop, camping):
    old, option, _ = camping
    shop.buy(old, option)
    _, facts = ask(shop, keywords="담요", purchase="replace", conditions=[
        {"kind": "budget", "value": "500", "priority": "required", "negated": False},
    ])
    assert not facts["available_ids"]
    assert facts["purchase_history"]["orders"][0]["name"] == old.name


def test_delivered_harness_uses_purchased_body_range(shop, camping, db):
    from app.products.models import ProductSize

    harness, option = shop.product("outdoor", ingredient="", chest=44, tags=["harness"])
    harness.name = "산책 하네스"
    harness.size_measure_type = "body"
    size = db.get(ProductSize, option.size_id)
    size.neck_cm = size.back_cm = None
    size.chest_min_cm = 36
    shop.buy(harness, option)
    db.scalar(select(OrderItem).where(OrderItem.option_id == option.id)).status = "delivered"
    db.commit()
    _, facts = ask(shop, keywords="하네스")
    assert facts["purchase_history"]["orders"][0]["current_fit"] == "fit"
    assert facts["purchase_history"]["ask_reuse"]
