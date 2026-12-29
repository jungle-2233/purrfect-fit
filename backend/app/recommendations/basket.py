from uuid import UUID

from fastapi import HTTPException
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.schemas import ApiModel
from app.orders.models import Order, OrderItem
from app.pets.models import Pet
from app.pets.schemas import PetRead
from app.products.models import ProductOption
from app.products.schemas import ProductDetail
from app.reviews.models import Review
from app.size_verdicts.service import judge_product
from app.snack_verdicts.service import EDIBLE, judge_allergy


def experiences(db: Session, user_id: UUID, pet_id: UUID, products=None):
    query = (
        select(Review.product_id, Review.answers, Review.content,
               ProductOption.id.label("option_id"), ProductOption.size_id)
        .join(Pet, Pet.id == Review.pet_id)
        .join(OrderItem, OrderItem.id == Review.order_item_id)
        .join(Order, Order.id == OrderItem.order_id)
        .join(ProductOption, ProductOption.id == OrderItem.option_id)
        .where(Pet.user_id == user_id, Review.user_id == user_id, Order.user_id == user_id,
               Review.pet_id == pet_id, Review.source.in_(("agent", "form")),
               OrderItem.status == "delivered", OrderItem.product_id == Review.product_id,
               ProductOption.product_id == Review.product_id)
        .order_by(Review.created_at.desc(), Review.id)
    )
    if products is not None:
        query = query.where(Review.product_id.in_(products))
    return db.execute(query).all()


def personal_evidence(db, user_id, pet_id, sizes):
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


class Choice(ApiModel):
    product_id: UUID
    option_id: UUID
    name: str
    price: int
    verdict: str
    size_label: str | None = None
    slack_cm: float | None = None
    neck_cm: float | None = None
    chest_cm: float | None = None
    back_cm: float | None = None


def evaluate_options(pet: PetRead, product: ProductDetail) -> list[Choice]:
    sizes = {s.size_id: s for s in product.sizes}
    fits = {s.size_id: s for s in judge_product(pet, product).sizes} if sizes else {}
    allergy = judge_allergy(pet, product) if product.category in EDIBLE else None
    result = []
    for option in product.options:
        size = sizes.get(option.size_id)
        fit = fits.get(option.size_id)
        verdict = allergy.verdict if allergy else fit.verdict if fit else "unknown"
        if product.is_sold_out or option.stock <= 0:
            verdict = "sold_out"
        result.append(Choice(
            product_id=product.product_id, option_id=option.option_id, name=product.name,
            price=product.price + option.extra_price, verdict=verdict,
            size_label=size.size_label if size else None,
            slack_cm=fit.chest.slack_cm if fit else None,
            neck_cm=size.neck_cm if size else None, chest_cm=size.chest_cm if size else None,
            back_cm=size.back_cm if size else None,
        ))
    return result


def affordable_alternative(locked: list[Choice], candidates: list[Choice], budget: int):
    remaining = budget - sum(item.price for item in locked)
    taken = {item.product_id for item in locked}
    return next((item for item in candidates if item.verdict in ("fit", "safe")
                 and item.product_id not in taken and item.price <= remaining), None)


def verify_selection(current: list[Choice], expected: dict[UUID, int], budget: int):
    available = {item.option_id: item for item in current if item.verdict in ("fit", "safe")}
    if not expected or any(key not in available or available[key].price != price
                           for key, price in expected.items()):
        raise HTTPException(409, "선택한 옵션의 가격·재고·적합성을 다시 확인해 주세요.")
    if sum(expected.values()) > budget:
        raise HTTPException(409, "상품 합계가 예산을 넘어요.")
    return [available[key] for key in expected]
