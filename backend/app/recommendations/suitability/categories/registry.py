"""판매 카테고리보다 세부 품목을 먼저 확인한다."""

from app.recommendations.suitability.categories import clothing, harness, snack
from app.recommendations.suitability.contracts import CategoryPolicy, ProductRecord

POLICIES = {
    "clothes": clothing.POLICY,
    "snack": CategoryPolicy(inspect=snack.inspect),
}
_PRODUCT_TYPES = ((harness.is_harness, CategoryPolicy(judge_size=harness.judge_size)),)
_DEFAULT = CategoryPolicy()


def category_policy(category: str) -> CategoryPolicy:
    return POLICIES.get(category, _DEFAULT)


def policy_for(record: ProductRecord) -> CategoryPolicy:
    for matches, policy in _PRODUCT_TYPES:
        if matches(record):
            return policy
    return category_policy(record.detail.category)


def passes_exclusions(record: ProductRecord, excluded_tags: list[str]) -> bool:
    check = policy_for(record).passes_exclusions
    return check is not None and check(record, excluded_tags)


def shopping_dislikes(profile: list[str], traits: dict[str, bool]) -> list[str]:
    """혼합 검색에서도 이번 요청이 명시한 특징은 프로필보다 우선한다."""
    codes = [policy.dislike_codes for policy in POLICIES.values() if policy.dislike_codes]
    dislikes = [
        item for item in profile
        if not any(resolve([item]).intersection(traits) for resolve in codes)
    ]
    dislikes.extend(code for code, wanted in traits.items() if not wanted)
    return dislikes
