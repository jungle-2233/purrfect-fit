"""새 검색 결과를 정렬하고 기존 후보의 자격을 갱신한다."""

from app.recommendations.policies.recommendation_selection.candidates import (
    recommendation_candidates,
    update_candidates,
)
from app.recommendations.policies.recommendation_selection.checks import (
    MAX_VISIBLE_CHECKS,
    _has_actionable_check,
    prepare_item_checks,
)
from app.recommendations.policies.search_conditions.scope import (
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

    # 화면에서 생략하는 확인 필요 상품도 이전 추천 자격을 잃는다.
    update_candidates(search.candidates, result)
    update_candidates(search.table_candidates, result, for_table=True)
    waiting = prepare_item_checks(turn, answer, result)
    if search.state.scope and scope.excluded_ingredients:
        search.state.scope.excluded_ingredients = search.state.retained_ingredients()
    search.answer = answer
    return waiting


def prepare_search_result(
    context: TurnContext, scope: SearchScope, result: RecommendationResultView,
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
    answer = TurnDraft("", labels, result)
    visible = recommendation_candidates(result) + visible_checks[:MAX_VISIBLE_CHECKS]
    return answer, visible
