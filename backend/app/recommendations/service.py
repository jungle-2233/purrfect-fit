"""홈과 상품 목록에서 사용하는 추천 피드 및 재평가."""

from uuid import UUID

from sqlalchemy.orm import Session

from app.codes.product_tags import PRODUCT_TAGS
from app.pets import service as pets_service
from app.recommendations.policies.product_suitability import (
    _LEG_INSERTION_DISLIKES,
    _RUSTLING_DISLIKES,
    _has_rustling_tag,
    _wearing_method,
    evaluate_products,
)
from app.recommendations.ports import (
    PART_LABELS,
    ProductRecord,
    build_db_ports,
    load_visible_products,
    should_judge_size,
)
from app.recommendations.schemas import (
    EvaluatedProductView,
    EvaluateRequest,
    RecommendationResultView,
)
from app.snack_verdicts.service import EDIBLE

_HOME_CARD_LIMIT = 4


def get_recommendation_feed(
    db: Session,
    user_id: UUID,
    *,
    pet_id: UUID | None = None,
    category: str | None = None,
    include_ambiguous: bool = False,
) -> RecommendationResultView:
    """메인(/) · 상품 목록용 결정론적 맞춤 추천 (LLM 0회)."""
    pet = pets_service.get_pet(db, user_id, pet_id) if pet_id is not None else None
    products = load_visible_products(db, category=category)
    ports = build_db_ports(db, user_id)
    return evaluate_products(
        products=products,
        pet=pet,
        ports=ports,
        category=category,
        include_ambiguous=include_ambiguous,
    )


def _home_clothing_preference_evidence(
    tags: set[str], likes: set[str], dislikes: set[str]
) -> list[str] | None:
    """None은 비선호 충돌 또는 관련 착용 방식 미확인으로 홈에서 보류한다는 뜻이다."""
    evidence = []
    if dislikes & _LEG_INSERTION_DISLIKES:
        if _wearing_method(tags) != "no_step_in":
            return None
        evidence.append(PRODUCT_TAGS["no_leg_insertion"])

    if dislikes & _RUSTLING_DISLIKES and _has_rustling_tag(tags):
        return None
    if likes & {"가벼운 옷", "lightweight"} and tags & {"lightweight", PRODUCT_TAGS["lightweight"]}:
        evidence.append("가벼운 옷 선호")
    return evidence


def _select_home_cards(ranked: list[EvaluatedProductView]) -> list[EvaluatedProductView]:
    """첫 상품의 순위를 유지하고, 새 상품군의 상위 후보부터 보여 준다."""
    first_by_category: dict[str, EvaluatedProductView] = {}
    remaining = []
    for item in ranked:
        if item.category in first_by_category:
            remaining.append(item)
        else:
            first_by_category[item.category] = item
    return [*first_by_category.values(), *remaining][:_HOME_CARD_LIMIT]


def get_home_recommendation_feed(
    db: Session, user_id: UUID, pet_id: UUID | None
) -> RecommendationResultView:
    if pet_id is None:
        return RecommendationResultView(blocked_by_reason="추천받을 반려견을 등록해 주세요.")

    pet = pets_service.get_pet(db, user_id, pet_id)
    missing_measurements = [
        label for part, label in PART_LABELS.items() if getattr(pet, part) is None
    ]
    likes = {trait.strip() for trait in pet.preferences.like}
    dislikes = {trait.strip() for trait in pet.preferences.dislike}
    likes_soft_snacks = bool(likes & {"부드러운 간식", "soft_texture"})
    categories = set() if missing_measurements else {"clothes"}
    if pet.allergy_status == "has":
        categories.update(EDIBLE)
    elif pet.allergy_status == "none" and likes_soft_snacks:
        categories.add("snack")

    products = load_visible_products(db, category=categories) if categories else []
    candidates: list[ProductRecord] = []
    preferences_by_product: dict[UUID, list[str]] = {}
    for record in products:
        product = record.detail
        tags = set(product.tags)
        if product.category == "clothes":
            if not should_judge_size(record):
                continue
            evidence = _home_clothing_preference_evidence(tags, likes, dislikes)
            if evidence is None:
                continue
        else:
            evidence = []
            if product.category == "snack" and likes_soft_snacks and (
                tags & {"soft_texture", PRODUCT_TAGS["soft_texture"]}
            ):
                evidence.append("부드러운 간식 선호")
            if pet.allergy_status == "none" and not evidence:
                continue

        candidates.append(record)
        preferences_by_product[product.product_id] = evidence

    ranked: list[tuple[int, EvaluatedProductView]] = []
    if candidates:
        evaluated = evaluate_products(
            products=candidates,
            pet=pet,
            ports=build_db_ports(db, user_id, check_purchase_option=True),
            use_profile_preferences=False,
        )
        for item in evaluated.recommended:
            reasons = list(preferences_by_product[item.product_id])
            if item.category == "clothes":
                if item.size.status != "fit" or item.size.availability != "available":
                    continue
                reasons.insert(0, item.size.reason)
            else:
                if item.allergy.status != "safe" or item.size.status != "not_applicable":
                    continue
                if pet.allergy_status == "has":
                    reasons.insert(0, "등록한 알레르기와 원료를 대조했어요")
            card = item.model_copy(update={"reasons": [" · ".join(reasons)]})
            ranked.append((len(reasons), card))

    # 근거 수가 같으면 공통 평가의 후기 순위와 상품 ID 순서를 유지한다.
    ranked.sort(key=lambda pair: -pair[0])
    recommended = _select_home_cards([item for _, item in ranked])
    blocked_by_reason = None
    if not recommended:
        blocked_by_reason = (
            f"{'·'.join(missing_measurements)} 치수를 채우면 맞는 옷을 찾아드려요."
            if missing_measurements
            else "등록한 정보에 맞고 지금 살 수 있는 상품이 없어요."
        )
    return RecommendationResultView(
        pet_id=pet_id,
        recommended=recommended,
        needs_profile_measurements=bool(missing_measurements and not recommended),
        blocked_by_reason=blocked_by_reason,
    )


def evaluate_recommendations_for_user(
    db: Session,
    user_id: UUID,
    payload: EvaluateRequest,
) -> RecommendationResultView:
    """조건 변경·예산·A/B 토글을 반영해 다시 계산한다 (LLM 0회)."""
    pet = pets_service.get_pet(db, user_id, payload.pet_id) if payload.pet_id is not None else None
    products = load_visible_products(db, category=payload.category)
    ports = build_db_ports(db, user_id)
    return evaluate_products(
        products=products,
        pet=pet,
        ports=ports,
        category=payload.category,
        budget=payload.budget,
        like_traits=payload.like_traits,
        dislike_traits=payload.dislike_traits,
        excluded_ingredients=payload.excluded_ingredients,
        pinned_product_ids=payload.pinned_product_ids,
        previous_recommended_ids=payload.previous_recommended_ids,
        dismissed_mismatch_ids=payload.dismissed_mismatch_ids,
        include_ambiguous=payload.include_ambiguous,
    )
