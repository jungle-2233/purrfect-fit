"""상품 조회 후 확인할 구매 조건을 선택한다. 반려견 적합성 판정과 별개다."""

from collections.abc import Callable
from dataclasses import dataclass

from app.codes.product_tags import PRODUCT_TAGS
from app.recommendations.policies.search_conditions.scope import SearchScope
from app.recommendations.suitability.categories import registry
from app.recommendations.suitability.checks.ingredients import has_required_ingredients
from app.recommendations.suitability.contracts import ProductRecord


@dataclass(frozen=True)
class RequirementResult:
    products: list[ProductRecord]
    blocked_by_reason: str | None = None


def evaluate_requirements(
    products: list[ProductRecord], scope: SearchScope, *,
    load_aliases: Callable[[], dict[str, str]],
    check_deadline: Callable[[], None] | None = None,
) -> RequirementResult:
    """필수 원료 → 제외 특징 순으로 좁히고 처음 후보가 사라진 이유를 유지한다."""
    if scope.required_ingredients:
        aliases = load_aliases()
        products = [
            product for product in products
            if has_required_ingredients(product, scope.required_ingredients, aliases)
        ]
        if not products:
            return RequirementResult([], "요청한 원료가 확인된 상품이 없어요.")

    if check_deadline:
        check_deadline()

    excluded_tags = [code for code, wanted in scope.traits.items() if not wanted]
    if excluded_tags:
        products = [
            product for product in products if registry.passes_exclusions(product, excluded_tags)
        ]
        if not products:
            labels = ", ".join(PRODUCT_TAGS[code] for code in excluded_tags)
            return RequirementResult([], f"‘{labels}’ 제외 조건을 적용하면 후보가 없어요.")

    return RequirementResult(products)
