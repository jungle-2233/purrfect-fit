"""상품별 치수·원료·선호·재고 판정과 쇼핑 검색 평가."""

from collections.abc import Callable
from dataclasses import dataclass
from typing import Literal
from uuid import UUID

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.codes.models import CommonCode
from app.codes.product_tags import PRODUCT_TAGS
from app.pets import service as pets_service
from app.pets.schemas import PetRead
from app.products.ingredients import normalize_name, read_ingredients
from app.products.models import Product
from app.products.service import _matching_products, search_candidate_products
from app.recommendations.policies.search_conditions.scope import SearchScope
from app.recommendations.ports import (
    MIN_REVIEW_SAMPLE,
    AllergyResult,
    DomainPorts,
    ProductRecord,
    PurchaseResult,
    ReviewResult,
    SizeResult,
    build_shopping_ports,
    load_alias_map,
    load_visible_products,
)
from app.recommendations.schemas import (
    AllergyJudgmentView,
    EvaluatedProductView,
    PreferenceChecks,
    PurchaseStatusView,
    RecommendationResultView,
    ReviewSummaryView,
    SizeJudgmentView,
)
from app.snack_verdicts.service import EDIBLE

SUITABILITY_GUIDANCE = """[상품 적합성]
서버의 치수·재고·알레르기 판정을 따른다. 필수 조건과 맞는 옵션의 재고를 확인한다.
is_sold_out은 상품 전체, size_availability는 해당 사이즈, not_applicable은 판정 대상 밖이다.
검색에 적용한 조건과 상품에서 확인한 사실을 구분한다. 잘린 원료 목록은 원료 부재의 근거가 아니다.
allergy_reason=pet_allergy_unknown은 아이 정보 미등록,
no_ingredients와 unread_ingredient는 상품 원료 정보 문제다. 이미 알려진 알레르기와
상품에 그 원료가 들어 있는지 여부를 구별한다. 품절과도 구분한다.
해당 원료 포함 여부가 불명확하면 확인 전에는 급여하지 않도록 안내한다.
확인 방법은 포장지의 전체 원료표를 살펴보거나 판매자에게 문의하는 것이다.
판매자 설명과 개별 후기를 구별한다. 개별 후기만으로 사양이나 전체 경향을 추정하지 않는다.
확인된 구조가 보호자의 불편을 어떻게 덜 수 있을지 근거와 함께 추론한다.
예컨대 등판 지퍼는 등에서 여미기 편할 수 있지만 다리를 끼우지 않는다는 뜻은 아니다.
폴리에스터만으로 생활 방수를, 방수 표시만으로 완전 방수를 추정하지 않는다.
태그 누락만으로 기능이 없다고 판단하지 않는다.

의류의 size_status=fit은 현재 치수에 size가 맞는다는 뜻이다. recommended에도
ambiguous가 있으므로 fit을 우선한다. 넉넉한 옷을 원하지 않으면
경계 후보를 권하지 않는다. 경계 후보를 추천할 때만 closest_size와 warnings의 여유 부위·수치를
알리고 fit과 구별한다. slack_cm은 limiting_part 한 부위의 치수 차이다. 서버 판정 범위를 넘어
치수만으로 옷 전체의 밀착도·착용감·활동성·무게·보온성을 추정하지 않는다.
"""

_LEG_INSERTION_DISLIKES = {"다리 끼우는 옷", "다리 끼움", "leg_insertion"}
_RUSTLING_DISLIKES = {"바스락거리는 소리", "바스락거림", "rustling"}
# 판매자 검색어 전체를 검색하지 않는다. 검토된 표현이라도 해당 상품에 등록돼야 한다.
_SHOPPING_EXACT_ALIASES = {"패딩 베스트"}


def clothing_dislike_codes(dislikes: list[str]) -> set[str]:
    codes = set()
    if set(dislikes) & _LEG_INSERTION_DISLIKES:
        codes.add("leg_insertion")
    if set(dislikes) & _RUSTLING_DISLIKES:
        codes.add("rustling")
    if "thickness_thick" in dislikes:
        codes.add("thickness_thick")
    return codes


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


def _tag_matches_trait(tag: str, trait: str) -> bool:
    """PR #233 영문 코드는 전체 일치, 기존 한글 태그는 부정 오탐을 피하며 부분 일치한다."""
    if not trait:
        return False
    if tag == trait:
        return True
    if tag.isascii() and trait.isascii():
        return False

    compact_tag = tag.replace(" ", "")
    compact_trait = trait.replace(" ", "")
    if compact_trait not in compact_tag:
        return False
    return (
        f"{compact_trait}없음" not in compact_tag
        and f"{compact_trait}불가" not in compact_tag
    )


def _match_traits(
    record: ProductRecord,
    traits: list[str],
) -> list[str]:
    matched: list[str] = []
    candidates = [*record.detail.tags, *record.search_keywords]
    for trait in dict.fromkeys(t.strip() for t in traits if t.strip()):
        if any(_tag_matches_trait(tag, trait) for tag in candidates):
            matched.append(trait)
    return matched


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
    allows_boundary: Callable[[ProductRecord, SizeResult], bool]
    judge_size: Callable[[DomainPorts, ProductRecord, PetRead | None], SizeResult]
    judge_allergy: Callable[[DomainPorts, ProductRecord, PetRead | None, list[str]], AllergyResult]
    preference_checks: Callable[[ProductRecord, list[str]], PreferenceChecks]
    include_review_warning: bool


CATALOG_POLICY = EvaluationPolicy(
    allows_boundary=lambda record, size: True,
    judge_size=_safe_judge_size,
    judge_allergy=_safe_judge_allergy,
    preference_checks=lambda record, dislikes: {},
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

    matched_likes = _match_traits(record, like_traits)
    matched_dislikes = _match_traits(record, dislike_traits)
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
    checks = policy.preference_checks(record, dislike_traits)
    check_reasons = [_CHECK_REASONS[code, status] for code, status in checks.items()]
    unknown_reasons.extend(check_reasons)
    if allergy.status == "unknown":
        unknown_reasons.append(allergy.reason)
        if not allergy.unknown_ingredients:
            is_user_fixable = True

    is_ambiguous_warning = False
    if size.status == "ambiguous":
        if include_ambiguous and policy.allows_boundary(record, size):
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

    view = EvaluatedProductView(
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
        allergy=AllergyJudgmentView(
            status=allergy.status,
            registered_status=pet.allergy_status if pet and product.category in EDIBLE else None,
            matched_ingredients=allergy.matched_ingredients,
            unknown_ingredients=allergy.unknown_ingredients,
            reason=allergy.reason,
            reason_code=allergy.reason_code,
            checked_allergies=(
                [item.name for item in pet.allergies]
                if pet and product.category in EDIBLE and allergy.status == "safe" else []
            ),
            checked_exclusions=extra_excluded if allergy.status == "safe" else [],
        ),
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


def _wearing_method(tags: set[str]) -> Literal["step_in", "no_step_in", "unknown"]:
    if tags & {
        "leg_insertion", "all_in_one", PRODUCT_TAGS["leg_insertion"], PRODUCT_TAGS["all_in_one"],
    }:
        return "step_in"
    if tags & {"no_leg_insertion", PRODUCT_TAGS["no_leg_insertion"]}:
        return "no_step_in"
    return "unknown"


def _has_rustling_tag(tags: set[str]) -> bool:
    return bool(tags & {"rustling", PRODUCT_TAGS["rustling"]})


_CHECK_REASONS = {
    ("leg_insertion", "conflict"): "다리를 끼워 입는 옷이에요.",
    ("leg_insertion", "unknown"): "다리를 끼우는 방식인지 확인이 필요해요.",
    ("rustling", "conflict"): "바스락거리는 소재예요.",
    ("rustling", "unknown"): "바스락거리는 소재인지 확인이 필요해요.",
    ("thickness_thick", "conflict"): "두꺼운 옷으로 등록돼 있어요.",
    ("thickness_thick", "unknown"): "두께 정보가 없어 확인이 필요해요.",
}


def has_disliked_feature(tags: set[str], dislikes: set[str]) -> bool:
    """싫어하는 특징이 있다고 확인된 상품인지. 태그가 없어 모르는 상품은 False다."""
    if dislikes & _LEG_INSERTION_DISLIKES and _wearing_method(tags) == "step_in":
        return True
    return bool(dislikes & _RUSTLING_DISLIKES) and _has_rustling_tag(tags)


def _shopping_preference_checks(record: ProductRecord, dislikes: list[str]) -> PreferenceChecks:
    if record.detail.category != "clothes":
        return {}
    tags = set(record.detail.tags)
    checks: PreferenceChecks = {}
    codes = clothing_dislike_codes(dislikes)
    if "leg_insertion" in codes:
        method = _wearing_method(tags)
        if method == "step_in":
            checks["leg_insertion"] = "conflict"
        elif method == "unknown":
            checks["leg_insertion"] = "unknown"
    if "rustling" in codes:
        checks["rustling"] = "conflict" if _has_rustling_tag(tags) else "unknown"
    if "thickness_thick" in codes:
        if tags & {"thickness_thick", PRODUCT_TAGS["thickness_thick"]}:
            checks["thickness_thick"] = "conflict"
        elif not tags & {"thickness_thin", PRODUCT_TAGS["thickness_thin"]}:
            checks["thickness_thick"] = "unknown"
    return checks


# 대화에서는 판정 장애를 정상적인 확인 필요 결과로 저장하지 않는다.
SHOPPING_POLICY = EvaluationPolicy(
    allows_boundary=lambda record, size: (
        record.detail.category == "clothes" and size.loose_only and size.availability == "available"
    ),
    judge_size=lambda ports, record, pet: ports.judge_size(record, pet),
    judge_allergy=lambda ports, record, pet, extra: ports.judge_allergy(record, pet, extra),
    preference_checks=_shopping_preference_checks,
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


def catalog_categories(db: Session) -> dict[str, str]:
    rows = db.scalars(select(CommonCode).where(CommonCode.group_code == "CATEGORY")
                      .order_by(CommonCode.sort_order, CommonCode.code))
    return {row.code: "의류" if row.code == "clothes" else row.name for row in rows}


def _exploration_scores(db: Session, ids: list[UUID], query: str) -> dict[UUID, int]:
    """필수 조건을 통과한 상품만 대상으로 탐색어 일치 수를 센다."""
    # 긴 문장은 단어마다 하위 쿼리를 늘리지 않고 기존 검색 방식으로 처리한다.
    terms = query.split()
    if len(terms) > 6:
        terms = [query]
    matches = [
        Product.id.in_(_matching_products(term).with_only_columns(Product.id).correlate(None))
        for term in terms
    ]
    if query in _SHOPPING_EXACT_ALIASES:
        terms = [*terms, query]
        phrase_match = _matching_products(query, exact_aliases=_SHOPPING_EXACT_ALIASES)
        matches.append(Product.id.in_(phrase_match.with_only_columns(Product.id).correlate(None)))
    rows = db.execute(select(Product.id, Product.description, *matches).where(Product.id.in_(ids)))
    scores = {}
    for pid, blocks, *hits in rows:
        description = "\n".join(
            block.get("text", "") for block in blocks or [] if block.get("type") == "text"
        ).casefold()
        # 상품명·브랜드·태그·별칭 일치를 설명 본문보다 우선한다.
        score = sum(2 if hit else int(term.casefold() in description)
                    for term, hit in zip(terms, hits, strict=True))
        if score:
            scores[pid] = score
    return scores


def _has_required_ingredients(
    product: ProductRecord, names: list[str], aliases: dict[str, str],
) -> bool:
    detail = product.detail
    if detail.category not in EDIBLE:
        return False

    ingredients = detail.ingredients or read_ingredients(detail.raw_ingredients or "", aliases)
    codes = {
        row.ingredient_code or aliases.get(normalize_name(row.raw_name)) for row in ingredients
    }
    codes.discard(None)
    return all(aliases.get(normalize_name(name)) in codes for name in names)


def _shopping_candidate_ids(db: Session, scope: SearchScope) -> list[UUID]:
    required = [code for code, wanted in scope.traits.items() if wanted]
    return search_candidate_products(
        db, category=scope.category_filter, query=scope.query,
        required_tags=list(dict.fromkeys([*required, *scope.exploration_tags])),
        budget=scope.budget,
        exact_aliases=_SHOPPING_EXACT_ALIASES,
    )


def evaluate_shopping_turn(
    db: Session, user_id: UUID, pet_id: UUID, scope: SearchScope,
    *, check_deadline: Callable[[], None] | None = None,
    chest_cm: float | None = None,
    previous_chest_cm: float | None = None,
    candidate_ids: set[UUID] | None = None,
    session_pet: PetRead | None = None,
) -> RecommendationResultView:
    if check_deadline:
        check_deadline()
    pet = session_pet or pets_service.get_pet(db, user_id, pet_id)
    if chest_cm is not None:
        pet = pet.model_copy(update={"chest_cm": chest_cm})
    traits = scope.traits
    excluded_tags = [code for code, wanted in traits.items() if not wanted]
    if check_deadline:
        check_deadline()
    matching_ids = _shopping_candidate_ids(db, scope)
    if candidate_ids is not None:
        matching_ids = [pid for pid in matching_ids if pid in candidate_ids]
    scores = {}
    if matching_ids and scope.exploration_query:
        scores = _exploration_scores(db, matching_ids, scope.exploration_query)
        matching_ids = list(scores)
    if not matching_ids:
        return RecommendationResultView(
            pet_id=pet_id,
            blocked_by_reason="검색어와 조건을 함께 만족하는 상품을 찾지 못했어요.",
        )

    if check_deadline:
        check_deadline()
    products = load_visible_products(db, product_ids=set(matching_ids))
    if scope.required_ingredients:
        aliases = load_alias_map(db)
        products = [
            product for product in products
            if _has_required_ingredients(product, scope.required_ingredients, aliases)
        ]
        if not products:
            return RecommendationResultView(
                pet_id=pet_id, blocked_by_reason="요청한 원료가 확인된 상품이 없어요.",
            )
    if check_deadline:
        check_deadline()
    if excluded_tags:
        products = [
            product for product in products
            if product.detail.category == "clothes" and not any(
                _has_excluded_clothing_trait(set(product.detail.tags), code)
                for code in excluded_tags
            )
        ]
    if not products and excluded_tags:
        labels = ", ".join(PRODUCT_TAGS[code] for code in excluded_tags)
        return RecommendationResultView(
            pet_id=pet_id, blocked_by_reason=f"‘{labels}’ 제외 조건을 적용하면 후보가 없어요.",
        )

    dislikes = [
        item for item in pet.preferences.dislike
        if not clothing_dislike_codes([item]).intersection(traits)
    ]
    dislikes.extend(code for code, wanted in traits.items() if not wanted)
    result = evaluate_products(
        products=products,
        pet=pet,
        ports=build_shopping_ports(db, previous_chest_cm=previous_chest_cm),
        policy=SHOPPING_POLICY,
        include_ambiguous=True,
        check_deadline=check_deadline,
        excluded_ingredients=scope.excluded_ingredients,
        use_profile_preferences=False,
        like_traits=[*pet.preferences.like, *scope.preferred_tags],
        dislike_traits=dislikes,
    )
    training_tag = "training_treat"
    if traits.get(training_tag) or training_tag in scope.preferred_tags:
        purpose = PRODUCT_TAGS[training_tag]
        for item in (*result.recommended, *result.needs_check):
            if item.category == "snack" and training_tag in item.tags:
                item.verified_feeding_purpose = training_tag
                item.reasons.append(f"확인된 급여 용도: {purpose}")

    if scores:
        for bucket in (result.recommended, result.needs_check):
            bucket.sort(key=lambda item: -scores[item.product_id])
    if scope.prefers_category:
        for bucket in (result.recommended, result.needs_check):
            bucket.sort(key=lambda item: item.category != scope.category_code)
    elif (scope.category_code == "clothes" and not scope.query
          and not scores and not scope.prefer_cheaper):
        # 일반 의류 탐색에서는 옷 치수 판정 대상이 아닌 신발보다 핏 비교가 가능한 옷을 먼저 본다.
        result.recommended.sort(key=lambda item: item.size.status == "not_applicable")
    return result


def _has_excluded_clothing_trait(tags: set[str], code: str) -> bool:
    if code == "leg_insertion":
        return _wearing_method(tags) == "step_in"
    return bool(tags & {code, PRODUCT_TAGS[code]})
