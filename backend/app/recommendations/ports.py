from collections import defaultdict
from collections.abc import Callable
from dataclasses import dataclass, field, replace
from typing import Literal
from uuid import UUID

from sqlalchemy import or_, select
from sqlalchemy.orm import Session, load_only

from app.core.images import build_public_image_url
from app.orders.models import Order, OrderItem
from app.pets.schemas import PetRead
from app.products.ingredients import normalize_name, read_ingredients
from app.products.models import (
    IngredientAlias,
    Product,
    ProductIngredient,
    ProductOption,
    ProductSize,
)
from app.products.schemas import Ingredient, Option, ProductDetail, Size
from app.recommendations.schemas import (
    AllergyStatus,
    ReviewSummaryItem,
    SizeAvailability,
    SizeStatus,
)
from app.reviews import summary
from app.reviews.models import Review
from app.seller.models import SellerProductConfig
from app.size_verdicts.manual import is_shoe as is_shoe_product
from app.size_verdicts.manual import manual_size_check
from app.size_verdicts.schemas import SizeVerdict
from app.size_verdicts.service import (
    CHEST_LIMITS,
    STRETCHY_CHEST_LIMITS,
    body_range_parts,
    body_range_required_part,
    judge_product,
)
from app.snack_verdicts.schemas import Reason
from app.snack_verdicts.service import EDIBLE
from app.snack_verdicts.service import judge_allergy as judge_snack_product

CONSUMABLE_CATEGORIES: frozenset[str] = frozenset({"food", "snack"})
MIN_REVIEW_SAMPLE = 3
BAYESIAN_PRIOR_MEAN = 0.70
BAYESIAN_PRIOR_WEIGHT = 10.0

PART_LABELS: dict[str, str] = {
    "neck_cm": "목둘레",
    "chest_cm": "가슴둘레",
    "back_cm": "등길이",
}
_POSITIVE_ANSWERS: dict[str, frozenset[str]] = {
    "size": frozenset({"just_right"}),
    "appetite": frozenset({"well"}),
    "after_eating": frozenset({"fine"}),
    "satisfaction": frozenset({"good"}),
}
_NEGATIVE_ANSWERS: dict[str, frozenset[str]] = {
    "size": frozenset({"small", "large"}),
    "appetite": frozenset({"none"}),
    "after_eating": frozenset({"upset"}),
    "satisfaction": frozenset({"bad"}),
}


@dataclass(frozen=True)
class ProductRecord:
    detail: ProductDetail
    category_detail: str | None = None
    search_keywords: tuple[str, ...] = ()


@dataclass(frozen=True)
class SizeResult:
    status: SizeStatus
    recommended_size_id: UUID | None = None
    recommended_size_label: str | None = None
    closest_size_id: UUID | None = None
    closest_size_label: str | None = None
    reason: str = ""
    is_recommended_size_sold_out: bool = False
    availability: SizeAvailability | None = None
    missing_dog_parts: list[str] = field(default_factory=list)
    missing_product_parts: list[str] = field(default_factory=list)
    limiting_part: Literal["neck", "chest", "back"] | None = None
    slack_cm: float | None = None
    chest_slack_cm: float | None = None
    loose_only: bool = False
    requires_manual_check: bool = False
    missing_profile_parts: tuple[str, ...] = ()
    used_previous_measurement: bool = False


@dataclass(frozen=True)
class AllergyResult:
    status: AllergyStatus
    matched_ingredients: list[str] = field(default_factory=list)
    unknown_ingredients: list[str] = field(default_factory=list)
    reason: str = ""
    reason_code: Reason | None = None


@dataclass(frozen=True)
class ReviewResult:
    sample_count: int
    good_count: int
    satisfaction_rate: float | None
    ranking_score: float | None
    is_insufficient: bool
    pros: list[ReviewSummaryItem] | None = None
    cons: list[ReviewSummaryItem] | None = None
    size_opinion: str | None = None
    source_review_ids: list[str] = field(default_factory=list)


@dataclass(frozen=True)
class PurchaseResult:
    is_purchased: bool
    is_consumable: bool
    label: str | None = None


@dataclass(frozen=True)
class DomainPorts:
    """외부 도메인(알레르기 판정·후기 요약·주문)이 API로 분리되면 어댑터만 교체한다."""

    judge_size: Callable[[ProductRecord, PetRead | None], SizeResult]
    judge_allergy: Callable[[ProductRecord, PetRead | None, list[str]], AllergyResult]
    read_reviews: Callable[[ProductRecord, PetRead | None], ReviewResult]
    read_purchase: Callable[[ProductRecord], PurchaseResult]


def compute_bayesian_score(good_count: int, sample_count: int) -> float | None:
    """소표본 착시(3/3 > 27/30)를 막기 위해 카테고리 사전 평균으로 수축한 점수를 반환한다."""
    if sample_count < MIN_REVIEW_SAMPLE:
        return None
    numerator = good_count + BAYESIAN_PRIOR_WEIGHT * BAYESIAN_PRIOR_MEAN
    denominator = sample_count + BAYESIAN_PRIOR_WEIGHT
    return round(numerator / denominator, 4)


def is_shoe(record: ProductRecord) -> bool:
    return is_shoe_product(
        category=record.detail.category, tags=record.detail.tags,
        category_detail=record.category_detail,
    )


def should_judge_size(record: ProductRecord) -> bool:
    """치수 확인이 필요한 상품인지 판단한다. 공식으로 계산 가능한지는 별개다."""
    product = record.detail
    return bool(product.sizes or product.category == "clothes" or manual_check_for_product(record))


def manual_check_for_product(record: ProductRecord) -> str | None:
    product = record.detail
    return manual_size_check(
        category=product.category, tags=product.tags,
        category_detail=record.category_detail,
    )


def _is_size_sold_out(product: ProductDetail, size_id: UUID | None) -> bool:
    if size_id is None:
        return False
    linked = [option for option in product.options if option.size_id == size_id]
    if not linked:
        return False
    return all(option.stock <= 0 for option in linked)


def _format_size_reason(size: SizeVerdict, *, is_recommended: bool) -> str:
    details: list[str] = []
    for key, label in (("neck", "목"), ("chest", "가슴"), ("back", "등")):
        part = getattr(size, key)
        if part.slack_cm is None:
            continue
        if part.verdict == "fit":
            details.append(f"{label} {part.slack_cm:g}cm 여유")
        elif part.slack_cm < 0:
            details.append(f"{label} {-part.slack_cm:g}cm 작음")
        else:
            details.append(f"{label} {part.slack_cm:g}cm 여유")

    summary = ", ".join(details)
    if is_recommended:
        return (
            f"{size.size_label} 사이즈 추천 ({summary})"
            if summary
            else f"{size.size_label} 추천"
        )
    if size.verdict == "ambiguous":
        return (
            f"{size.size_label} 사이즈 여유가 경계 구간 ({summary})"
            if summary
            else f"{size.size_label} 사이즈 여유 경계 구간"
        )
    return f"{size.size_label} 사이즈 부적합 ({summary})" if summary else "맞는 사이즈 없음"


def _missing_dog_parts(pet: PetRead) -> list[str]:
    return [part for part in ("neck_cm", "chest_cm", "back_cm") if getattr(pet, part) is None]


def _missing_product_parts(product: ProductDetail) -> list[str]:
    if not product.sizes:
        return ["neck_cm", "chest_cm", "back_cm"]
    return [
        part
        for part in ("neck_cm", "chest_cm", "back_cm")
        if all(getattr(size, part) is None for size in product.sizes)
    ]


def judge_size_via_service(
    record: ProductRecord, pet: PetRead | None, *, check_purchase_option: bool = False,
    check_boundary_option: bool = False,
    previous_chest_cm: float | None = None,
) -> SizeResult:
    """등록된 품목과 치수표 유형에 따라 프로필 비교 전략을 선택한다."""
    product = record.detail
    if pet is not None and (required := body_range_required_part(
        product, category_detail=record.category_detail,
    )):
        parts = body_range_parts(product.sizes, required)
        comparable = tuple(f"{part}_cm" for part in parts if any(
            getattr(size, f"{part}_min_cm") is not None and getattr(size, f"{part}_cm") is not None
            for size in product.sizes
        ))
        return _compare_with_profile(
            pet, comparable, previous_chest_cm,
            lambda profile: _compare_body_ranges(record, profile, parts),
        )

    if check := manual_check_for_product(record):
        return SizeResult(status="unknown", reason=check, requires_manual_check=True)
    if not should_judge_size(record):
        return SizeResult(status="not_applicable", reason="사이즈 판정 대상이 아닌 상품입니다.")

    product = record.detail
    if not product.sizes:
        return SizeResult(
            status="unknown",
            reason="상품 치수표가 없습니다.",
            missing_product_parts=["neck_cm", "chest_cm", "back_cm"],
        )

    if product.size_measure_type != "garment":
        return SizeResult(
            status="unknown",
            reason="옷 실측(garment) 치수 여부가 확인되지 않았습니다.",
        )

    if pet is None:
        return SizeResult(
            status="unknown",
            reason="반려동물을 선택하면 사이즈를 판정할 수 있습니다.",
            missing_dog_parts=["neck_cm", "chest_cm", "back_cm"],
        )

    comparable = tuple(part for part in PART_LABELS if any(
        getattr(size, part) is not None for size in product.sizes
    ))
    return _compare_with_profile(
        pet, comparable, previous_chest_cm,
        lambda profile: _compare_garment(
            product, profile, check_purchase_option=check_purchase_option,
            check_boundary_option=check_boundary_option,
        ),
    )


def _compare_with_profile(
    pet: PetRead, comparable_parts: tuple[str, ...], previous_chest_cm: float | None,
    compare: Callable[[PetRead], SizeResult],
) -> SizeResult:
    missing = tuple(part for part in comparable_parts if getattr(pet, part) is None)
    use_previous = previous_chest_cm is not None and "chest_cm" in missing
    profile = pet.model_copy(update={"chest_cm": previous_chest_cm}) if use_previous else pet
    return replace(
        compare(profile), missing_profile_parts=missing, used_previous_measurement=use_previous,
    )


def _compare_body_ranges(
    record: ProductRecord, pet: PetRead, required: tuple[str, ...],
) -> SizeResult:
    product = record.detail
    verdict = judge_product(pet, product, category_detail=record.category_detail)
    if verdict.verdict == "fit":
        return _choose_purchasable_fit(product, verdict.sizes)
    if verdict.verdict == "unfit":
        return SizeResult(status="unfit", reason="판매자 권장 몸 치수에 맞는 사이즈가 없습니다.")
    if sum(size.verdict == "fit" for size in verdict.sizes) > 1:
        return SizeResult(
            status="unknown", requires_manual_check=True,
            reason="판매자 권장 범위에 맞는 사이즈가 여러 개예요. 상세 옵션을 확인해 주세요.",
        )

    # 실측을 채우면 비교할 수 있는 판매자 범위가 있을 때만 반려견 치수 누락으로 구분한다.
    chart = {size.size_id: size for size in product.sizes}
    for size in verdict.sizes:
        if size.verdict != "unknown":
            continue
        row = chart[size.size_id]
        if all(getattr(row, f"{part}_min_cm") is not None
               and getattr(row, f"{part}_cm") is not None for part in required):
            missing = [f"{part}_cm" for part in required if getattr(pet, f"{part}_cm") is None]
            labels = ", ".join(PART_LABELS[part] for part in missing)
            return SizeResult(
                status="unknown", reason=f"강아지 치수({labels})가 입력되지 않았습니다.",
                missing_dog_parts=missing,
            )

    return SizeResult(
        status="unknown", requires_manual_check=True,
        reason=manual_check_for_product(record) or "판매자 권장 몸 치수를 확인해 주세요.",
    )


def _compare_garment(
    product: ProductDetail, pet: PetRead, *, check_purchase_option: bool,
    check_boundary_option: bool,
) -> SizeResult:
    verdict = judge_product(pet, product)
    size_by_id = {size.size_id: size for size in verdict.sizes}

    if verdict.verdict == "fit" and verdict.recommended_size_id is not None:
        if check_purchase_option:
            return _choose_purchasable_fit(product, verdict.sizes)
        chosen = size_by_id[verdict.recommended_size_id]
        sold_out = _is_size_sold_out(product, chosen.size_id)
        reason = _format_size_reason(chosen, is_recommended=True)
        if sold_out:
            reason = f"{reason} · 해당 사이즈 품절"
        return SizeResult(
            status="fit",
            recommended_size_id=chosen.size_id,
            recommended_size_label=chosen.size_label,
            reason=reason,
            is_recommended_size_sold_out=sold_out,
        )

    if verdict.verdict in ("ambiguous", "unfit") and verdict.closest_size_id is not None:
        closest = size_by_id[verdict.closest_size_id]
        if (
            verdict.verdict == "ambiguous" and check_boundary_option
            and product.category == "clothes"
        ):
            return _check_boundary_option(product, closest)
        return SizeResult(
            status=verdict.verdict,
            closest_size_id=closest.size_id,
            closest_size_label=closest.size_label,
            reason=_format_size_reason(closest, is_recommended=False),
            missing_dog_parts=_missing_dog_parts(pet) if verdict.verdict == "ambiguous" else [],
        )

    missing_dog = _missing_dog_parts(pet)
    missing_prod = _missing_product_parts(product)
    labels = ", ".join(PART_LABELS[part] for part in (missing_dog or missing_prod))
    if missing_dog:
        reason = f"강아지 치수({labels})가 입력되지 않았습니다."
    elif missing_prod:
        reason = f"상품 치수({labels})가 누락되어 판정할 수 없습니다."
    else:
        reason = "사이즈를 판정할 수 없습니다."
    return SizeResult(
        status="unknown",
        reason=reason,
        missing_dog_parts=missing_dog,
        missing_product_parts=missing_prod,
    )


def _check_boundary_option(product: ProductDetail, size: SizeVerdict) -> SizeResult:
    # 가슴은 양수 여유라도 빠듯할 수 있어 공식 적합 구간의 상한과 비교한다.
    chest_limits = STRETCHY_CHEST_LIMITS if product.is_stretchy else CHEST_LIMITS
    boundary = [
        (label, part.slack_cm, upper)
        for label, part, upper in (
            ("목", size.neck, 0), ("가슴", size.chest, chest_limits[2]), ("등", size.back, 0)
        )
        if part.verdict == "ambiguous"
    ]
    loose = bool(boundary) and all(cm is not None and cm > upper for _, cm, upper in boundary)

    availability = _option_availability(product, size.size_id)
    reason = _format_size_reason(size, is_recommended=False)
    if loose:
        parts = ", ".join(f"{label} {cm:g}cm" for label, cm, _ in boundary)
        reason = f"{size.size_label} 사이즈는 {parts} 여유가 있어 넉넉할 수 있어요."
    if availability == "sold_out":
        reason += " 해당 사이즈는 품절이에요."
    elif availability == "unlinked":
        reason += " 해당 사이즈의 구매 옵션을 확인할 수 없어요."
    return SizeResult(
        status="ambiguous", closest_size_id=size.size_id, closest_size_label=size.size_label,
        reason=reason, availability=availability, loose_only=loose,
        chest_slack_cm=size.chest.slack_cm,
    )


def _option_availability(product: ProductDetail, size_id: UUID) -> SizeAvailability:
    options = [option for option in product.options if option.size_id == size_id]
    if not options:
        return "unlinked"
    return "available" if any(option.stock > 0 for option in options) else "sold_out"


def _choose_purchasable_fit(product: ProductDetail, sizes: list[SizeVerdict]) -> SizeResult:
    fits = [size for size in sizes if size.verdict == "fit"]
    first_unlinked = None
    for size in fits:
        availability = _option_availability(product, size.size_id)
        if availability == "available":
            return _size_for_purchase(size, "available")
        if availability == "unlinked" and first_unlinked is None:
            first_unlinked = size
    if first_unlinked is not None:
        return _size_for_purchase(first_unlinked, "unlinked")
    return _size_for_purchase(fits[0], "sold_out")


def _size_for_purchase(size: SizeVerdict, availability: SizeAvailability) -> SizeResult:
    slack = None
    limiting_part = None
    if availability == "available":
        parts = ((size.neck, "neck"), (size.chest, "chest"), (size.back, "back"))
        allowances = [
            (value, label) for part, label in parts if (value := part.slack_cm) is not None
        ]
        if allowances:
            slack, limiting_part = min(allowances, key=lambda allowance: allowance[0])
            label = PART_LABELS[f"{limiting_part}_cm"]
            reason = f"{size.size_label} 사이즈 · {label} {slack:g}cm 여유 · 구매 가능"
        else:
            reason = f"{size.size_label} 사이즈 · 판매자 권장 몸 치수 범위 충족 · 구매 가능"
    elif availability == "unlinked":
        reason = f"{size.size_label}은 맞지만 치수표와 구매 옵션의 연결을 확인할 수 없어요."
    else:
        reason = f"{size.size_label} 사이즈는 맞지만 지금은 품절이에요."
    return SizeResult(
        status="fit",
        recommended_size_id=size.size_id,
        recommended_size_label=size.size_label,
        reason=reason,
        is_recommended_size_sold_out=availability == "sold_out",
        availability=availability,
        limiting_part=limiting_part,
        slack_cm=slack,
        chest_slack_cm=size.chest.slack_cm,
    )


def judge_recommendation_allergy(
    record: ProductRecord,
    pet: PetRead | None,
    extra_excluded_names: list[str],
    alias_map: dict[str, str],
) -> AllergyResult:
    """공식 등록 알레르기 판정과 이번 요청의 제외 원료를 합친다."""
    product = record.detail
    registered = _judge_registered_allergy(product, pet)
    if not extra_excluded_names or (
        product.category not in EDIBLE and not (product.ingredients or product.raw_ingredients)
    ):
        return registered

    requested = _judge_requested_exclusions(product, extra_excluded_names, alias_map)
    if requested is None:
        return registered
    if requested.status == "has":
        matched = list(
            dict.fromkeys(registered.matched_ingredients + requested.matched_ingredients)
        )
        return AllergyResult(
            status="has",
            matched_ingredients=matched,
            reason=f"알레르기/제외 원료 포함: {', '.join(matched)}",
        )
    if registered.status == "not_applicable" or (
        registered.status == "safe" and requested.status == "unknown"
    ):
        return requested
    return registered


def _judge_registered_allergy(product: ProductDetail, pet: PetRead | None) -> AllergyResult:
    if product.category not in EDIBLE:
        return AllergyResult(status="not_applicable", reason="원료 판정 대상이 아닌 상품입니다.")
    if pet is None:
        return AllergyResult(
            status="unknown", reason="반려동물을 선택하면 알레르기를 확인할 수 있습니다."
        )

    verdict = judge_snack_product(pet, product)
    if verdict.verdict == "has":
        return AllergyResult(
            status="has",
            matched_ingredients=[
                row.raw_name for row in verdict.ingredients if row.verdict == "has"
            ],
            reason=f"알레르기 원료 포함: {', '.join(verdict.allergens)}",
        )
    if verdict.verdict == "safe":
        reason = (
            "등록된 알레르기 없음"
            if pet.allergy_status == "none"
            else "확인된 알레르기 원료 없음"
        )
        return AllergyResult(status="safe", reason=reason)

    reasons = {
        "pet_allergy_unknown": "강아지 알레르기 정보가 등록되지 않았습니다.",
        "no_ingredients": "상품 원료 정보를 확인할 수 없습니다.",
        "unlisted_allergy": "사전에 없는 알레르기 항목이 있어 원료표를 직접 확인해 주세요.",
        "unread_ingredient": "상품 원료 표기를 확인할 수 없습니다.",
        "egg_with_chicken": "닭 알레르기가 있어 계란 원료는 보호자 확인이 필요합니다.",
    }
    unknown: list[str] = []
    if verdict.reason == "no_ingredients":
        unknown = ["원료 미기재"]
    elif verdict.reason in ("unread_ingredient", "egg_with_chicken"):
        unknown = [row.raw_name for row in verdict.ingredients if row.verdict == "unknown"]
    return AllergyResult(
        status="unknown",
        unknown_ingredients=unknown,
        reason=reasons.get(verdict.reason or "", "원료 알레르기를 확인할 수 없습니다."),
        reason_code=verdict.reason,
    )


def _judge_requested_exclusions(
    product: ProductDetail, extra_excluded_names: list[str], alias_map: dict[str, str]
) -> AllergyResult | None:
    target_codes: set[str] = set()
    target_names: set[str] = set()
    for raw_excl in extra_excluded_names:
        norm = normalize_name(raw_excl)
        if not norm:
            continue
        resolved = alias_map.get(norm)
        if resolved:
            target_codes.add(resolved)
        target_names.add(norm)

    if not target_names:
        return None

    if product.ingredients:
        entries = [(ing.ingredient_code, ing.raw_name) for ing in product.ingredients]
    elif product.raw_ingredients and product.raw_ingredients.strip():
        parsed = read_ingredients(product.raw_ingredients, alias_map)
        entries = [(row.ingredient_code, row.raw_name) for row in parsed]
    else:
        return AllergyResult(
            status="unknown",
            unknown_ingredients=["원료 미기재"],
            reason="상품 원료 정보를 확인할 수 없습니다.",
            reason_code="no_ingredients",
        )

    if not entries:
        return AllergyResult(
            status="unknown",
            unknown_ingredients=[product.raw_ingredients or "원료 미기재"],
            reason="상품 원료 표기를 확인할 수 없습니다.",
            reason_code="unread_ingredient",
        )

    matched: list[str] = []
    unknown: list[str] = []
    has_chicken_egg_check = False

    for code, raw_name in entries:
        norm = normalize_name(raw_name)
        resolved = code or (alias_map.get(norm) if norm else None)
        if (resolved is not None and resolved in target_codes) or norm in target_names:
            matched.append(raw_name)
        elif resolved is None:
            unknown.append(raw_name)
        elif "chicken" in target_codes and resolved == "egg":
            has_chicken_egg_check = True
            unknown.append(raw_name)

    if matched:
        return AllergyResult(
            status="has",
            matched_ingredients=matched,
            reason=f"알레르기/제외 원료 포함: {', '.join(matched)}",
        )
    if has_chicken_egg_check:
        return AllergyResult(
            status="unknown",
            unknown_ingredients=unknown,
            reason="닭 알레르기가 있어 계란 원료는 보호자 확인이 필요합니다.",
            reason_code="egg_with_chicken",
        )
    if unknown:
        return AllergyResult(
            status="unknown",
            unknown_ingredients=unknown,
            reason=f"미확인 원료 표기: {', '.join(unknown)}",
            reason_code="unread_ingredient",
        )
    return AllergyResult(status="safe", reason="확인된 요청 제외 원료 없음")


def _classify_review_sentiment(review: Review) -> bool | None:
    """공식 REVIEW_* 공통코드 기준으로 긍정/부정을 판단한다."""
    if review.answers:
        for aspect, positives in _POSITIVE_ANSWERS.items():
            value = review.answers.get(aspect)
            if value in _NEGATIVE_ANSWERS[aspect]:
                return False
            if value in positives:
                return True
    if review.rating is not None:
        if review.rating >= 4:
            return True
        if review.rating <= 2:
            return False
    return None


def _parse_summary_items(raw_items: object) -> list[ReviewSummaryItem]:
    if not isinstance(raw_items, list):
        return []
    items: list[ReviewSummaryItem] = []
    for entry in raw_items:
        if not isinstance(entry, dict):
            continue
        text = entry.get("text")
        review_ids = entry.get("reviewIds", [])
        if isinstance(text, str) and text.strip():
            valid_ids = [str(rid) for rid in review_ids] if isinstance(review_ids, list) else []
            items.append(ReviewSummaryItem(text=text.strip(), review_ids=valid_ids))
    return items


def _count_reviews(similar: list[Review]) -> ReviewResult:
    # sample_count는 서로 다른 강아지 수(pet_id 없는 수집 후기는 건수로 계산)
    seen_dogs: set[str] = set()
    good_dogs: set[str] = set()
    for review in similar:
        dog_key = f"pet:{review.pet_id}" if review.pet_id else f"review:{review.id}"
        seen_dogs.add(dog_key)
        if _classify_review_sentiment(review) is True:
            good_dogs.add(dog_key)

    sample_count = len(seen_dogs)
    good_count = len(good_dogs)
    return ReviewResult(
        sample_count=sample_count,
        good_count=good_count,
        satisfaction_rate=round(good_count / sample_count, 4) if sample_count > 0 else None,
        ranking_score=compute_bayesian_score(good_count, sample_count),
        is_insufficient=sample_count < MIN_REVIEW_SAMPLE,
        source_review_ids=[str(review.id) for review in similar],
    )


def read_similar_reviews(
    db: Session, products: list[ProductRecord], pet: PetRead
) -> dict[UUID, ReviewResult]:
    """여러 상품의 비슷한 아이 후기를 한 번에 센다. 후기가 있는 상품만 담고, 요약은 읽지 않는다."""
    if pet.weight_kg is None:
        return {}
    has_size = {record.detail.product_id: bool(record.detail.sizes) for record in products}
    reviews = db.scalars(
        select(Review)
        .options(
            load_only(
                Review.product_id,
                Review.pet_id,
                Review.breed,
                Review.weight_kg,
                Review.chest_cm,
                Review.answers,
                Review.rating,
            )
        )
        .where(Review.product_id.in_(has_size), summary.in_weight_bucket(pet.weight_kg))
    )
    by_product: dict[UUID, list[Review]] = defaultdict(list)
    for review in reviews:
        by_product[review.product_id].append(review)
    return {
        product_id: _count_reviews(summary.similar_reviews(found, pet, has_size[product_id])[1])
        for product_id, found in by_product.items()
    }


def _read_reviews_from_db(
    db: Session,
    record: ProductRecord,
    pet: PetRead | None,
) -> ReviewResult:
    """상품 상세와 같은 후기 묶음을 세고, 그 묶음의 저장된 요약만 붙인다. AI는 부르지 않는다."""
    if pet is None or pet.weight_kg is None:
        return _count_reviews([])

    product_id = record.detail.product_id
    reviews = db.scalars(
        select(Review).where(
            Review.product_id == product_id, summary.in_weight_bucket(pet.weight_kg)
        )
    ).all()
    stage, similar = summary.similar_reviews(reviews, pet, bool(record.detail.sizes))
    counted = _count_reviews(similar)
    text = summary.saved_text(db, product_id, similar) if stage else None
    if text is None:
        return counted
    return replace(
        counted,
        pros=_parse_summary_items(text.pros),
        cons=_parse_summary_items(text.cons),
        size_opinion=text.size_opinion,
    )


def load_alias_map(db: Session) -> dict[str, str]:
    rows = db.scalars(select(IngredientAlias)).all()
    return {
        normalize_name(row.alias): row.ingredient_code
        for row in rows
        if normalize_name(row.alias)
    }


def load_visible_products(
    db: Session,
    category: str | set[str] | None = None,
    *,
    product_ids: set[UUID] | None = None,
) -> list[ProductRecord]:
    """app.products.service._visible_products()와 같은 노출 기준으로 배치 조회한다."""
    stmt = (
        select(Product, SellerProductConfig)
        .outerjoin(SellerProductConfig, SellerProductConfig.product_id == Product.id)
        .where(
            Product.is_active,
            or_(
                SellerProductConfig.sale_status.is_(None),
                SellerProductConfig.sale_status != "pending_review",
            ),
        )
    )
    if isinstance(category, set):
        stmt = stmt.where(Product.category.in_(sorted(category)))
    elif category and category != "all":
        stmt = stmt.where(Product.category == category)
    if product_ids is not None:
        stmt = stmt.where(Product.id.in_(product_ids))
    rows = db.execute(stmt).all()
    if not rows:
        return []

    visible_ids = [product.id for product, _ in rows]

    sizes_by_product: dict[UUID, list[Size]] = defaultdict(list)
    for size in db.scalars(
        select(ProductSize)
        .where(ProductSize.product_id.in_(visible_ids))
        .order_by(ProductSize.sort_order, ProductSize.id)
    ).all():
        sizes_by_product[size.product_id].append(
            Size(
                size_id=size.id,
                size_label=size.size_label,
                neck_min_cm=size.neck_min_cm,
                neck_cm=size.neck_cm,
                chest_min_cm=size.chest_min_cm,
                chest_cm=size.chest_cm,
                back_min_cm=size.back_min_cm,
                back_cm=size.back_cm,
                sleeve_cm=size.sleeve_cm,
                width_cm=size.width_cm,
            )
        )

    options_by_product: dict[UUID, list[Option]] = defaultdict(list)
    for option in db.scalars(
        select(ProductOption)
        .where(ProductOption.product_id.in_(visible_ids), ProductOption.is_active)
        .order_by(ProductOption.sort_order, ProductOption.id)
    ).all():
        options_by_product[option.product_id].append(
            Option(
                option_id=option.id,
                size_id=option.size_id,
                name=option.name,
                extra_price=option.extra_price,
                stock=option.stock,
            )
        )

    ings_by_product: dict[UUID, list[Ingredient]] = defaultdict(list)
    for ing in db.scalars(
        select(ProductIngredient)
        .where(ProductIngredient.product_id.in_(visible_ids))
        .order_by(ProductIngredient.id)
    ).all():
        ings_by_product[ing.product_id].append(
            Ingredient(raw_name=ing.raw_name, ingredient_code=ing.ingredient_code)
        )

    records: list[ProductRecord] = []
    for product, seller_cfg in rows:
        options = options_by_product[product.id]
        has_stock = any(opt.stock > 0 for opt in options)
        sale_status = seller_cfg.sale_status if seller_cfg is not None else None
        is_sold_out = sale_status == "sold_out" or not has_stock
        detail = ProductDetail(
            product_id=product.id,
            name=product.name,
            brand=product.brand,
            category=product.category,
            price=product.price,
            image_url=build_public_image_url(product.s3_key),
            is_sold_out=is_sold_out,
            sizes=sizes_by_product[product.id],
            options=options,
            ingredients=ings_by_product[product.id],
            raw_ingredients=product.raw_ingredients,
            raw_materials=product.raw_materials,
            tags=product.tags if isinstance(product.tags, list) else [],
            description=None,
            is_stretchy=product.is_stretchy,
            size_measure_type=product.size_measure_type,
        )
        keywords = (
            tuple(seller_cfg.search_keywords)
            if seller_cfg and isinstance(seller_cfg.search_keywords, list)
            else ()
        )
        records.append(
            ProductRecord(
                detail=detail,
                category_detail=seller_cfg.category_detail if seller_cfg else None,
                search_keywords=keywords,
            )
        )
    return records


def build_shopping_ports(db: Session, *, previous_chest_cm: float | None = None) -> DomainPorts:
    """대화에서는 구매 이력과 후기 순위를 적용하지 않고 현재 옵션을 재확인한다."""
    aliases: dict[str, str] | None = None

    def judge_allergy(
        record: ProductRecord, pet: PetRead | None, extra: list[str],
    ) -> AllergyResult:
        nonlocal aliases
        if record.detail.category not in EDIBLE or not extra:
            return _judge_registered_allergy(record.detail, pet)

        if aliases is None:
            aliases = load_alias_map(db)
        verdict = judge_recommendation_allergy(record, pet, extra, aliases)
        if verdict.status == "safe" and any(normalize_name(name) not in aliases for name in extra):
            return AllergyResult(status="unknown", reason="제외 원료를 확인할 수 없습니다.")
        return verdict

    return DomainPorts(
        judge_size=lambda record, pet: judge_size_via_service(
            record, pet, check_purchase_option=True, check_boundary_option=True,
            previous_chest_cm=previous_chest_cm,
        ),
        judge_allergy=judge_allergy,
        read_reviews=lambda record, pet: ReviewResult(0, 0, None, None, True),
        read_purchase=lambda record: PurchaseResult(
            is_purchased=False, is_consumable=record.detail.category in CONSUMABLE_CATEGORIES,
        ),
    )


def build_db_ports(
    db: Session,
    user_id: UUID,
    *,
    check_purchase_option: bool = False,
    reviews: dict[UUID, ReviewResult] | None = None,
) -> DomainPorts:
    """reviews = 미리 한 번에 읽어 둔 후기. 주면 상품마다 DB를 부르지 않는다"""
    alias_map = load_alias_map(db)
    purchased_ids = set(
        db.scalars(
            select(OrderItem.product_id)
            .join(Order, Order.id == OrderItem.order_id)
            .where(Order.user_id == user_id)
        ).all()
    )

    def read_purchase(record: ProductRecord) -> PurchaseResult:
        is_consumable = record.detail.category in CONSUMABLE_CATEGORIES
        if record.detail.product_id not in purchased_ids:
            return PurchaseResult(is_purchased=False, is_consumable=is_consumable)
        label = "이전 구매" if is_consumable else "보유 중인 상품"
        return PurchaseResult(is_purchased=True, is_consumable=is_consumable, label=label)

    no_reviews = ReviewResult(0, 0, None, None, True)

    def read_reviews(record: ProductRecord, pet: PetRead | None) -> ReviewResult:
        if reviews is not None:
            return reviews.get(record.detail.product_id, no_reviews)
        return _read_reviews_from_db(db, record, pet)

    return DomainPorts(
        judge_size=lambda record, pet: judge_size_via_service(
            record, pet, check_purchase_option=check_purchase_option
        ),
        judge_allergy=lambda record, pet, extra: judge_recommendation_allergy(
            record, pet, extra, alias_map
        ),
        read_reviews=read_reviews,
        read_purchase=read_purchase,
    )
