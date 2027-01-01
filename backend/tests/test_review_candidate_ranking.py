import asyncio
from contextlib import nullcontext
from uuid import UUID, uuid4

from sqlalchemy.exc import OperationalError

from app.orders.models import Order, OrderItem
from app.pets.models import Pet
from app.products.models import Product, ProductOption, ProductSize
from app.recommendations import agent
from app.recommendations.policies.recommendation_selection import peer_reviews
from app.reviews.models import Review
from app.users.models import User


def test_verified_reviews_change_only_the_publication_order(db, monkeypatch):
    user = User(email=f"{uuid4()}@example.test", display_name="보호자")
    db.add(user)
    db.flush()
    dog = Pet(user_id=user.id, name="하루", breed="poodle", weight_kg=4.8, chest_cm=36,
              neck_cm=24, back_cm=28)
    db.add(dog)
    db.flush()

    products = []
    for position in range(10):
        product = Product(id=UUID(int=5120 + position), name=f"후기 검증 조끼 {position}",
                          category="clothes", brand="테스트", price=18000, s3_key="image",
                          size_measure_type="garment", is_stretchy=False)
        db.add(product)
        db.flush()
        size = ProductSize(product_id=product.id, size_label="M", sort_order=0,
                           neck_cm=26, chest_cm=40, back_cm=30)
        db.add(size)
        db.flush()
        option = ProductOption(product_id=product.id, size_id=size.id, name="파랑 M",
                               sort_order=0, stock=0 if position == 9 else 3)
        db.add(option)
        db.flush()
        products.append((product, option))

    monkeypatch.setattr(agent, "Session", lambda _: nullcontext(db))
    context = agent.TurnContext(user.id, dog.id, dog.name, "조끼 찾아줘", set(), {})
    scope = agent.SearchScope(category_code="clothes", query="조끼", budget=20000)
    expected = [str(product.id) for product, _ in products[:8]]
    candidate, _ = products[8]
    sold_out, _ = products[9]

    def search(current_scope=scope):
        turn = agent.ShoppingTurn(context, agent.SearchState(), retry_deadline=0)
        result = asyncio.run(agent._observe_search(turn, turn.search, current_scope))
        assert list(turn.search.table_candidates) == [product.id for product, _ in products[:9]]
        assert sold_out.id not in turn.search.candidates
        assert result["available_ids"] == [card["product_id"] for card in result["recommended"]]
        return result

    def add_review(position, *, chest_cm=36, status="delivered", source="form", label="M",
                   reviewer_dog=None):
        product, option = products[position]
        other = reviewer_dog
        if other is None:
            reviewer = User(email=f"{uuid4()}@example.test", display_name="후기 보호자")
            db.add(reviewer)
            db.flush()
            other = Pet(user_id=reviewer.id, name="리뷰견", breed="poodle", weight_kg=4.8,
                        chest_cm=chest_cm)
            db.add(other)
        order = Order(user_id=other.user_id, subtotal=18000, shipping=0, total=18000,
                      recipient_name="보호자", phone="01000000000", postal_code="00000",
                      address="테스트", payment_method="카드")
        db.add(order)
        db.flush()
        item = OrderItem(order_id=order.id, product_id=product.id, option_id=option.id,
                         quantity=1, unit_price=18000, name=product.name, option=option.name,
                         status=status)
        db.add(item)
        db.flush()
        review = Review(user_id=other.user_id, pet_id=other.id, order_item_id=item.id,
                        product_id=product.id, source=source, size_label=label, breed=other.breed,
                        weight_kg=other.weight_kg, chest_cm=other.chest_cm,
                        answers={"size": "just_right", "comfort": "disliked"})
        db.add(review)
        db.flush()
        return review, other

    assert search()["available_ids"] == expected
    _, first_dog = add_review(8)
    add_review(8)
    add_review(8, reviewer_dog=first_dog)
    add_review(8, reviewer_dog=dog)
    add_review(8, chest_cm=42)
    add_review(8, label="S")
    add_review(8, status="new")
    add_review(8, source="collected")
    add_review(8, source="example")
    assert search()["available_ids"] == expected

    third, _ = add_review(8, source="agent")
    for _ in range(3):
        add_review(9)
    ranked = search()
    assert ranked["available_ids"] == [str(candidate.id), *expected[:7]]
    assert ranked["recommended"][0]["same_size_peer_fit"] == {
        "size_label": "M", "dog_count": 3, "just_right_dog_count": 3,
    }
    assert search(scope.model_copy(update={"prefer_cheaper": True}))["available_ids"] == expected
    exploration_scope = scope.model_copy(update={"exploration_query": "조끼"})
    assert search(exploration_scope)["available_ids"] == expected

    def unavailable(*args, **kwargs):
        raise OperationalError("후기 조회 실패", {}, None)

    with monkeypatch.context() as failure:
        failure.setattr(peer_reviews, "_count_consistent_fit_reviews", unavailable)
        assert search()["available_ids"] == expected

    third.answers = {"size": "small", "comfort": "comfortable"}
    assert search()["available_ids"] == expected
    third.answers = {"size": "just_right"}
    assert search()["available_ids"][0] == str(candidate.id)

    # 가격이 섞인 상품을 예산 없이 찾으면 상품 기본가로 동순위를 나누지 않는다.
    products[7][0].price = 19000
    assert search()["available_ids"] == expected
    no_budget = scope.model_copy(update={"budget": None})
    assert search(no_budget)["available_ids"] == [str(candidate.id), *expected[:7]]

    db.delete(third)
    assert search(no_budget)["available_ids"] == expected
