"""기존 품목 후보만으로 고정과 수량을 지킨 예산 대안을 계산한다."""

from itertools import combinations, product
from typing import NamedTuple
from uuid import UUID

from fastapi import HTTPException
from sqlalchemy.orm import Session

from app.pets.schemas import PetRead
from app.products.schemas import Option, ProductDetail
from app.recommendations.policies.product_suitability import evaluate_shopping_turn
from app.recommendations.policies.purchases import OrderLookup, hold_recommendation
from app.recommendations.policies.search_conditions.scope import SearchState
from app.recommendations.policies.shopping_table.budget import (
    purchasable_option_prices,
    subtotal_with_stock,
)
from app.recommendations.policies.shopping_table.rows import ShoppingTable
from app.recommendations.ports import ShoppingJudgmentCache, load_visible_products
from app.recommendations.schemas import (
    BudgetAlternativeProposal,
    BudgetAlternativesRequest,
    BudgetAlternativeStage,
    BudgetAlternativesView,
    BudgetSelectionLine,
    ShoppingSize,
)

MAX_COMBINATIONS = 25_000


class _SelectionChoices(NamedTuple):
    original: BudgetSelectionLine
    eligible: list[BudgetSelectionLine]


def continue_budget_alternatives_request(
    previous: ShoppingTable, latest: ShoppingTable, request: BudgetAlternativesRequest,
) -> BudgetAlternativesRequest:
    before = _confirmed_selections_by_item(previous)
    after = _confirmed_selections_by_item(latest)
    if any(line not in after.get(line.key, {}).values() for line in request.fixed_lines):
        raise HTTPException(409, "고정한 선택이 바뀌었어요. 다시 확인해 주세요.")

    changed = {
        key for key in previous.selected.keys() | latest.selected.keys()
        if key != "stock" and (
            set(previous.selected.get(key, [])) != set(latest.selected.get(key, []))
            or before.get(key, {}) != after.get(key, {})
        )
    }
    fixed = request.fixed_lines.copy()
    for key in changed:
        confirmed = list(after.get(key, {}).values())
        if not confirmed or {line.product_id for line in confirmed} != set(latest.selected[key]):
            raise HTTPException(409, "바뀐 상품의 옵션과 수량을 다시 확인해 주세요.")
        fixed.extend(line for line in confirmed if line not in fixed)
    return request.model_copy(update={"fixed_lines": fixed})


def _confirmed_selections_by_item(
    table: ShoppingTable,
) -> dict[str, dict[tuple[UUID, UUID], BudgetSelectionLine]]:
    budget = table.budget_for_current_selections()
    choices: dict[str, dict[tuple[UUID, UUID], BudgetSelectionLine]] = {}
    if budget is not None:
        for line in budget.lines:
            choices.setdefault(line.key, {})[line.product_id, line.option_id] = line
    return choices


def read_budget_alternatives(
    db: Session, table: ShoppingTable, state: SearchState, request: BudgetAlternativesRequest,
    *, user_id: UUID, pet: PetRead, judgments: ShoppingJudgmentCache,
) -> BudgetAlternativesView:
    budget = table.budget_for_current_selections()
    if budget is None:
        return BudgetAlternativesView()

    lines = budget.lines
    result = BudgetAlternativesView(target_amount=budget.target_amount)
    picked = {(key, pid) for key, ids in table.selected.items() if key != "stock" for pid in ids}
    if (not lines or picked != {(line.key, line.product_id) for line in lines}
            or not request.adjustable_item_keys.issubset({line.key for line in lines})
            or any(line not in lines for line in request.fixed_lines)
            or state.pending_override or state.pending_conditions or state.unresolved_constraint):
        return result

    fixed = [line for line in lines
             if line.key not in request.adjustable_item_keys or line in request.fixed_lines]
    adjustable_keys = {line.key for line in lines if line not in fixed}
    candidates = {
        key: table.candidates.get(key, []) if key in adjustable_keys
        else [line.product_id for line in lines if line.key == key]
        for key in dict.fromkeys(line.key for line in lines)
    }
    products = {
        p.detail.product_id: p.detail for p in load_visible_products(
            db, product_ids={pid for ids in candidates.values() for pid in ids}
            | {line.product_id for line in lines},
        )
    }
    prices = purchasable_option_prices(list(products.values()))
    result.current_subtotal = subtotal_with_stock(lines, prices)
    result.fixed_subtotal = subtotal_with_stock(fixed, prices)
    target = result.target_amount
    if target is None or result.fixed_subtotal is None:
        return result
    result.fixed_over_by = max(0, result.fixed_subtotal - target)

    options = _eligible_options_by_item(
        db, table, state, user_id, pet, candidates, products, judgments,
    )
    choices = [
        _SelectionChoices(line, _eligible_lines(line, options[line.key], fixed=line in fixed))
        for line in lines
    ]
    if any(not choice.eligible for choice in choices):
        return result

    return _select_budget_alternative(result, target, choices, prices)


def _eligible_options_by_item(
    db: Session, table: ShoppingTable, state: SearchState, user_id: UUID, pet: PetRead,
    candidates: dict[str, list[UUID]], products: dict[UUID, ProductDetail],
    judgments: ShoppingJudgmentCache,
) -> dict[str, list[tuple[UUID, Option]]]:
    lookup = OrderLookup()
    limits = state.retained_ingredients()
    eligible: dict[str, list[tuple[UUID, Option]]] = {key: [] for key in candidates}
    for key, ids in candidates.items():
        scope = table.searches.get(key)
        if scope is None or not ids:
            continue
        effective = scope.model_copy(update={
            "excluded_ingredients": list(dict.fromkeys([*scope.excluded_ingredients, *limits])),
        })
        result = evaluate_shopping_turn(
            db, user_id, pet.pet_id, effective, candidate_ids=set(ids), session_pet=pet,
            order_lookup=lookup, selected_ids=frozenset(table.selected[key]),
            check_related_orders=True, judgments=judgments,
        )
        if "error" in result._purchase_history or hold_recommendation(result._purchase_history):
            continue

        by_id = {candidate.product_id: candidate for candidate in result.recommended}
        for pid in dict.fromkeys(ids):
            candidate, detail = by_id.get(pid), products.get(pid)
            if candidate is not None and detail is not None and not detail.is_sold_out:
                eligible[key].extend((pid, option) for option in _verified_options(
                    detail, candidate.size,
                ))
    return eligible


def _verified_options(detail: ProductDetail, size: ShoppingSize) -> list[Option]:
    if size.requires_manual_check:
        return []
    if size.status == "fit" and size.recommended_size_id is not None:
        return [option for option in detail.options if option.size_id == size.recommended_size_id]
    if size.status == "not_applicable" and len(detail.options) == 1:
        [option] = detail.options
        if option.size_id is None:
            return [option]
    # 상품 수준 추천을 다른 사이즈나 근거 없는 개별 판매 옵션까지 확대하지 않는다.
    return []


def _eligible_lines(
    original: BudgetSelectionLine, options: list[tuple[UUID, Option]], *, fixed: bool,
) -> list[BudgetSelectionLine]:
    return [
        original.model_copy(update={"product_id": pid, "option_id": option.option_id})
        for pid, option in options
        if option.stock >= original.quantity
        and (not fixed or (pid, option.option_id) == (original.product_id, original.option_id))
    ]


def _select_budget_alternative(
    result: BudgetAlternativesView, target: int, choices: list[_SelectionChoices],
    prices: dict[tuple[UUID, UUID], tuple[int, int]],
) -> BudgetAlternativesView:
    current = (
        result.current_subtotal if all(choice.original in choice.eligible for choice in choices)
        else None
    )
    if current is not None and current <= target:
        return result.model_copy(update={"status": "within_budget"})

    cheapest = current
    examined = 0
    movable_keys = list(dict.fromkeys(
        choice.original.key for choice in choices
        if any(line != choice.original for line in choice.eligible)
    ))
    required_changes = {choice.original.key for choice in choices
                        if choice.original not in choice.eligible}
    optional_changes = [key for key in movable_keys if key not in required_changes]
    for count in range(max(1, len(required_changes)), len(movable_keys) + 1):
        best: BudgetAlternativeProposal | None = None
        best_priority: tuple[bool, int] | None = None
        for optional in combinations(optional_changes, count - len(required_changes)):
            keys = required_changes.union(optional)
            variants = [choice.eligible if choice.original.key in keys else [choice.original]
                        for choice in choices]
            for variant in product(*variants):
                examined += 1
                if examined > MAX_COMBINATIONS:
                    return result
                changes = [(old, new) for (old, _), new in zip(choices, variant, strict=True)
                           if old != new]
                if len({new.key for _, new in changes}) != count:
                    continue
                identities = {(line.key, line.product_id, line.option_id) for line in variant}
                if len(identities) != len(variant):
                    continue
                lines = list(variant)
                subtotal = subtotal_with_stock(lines, prices)
                if subtotal is None:
                    continue
                if subtotal > target:
                    cheapest = subtotal if cheapest is None else min(cheapest, subtotal)
                    continue

                replaces_product = any(old.product_id != new.product_id for old, new in changes)
                priority = (count == 1 and replaces_product, subtotal)
                if best_priority is None or priority < best_priority:
                    best_priority = priority
                    best = BudgetAlternativeProposal(
                        stage=_proposal_stage(count, replaces_product),
                        lines=lines, subtotal=subtotal,
                    )
        if best is not None:
            return result.model_copy(update={"status": "proposed", "proposal": best})

    return result.model_copy(update={
        "status": "not_found", "minimum_shortfall": None if cheapest is None else cheapest - target,
    })


def _proposal_stage(count: int, replaces_product: bool) -> BudgetAlternativeStage:
    if count > 1:
        return "multiple_items"
    return "one_item" if replaces_product else "same_product_option"
