from uuid import UUID

from app.products.schemas import ProductDetail
from app.recommendations.schemas import SizeAvailability
from app.recommendations.suitability.checks.profile import PART_LABELS
from app.recommendations.suitability.contracts import SizeResult
from app.size_verdicts.schemas import SizeVerdict


def option_availability(product: ProductDetail, size_id: UUID) -> SizeAvailability:
    options = [option for option in product.options if option.size_id == size_id]
    if not options:
        return "unlinked"
    return "available" if any(option.stock > 0 for option in options) else "sold_out"


def choose_purchasable_fit(product: ProductDetail, sizes: list[SizeVerdict]) -> SizeResult:
    fits = [size for size in sizes if size.verdict == "fit"]
    first_unlinked = None
    for size in fits:
        availability = option_availability(product, size.size_id)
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
