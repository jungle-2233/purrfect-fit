import pytest
from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.core.db import engine
from app.orders.models import Order, OrderItem
from app.products.models import Product, ProductOption
from app.reviews.models import Review
from app.users.models import User


@pytest.fixture
def db():
    with Session(engine) as session:  # commit하지 않으므로 끝나면 되돌아간다
        yield session


def add(db: Session, row):
    db.add(row)
    db.flush()
    return row


@pytest.fixture
def product(db):
    return add(
        db, Product(name="패딩", brand="테스트", category="clothes", s3_key="products/a.png")
    )


def test_collected_review_keeps_unknown_values_null(db, product):
    add(db, Review(product_id=product.id, source="collected", answers=None, weight_kg=3.2))
    review = db.scalars(
        select(Review).where(Review.product_id == product.id, Review.answers.is_(None))
    ).one()
    assert review.weight_kg == 3.2
    assert review.created_at.tzinfo is not None


@pytest.mark.parametrize("wrong", [{"source": "blog"}, {"source": "form", "rating": 6}])
def test_review_rejects_wrong_values(db, product, wrong):
    with pytest.raises(IntegrityError):
        add(db, Review(product_id=product.id, **wrong))


def test_one_review_per_order_item(db, product):
    user = add(db, User(email="test@example.com", display_name="보호자"))
    option = add(db, ProductOption(product_id=product.id, name="단일 상품", stock=1))
    order = add(
        db,
        Order(
            user_id=user.id,
            subtotal=1000,
            shipping=0,
            total=1000,
            recipient_name="보호자",
            phone="010-0000-0000",
            address="주소",
            payment_method="카드",
        ),
    )
    item = add(
        db,
        OrderItem(
            order_id=order.id,
            product_id=product.id,
            option_id=option.id,
            name="패딩",
            option="단일 상품",
            quantity=1,
            unit_price=1000,
        ),
    )
    add(db, Review(product_id=product.id, order_item_id=item.id, source="form"))
    with pytest.raises(IntegrityError):
        add(db, Review(product_id=product.id, order_item_id=item.id, source="agent"))
