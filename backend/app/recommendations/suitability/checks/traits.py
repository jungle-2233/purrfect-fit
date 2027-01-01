from app.recommendations.suitability.contracts import ProductRecord


def _tag_matches_trait(tag: str, trait: str) -> bool:
    """PR #233 영문 코드는 전체 일치, 기존 한글 태그는 부정 오탐을 피하며 부분 일치한다."""
    if not trait:
        return False
    if tag == trait:
        return True
    if tag.isascii() and trait.isascii():
        return False

    compact_tag = tag.replace(" ", "")
    compact_trait = trait.replace(" ", "")
    if compact_trait not in compact_tag:
        return False
    return (
        f"{compact_trait}없음" not in compact_tag
        and f"{compact_trait}불가" not in compact_tag
    )


def match_traits(
    record: ProductRecord,
    traits: list[str],
) -> list[str]:
    matched: list[str] = []
    candidates = [*record.detail.tags, *record.search_keywords]
    for trait in dict.fromkeys(t.strip() for t in traits if t.strip()):
        if any(_tag_matches_trait(tag, trait) for tag in candidates):
            matched.append(trait)
    return matched
