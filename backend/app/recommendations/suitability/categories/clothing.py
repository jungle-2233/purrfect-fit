"""의류의 실측·경계 해석과 착용 방식, 소재, 두께에 대한 기피 조건."""

from typing import Literal

from app.codes.product_tags import PRODUCT_TAGS
from app.pets.schemas import PetRead
from app.recommendations.schemas import PreferenceChecks
from app.recommendations.suitability.checks.garment import judge_garment_size
from app.recommendations.suitability.checks.profile import manual_check_for_product
from app.recommendations.suitability.contracts import (
    CategoryEvidence,
    CategoryPolicy,
    ProductRecord,
    SizeOptions,
    SizeResult,
)

_LEG_INSERTION_DISLIKES = {"다리 끼우는 옷", "다리 끼움", "leg_insertion"}
_RUSTLING_DISLIKES = {"바스락거리는 소리", "바스락거림", "rustling"}


def clothing_dislike_codes(dislikes: list[str]) -> set[str]:
    codes = set()
    if set(dislikes) & _LEG_INSERTION_DISLIKES:
        codes.add("leg_insertion")
    if set(dislikes) & _RUSTLING_DISLIKES:
        codes.add("rustling")
    if "thickness_thick" in dislikes:
        codes.add("thickness_thick")
    return codes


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


def home_preference_evidence(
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


def preference_checks(
    record: ProductRecord, dislikes: list[str],
) -> tuple[PreferenceChecks, list[str]]:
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
    return checks, [_CHECK_REASONS[code, status] for code, status in checks.items()]


def allows_boundary(size: SizeResult) -> bool:
    return size.loose_only and size.availability == "available"


def passes_exclusions(record: ProductRecord, excluded_tags: list[str]) -> bool:
    tags = set(record.detail.tags)
    return not any(_has_excluded_clothing_trait(tags, code) for code in excluded_tags)


def _has_excluded_clothing_trait(tags: set[str], code: str) -> bool:
    if code == "leg_insertion":
        return _wearing_method(tags) == "step_in"
    return bool(tags & {code, PRODUCT_TAGS[code]})


def judge_size(record: ProductRecord, pet: PetRead | None, options: SizeOptions) -> SizeResult:
    if check := manual_check_for_product(record):
        return SizeResult(status="unknown", reason=check, requires_manual_check=True)
    return judge_garment_size(
        record.detail, pet, check_purchase_option=options.check_purchase_option,
        check_boundary_option=options.check_boundary_option,
        previous_chest_cm=options.previous_chest_cm,
    )


def inspect(
    record: ProductRecord, size: SizeResult, dislikes: list[str], requested_tags: frozenset[str],
) -> CategoryEvidence:
    checks, reasons = preference_checks(record, dislikes)
    return CategoryEvidence(
        checks=checks, check_reasons=reasons, allows_boundary=allows_boundary(size),
    )


POLICY = CategoryPolicy(
    judge_size=judge_size, inspect=inspect, passes_exclusions=passes_exclusions,
    dislike_codes=clothing_dislike_codes, prefer_sized_products=True,
)
