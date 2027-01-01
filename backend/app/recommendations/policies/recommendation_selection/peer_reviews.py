"""현재 의류 사이즈에 대한 구매 확인 후기만 공개 순위에 사용한다."""

import logging
from collections import defaultdict
from uuid import UUID

from sqlalchemy import select, tuple_
from sqlalchemy.exc import SQLAlchemyError
from sqlalchemy.orm import Session, load_only

from app.orders.models import Order, OrderItem
from app.pets.models import Pet
from app.pets.service import get_pet
from app.products.models import ProductOption, ProductSize
from app.recommendations.policies.recommendation_selection.candidates import (
    PeerReviewRanking,
    review_comparison_groups,
)
from app.recommendations.policies.search_conditions.scope import SearchScope, TurnContext
from app.recommendations.schemas import EvaluatedProductView
from app.reviews.models import Review
from app.reviews.summary import VAGUE_BREEDS, count_dogs, in_weight_bucket, similar_reviews

logger = logging.getLogger(__name__)
_SIZE_ANSWERS = {"just_right", "small", "large"}


def read_peer_review_ranking(
    db: Session, context: TurnContext, scope: SearchScope, recommended: list[EvaluatedProductView],
) -> PeerReviewRanking | None:
    # 탐색어 일치 점수나 사용자가 지정한 저가순과 후기 순위를 섞지 않는다.
    if scope.exploration_query or scope.prefer_cheaper or context.remeasure:
        return None
    if context.previous_chest_cm is not None:
        return None

    match_price = scope.budget is not None
    groups = review_comparison_groups(recommended, match_price=match_price)
    sizes = {
        card.product_id: card.size.recommended_size_id
        for group in groups if len(group) > 1
        for card in group
    }
    if not sizes:
        return None

    try:
        # 후기 조회만 실패해도 앞선 상품 판정과 이후 근거 조회는 그대로 진행한다.
        with db.begin_nested():
            counts = _count_consistent_fit_reviews(db, context, sizes)
    except SQLAlchemyError as error:
        logger.warning("peer_size_reviews unavailable: %s", type(error).__name__)
        return None
    return PeerReviewRanking(counts=counts, match_price=match_price) if counts else None


def _count_consistent_fit_reviews(
    db: Session, context: TurnContext, sizes: dict[UUID, UUID | None],
) -> dict[UUID, int]:
    pet = context.session_pet or get_pet(db, context.user_id, context.pet_id)
    if context.chest_cm is not None:
        pet = pet.model_copy(update={"chest_cm": context.chest_cm})
    if pet.weight_kg is None or pet.chest_cm is None or not pet.breed or pet.breed in VAGUE_BREEDS:
        return {}

    rows = db.scalars(
        select(Review)
        .options(load_only(Review.product_id, Review.pet_id, Review.breed, Review.weight_kg,
                           Review.chest_cm, Review.answers))
        .join_from(Review, Pet, Pet.id == Review.pet_id)
        .join(OrderItem, OrderItem.id == Review.order_item_id)
        .join(Order, Order.id == OrderItem.order_id)
        .join(ProductOption, ProductOption.id == OrderItem.option_id)
        .join(ProductSize, ProductSize.id == ProductOption.size_id)
        .where(
            Review.source.in_(("form", "agent")), Review.pet_id != pet.pet_id,
            Order.user_id == Review.user_id, Pet.user_id == Review.user_id,
            OrderItem.status == "delivered", OrderItem.product_id == Review.product_id,
            ProductOption.product_id == Review.product_id,
            ProductSize.product_id == Review.product_id,
            ProductSize.size_label == Review.size_label,
            tuple_(Review.product_id, ProductSize.id).in_(sizes.items()),
            Review.breed == pet.breed, in_weight_bucket(pet.weight_kg),
            Review.chest_cm.is_not(None),
        )
    )
    grouped: dict[UUID, list[Review]] = defaultdict(list)
    for review in rows:
        if review.answers and review.answers.get("size") in _SIZE_ANSWERS:
            grouped[review.product_id].append(review)

    counts = {}
    for product_id, reviews in grouped.items():
        stage, similar = similar_reviews(reviews, pet, has_size=True)
        if stage != "breed_weight_chest":
            continue
        if all((review.answers or {}).get("size") == "just_right" for review in similar):
            counts[product_id] = count_dogs(similar)
    return counts
