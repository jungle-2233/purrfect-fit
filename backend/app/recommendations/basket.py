from uuid import UUID

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.orders.models import Order, OrderItem
from app.pets.models import Pet
from app.products.models import ProductOption
from app.reviews.models import Review


def experiences(db: Session, user_id: UUID, pet_id: UUID, products: dict[UUID, UUID]):
    query = (
        select(Review.product_id, Review.answers, ProductOption.size_id)
        .join_from(Review, Pet, Pet.id == Review.pet_id)
        .join(OrderItem, OrderItem.id == Review.order_item_id)
        .join(Order, Order.id == OrderItem.order_id)
        .join(ProductOption, ProductOption.id == OrderItem.option_id)
        .where(
            Pet.user_id == user_id, Review.user_id == user_id, Order.user_id == user_id,
            Review.pet_id == pet_id, Review.source.in_(("agent", "form")),
            OrderItem.status == "delivered", OrderItem.product_id == Review.product_id,
            ProductOption.product_id == Review.product_id, Review.product_id.in_(products),
        )
        .order_by(Review.created_at.desc(), Review.id)
    )
    return db.execute(query).all()


def personal_evidence(db: Session, user_id: UUID, pet_id: UUID, sizes: dict[UUID, UUID]):
    """현재 후보와 같은 사이즈의 직접 응답만 요약한다. 서로 다른 응답은 모두 남긴다."""
    evidence = {}
    for row in experiences(db, user_id, pet_id, sizes):
        if row.size_id != sizes[row.product_id] or not row.size_id:
            continue
        for key, allowed in (
            ("size", ("small", "just_right", "large")),
            ("comfort", ("comfortable", "awkward", "disliked")),
        ):
            value = (row.answers or {}).get(key)
            if value in allowed:
                values = evidence.setdefault(row.product_id, {}).setdefault(key, [])
                if value not in values:
                    values.append(value)
    return evidence
