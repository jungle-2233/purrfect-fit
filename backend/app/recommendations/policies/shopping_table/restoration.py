"""사용자가 선택한 행을 복원하고 현재 판정에 따라 표시·선택 가능 범위를 정한다."""

from collections.abc import Callable
from dataclasses import replace
from uuid import UUID

from fastapi import HTTPException
from sqlalchemy.orm import Session

from app.recommendations.io.structured_response import ShoppingAnswer
from app.recommendations.policies.search_conditions.scope import SearchState, TurnContext
from app.recommendations.policies.shopping_table.rows import ShoppingTable
from app.recommendations.policies.stock_replacement.approval import (
    ReadStockCards,
    _propose_replacement,
)
from app.recommendations.policies.stock_replacement.candidates import StockAlternative, StockSearch
from app.recommendations.ports import load_visible_products
from app.recommendations.schemas import (
    EvaluatedProductView,
    PanelTarget,
    RecommendationResultView,
    ShoppingRow,
    TableSelection,
)
from app.recommendations.turn_state import (
    MAX_CHECK_CARDS_PER_ITEM,
    MAX_EXCLUDED_CARDS_PER_ITEM,
    ItemSearch,
    ShoppingTurn,
)
from app.size_verdicts.service import judge_product


def _load_journey(metadata: dict) -> ShoppingTable:
    if "stock" in metadata:
        stock = StockSearch.model_validate(metadata["stock"])
        stock.allergies = list(dict.fromkeys([
            *stock.allergies, *SearchState.model_validate(metadata).retained_ingredients(),
        ]))
        return stock
    journey = ShoppingTable.model_validate(metadata.get("table", {}))
    journey.discard_unverified_item_assignments()
    return journey


def _attach_fittings(db: Session, rows: list[ShoppingRow], context: TurnContext) -> None:
    pet = context.session_pet
    ids = {
        c.product_id for row in rows for c in row.cards
        if c.category == "clothes" and not c.size.requires_manual_check
    }
    if not ids or pet is None:
        return

    # 과거 치수는 표시 전용이다. 승인이나 구매 판정에 쓰는 프로필은 바꾸지 않는다.
    if context.previous_chest_cm is not None:
        pet = pet.model_copy(update={"chest_cm": context.previous_chest_cm})
    verdicts = {
        p.detail.product_id: judge_product(pet, p.detail, category_detail=p.category_detail)
        for p in load_visible_products(db, product_ids=ids)
    }

    for row in rows:
        row.fittings = {c.product_id: verdicts[c.product_id] for c in row.cards
                        if c.product_id in verdicts}
        if row.fittings:
            row.chest_cm = pet.chest_cm
            row.previous_chest = context.previous_chest_cm is not None


def restore_table(
    context: TurnContext, journey: ShoppingTable, limits: list[str],
    *, evaluate: Callable[..., RecommendationResultView], read_cards: ReadStockCards,
    unknown_ingredients: Callable[[list[str]], list[str]],
    db: Session,
    stock_cards: list[StockAlternative] | None = None,
    current_results: dict[str, RecommendationResultView] | None = None,
) -> tuple[list[ShoppingRow], list[StockAlternative]]:
    """세션에는 후보 ID와 검색 조건만 남기고 화면 복원과 선택 때 다시 판정한다."""
    rows = []
    cards = []
    stock = journey if isinstance(journey, StockSearch) else None
    if stock:
        limits = list(dict.fromkeys([*limits, *stock.allergies]))
        stock.allergies = limits
    if stock and stock.opened and not unknown_ingredients(stock.allergies):
        cards = stock_cards if stock_cards is not None else read_cards(
            context.user_id, context.pet_id, stock, context.session_pet,
        )
        if cards:
            label = context.categories.get(cards[0].product.category, "품절")
            rows.append(ShoppingRow(
                key="stock", label=f"{label} 대체",
                quantity=stock.quantity,
                notices={
                    c.product.product_id: c.product.needs_check_action or "상세를 확인해 주세요."
                    for c in cards if c.product.bucket == "needs_check"
                },
                cards=[c.product.model_copy(update={"price": c.unit_price}) for c in cards],
            ))
    for key, scope in journey.searches.items():
        if not journey.candidates[key]:
            if not stock and (scope.item_label or key == journey.active_key):
                label = scope.query or scope.item_label or "추천 상품"
                rows.append(ShoppingRow(key=key, label=label, cards=[]))
            continue
        exclusions = list(dict.fromkeys([*scope.excluded_ingredients, *limits]))
        effective = scope.model_copy(update={"excluded_ingredients": exclusions})
        result = evaluate(
            replace(context, selected_ids=frozenset(journey.selected.get(key, []))),
            effective, candidate_ids=set(journey.candidates[key]),
        )
        if current_results is not None:
            current_results[key] = result
        by_id = {p.product_id: p for p in [
            *result.recommended, *result.needs_check, *result.excluded,
        ]}
        products = [by_id[pid] for pid in journey.candidates[key] if pid in by_id]
        remeasure = set(context.remeasure)
        if stock and context.previous_chest_cm is None and remeasure:
            products = [
                item for item in products
                if not (remeasure & set(item.size.missing_profile_parts))
            ]
            if not products:
                continue
        category = scope.category_code or (products[0].category if products else "")
        rows.append(ShoppingRow(
            key=key,
            label=scope.query or scope.item_label or context.categories.get(category, "추천 상품"),
            cards=products,
            notices={
                p.product_id: p.needs_check_action for p in products
                if p.bucket == "needs_check" and p.size.requires_manual_check
                and p.needs_check_action
            },
        ))
    for row in rows:
        eligible = {c.product_id for c in row.cards if c.bucket == "recommended"}
        picked = dict.fromkeys(journey.selected.get(row.key, []))
        row.selected_ids = [pid for pid in picked if pid in eligible]
        if row.key == "stock":
            row.selected_option_id = next(
                (c.option.option_id for c in cards if c.product.product_id == row.selected_id),
                None,
            )
    # 일반 추천 패널은 마지막 행을 표시한다. 저장소의 객체 키 순서에 의존하지 않는다.
    if not stock:
        rows.sort(key=lambda row: row.key == journey.active_key)
    journey.selected = {r.key: r.selected_ids for r in rows if r.selected_ids}
    _attach_fittings(db, rows, context)
    return rows, cards


def _apply_table_selection(
    journey: ShoppingTable, table: list[ShoppingRow], cards: list[StockAlternative],
    selection: TableSelection,
) -> str:
    """재판정된 행에서만 선택하고, 품절 행의 직접 선택은 새 교체 제안으로 남긴다."""
    row = next((r for r in table if r.key == selection.key), None)
    if not row:
        raise HTTPException(409, "다시 상품을 확인해 주세요.")
    item = next((c for c in row.cards if c.product_id == selection.product_id
                 and c.bucket == "recommended"), None)
    if selection.product_id and not item:
        raise HTTPException(409, "선택할 수 없는 상품이에요.")

    if item:
        journey.selected[row.key] = [item.product_id]
        reply = f"직접 고르신 상품을 선택했어요: {item.name}"
    else:
        journey.selected.pop(row.key, None)
        reply = f"{row.label} 선택을 해제했어요."
    row.selected_ids = [item.product_id] if item else []
    if row.key != "stock":
        journey.prune_budget_lines_for_item_selection(row.key, selection.product_id)

    if isinstance(journey, StockSearch):
        journey.consume_question()
        if row.key == "stock":
            journey.remember_cards(cards)
            row.selected_option_id = None
            if item:
                chosen = next(c for c in cards if c.product.product_id == item.product_id)
                row.selected_option_id = chosen.option.option_id
                reply = _propose_replacement(journey, chosen, len(row.notices))
    return reply


def _panel_target(
    table: list[ShoppingRow], output: ShoppingAnswer, searched_key: str | None,
    detail_ids: set[UUID] | None = None,
) -> PanelTarget | None:
    """이번 턴에 확정한 행 또는 유일하게 식별되는 표시 대상만 전달한다."""
    rows = [row for row in table if row.key != "stock"]
    if not rows or output.safety or output.stock_action:
        return None
    hint = output.panel_target
    if searched_key == "all" or hint == "전체":
        return PanelTarget(key="all")

    if searched_key:
        rows = [row for row in rows if row.key == searched_key]
    matches = [
        PanelTarget(key=row.key, product_id=card.product_id)
        for row in rows for card in row.cards
        if card.bucket != "excluded" and (
            card.name == hint or (not hint and detail_ids == {card.product_id})
        )
    ]
    if len(matches) == 1:
        return matches[0]

    targets = [row for row in rows if searched_key or row.label == hint]
    return PanelTarget(key=targets[0].key) if len(targets) == 1 else None


def remember_item_search(
    turn: ShoppingTurn, item: ItemSearch, journey: ShoppingTable, *,
    chat_picks: list[EvaluatedProductView],
) -> str | None:
    """완료한 검색을 품목별로 저장한다. 모델 검증 실패 시에는 실측 대기만 복구한다."""
    scope, answer = item.state.scope, item.answer
    if not scope or not answer or not answer.result:
        return None
    if turn.recovering_answer and not (answer.asked_measurement or answer.initial_measurement_ids):
        return None

    if not item.saved_key:
        previous_scope = None
    elif turn.items:
        previous_scope = journey.searches.get(item.saved_key)
        if previous_scope:
            journey.active_key = item.saved_key
    else:
        previous_scope = turn.previous.inherited_scope(item.requirements)
        if previous_scope and previous_scope.category_filter != scope.category_filter:
            previous_scope = None

    measured = any(
        kind in ("neck_cm", "chest_cm", "back_cm", "weight_kg")
        for kind in turn.applied_change_kinds
    )
    result = answer.result
    # 대화 추천은 이 품목의 후보 순서만 바꾼다. 나머지는 검색 순서를 유지한다.
    eligible = []
    if not turn.recovering_answer:
        candidates = item.table_candidates
        priority = dict.fromkeys(p.product_id for p in chat_picks if p.product_id in candidates)
        eligible = [candidates[pid] for pid in priority]
        eligible.extend(card for pid, card in candidates.items() if pid not in priority)

    journey.remember_search(
        scope, [
            *eligible, *result.needs_check[:MAX_CHECK_CARDS_PER_ITEM],
            *result.excluded[:MAX_EXCLUDED_CARDS_PER_ITEM],
        ],
        keep_preview=turn.preview.product_id if measured and turn.preview else None,
        previous_scope=previous_scope,
    )
    return journey.active_key


def apply_regular_selections(
    journey: ShoppingTable, selections: dict[str, list[UUID]] | None,
) -> int:
    if selections is not None:
        # 품절 교체는 별도 승인 흐름만 변경할 수 있다. 일반 선택은 아래 _read_table에서
        # 기존 후보와 현재 추천 판정을 대조한 뒤에만 모델과 저장소에 전달한다.
        regular = {
            key: product_ids for key, product_ids in selections.items()
            if key in journey.searches and key != "stock"
        }
        ignored = len(selections) - len(regular)
        journey.selected = regular | {k: v for k, v in journey.selected.items() if k == "stock"}
        journey.budget_selection = journey.budget_for_current_selections()
        return ignored
    return 0
