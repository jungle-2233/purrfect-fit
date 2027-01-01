"""구매 당시 옵션과 보호자가 직접 고른 평가를 후기 단위로 읽는다."""

from collections.abc import Iterable
from typing import TypedDict
from uuid import UUID

from sqlalchemy import select, tuple_
from sqlalchemy.orm import Session

from app.codes.models import CommonCode
from app.orders.models import Order, OrderItem
from app.pets.models import Pet
from app.products.models import ProductOption, ProductSize
from app.recommendations.schemas import ShoppingProduct
from app.reviews.models import Review


class WearReview(TypedDict):
    option: str
    size_label: str
    answers: list[dict[str, str]]


class WearLookupError(TypedDict):
    error: str


# 상품별로 빈 목록은 조회 성공, 오류는 후기 유무를 모르는 상태다.
WearEvidence = dict[UUID, list[WearReview] | WearLookupError]


def candidate_sizes(products: Iterable[ShoppingProduct]) -> dict[UUID, UUID]:
    """경계 판정이면 가장 가까운 사이즈에 한해서만 후기를 참고한다."""
    return {
        item.product_id: size_id for item in products
        if (size_id := item.size.recommended_size_id or item.size.closest_size_id)
    }


def _matching_wear_reviews(
    db: Session, user_id: UUID, pet_id: UUID, sizes: dict[UUID, UUID],
):
    # 옵션의 현재 연결과 후기 작성 당시 사이즈가 모두 후보와 일치해야 한다.
    query = (
        select(Review.product_id, Review.answers, Review.size_label, OrderItem.option)
        .join_from(Review, Pet, Pet.id == Review.pet_id)
        .join(OrderItem, OrderItem.id == Review.order_item_id)
        .join(Order, Order.id == OrderItem.order_id)
        .join(ProductOption, ProductOption.id == OrderItem.option_id)
        .join(ProductSize, ProductSize.id == ProductOption.size_id)
        .where(
            Pet.user_id == user_id, Review.user_id == user_id, Order.user_id == user_id,
            Review.pet_id == pet_id, Review.source.in_(("agent", "form")),
            OrderItem.status == "delivered", OrderItem.product_id == Review.product_id,
            ProductOption.product_id == Review.product_id,
            ProductSize.product_id == Review.product_id,
            ProductSize.size_label == Review.size_label,
            tuple_(Review.product_id, ProductSize.id).in_(sizes.items()),
        )
        .order_by(Review.created_at.desc(), Review.id)
    )
    return db.execute(query).all()


def _answer_labels(db: Session) -> dict[tuple[str, str], str]:
    rows = db.execute(
        select(CommonCode.group_code, CommonCode.code, CommonCode.name)
        .where(CommonCode.group_code.startswith("REVIEW_", autoescape=True))
    )
    return {(group, code): name for group, code, name in rows}


def _describe_answers(
    answers: dict[str, str], labels: dict[tuple[str, str], str],
) -> list[dict[str, str]]:
    # 작성 질문이 바뀌어도 기록된 항목을 읽는다. 알 수 없는 값은 해석하지 않는다.
    described = []
    for key, code in answers.items():
        aspect = labels.get(("REVIEW_ASPECT", key))
        value = labels.get((f"REVIEW_{key.upper()}", code))
        if aspect and value:
            described.append({"aspect": aspect, "value": value})
    return described


def personal_evidence(
    db: Session, user_id: UUID, pet_id: UUID, sizes: dict[UUID, UUID],
) -> dict[UUID, list[WearReview]]:
    rows = _matching_wear_reviews(db, user_id, pet_id, sizes)
    if not rows:
        return {}

    labels = _answer_labels(db)
    evidence: dict[UUID, list[WearReview]] = {}
    for row in rows:
        evidence.setdefault(row.product_id, []).append({
            "option": row.option,
            "size_label": row.size_label,
            "answers": _describe_answers(row.answers or {}, labels),
        })
    return evidence
