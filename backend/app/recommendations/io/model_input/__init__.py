"""서비스와 평가가 공유하는 쇼핑 기능. 각 기능은 자신의 지침·상태·도구만 등록한다."""

from pydantic_ai import RunContext
from pydantic_ai.capabilities import Capability

from app.codes.product_tags import PRODUCT_TAGS
from app.recommendations.basket import EXPERIENCE_GUIDANCE
from app.recommendations.io.product_evidence import DETAIL_ACTIONS
from app.recommendations.io.tool_definitions import EvaluationTools, ShoppingTools
from app.recommendations.policies.product_suitability import SUITABILITY_GUIDANCE
from app.recommendations.policies.purchases.instructions import PURCHASE_GUIDANCE
from app.recommendations.policies.recommendation_selection.instructions import SELECTION_GUIDANCE
from app.recommendations.policies.requirement_evaluation import EVALUATION_GUIDANCE
from app.recommendations.policies.search_conditions.instructions import (
    BUDGET_ACTIONS,
    RESULT_ACTIONS,
    SEARCH_ACTIONS,
)
from app.recommendations.policies.search_conditions.items import validate_search_args
from app.recommendations.policies.shopping_table.instructions import TABLE_GUIDANCE
from app.recommendations.policies.stock_replacement.instructions import (
    STOCK_GUARD,
    stock_instructions,
)
from app.recommendations.turn_state import ShoppingTurn

from .instructions import (
    CARD_GUIDANCE,
    REPLY_STYLE,
    SHOPPING_POLICY,
    turn_prompt,
)
from .tools import TURN_ACTIONS

__all__ = [
    "CARD_GUIDANCE", "REPLY_STYLE", "SHOPPING_POLICY", "TURN_ACTIONS",
    "shopping_capabilities", "turn_prompt",
]


def product_search(tools: ShoppingTools) -> Capability[ShoppingTurn]:
    search = Capability[ShoppingTurn](
        id="product_search", instructions=[SEARCH_ACTIONS, RESULT_ACTIONS],
    )
    search.tool(sequential=True, args_validator=validate_search_args)(tools.search_products)

    @search.state(authority="none")
    def catalog(ctx: RunContext[ShoppingTurn]) -> dict:
        return {"categories": ctx.deps.context.categories, "tags": PRODUCT_TAGS}

    return search


def product_details(tools: ShoppingTools) -> Capability[ShoppingTurn]:
    details = Capability[ShoppingTurn](id="product_details", instructions=DETAIL_ACTIONS)
    details.tool(sequential=True)(tools.product_detail)
    return details


def shopping_capabilities(tools: ShoppingTools) -> list[Capability[ShoppingTurn]]:
    capabilities = [
        product_search(tools),
        Capability(id="budget", instructions=BUDGET_ACTIONS),
        product_details(tools),
        Capability(id="product_suitability", instructions=SUITABILITY_GUIDANCE),
        Capability(id="purchase_history", instructions=PURCHASE_GUIDANCE),
        Capability(id="wear_experience", instructions=EXPERIENCE_GUIDANCE),
        Capability(id="shopping_table", instructions=TABLE_GUIDANCE),
        Capability(id="recommendation_selection", instructions=SELECTION_GUIDANCE),
        Capability(id="stock", instructions=[STOCK_GUARD, stock_instructions]),
    ]
    if isinstance(tools, EvaluationTools):
        checks = Capability[ShoppingTurn](
            id="requirement_evaluation", instructions=EVALUATION_GUIDANCE,
        )
        checks.tool(sequential=True)(tools.check_product_tags)
        checks.tool(sequential=True)(tools.check_ingredients)
        capabilities.append(checks)
    return capabilities
