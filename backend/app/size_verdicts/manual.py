"""등록된 품목별로 보호자가 확인할 치수."""

_HARNESS_CATEGORY_DETAILS = frozenset({"하네스", "가슴줄", "H형 하네스"})
_CARRIER_CATEGORY_DETAILS = frozenset({"이동장", "이동가방", "이동 장", "이동 가방", "이동장·가방"})


def is_shoe(*, category: str, tags: list[str], category_detail: str | None) -> bool:
    return category in ("clothes", "outdoor") and (
        "shoes" in tags or (category_detail or "").strip() == "신발"
    )


def is_standalone_harness(
    *, category: str, tags: list[str], category_detail: str | None,
) -> bool:
    return category == "outdoor" and (
        "harness" in tags or (category_detail or "").strip() in _HARNESS_CATEGORY_DETAILS
    )


def is_collar(*, category: str, tags: list[str], category_detail: str | None) -> bool:
    return category == "outdoor" and ("collar" in tags or (category_detail or "").strip() == "목줄")


def manual_size_check(
    *, category: str, tags: list[str], category_detail: str | None,
) -> str | None:
    """맞는 치수 확인은 필요하지만 의류 여유로는 판단할 수 없는 품목의 안내."""
    if is_shoe(category=category, tags=tags, category_detail=category_detail):
        return "반려견의 발길이와 발볼을 재어 판매자의 사이즈 안내와 비교해 주세요."
    if is_standalone_harness(category=category, tags=tags, category_detail=category_detail):
        return "판매자가 안내한 권장 몸 치수와 반려견의 실측을 비교해 주세요."
    if is_collar(category=category, tags=tags, category_detail=category_detail):
        return "판매자가 안내한 착용 가능 목둘레와 반려견의 실측을 비교해 주세요."
    if category == "outdoor" and (
        "carrier" in tags or (category_detail or "").strip() in _CARRIER_CATEGORY_DETAILS
    ):
        return "판매자가 안내한 반려견 체중 기준과 추가 필수 조건을 확인해 주세요."
    return None
