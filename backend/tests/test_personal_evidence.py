import asyncio
import json
from contextlib import nullcontext
from types import SimpleNamespace
from uuid import uuid4

import pytest
from sqlalchemy.exc import OperationalError

from app.codes.models import CommonCode
from app.orders.models import Order, OrderItem
from app.pets.models import Pet
from app.products.models import Product, ProductOption, ProductSize
from app.recommendations import agent
from app.recommendations.basket import personal_evidence
from app.recommendations.schemas import EvaluatedProductView, ShoppingProduct, ShoppingRow
from app.reviews.models import Review
from app.users.models import User


@pytest.fixture
def purchase(db):
    user = User(email=f"{uuid4()}@example.com", display_name="보호자")
    product = Product(name="패딩", brand="테스트", category="clothes", price=10000, s3_key="a")
    db.add_all([user, product])
    db.flush()

    pet = Pet(user_id=user.id, name="콩이")
    size = ProductSize(product_id=product.id, size_label="M", sort_order=0)
    order = Order(
        user_id=user.id, subtotal=10000, shipping=0, total=10000, recipient_name="보호자",
        phone="01000000000", postal_code="00000", address="서울", payment_method="카드",
    )
    db.add_all([pet, size, order])
    db.flush()
    option = ProductOption(product_id=product.id, size_id=size.id, name="M", stock=1, sort_order=0)
    db.add(option)
    db.flush()
    item = OrderItem(
        order_id=order.id, product_id=product.id, option_id=option.id, quantity=1,
        unit_price=product.price, name=product.name, option=option.name, status="delivered",
    )
    db.add(item)
    db.flush()
    review = Review(
        user_id=user.id, pet_id=pet.id, order_item_id=item.id, product_id=product.id,
        source="form", size_label="M", answers={"size": "just_right", "comfort": "comfortable"},
    )
    db.add(review)
    db.flush()

    return user, pet, product, size, item, review


def test_only_direct_responses_for_same_owner_pet_product_and_delivered_size(db, purchase):
    user, pet, product, size, item, review = purchase
    sizes = {product.id: size.id}
    review.content = "본문은 직접 응답이 아니다"
    review.aspects = [{"aspect": "size", "value": "small", "quote": "본문"}]
    direct, = personal_evidence(db, user.id, pet.id, sizes)[product.id]
    assert set(direct) == {"option", "size_label", "answers"}
    assert {a["value"] for a in direct["answers"]} == {"딱 맞았어요", "편해했어요"}
    assert not personal_evidence(db, uuid4(), pet.id, sizes)
    assert not personal_evidence(db, user.id, uuid4(), sizes)
    assert not personal_evidence(db, user.id, pet.id, {product.id: uuid4()})
    assert not personal_evidence(db, user.id, pet.id, {uuid4(): size.id})

    item.status = "new"
    assert not personal_evidence(db, user.id, pet.id, sizes)
    item.status = "delivered"
    db.delete(review)
    assert not personal_evidence(db, user.id, pet.id, sizes)


def test_changed_option_size_does_not_reassign_an_older_review(db, purchase):
    user, pet, product, size, item, review = purchase
    replacement = ProductSize(product_id=product.id, size_label="L", sort_order=1)
    db.add(replacement)
    db.flush()
    db.get(ProductOption, item.option_id).size_id = replacement.id

    assert not personal_evidence(db, user.id, pet.id, {product.id: replacement.id})
    assert not personal_evidence(db, user.id, pet.id, {product.id: size.id})

    # 작성 당시 사이즈가 없는 과거 기록도 현재 옵션으로 추정하지 않는다.
    review.size_label = None
    assert not personal_evidence(db, user.id, pet.id, {product.id: replacement.id})


def test_answers_keep_their_purchase_and_use_current_code_names(db, purchase):
    user, pet, product, size, item, review = purchase
    item.option = "빨강 M"
    blue = ProductOption(
        product_id=product.id, size_id=size.id, name="파랑 M", stock=1, sort_order=1,
    )
    db.add(blue)
    db.flush()
    second = OrderItem(
        order_id=item.order_id, product_id=product.id, option_id=blue.id, quantity=1,
        unit_price=item.unit_price, name=product.name, option=blue.name, status="delivered",
    )
    db.add(second)
    db.flush()
    db.add_all([
        CommonCode(group_code="REVIEW_ASPECT", code="motion", name="움직임", sort_order=1),
        CommonCode(group_code="REVIEW_MOTION", code="free", name="자유로워요", sort_order=1),
        Review(user_id=user.id, pet_id=pet.id, product_id=product.id, order_item_id=second.id,
               source="agent", size_label="M", answers={"motion": "free", "size": "small",
                                                        "unknown": "unregistered"}),
    ])
    sizes = {product.id: size.id}
    rows = personal_evidence(db, user.id, pet.id, sizes)[product.id]
    assert len(rows) == 2
    assert {row["option"]: {a["aspect"]: a["value"] for a in row["answers"]} for row in rows} == {
        "빨강 M": {"사이즈": "딱 맞았어요", "착용감": "편해했어요"},
        "파랑 M": {"움직임": "자유로워요", "사이즈": "작았어요"},
    }
    assert all(row["size_label"] == "M" for row in rows)
    db.get(CommonCode, ("REVIEW_MOTION", "free")).name = "잘 움직여요"
    review.size_label = "S"
    blue_review, = personal_evidence(db, user.id, pet.id, sizes)[product.id]
    assert blue_review["option"] == "파랑 M"
    assert {"aspect": "움직임", "value": "잘 움직여요"} in blue_review["answers"]


def test_separate_reviews_on_the_same_option_do_not_merge(db, purchase):
    user, pet, product, size, item, review = purchase
    second = OrderItem(
        order_id=item.order_id, product_id=product.id, option_id=item.option_id, quantity=1,
        unit_price=item.unit_price, name=product.name, option=item.option, status="delivered",
    )
    db.add(second)
    db.flush()
    db.add(Review(
        user_id=user.id, pet_id=pet.id, product_id=product.id, order_item_id=second.id,
        source="form", size_label="M", answers={"size": "small", "comfort": "disliked"},
    ))
    rows = personal_evidence(db, user.id, pet.id, {product.id: size.id})[product.id]
    assert len(rows) == 2
    assert {frozenset(a["value"] for a in row["answers"]) for row in rows} == {
        frozenset({"딱 맞았어요", "편해했어요"}), frozenset({"작았어요", "싫어했어요"}),
    }


def test_search_refreshes_visible_check_after_filtering_and_review_deletion(
    db, purchase, monkeypatch,
):
    user, pet, product, size, item, review = purchase
    card = EvaluatedProductView(
        product_id=product.id, name=product.name, brand=product.brand, category="clothes",
        price=product.price, image_url="", bucket="needs_check", needs_check_action="실측 확인",
        size={"status": "ambiguous", "closest_size_id": size.id, "closest_size_label": "M",
              "reason": "경계"},
        allergy={"status": "not_applicable", "reason": ""},
        review={"sample_count": 0, "good_count": 0, "is_insufficient": True},
        purchase={"is_purchased": True, "is_consumable": False},
    )

    def evaluate(*args, **kwargs):
        hidden = [card.model_copy(update={"product_id": uuid4(), "needs_check_action": None})
                  for _ in range(2)]
        return agent.RecommendationResultView(pet_id=pet.id, needs_check=[*hidden, card])

    monkeypatch.setattr(agent, "Session", lambda _: nullcontext(db))
    monkeypatch.setattr(agent, "_read_shopping_result", evaluate)
    context = agent.TurnContext(user.id, pet.id, pet.name, "다시 찾아줘", set(), {})
    turn = agent.ShoppingTurn(context, agent.SearchState(), retry_deadline=0)
    scope = agent.SearchScope(category_code="clothes", query="패딩")

    def search():
        result = asyncio.run(agent._observe_search(turn, turn.search, scope))
        visible, = result["needs_check"]
        return visible["own_size_experience"]

    assert search()[0]["option"] == item.option
    db.delete(review)
    assert search() == []

    def unavailable(*args, **kwargs):
        raise OperationalError("unavailable", {}, None)

    monkeypatch.setattr("app.recommendations.basket.personal_evidence", unavailable)
    assert "조회 실패" in search()["error"]


@pytest.mark.parametrize("size_status", ["fit", "ambiguous"])
def test_follow_up_keeps_size_verdict_separate_from_recommendation(size_status):
    size = {"status": size_status}
    if size_status == "fit":
        size.update(recommended_size_label="M", limiting_part="back", slack_cm=1.0)
    else:
        size.update(closest_size_label="M")

    card = ShoppingProduct(
        product_id=uuid4(), name="패딩", brand="테스트", category="clothes", price=10000,
        image_url="", bucket="recommended", size=size, allergy={"status": "not_applicable"},
    )
    row = ShoppingRow(key="coat", label="패딩", cards=[card])
    prompt = agent._turn_prompt(agent.SearchState(), "다시 산다면 M이 맞을까?", table=[row])
    candidate, = json.loads(prompt)["table"]

    assert candidate["status"] == "recommended"
    assert candidate["size_status"] == size_status
    if size_status == "fit":
        assert candidate["size"] == "M"
        assert (candidate["limiting_part"], candidate["slack_cm"]) == ("back", 1.0)
    else:
        assert candidate["size"] is None
        assert candidate["closest_size"] == "M"


def test_follow_up_refreshes_without_search_and_distinguishes_failure(db, purchase, monkeypatch):
    user, pet, product, size, item, review = purchase
    card = ShoppingProduct(
        product_id=product.id, name=product.name, brand=product.brand, category="clothes",
        price=product.price, image_url="", bucket="recommended", allergy={"status": "unknown"},
        size={"status": "fit", "recommended_size_id": size.id, "recommended_size_label": "M"},
    )
    table = [ShoppingRow(key="coat", label="패딩", cards=[card])]
    context = agent.TurnContext(user.id, pet.id, pet.name, "전에 어땠어?", set(), {})
    turn = agent.ShoppingTurn(context, agent.SearchState(), retry_deadline=0)
    monkeypatch.setattr(agent, "Session", lambda _: nullcontext(db))
    prompts = []

    async def capture(_, prompt, **kwargs):
        prompts.append(json.loads(prompt)["table"][0])
        return SimpleNamespace(output=None, conversation=None)

    monkeypatch.setattr(agent, "run_agent_guarded", capture)
    chat = agent.Chat(agent.Conversation(), "test", {})

    def latest():
        asyncio.run(agent._run_shopper(chat, turn, table, [], object()))
        return prompts[-1]["own_size_experience"]

    assert {"aspect": "사이즈", "value": "딱 맞았어요"} in latest()[0]["answers"]
    review.answers = {"size": "small"}
    assert latest() == [{"option": item.option, "size_label": "M",
                         "answers": [{"aspect": "사이즈", "value": "작았어요"}]}]
    db.delete(review)
    assert latest() == []

    def unavailable(*args, **kwargs):
        raise OperationalError("unavailable", {}, None)

    monkeypatch.setattr("app.recommendations.basket.personal_evidence", unavailable)
    assert "조회 실패" in latest()["error"]
