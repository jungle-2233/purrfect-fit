"""공통 안전 조건, 상품 판정과 정렬. 유형별 결과는 등록된 정책에서 받는다."""

from collections.abc import Callable
from dataclasses import dataclass
from uuid import UUID

from app.pets.schemas import PetRead
from app.recommendations.ports import MIN_REVIEW_SAMPLE, DomainPorts, PurchaseResult, ReviewResult
from app.recommendations.schemas import (
    EvaluatedProductView,
    PurchaseStatusView,
    RecommendationResultView,
    ReviewSummaryView,
    SizeJudgmentView,
)
from app.recommendations.suitability.categories.registry import policy_for
from app.recommendations.suitability.checks.ingredients import allergy_judgment_view
from app.recommendations.suitability.checks.traits import match_traits
from app.recommendations.suitability.contracts import (
    AllergyResult,
    CategoryEvidence,
    CategoryInspection,
    ProductRecord,
    SizeResult,
)


def _safe_judge_size(
    ports: DomainPorts,
    record: ProductRecord,
    pet: PetRead | None,
) -> SizeResult:
    try:
        return ports.judge_size(record, pet)
    except Exception:  # noqa: BLE001 - 외부 판정 실패는 Fail-Closed로 unknown 강등
        return SizeResult(status="unknown", reason="사이즈 판정에 일시적으로 실패했습니다.")


def _safe_judge_allergy(
    ports: DomainPorts,
    record: ProductRecord,
    pet: PetRead | None,
    extra_excluded: list[str],
) -> AllergyResult:
    try:
        return ports.judge_allergy(record, pet, extra_excluded)
    except Exception:  # noqa: BLE001 - 외부 판정 실패는 Fail-Closed로 unknown 강등
        return AllergyResult(
            status="unknown",
            reason="원료 알레르기 판정에 일시적으로 실패했습니다.",
        )


def _safe_read_reviews(
    ports: DomainPorts,
    record: ProductRecord,
    pet: PetRead | None,
) -> ReviewResult:
    try:
        return ports.read_reviews(record, pet)
    except Exception:  # noqa: BLE001 - 후기 조회 실패 시 근거 부족으로만 표시
        return ReviewResult(
            sample_count=0,
            good_count=0,
            satisfaction_rate=None,
            ranking_score=None,
            is_insufficient=True,
        )


def _safe_read_purchase(ports: DomainPorts, record: ProductRecord) -> PurchaseResult:
    try:
        return ports.read_purchase(record)
    except Exception:  # noqa: BLE001 - 구매 이력 실패 시 미확인 상태로 안전 처리
        return PurchaseResult(is_purchased=False, is_consumable=False, label="구매 이력 미확인")


def _resolve_needs_check_action(
    pet: PetRead | None,
    size: SizeResult,
    allergy: AllergyResult,
) -> str | None:
    if size.availability == "sold_out":
        return "찜해 두고 나중에 다시 확인해 주세요."
    if size.availability == "unlinked":
        return "상품 상세에서 해당 사이즈의 옵션을 확인해 주세요."
    if size.requires_manual_check:
        return size.reason
    if pet is None:
        return "반려동물을 선택해 주세요."
    if size.status == "unknown":
        if size.missing_dog_parts:
            return "강아지 치수를 입력해 주세요."
        return "상품 치수표를 확인해 주세요."
    if allergy.status == "unknown":
        if allergy.unknown_ingredients:
            return "상품 원료표를 직접 확인해 주세요."
        return "강아지 알레르기 정보를 등록해 주세요."
    if size.status == "ambiguous":
        return "여유가 경계 구간입니다. 상세 치수를 확인해 주세요."
    return None


@dataclass(frozen=True)
class EvaluationPolicy:
    collect_evidence: CategoryInspection
    judge_size: Callable[[DomainPorts, ProductRecord, PetRead | None], SizeResult]
    judge_allergy: Callable[[DomainPorts, ProductRecord, PetRead | None, list[str]], AllergyResult]
    include_review_warning: bool


CATALOG_POLICY = EvaluationPolicy(
    collect_evidence=lambda *_: CategoryEvidence(allows_boundary=True),
    judge_size=_safe_judge_size,
    judge_allergy=_safe_judge_allergy,
    include_review_warning=True,
)


def _evaluate_single_product(
    record: ProductRecord,
    pet: PetRead | None,
    *,
    budget: int | None,
    like_traits: list[str],
    dislike_traits: list[str],
    extra_excluded: list[str],
    requested_tags: frozenset[str],
    pinned_ids: set[UUID],
    previous_ids: set[UUID],
    dismissed_ids: set[UUID],
    include_ambiguous: bool,
    policy: EvaluationPolicy,
    ports: DomainPorts,
) -> tuple[EvaluatedProductView, int, int, int, bool, bool]:
    product = record.detail
    size = policy.judge_size(ports, record, pet)
    preview = size.used_previous_measurement
    allergy = policy.judge_allergy(ports, record, pet, extra_excluded)
    review = _safe_read_reviews(ports, record, pet)
    purchase = _safe_read_purchase(ports, record)

    reasons: list[str] = []
    warnings: list[str] = []
    conflict_reasons: list[str] = []
    is_safety_conflict = False
    exclusion_rank = 0

    if allergy.status == "has":
        is_safety_conflict = True
        conflict_reasons.append(allergy.reason)
        exclusion_rank = 4

    if size.status == "unfit":
        conflict_reasons.append(size.reason)
        exclusion_rank = max(exclusion_rank, 3)

    if purchase.is_purchased and not purchase.is_consumable:
        conflict_reasons.append(purchase.label or "보유 중인 상품")
        exclusion_rank = max(exclusion_rank, 2)

    if product.is_sold_out:
        conflict_reasons.append("현재 품절")
        exclusion_rank = max(exclusion_rank, 1)

    if budget is not None and product.price > budget:
        conflict_reasons.append(f"예산 초과 ({product.price:,}원 > {budget:,}원)")

    matched_likes = match_traits(record, like_traits)
    matched_dislikes = match_traits(record, dislike_traits)
    for dislike in matched_dislikes:
        warnings.append(f"비선호 특징 포함: {dislike}")

    unknown_reasons: list[str] = []
    is_user_fixable = False
    if preview:
        unknown_reasons.append("이전 가슴둘레 기준의 임시 판정입니다.")
        is_user_fixable = True
    if pet is None:
        unknown_reasons.append("반려동물 선택 전이라 적합 판정을 보류합니다.")
        is_user_fixable = True
    if size.status == "unknown":
        unknown_reasons.append(size.reason)
        if size.missing_dog_parts:
            is_user_fixable = True
    if size.availability in ("sold_out", "unlinked"):
        unknown_reasons.append(size.reason)

    evidence = policy.collect_evidence(record, size, dislike_traits, requested_tags)
    checks, check_reasons = evidence.checks, evidence.check_reasons
    unknown_reasons.extend(check_reasons)
    if allergy.status == "unknown":
        unknown_reasons.append(allergy.reason)
        if not allergy.unknown_ingredients:
            is_user_fixable = True

    is_ambiguous_warning = False
    if size.status == "ambiguous":
        if include_ambiguous and evidence.allows_boundary:
            is_ambiguous_warning = True
            warnings.append(f"사이즈 애매: {size.reason}")
        elif size.reason not in unknown_reasons:
            unknown_reasons.append(size.reason)

    is_pinned = product.product_id in pinned_ids
    needs_check_action: str | None = None

    if conflict_reasons:
        bucket = "excluded"
        is_previous_mismatch = (
            product.product_id in previous_ids
            and not is_safety_conflict
            and product.product_id not in dismissed_ids
        )
    elif unknown_reasons:
        bucket = "needs_check"
        reasons.extend(unknown_reasons)
        if checks and size.status == "fit" and size.reason not in reasons:
            reasons.append(size.reason)
        needs_check_action = _resolve_needs_check_action(pet, size, allergy)
        if preview:
            needs_check_action = "현재 가슴둘레를 다시 재어 주세요."
        if checks:
            needs_check_action = " ".join(filter(None, [needs_check_action, *check_reasons]))
        is_previous_mismatch = False
    else:
        bucket = "recommended"
        if size.status == "fit":
            reasons.append(size.reason)
        if allergy.status == "safe":
            reasons.append(allergy.reason)
        if purchase.is_purchased and purchase.is_consumable and purchase.label:
            reasons.append(purchase.label)
        for like in matched_likes:
            reasons.append(f"선호 반영: {like}")
        if review.is_insufficient and policy.include_review_warning:
            reasons.append("비슷한 아이 후기 표본 부족")
        is_previous_mismatch = False

    if not conflict_reasons:
        reasons.extend(evidence.reasons)

    view = EvaluatedProductView(
        verified_feeding_purpose=None if conflict_reasons else evidence.verified_feeding_purpose,
        product_id=product.product_id,
        name=product.name,
        brand=product.brand,
        category=product.category,
        category_detail=record.category_detail,
        price=product.price,
        image_url=product.image_url,
        is_sold_out=product.is_sold_out,
        tags=list(product.tags),
        bucket=bucket,
        matched_likes=matched_likes,
        preference_checks=checks,
        reasons=reasons,
        warnings=warnings,
        conflict_reasons=conflict_reasons,
        needs_check_action=needs_check_action,
        is_pinned=is_pinned,
        is_safety_conflict=is_safety_conflict,
        is_previous_mismatch=is_previous_mismatch,
        size=SizeJudgmentView(
            missing_profile_parts=size.missing_profile_parts,
            status=size.status,
            recommended_size_id=size.recommended_size_id,
            recommended_size_label=size.recommended_size_label,
            closest_size_id=size.closest_size_id,
            closest_size_label=size.closest_size_label,
            reason=size.reason,
            is_recommended_size_sold_out=size.is_recommended_size_sold_out,
            availability=size.availability,
            missing_dog_parts=size.missing_dog_parts,
            missing_product_parts=size.missing_product_parts,
            limiting_part=size.limiting_part,
            slack_cm=size.slack_cm,
            chest_slack_cm=size.chest_slack_cm,
            requires_manual_check=size.requires_manual_check,
        ),
        allergy=allergy_judgment_view(product, pet, allergy, extra_excluded),
        review=ReviewSummaryView(
            sample_count=review.sample_count,
            good_count=review.good_count,
            satisfaction_rate=review.satisfaction_rate,
            ranking_score=review.ranking_score,
            is_insufficient=review.is_insufficient,
            pros=review.pros,
            cons=review.cons,
            size_opinion=review.size_opinion,
            source_review_ids=review.source_review_ids,
        ),
        purchase=PurchaseStatusView(
            is_purchased=purchase.is_purchased,
            is_consumable=purchase.is_consumable,
            label=purchase.label,
        ),
    )
    return (
        view,
        len(matched_likes),
        len(matched_dislikes),
        exclusion_rank,
        is_user_fixable,
        is_ambiguous_warning,
    )


def _shopping_evidence(
    record: ProductRecord, size: SizeResult, dislikes: list[str], requested_tags: frozenset[str],
) -> CategoryEvidence:
    inspect = policy_for(record).inspect
    if inspect is None:
        return CategoryEvidence()
    return inspect(record, size, dislikes, requested_tags)


# 대화에서는 판정 장애를 정상적인 확인 필요 결과로 저장하지 않는다.
SHOPPING_POLICY = EvaluationPolicy(
    collect_evidence=_shopping_evidence,
    judge_size=lambda ports, record, pet: ports.judge_size(record, pet),
    judge_allergy=lambda ports, record, pet, extra: ports.judge_allergy(record, pet, extra),
    include_review_warning=False,
)


def evaluate_products(
    *,
    products: list[ProductRecord],
    pet: PetRead | None,
    ports: DomainPorts,
    category: str | None = None,
    budget: int | None = None,
    like_traits: list[str] | None = None,
    dislike_traits: list[str] | None = None,
    excluded_ingredients: list[str] | None = None,
    pinned_product_ids: list[UUID] | None = None,
    previous_recommended_ids: list[UUID] | None = None,
    dismissed_mismatch_ids: list[UUID] | None = None,
    include_ambiguous: bool = False,
    policy: EvaluationPolicy = CATALOG_POLICY,
    requested_tags: frozenset[str] = frozenset(),
    use_profile_preferences: bool = True,
    check_deadline: Callable[[], None] | None = None,
) -> RecommendationResultView:
    """판정 포트 결과만으로 3버킷 분류와 결정론적 정렬을 수행한다 (LLM 호출 0회)."""
    preferences = pet.preferences if pet is not None and use_profile_preferences else None
    effective_likes = list(preferences.like if preferences is not None else [])
    if like_traits:
        effective_likes.extend(like_traits)

    # dislike A안: 절대 excluded로 빼지 않고 순위 하향 + 주의 표시만 한다.
    effective_dislikes = list(preferences.dislike if preferences is not None else [])
    if dislike_traits:
        effective_dislikes.extend(dislike_traits)

    extra_excluded = list(excluded_ingredients or [])
    pinned_set = set(pinned_product_ids or [])
    previous_set = set(previous_recommended_ids or [])
    dismissed_set = set(dismissed_mismatch_ids or [])

    recommended_entries: list[tuple[tuple[object, ...], EvaluatedProductView]] = []
    needs_check_entries: list[tuple[tuple[object, ...], EvaluatedProductView]] = []
    excluded_entries: list[tuple[tuple[object, ...], EvaluatedProductView]] = []
    pinned_items: list[EvaluatedProductView] = []
    previous_mismatches: list[EvaluatedProductView] = []

    for record in products:
        if check_deadline:
            check_deadline()
        if category and category != "all" and record.detail.category != category:
            continue

        (
            view,
            like_count,
            dislike_count,
            exclusion_rank,
            is_user_fixable,
            is_ambiguous_warning,
        ) = _evaluate_single_product(
            record,
            pet,
            budget=budget,
            like_traits=effective_likes,
            dislike_traits=effective_dislikes,
            extra_excluded=extra_excluded,
            requested_tags=requested_tags,
            pinned_ids=pinned_set,
            previous_ids=previous_set,
            dismissed_ids=dismissed_set,
            include_ambiguous=include_ambiguous,
            policy=policy,
            ports=ports,
        )

        if view.is_pinned:
            pinned_items.append(view)
        if view.is_previous_mismatch:
            previous_mismatches.append(view)

        enough_reviews = 0 if view.review.sample_count >= MIN_REVIEW_SAMPLE else 1
        rank_score = -(view.review.ranking_score or 0.0)
        sample_key = -view.review.sample_count

        if view.bucket == "recommended":
            key = (
                1 if dislike_count > 0 else 0,
                1 if is_ambiguous_warning else 0,
                -like_count,
                enough_reviews,
                rank_score,
                sample_key,
                view.price if budget is not None else 0,
                str(view.product_id),
            )
            recommended_entries.append((key, view))
        elif view.bucket == "needs_check":
            key = (
                0 if is_user_fixable else 1,
                enough_reviews,
                rank_score,
                sample_key,
                str(view.product_id),
            )
            needs_check_entries.append((key, view))
        else:
            key = (-exclusion_rank, str(view.product_id))
            excluded_entries.append((key, view))

    recommended = [view for _, view in sorted(recommended_entries, key=lambda pair: pair[0])]
    needs_check = [view for _, view in sorted(needs_check_entries, key=lambda pair: pair[0])]
    excluded = [view for _, view in sorted(excluded_entries, key=lambda pair: pair[0])]

    blocked_by_reason: str | None = None
    if not recommended:
        if needs_check:
            blocked_by_reason = "확실히 추천할 상품이 없어 확인 필요 상품을 먼저 살펴봐 주세요."
        elif excluded and budget is not None:
            blocked_by_reason = "조건(예산·안전·치수)을 모두 만족하는 상품이 없습니다."
        elif excluded:
            blocked_by_reason = "안전·치수·재고 조건을 만족하는 상품이 없습니다."
        else:
            blocked_by_reason = "해당 카테고리에 판매 중인 상품이 없습니다."

    return RecommendationResultView(
        pet_id=pet.pet_id if pet is not None else None,
        include_ambiguous=include_ambiguous,
        recommended=recommended,
        needs_check=needs_check,
        excluded=excluded,
        pinned_items=pinned_items,
        previous_mismatches=previous_mismatches,
        blocked_by_reason=blocked_by_reason,
    )
