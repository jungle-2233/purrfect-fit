from collections.abc import Callable

from app.pets.schemas import PetRead
from app.recommendations.suitability.checks.profile import (
    PART_LABELS,
    compare_with_profile,
    manual_check_for_product,
)
from app.recommendations.suitability.checks.stock import choose_purchasable_fit
from app.recommendations.suitability.contracts import ProductRecord, SizeResult
from app.size_verdicts.schemas import ProductSizeVerdict
from app.size_verdicts.service import body_range_parts, judge_product


def compare_body_ranges(
    record: ProductRecord, pet: PetRead, required: str, previous_chest_cm: float | None,
    interpret: Callable[[ProductRecord, PetRead, tuple[str, ...], ProductSizeVerdict], SizeResult],
) -> SizeResult:
    product = record.detail
    parts = body_range_parts(product.sizes, required)
    comparable = tuple(f"{part}_cm" for part in parts if any(
        getattr(size, f"{part}_min_cm") is not None and getattr(size, f"{part}_cm") is not None
        for size in product.sizes
    ))

    def compare(profile: PetRead) -> SizeResult:
        verdict = judge_product(profile, product, category_detail=record.category_detail)
        return interpret(record, profile, parts, verdict)

    return compare_with_profile(pet, comparable, previous_chest_cm, compare)


def body_range_result(
    record: ProductRecord, pet: PetRead, required: tuple[str, ...], verdict: ProductSizeVerdict,
) -> SizeResult:
    """권장 범위 비교의 기본 해석. 하네스와 목줄이 같은 기준을 쓴다."""
    product = record.detail
    if verdict.verdict == "fit":
        return choose_purchasable_fit(product, verdict.sizes)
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
