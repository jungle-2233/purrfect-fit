"""새 검색 결과를 정렬하고 기존 후보의 자격을 갱신한다."""

from uuid import UUID

from app.recommendations.policies.purchases import (
    confirmed_reuse,
    hold_recommendation,
    should_ask_reuse,
)
from app.recommendations.policies.recommendation_selection.candidates import (
    PeerReviewRanking,
    update_candidates,
)
from app.recommendations.policies.recommendation_selection.checks import (
    MAX_VISIBLE_CHECKS,
    _has_actionable_check,
    prepare_item_checks,
)
from app.recommendations.policies.search_conditions.scope import (
    SearchRequest,
    SearchScope,
    TurnContext,
    condition_labels,
)
from app.recommendations.schemas import EvaluatedProductView, RecommendationResultView
from app.recommendations.turn_state import (
    ItemSearch,
    ShoppingTurn,
    TurnDraft,
)
from app.snack_verdicts.service import EDIBLE


def prepare_table_picks(turn: ShoppingTurn, visible: dict[str, set[UUID]]) -> None:
    """구매 근거 또는 미확정 조건을 다시 살펴야 하는 행은 일반 검색으로 넘긴다."""
    previous = turn.previous
    if (turn.asked_measurement or turn.needs_remeasurement or previous.pending_override
            or previous.pending_conditions or previous.unresolved_constraint):
        return
    for key, result in turn.table_results.items():
        if result._purchase_history or turn.saved_scopes[key].purchase:
            continue
        turn.table_picks[key] = {
            c.product_id: c for c in result.recommended if c.product_id in visible[key]
        }


def confirmed_table_result(
    turn: ShoppingTurn, request: SearchRequest,
) -> RecommendationResultView | None:
    """재사용에만 동의했다면 다른 행의 재판정과 기존 비교 순서를 그대로 쓴다."""
    if (request.purchase != "reuse" or not request.target or turn.applied_change_kinds
            or turn.allergy_correction or turn.recovering_answer
            or (turn.answer and not turn.items)
            or any(not item.confirmed_from_table for item in turn.items.values())
            or request.model_dump(exclude_defaults=True, exclude={"target", "purchase"})):
        return None
    restored = turn.table_results.get(request.target)
    if not restored or not should_ask_reuse(restored._purchase_history):
        return None

    result = restored.model_copy()
    result._purchase_history = confirmed_reuse()
    return result


def budget_comparison_scope(
    turn: ShoppingTurn, search: ItemSearch, scope: SearchScope,
    result: RecommendationResultView | None,
) -> SearchScope | None:
    """화면용 확인 카드를 거르기 전에 단일 의류 검색의 비교 여부를 정한다."""
    if scope.budget is None or result is None or result.recommended or result.needs_check:
        return None
    if hold_recommendation(result._purchase_history):
        return None
    if turn.stock or search.table_candidates or turn.multiple_items_requested:
        return None
    if any(item is not search for item in turn.items.values()):
        return None
    # 상품 종류를 직접 말하면 상품군 없이 keywords만 올 수 있다.
    if scope.category_filter not in (None, "clothes"):
        return None
    if not scope.category_filter and not scope.query:
        return None
    context = turn.context
    pet = context.session_pet
    if pet and not any((context.chest_cm, pet.chest_cm, pet.neck_cm, pet.back_cm)):
        return None

    return scope.model_copy(update={"budget": None}, deep=True)


def minimum_clothing_price_over_budget(
    budget: int, comparison: RecommendationResultView,
) -> int | None:
    matches = comparison.recommended
    if not matches or any(item.category != "clothes" for item in matches):
        return None

    # 추천 순서는 가격순이 아니다. 맞는 옵션 재고가 확인된 옷만 비교한다.
    minimum = min((item.price for item in matches if item.size.availability == "available"),
                  default=None)
    return minimum if minimum is not None and minimum > budget else None


def apply_search_result(
    turn: ShoppingTurn, search: ItemSearch, scope: SearchScope, answer: TurnDraft, *, retry: bool,
) -> list[EvaluatedProductView]:
    result = answer.result
    if result is None:
        raise ValueError("상품 판정 결과가 누락됐습니다.")

    # 완료된 재검색만 저장한다. 다른 검색 표현의 후보를 새 범위로 복원하지 않는다.
    if retry and search.state.scope and scope.query != search.state.scope.query:
        search.state.scope.query = scope.query
        search.clear_candidates()

    held = hold_recommendation(result._purchase_history)
    evaluation = search.evaluation
    if evaluation:
        evaluation.replace_search(
            () if held else answer.visible_recommendations,
            answer.checked_products, answer.evidence,
        )
        answer.checked_products.clear()

    if evaluation and evaluation.requires_review:
        # 검토할 상품은 이번 응답에만 쓸 수 있고 표·미리보기와 기존 자격에 추가하지 않는다.
        search.table_candidates.clear()
        search.candidates.clear()
    else:
        update_candidates(search.table_candidates, result, for_table=True)
        if held:
            search.candidates.clear()
        else:
            update_candidates(search.candidates, result, visible=answer.visible_recommendations)

    waiting = prepare_item_checks(turn, answer, result)
    if search.state.scope and scope.excluded_ingredients:
        search.state.scope.excluded_ingredients = search.state.retained_ingredients()
    search.answer = answer
    return waiting


def prepare_search_result(
    context: TurnContext, scope: SearchScope, result: RecommendationResultView,
    *, peer_review_ranking: PeerReviewRanking | None,
) -> tuple[TurnDraft, list[EvaluatedProductView]]:
    # 전체 탐색에서는 실제 먹거리 후보가 있을 때만 제외 원료를 적용 조건으로 표시한다.
    if scope.category_filter is None and not any(
        item.category in EDIBLE
        for bucket in (result.recommended, result.needs_check, result.excluded)
        for item in bucket
    ):
        scope.excluded_ingredients = []
    labels = condition_labels(scope, context.categories)
    if scope.exploration_query:
        labels.append(scope.exploration_query)
    if scope.prefer_cheaper:
        result.recommended.sort(key=lambda item: item.price)
    if not result.recommended:
        result.needs_check.sort(key=lambda item: not (
            item.size.availability == "available"
            and "unknown" in item.preference_checks.values()
        ))
    visible_checks = [item for item in result.needs_check if _has_actionable_check(item)]
    # 카드에 노출할 수 없는 치수표 누락 등의 사유도 모델에 전달한다.
    if not result.recommended and not visible_checks and result.needs_check:
        reason = result.needs_check[0].needs_check_action
        if reason:
            result.blocked_by_reason = " ".join(filter(None, [result.blocked_by_reason, reason]))
    answer = TurnDraft("", labels, result, peer_review_ranking=peer_review_ranking)
    visible = [*answer.visible_recommendations, *visible_checks[:MAX_VISIBLE_CHECKS]]
    return answer, visible
