"""단독 하네스는 권장 몸 치수표만 비교하고, 옷의 여유로 대체하지 않는다."""

from app.pets.schemas import PetRead
from app.recommendations.suitability.checks.body_range import body_range_result, compare_body_ranges
from app.recommendations.suitability.checks.profile import manual_check_for_product
from app.recommendations.suitability.contracts import ProductRecord, SizeOptions, SizeResult
from app.size_verdicts.manual import is_standalone_harness
from app.size_verdicts.service import body_range_required_part


def is_harness(record: ProductRecord) -> bool:
    return is_standalone_harness(
        category=record.detail.category, tags=record.detail.tags,
        category_detail=record.category_detail,
    )


def judge_size(
    record: ProductRecord, pet: PetRead | None, options: SizeOptions,
) -> SizeResult:
    required = body_range_required_part(record.detail, category_detail=record.category_detail)
    if pet is None or not required:
        return SizeResult(
            status="unknown", requires_manual_check=True,
            reason=manual_check_for_product(record) or "판매자 권장 몸 치수를 확인해 주세요.",
        )

    # 목줄과 같은 기본 해석: 범위 중첩은 수동 확인, 실측 누락은 측정 요청.
    return compare_body_ranges(record, pet, required, options.previous_chest_cm, body_range_result)
