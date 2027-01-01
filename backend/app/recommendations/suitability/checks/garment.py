from app.pets.schemas import PetRead
from app.products.schemas import ProductDetail
from app.recommendations.suitability.checks.profile import PART_LABELS, compare_with_profile
from app.recommendations.suitability.checks.stock import choose_purchasable_fit, option_availability
from app.recommendations.suitability.contracts import SizeResult
from app.size_verdicts.schemas import SizeVerdict
from app.size_verdicts.service import CHEST_LIMITS, STRETCHY_CHEST_LIMITS, judge_product


def judge_garment_size(
    product: ProductDetail, pet: PetRead | None, *, check_purchase_option: bool,
    check_boundary_option: bool, previous_chest_cm: float | None,
) -> SizeResult:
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
    return compare_with_profile(
        pet, comparable, previous_chest_cm,
        lambda profile: _compare_garment(
            product, profile, check_purchase_option=check_purchase_option,
            check_boundary_option=check_boundary_option,
        ),
    )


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


def _compare_garment(
    product: ProductDetail, pet: PetRead, *, check_purchase_option: bool,
    check_boundary_option: bool,
) -> SizeResult:
    verdict = judge_product(pet, product)
    size_by_id = {size.size_id: size for size in verdict.sizes}

    if verdict.verdict == "fit" and verdict.recommended_size_id is not None:
        if check_purchase_option:
            return choose_purchasable_fit(product, verdict.sizes)
        chosen = size_by_id[verdict.recommended_size_id]
        sold_out = option_availability(product, chosen.size_id) == "sold_out"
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

    availability = option_availability(product, size.size_id)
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
