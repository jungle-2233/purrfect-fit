"""이번 여정에 고른 일반 상품의 옵션 단가와 수량으로 합계를 확인한다."""

from collections import Counter
from uuid import UUID

from fastapi import HTTPException
from sqlalchemy.orm import Session

from app.products.schemas import ProductDetail
from app.recommendations.policies.shopping_table.rows import ShoppingTable
from app.recommendations.ports import load_visible_products
from app.recommendations.schemas import (
    BudgetAdjustmentPreview,
    BudgetSelectionLine,
    ShoppingBudgetSummary,
)

_INVALID_BUDGET_SELECTION = "선택한 상품의 옵션과 수량을 다시 확인해 주세요."


def purchasable_option_prices(
    products: list[ProductDetail],
) -> dict[tuple[UUID, UUID], tuple[int, int]]:
    return {
        (product.product_id, option.option_id): (product.price + option.extra_price, option.stock)
        for product in products if not product.is_sold_out
        for option in product.options
    }


def subtotal_with_stock(
    lines: list[BudgetSelectionLine], prices: dict[tuple[UUID, UUID], tuple[int, int]],
) -> int | None:
    quantities: Counter[tuple[UUID, UUID]] = Counter()
    for line in lines:
        quantities[line.product_id, line.option_id] += line.quantity

    subtotal = 0
    for identity, quantity in quantities.items():
        entry = prices.get(identity)
        if entry is None or entry[1] < quantity:
            return None
        subtotal += entry[0] * quantity
    return subtotal


def _read_subtotal_with_stock(db: Session, lines: list[BudgetSelectionLine]) -> int | None:
    if not lines:
        return 0
    products = load_visible_products(db, product_ids={line.product_id for line in lines})
    return subtotal_with_stock(lines, purchasable_option_prices([p.detail for p in products]))


def read_budget_summary(
    db: Session, table: ShoppingTable, *, validate_new_lines: bool = False,
    verified_selections: dict[str, list[UUID]] | None = None,
) -> ShoppingBudgetSummary | None:
    budget = table.budget_for_current_selections()
    if budget is None:
        return None

    if validate_new_lines and budget != table.budget_selection:
        raise HTTPException(409, _INVALID_BUDGET_SELECTION)

    picked = {
        (key, product_id) for key, ids in table.selected.items() if key != "stock"
        for product_id in ids
    }
    all_picks_verified = verified_selections is None or all(
        product_id in verified_selections.get(key, []) for key, product_id in picked
    )
    priced_subtotal = _read_subtotal_with_stock(db, budget.lines) if all_picks_verified else None
    if validate_new_lines and priced_subtotal is None:
        raise HTTPException(409, _INVALID_BUDGET_SELECTION)

    confirmed = {(line.key, line.product_id) for line in budget.lines}
    subtotal = priced_subtotal if confirmed == picked else None

    target = budget.target_amount
    return ShoppingBudgetSummary(
        target_amount=target, lines=budget.lines, subtotal=subtotal,
        over_by=max(0, subtotal - target) if subtotal is not None and target is not None else None,
    )


def read_fixed_budget_preview(
    db: Session, table: ShoppingTable, fixed_lines: list[BudgetSelectionLine],
) -> BudgetAdjustmentPreview:
    budget = table.budget_for_current_selections()
    target = budget.target_amount if budget is not None else None
    confirmed_lines = budget.lines if budget is not None else []
    confirmed_quantities = {
        (line.key, line.product_id, line.option_id): line.quantity
        for line in confirmed_lines
    }
    fixed_lines_match = all(
        confirmed_quantities.get((line.key, line.product_id, line.option_id)) == line.quantity
        for line in fixed_lines
    )
    fixed_subtotal = _read_subtotal_with_stock(db, fixed_lines) if fixed_lines_match else None

    difference = (
        target - fixed_subtotal if target is not None and fixed_subtotal is not None else None
    )
    return BudgetAdjustmentPreview(
        target_amount=target, fixed_subtotal=fixed_subtotal,
        remaining_amount=max(0, difference) if difference is not None else None,
        fixed_over_by=max(0, -difference) if difference is not None else None,
    )
