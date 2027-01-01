"""급여 용도는 요청과 등록 태그가 일치할 때만 근거로 쓴다."""

from app.codes.product_tags import PRODUCT_TAGS
from app.recommendations.suitability.contracts import CategoryEvidence, ProductRecord, SizeResult


def inspect(
    record: ProductRecord, size: SizeResult, dislikes: list[str], requested_tags: frozenset[str],
) -> CategoryEvidence:
    tag = "training_treat"
    if tag not in requested_tags or tag not in record.detail.tags:
        return CategoryEvidence()
    return CategoryEvidence(
        verified_feeding_purpose=tag, reasons=[f"확인된 급여 용도: {PRODUCT_TAGS[tag]}"],
    )
