from uuid import uuid4

import pytest
from sqlalchemy import func, select
from sqlalchemy.exc import IntegrityError

from app.community.models import (
    CommunityPost,
    CommunityPostImage,
    CommunityPostProduct,
    CommunityReaction,
    CommunityReport,
)
from app.orders.models import Order, OrderItem
from app.pets.models import Pet
from app.products.models import Product, ProductOption
from app.users.models import User


def add(db, row):
    db.add(row)
    db.flush()
    return row


@pytest.fixture
def user_id(db):
    return add(db, User(email=f"{uuid4()}@example.com", display_name="보호자")).id


@pytest.fixture
def pet(db, user_id):
    return add(db, Pet(user_id=user_id, name="콩이"))


@pytest.fixture
def post(db, pet):
    return add(db, CommunityPost(user_id=pet.user_id, pet_id=pet.id, pet_name=pet.name))


@pytest.fixture
def item(db, user_id):
    product = add(db, Product(name="패딩", brand="테스트", category="clothes", price=1, s3_key="a"))
    option = add(db, ProductOption(product_id=product.id, name="단일 상품", stock=1, sort_order=0))
    order = add(
        db,
        Order(
            user_id=user_id,
            subtotal=1,
            shipping=0,
            total=1,
            recipient_name="보호자",
            phone="01000000000",
            postal_code="00000",
            address="테스트 주소",
            payment_method="카드",
        ),
    )
    return add(
        db,
        OrderItem(
            order_id=order.id,
            product_id=product.id,
            option_id=option.id,
            name="패딩",
            option="단일 상품",
            quantity=1,
            unit_price=1,
        ),
    )


def test_post_stays_when_pet_is_deleted(db, pet, post):
    db.delete(pet)
    db.flush()
    db.refresh(post)
    assert (post.pet_id, post.pet_name) == (None, "콩이")


@pytest.mark.parametrize(
    ("values", "name"), [({"content": "가" * 501}, "content"), ({"weight_kg": 0}, "weight_kg")]
)
def test_post_rejects_wrong_value(db, user_id, values, name):
    add(db, CommunityPost(user_id=user_id, pet_name="콩이", content="가" * 500))
    with pytest.raises(IntegrityError, match=f"ck_community_posts_{name}"):
        add(db, CommunityPost(user_id=user_id, pet_name="콩이", **values))


def test_same_row_is_saved_once(db, user_id, post, item):
    def rows():
        return [
            CommunityPostProduct(
                post_id=post.id, product_id=item.product_id, order_item_id=item.id
            ),
            CommunityReaction(post_id=post.id, user_id=user_id, kind="like"),
            CommunityReport(post_id=post.id, reporter_user_id=user_id, reason="광고"),
        ]

    for row in rows():
        add(db, row)
    add(db, CommunityReaction(post_id=post.id, user_id=user_id, kind="save"))
    for row in rows():
        with pytest.raises(IntegrityError, match=f"uq_{row.__tablename__}"), db.begin_nested():
            add(db, row)


def test_reaction_rejects_unknown_kind(db, user_id, post):
    with pytest.raises(IntegrityError, match="ck_community_reactions_kind"):
        add(db, CommunityReaction(post_id=post.id, user_id=user_id, kind="love"))


def test_report_handler_needs_time(db, user_id, post):
    report = CommunityReport(post_id=post.id, reporter_user_id=user_id, reason="광고")
    add(db, report).handled_by = user_id
    with pytest.raises(IntegrityError, match="ck_community_reports_handled"):
        db.flush()


def test_deleting_post_deletes_everything_on_it(db, user_id, post, item):
    rows = [
        CommunityPostImage(post_id=post.id, s3_key="a", sort_order=1),
        CommunityPostProduct(post_id=post.id, product_id=item.product_id, order_item_id=item.id),
        CommunityReaction(post_id=post.id, user_id=user_id, kind="like"),
        CommunityReport(post_id=post.id, reporter_user_id=user_id, reason="광고"),
    ]
    post_id = post.id
    for row in rows:
        add(db, row)
    db.delete(post)
    db.flush()
    for table in map(type, rows):
        left = select(func.count()).select_from(table).where(table.post_id == post_id)
        assert db.scalar(left) == 0
