import pytest
from fastapi import HTTPException
from sqlalchemy import select

from app.products.models import ProductIngredient, ProductOption
from app.recommendations.trip import assess_owned, choices, confirm_pair, quote_pair
from app.users.models import User
from scripts.trip_catalog import seed_trip


def test_experience_requires_matching_owner_pet_and_delivery(db, owner):
    from uuid import uuid4

    from app.orders.models import OrderItem
    from app.pets.models import Pet
    from app.recommendations.basket import experiences
    from app.reviews.models import Review

    pet = db.scalar(select(Pet).where(Pet.user_id == owner))
    review = db.scalar(select(Review).where(Review.pet_id == pet.id))
    assert experiences(db, owner, pet.id)[0].answers == {"appetite": "none"}
    assert not experiences(db, uuid4(), pet.id)
    assert not experiences(db, owner, uuid4())
    item = db.get(OrderItem, review.order_item_id)
    item.status = "new"
    assert not experiences(db, owner, pet.id)
    item.status = "delivered"
    db.delete(review)
    assert not experiences(db, owner, pet.id)


@pytest.fixture
def owner(db):
    user = User(email="trip@example.test", display_name="시연")
    db.add(user)
    db.flush()
    seed_trip(db, user.id)
    return user.id


def test_owned_uses_measured_chest_not_haircut(db, owner):
    before = assess_owned(db, owner, 42)
    after = assess_owned(db, owner, 40)
    assert (before.verdict, before.slack_cm) == ("ambiguous", 1)
    assert (after.verdict, after.slack_cm) == ("fit", 3)
    assert after.blanket and after.rejected_snack
    assert assess_owned(db, owner, 44).verdict == "unfit"


def test_locked_vest_and_snack_recheck(db, owner):
    snacks = choices(db, owner, 40, "snack")
    assert {s.verdict for s in snacks} == {"safe", "unknown", "has"}
    vest = next(v for v in choices(db, owner, 40, "vest") if "초록" in v.name)
    quote = quote_pair(db, owner, 40, 50000, vest.option_id)
    assert quote.vest.size_label == "M"
    assert quote.total == 56000 and quote.replacement.price == 8000
    assert quote.snack.price == 18000
    pair = confirm_pair(db, owner, 40, 50000, vest.option_id, quote.replacement.option_id, 46000)
    assert pair[0].option_id == vest.option_id
    assert sum(p.price for p in pair) == 46000
    assert quote_pair(db, owner, 40, 45000, vest.option_id).replacement is None
    with pytest.raises(HTTPException):
        confirm_pair(db, owner, 40, 50000, vest.option_id, quote.snack.option_id, 56000)
    row = db.scalar(select(ProductIngredient).where(
        ProductIngredient.product_id == quote.replacement.product_id))
    row.ingredient_code = None
    row.raw_name = "가금류"
    db.flush()
    with pytest.raises(HTTPException):
        confirm_pair(db, owner, 40, 50000, vest.option_id, quote.replacement.option_id, 46000)


def test_stale_price_or_stock_blocks_order(db, owner):
    vest = next(v for v in choices(db, owner, 40, "vest") if "초록" in v.name)
    option = db.get(ProductOption, vest.option_id)
    snack = quote_pair(db, owner, 40, 50000, vest.option_id).replacement
    option.extra_price += 500
    db.flush()
    with pytest.raises(HTTPException):
        confirm_pair(db, owner, 40, 50000, vest.option_id, snack.option_id, 46000)
    option.stock = 0
    db.flush()
    with pytest.raises(HTTPException):
        quote_pair(db, owner, 40, 50000, vest.option_id)
