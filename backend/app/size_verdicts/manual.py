"""상품 종류에 따라 의류 판정 대신 보호자가 확인할 치수."""

import re

_HARNESS_LABEL = re.compile(r"(?:하네스|가슴줄)(?:\s+\d+)?(?:\s*\([^)]*\))?$")
_HARNESS_ACCESSORY_TERMS = ("리드줄", "목줄", "고리", "배변봉투", "액세서리")
_SHOE_LABEL = re.compile(r"신발(?:\s*\d+)?(?:\s*\([^)]*\))?$")
_CARRIER_LABEL = re.compile(r"(?:이동장|이동가방)(?:\s*\([^)]*\))?$")


def is_shoe(*, category: str, name: str, category_detail: str | None) -> bool:
    if category not in ("clothes", "outdoor"):
        return False
    if category_detail and _SHOE_LABEL.search(category_detail.strip()):
        return True
    return category == "clothes" and bool(_SHOE_LABEL.search(name.strip()))


def is_standalone_harness(
    *, category: str, tags: list[str], name: str, category_detail: str | None,
) -> bool:
    if category != "outdoor":
        return False
    if "harness" in tags:
        return True
    if category_detail:
        if _HARNESS_LABEL.search(category_detail.strip()):
            return True
        if any(term in category_detail for term in _HARNESS_ACCESSORY_TERMS):
            return False
    if "harness_compatible" in tags:
        return False

    # 종류 정보가 없는 상품명은 색상 등을 덧붙이는 구분자 앞에서 품목을 확인한다.
    # 뒤에 액세서리 종류가 명시됐다면 단독 하네스로 추정하지 않는다.
    if _HARNESS_LABEL.search(name.strip()):
        return True
    label, _, suffix = name.partition(" - ")
    return bool(suffix.strip() and _HARNESS_LABEL.search(label.strip())) and not any(
        term in suffix for term in _HARNESS_ACCESSORY_TERMS
    )


def is_collar(*, category: str, category_detail: str | None) -> bool:
    return category == "outdoor" and (category_detail or "").strip() == "목줄"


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
    if is_collar(category=category, category_detail=category_detail):
        return "판매자가 안내한 착용 가능 목둘레와 반려견의 실측을 비교해 주세요."
    if category == "outdoor" and (
        category_detail in ("이동장", "이동가방", "이동장·가방")
        or _CARRIER_LABEL.search(name.strip())
    ):
        return "판매자가 안내한 반려견 체중 기준과 추가 필수 조건을 확인해 주세요."
    return None
