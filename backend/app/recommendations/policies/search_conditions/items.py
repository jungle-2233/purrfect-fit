"""품목별 조건을 유지하고 재검색 가능 범위를 판단한다."""

from pydantic_ai import ModelRetry, RunContext, ToolCallPart

from app.recommendations.io.presentation import measurement_prompt
from app.recommendations.policies.requirement_evaluation import PurchaseEvaluation
from app.recommendations.policies.search_conditions.scope import (
    NEW_ITEM_TARGET,
    EvaluationRequest,
    MeasurementCriterion,
    MeasurementWithdrawal,
    RemainingQuantity,
    RequestedCondition,
    SearchArgumentError,
    SearchRequest,
    SearchScope,
    SearchState,
    exploration_scope,
    prepare_search,
)
from app.recommendations.turn_state import ItemSearch, ShoppingTurn, TurnDraft
from app.snack_verdicts.service import EDIBLE


def prepare_evaluation(turn: ShoppingTurn, search: ItemSearch, scope: SearchScope) -> dict | None:
    """적용할 구매 조건과 프로필 없이 판정할 수 없는 검색을 구분한다."""
    if search.evaluation and search.requirements:
        scope.include_review_tags(search.requirements)
    category = scope.category_filter
    if not category or category in EDIBLE:
        scope.excluded_ingredients = list(dict.fromkeys([
            *search.state.retained_ingredients(), *(turn.stock.allergies if turn.stock else []),
        ]))
    target = turn.primary_remeasurement
    if category != "clothes" or target is None or turn.context.session_pet is not None:
        return None
    question = measurement_prompt(target, remeasure=True)
    search.clear_candidates()
    search.answer = TurnDraft(
        question, asked_measurement=target, measurement_question_text=question,
    )
    return {"searched": False, "missing": target, "reason": "체중 변화 후 새 실측 필요"}


def finalize_search_conditions(turn: ShoppingTurn) -> None:
    """품목 간 제외 조건을 합치고 직전 턴의 미응답 예외 제안만 만료시킨다."""
    if turn.items:
        turn.state.ingredient_limits = _shared_limits(turn)

    pending = turn.previous.pending_override
    if pending and turn.state.pending_override is pending:
        turn.state.pending_override = None


def _shared_limits(turn: ShoppingTurn) -> list[str]:
    """제외 원료는 품목이 아니라 대화 전체에 유지한다."""
    states = [turn.state, *(item.state for item in turn.items.values())]
    return list(dict.fromkeys(name for state in states for name in state.retained_ingredients()))


def validate_search_batch(turn: ShoppingTurn, calls: list[ToolCallPart]) -> None:
    searches = [p for p in calls if p.tool_name == "search_products"]
    if len(searches) <= 1:
        return
    if any(not p.args_as_dict().get("target") for p in searches):
        raise ModelRetry(f"품목마다 target에 {NEW_ITEM_TARGET} 또는 기존 item_key를 지정하세요.")
    turn.multiple_items_requested = True


def validate_search_args(ctx: RunContext[ShoppingTurn], request: SearchRequest) -> None:
    turn = ctx.deps
    search = turn.search
    target = request.target
    if isinstance(request, EvaluationRequest) and target not in turn.items:
        try:
            _continued_evaluation(turn, request)
        except SearchArgumentError as error:
            raise ModelRetry(str(error)) from error
    if target is not None:
        if (search.answer or search.evaluation) and not turn.items:
            raise ModelRetry("단일 검색의 재조회는 target을 생략하세요.")
        if target not in turn.items:
            if target != NEW_ITEM_TARGET and target not in turn.saved_scopes:
                raise ModelRetry("현재 표나 이번 검색 결과의 item_key를 사용하세요.")
            # 인자 검증에서 거절되면 turn.items에 남지 않는다. 같은 턴의 재시도에만 쓴다.
            if target in turn.saved_scopes:
                turn.requested_saved_key = target
            if request.confirm_override:
                raise ModelRetry("target을 지정한 품목 검색에는 confirm_override를 넣지 마세요.")
            if target != NEW_ITEM_TARGET and request.category is not None:
                raise ModelRetry("저장된 품목은 target을 유지하고 category를 생략하세요.")
            if target != NEW_ITEM_TARGET and any(c.kind == "budget" for c in request.conditions):
                scope = turn.saved_scopes[target]
                if not (
                    scope.category_filter or (scope.query and not scope.query_inferred)
                    or scope.traits or scope.required_ingredients
                    or (request.keywords or "").strip() or request.query.strip()
                ):
                    raise ModelRetry(
                        f"이 행의 확정 품목이 없어요. target='{target}'과 예산을 유지하고 "
                        "추론한 품목명은 query에, 보호자가 지정한 종류는 keywords에 넣으세요. "
                        "대상이 모호하면 먼저 확인하세요."
                    )
            return
        search = turn.items[target]
    elif turn.items:
        raise ModelRetry("재조회할 품목의 item_key를 target에 넣으세요.")

    try:
        if search.evaluation and isinstance(request, EvaluationRequest):
            search.evaluation.validate_retry(request)
        if search.requirements:
            request.validate_retry(search.requirements)
    except SearchArgumentError as error:
        raise ModelRetry(str(error)) from error


def _start_item_search(turn: ShoppingTurn, key: str | None = None) -> ItemSearch:
    """공유 제한과 대기 조건은 이어받되 품목별 조건은 지정한 행에서만 가져온다."""
    saved = turn.saved_scopes.get(key) if key is not None else None
    state = SearchState(
        scope=saved, ingredient_limits=_shared_limits(turn),
        pending_conditions=turn.previous.pending_conditions,
    )
    return ItemSearch(state, saved_key=key if saved is not None else None)


def _untargeted_search(turn: ShoppingTurn, request: SearchRequest) -> ItemSearch:
    """여러 행 중 하나를 수정하려면 대상이 필요하다. 새 탐색에는 공통 제한만 넘긴다."""
    if turn.search.answer or turn.search.evaluation or len(turn.saved_scopes) < 2:
        return turn.search
    if turn.requested_saved_key:
        raise SearchArgumentError(
            f"재시도에도 target='{turn.requested_saved_key}'을 유지하세요. "
            f"새 품목은 target='{NEW_ITEM_TARGET}'입니다."
        )
    if request.confirm_override or (turn.asked_measurement and request == SearchRequest()):
        return turn.search

    if not (request.category or request.query.strip() or (request.keywords or "").strip()
            or request.preferred_category or request.tags or any(
                c.kind == "product_tag" and not c.negated for c in request.purchase_conditions
            )):
        raise SearchArgumentError("조건을 변경할 품목의 키를 target에 넣으세요.")
    return _start_item_search(turn)


def _continued_evaluation(
    turn: ShoppingTurn, request: EvaluationRequest,
) -> PurchaseEvaluation | None:
    """이전 요청의 요구만 이어받는다. 근거·권유 자격은 이번 조회로 다시 얻는다."""
    target = request.target
    change = request.measurement_change
    previous = turn.previous_evaluations.get(target) if target else None
    if previous is None:
        if change or (turn.previous_evaluations and not target):
            raise SearchArgumentError("측정 조건을 이어갈 기존 품목 키를 지정하세요.")
        return None
    if "criteria" in request.model_fields_set and tuple(request.criteria) != previous.criteria:
        raise SearchArgumentError("기존 품목은 바꿀 측정 기준만 지정하세요.")
    if not change:
        return PurchaseEvaluation(previous.criteria, request.check_links.copy())

    matches = [c for c in previous.criteria if c.key == change.key]
    if len(matches) != 1 or not isinstance(matches[0], MeasurementCriterion):
        raise SearchArgumentError("이 품목에서 바꿀 측정 조건 하나를 지정하세요.")

    original = matches[0]
    if isinstance(change, MeasurementWithdrawal):
        replacement = RemainingQuantity(
            key=original.key, priority=original.priority,
            quantity=original.quantity, total_budget=original.total_budget,
        )
    else:
        replacement = original.model_copy(update=change.model_dump(exclude={"key"}))
    criteria = tuple(replacement if c is original else c for c in previous.criteria)
    return PurchaseEvaluation(criteria, request.check_links.copy())


def search_target(turn: ShoppingTurn, request: SearchRequest) -> tuple[str | None, ItemSearch]:
    key = request.target
    if key is None:
        return None, _untargeted_search(turn, request)
    if key == NEW_ITEM_TARGET:
        key = f"item:{len(turn.items) + 1}"
    if key in turn.items:
        return key, turn.items[key]

    item = _start_item_search(turn, key)
    if isinstance(request, EvaluationRequest):
        item.evaluation = _continued_evaluation(turn, request)
    return key, item


def history_scope(
    turn: ShoppingTurn, previous: SearchState, request: SearchRequest,
) -> SearchScope | dict:
    """명시한 과거 품목에는 직전 쇼핑의 검색어·예산을 합치지 않는다."""
    if request.keywords or request.query or request.category:
        previous = SearchState()
    state = prepare_search(turn.context, request, previous)
    if state.unresolved_constraint or not state.scope:
        return {"error": state.unresolved_constraint or "주문한 품목을 알려 주세요."}
    return exploration_scope(state.scope, request, turn.context.categories)


def retry_scope(
    turn: ShoppingTurn, search: ItemSearch, request: SearchRequest,
) -> SearchScope | dict | None:
    """확정 전이면 첫 검색으로 넘긴다. 차단된 검색은 탐색어만 바꿔 재개할 수 없다."""
    scope = search.state.scope
    # 프로필 갱신 후에도 확정한 범위는 남는다. 새 상품군 요청으로 재해석하지 않는다.
    rechecking = search.evaluation and search.requirements and scope and not search.answer
    if not rechecking and (not search.answer or not (scope or search.state.unresolved_constraint)):
        return None
    if search.answer and (not search.answer.result or not scope):
        return {"error": search.answer.reply}

    if request.keywords is not None:
        terms = " ".join(dict.fromkeys(request.keywords.split()))
        if not terms:
            raise SearchArgumentError("재검색할 상품 종류·브랜드를 지정하세요.")
        scope = scope.model_copy(update={"query": terms})
    return exploration_scope(scope, request, turn.context.categories)


def prepare_item_scope(
    turn: ShoppingTurn, search: ItemSearch, request: SearchRequest,
    conditions: list[RequestedCondition],
) -> tuple[SearchState, SearchScope | None]:
    """저장할 조건과 이번 탐색 범위를 분리하고 인자 오류는 상태 반영 전에 거절한다."""
    state = prepare_search(
        turn.context, request.model_copy(update={"conditions": conditions}), search.state,
        candidate_categories=turn.saved_categories.get(search.saved_key),
    )
    if state.unresolved_constraint or not state.scope:
        return state, None
    return state, exploration_scope(state.scope, request, turn.context.categories)


def apply_verified_scope(
    turn: ShoppingTurn, search: ItemSearch, request: SearchRequest,
    state: SearchState, plan: SearchScope | None,
) -> SearchScope | dict:
    """대기·차단 상태는 남기되 실제 조회 가능한 요청만 재검색 기준으로 확정한다."""
    previous = search.state
    search.state = state
    if isinstance(request, EvaluationRequest) and search.evaluation is None:
        search.evaluation = PurchaseEvaluation(tuple(request.criteria), request.check_links.copy())
    if state.unresolved_constraint:
        search.answer = TurnDraft(state.unresolved_constraint)
        return {"error": search.answer.reply}
    if not state.scope or not plan:
        search.answer = TurnDraft("어떤 상품을 찾으시나요?")
        return {"searched": False, "missing": "search_target"}

    # 동의·원료 검증이 끝난 뒤에만 공개 상품에서 확인할 조건을 필터에서 분리한다.
    if isinstance(request, EvaluationRequest):
        state.scope = request.candidate_filters(state.scope, previous)
        plan.traits = state.scope.traits.copy()
    plan.required_ingredients = state.scope.required_ingredients.copy()
    search.requirements = request.requirements()
    if not turn.stock and search is not turn.search and search.saved_key is None:
        # 독립 품목은 0건이어도 다음 발화에서 같은 행을 찾을 수 있어야 한다.
        state.scope.item_label = state.scope.query or plan.exploration_query or None
    return plan
