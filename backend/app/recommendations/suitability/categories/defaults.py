"""전용 치수 정책이 없는 품목에 적용하던 판매자 표와 수동 확인 규칙."""

from app.pets.schemas import PetRead
from app.recommendations.suitability.checks.body_range import body_range_result, compare_body_ranges
from app.recommendations.suitability.checks.garment import judge_garment_size
from app.recommendations.suitability.checks.profile import manual_check_for_product
from app.recommendations.suitability.contracts import ProductRecord, SizeOptions, SizeResult
from app.size_verdicts.service import body_range_required_part


def judge_size(record: ProductRecord, pet: PetRead | None, options: SizeOptions) -> SizeResult:
    product = record.detail
    if pet is not None and (required := body_range_required_part(
        product, category_detail=record.category_detail,
    )):
        return compare_body_ranges(
            record, pet, required, options.previous_chest_cm, body_range_result,
        )

    if check := manual_check_for_product(record):
        return SizeResult(status="unknown", reason=check, requires_manual_check=True)
    if not product.sizes:
        return SizeResult(status="not_applicable", reason="사이즈 판정 대상이 아닌 상품입니다.")

    return judge_garment_size(
        product, pet, check_purchase_option=options.check_purchase_option,
        check_boundary_option=False, previous_chest_cm=options.previous_chest_cm,
    )
