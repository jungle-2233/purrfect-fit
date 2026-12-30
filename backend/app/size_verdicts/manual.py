"""상품 종류에 따라 의류 판정 대신 보호자가 확인할 치수."""

import re

_HARNESS_LABEL = re.compile(r"(?:하네스|가슴줄)(?:\s+\d+)?(?:\s*\([^)]*\))?$")
_SHOE_LABEL = re.compile(r"신발(?:\s*\d+)?(?:\s*\([^)]*\))?$")
_COLLAR_LABEL = re.compile(r"목줄(?:\s*\([^)]*\))?$")
_CARRIER_LABEL = re.compile(r"이동\s*(?:장·가방|장|가방)(?:\s*\([^)]*\))?$")
_ACCESSORY_TERMS = ("리드줄", "고리", "배변봉투", "액세서리", "커버", "깔창", "파우치")
_HARNESS_ACCESSORY_TERMS = (*_ACCESSORY_TERMS, "목줄")
_OPTION_LABEL = (
    r"블랙|화이트|베이지|그레이|차콜|네이비|브라운|아이보리|핑크|레드|블루|그린|옐로우|"
    r"카키|크림|민트|퍼플|오렌지|black|white|beige|gr[ae]y|navy|brown|"
    r"검정|흰색|회색|[2-5]XL|X{0,3}[SL]|M|FREE|소형|중형|대형|"
    r"\d+(?:\s*(?:개|켤레|세트|매|입|pcs))?"
)
_OPTION_SUFFIX = re.compile(
    rf"(?:[\s/|–-]+(?:{_OPTION_LABEL})|[\s/|–-]*\((?:{_OPTION_LABEL})\))+$",
    re.IGNORECASE,
)


def _matches_item_label(
    pattern: re.Pattern[str], label: str, accessory_terms: tuple[str, ...] = _ACCESSORY_TERMS,
) -> bool:
    match = pattern.search(_OPTION_SUFFIX.sub("", label.strip()))
    return match is not None and not any(term in match[0] for term in accessory_terms)


def is_shoe(*, category: str, name: str, category_detail: str | None) -> bool:
    if category not in ("clothes", "outdoor"):
        return False
    if category_detail:
        if _matches_item_label(_SHOE_LABEL, category_detail):
            return True
        if any(term in category_detail for term in _ACCESSORY_TERMS):
            return False
    return _matches_item_label(_SHOE_LABEL, name)


def is_standalone_harness(
    *, category: str, tags: list[str], name: str, category_detail: str | None,
) -> bool:
    if category != "outdoor":
        return False
    if "harness" in tags:
        return True
    if category_detail:
        if _matches_item_label(_HARNESS_LABEL, category_detail, _HARNESS_ACCESSORY_TERMS):
            return True
        if any(term in category_detail for term in _HARNESS_ACCESSORY_TERMS):
            return False
    if "harness_compatible" in tags:
        return False

    return _matches_item_label(_HARNESS_LABEL, name, _HARNESS_ACCESSORY_TERMS)


def is_collar(*, category: str, name: str, category_detail: str | None) -> bool:
    return category == "outdoor" and _matches_item_label(_COLLAR_LABEL, category_detail or name)


def _is_carrier(name: str, category_detail: str | None) -> bool:
    if category_detail:
        if _matches_item_label(_CARRIER_LABEL, category_detail):
            return True
        if any(term in category_detail for term in _ACCESSORY_TERMS):
            return False
    return _matches_item_label(_CARRIER_LABEL, name)


def manual_size_check(
    *, category: str, tags: list[str], name: str, category_detail: str | None,
) -> str | None:
    """맞는 치수 확인은 필요하지만 의류 여유로는 판단할 수 없는 품목의 안내."""
    if is_shoe(category=category, name=name, category_detail=category_detail):
        return "반려견의 발길이와 발볼을 재어 판매자의 사이즈 안내와 비교해 주세요."
    if is_standalone_harness(
        category=category, tags=tags, name=name, category_detail=category_detail,
    ):
        return "판매자가 안내한 권장 몸 치수와 반려견의 실측을 비교해 주세요."
    if is_collar(category=category, name=name, category_detail=category_detail):
        return "판매자가 안내한 착용 가능 목둘레와 반려견의 실측을 비교해 주세요."
    if category == "outdoor" and _is_carrier(name, category_detail):
        return "판매자가 안내한 반려견 체중 기준과 추가 필수 조건을 확인해 주세요."
    return None
