"""품목별 선택을 확정하고 다음 질문에 이어갈 품목을 정한다."""

from dataclasses import replace

from app.pet_agent.safety import safety_notice
from app.recommendations.io.presentation import (
    _fallback_result_reply,
    _result_notices,
    _result_reply,
    measurement_prompt,
)
from app.recommendations.io.structured_response import EvaluationAnswer, ShoppingAnswer
from app.recommendations.policies.recommendation_selection.candidates import InvalidProductSelection
from app.recommendations.policies.recommendation_selection.checks import (
    _resolve_item_checks,
    resolve_turn_selection,
    uses_table_picks,
)
from app.recommendations.policies.search_conditions.scope import SearchState, condition_labels
from app.recommendations.policies.shopping_table.restoration import remember_item_search
from app.recommendations.policies.shopping_table.rows import ShoppingTable
from app.recommendations.schemas import RecommendationResultView
from app.recommendations.turn_state import (
    _CHEST_QUESTION,
    MAX_CHECK_CARDS_PER_ITEM,
    MAX_EXCLUDED_CARDS_PER_ITEM,
    ShoppingTurn,
    TurnDraft,
)


def _finish_items(
    turn: ShoppingTurn, output: ShoppingAnswer, journey: ShoppingTable,
) -> TurnDraft:
    selection = resolve_turn_selection(turn, output)
    result = RecommendationResultView(
        pet_id=turn.context.pet_id, recommended=selection.ordered,
    )
    pending = None
    pending_key = None
    pending_answer = None
    for item_key, item in turn.items.items():
        scope, answer = item.state.scope, item.answer
        if not scope or not answer:
            continue
        if item.confirmed_from_table:
            journey.searches[item_key] = scope
            continue
        _resolve_item_checks(answer, output)
        if answer.asked_measurement and (
            pending_answer is None or answer.asked_measurement == output.measurement_target
        ):
            pending = item.state
            pending_answer = answer
            pending_key = None
        if not answer.result:
            continue
        key = remember_item_search(
            turn, item, journey, chat_picks=selection.by_item.get(item_key, []),
        )
        if answer is pending_answer:
            pending_key = key
        result.needs_check.extend(answer.result.needs_check[:MAX_CHECK_CARDS_PER_ITEM])
        result.excluded.extend(answer.result.excluded[:MAX_EXCLUDED_CARDS_PER_ITEM])
        turn.search.state = item.state

    for key, picks in selection.by_item.items():
        if key not in turn.items and picks:
            ids = [card.product_id for card in picks]
            journey.candidates[key] = ids + [i for i in journey.candidates[key] if i not in ids]
            journey.active_key = key
            turn.search.state = turn.previous.model_copy(update={"scope": journey.searches[key]})

    # 실측 답변은 대기하던 품목으로 이어진다. 완료한 품목은 표에 남긴다.
    if pending:
        turn.search.state = pending
    if pending_key:
        journey.active_key = pending_key
    previous_chest = (
        pending_answer.preview_chest(turn.context) if pending_answer and pending_key else None
    )
    measurement_question_text = (
        pending_answer.measurement_question_text if pending_answer else _CHEST_QUESTION
    )
    reply = _result_reply(
        output, result, include_question=pending is not None,
        previous_chest=previous_chest, measurement_question_text=measurement_question_text,
        initial_measurement=bool(pending_answer and pending_answer.initial_measurement_ids),
    ) or "품목별로 확인했어요."
    blocked = [item.state.unresolved_constraint for item in turn.items.values()
               if item.state.unresolved_constraint]
    if blocked:
        reply = "\n".join(dict.fromkeys([*blocked, reply]))
    show_quick_replies = output.has_follow_up_question() and pending is None
    return TurnDraft(
        reply, result=result, previous_chest_cm=previous_chest,
        asked_measurement=pending_answer.asked_measurement if pending_answer else None,
        measurement_question_text=measurement_question_text,
        quick_replies=output.quick_replies if show_quick_replies else [],
        searched_key="all" if len(turn.items) > 1 else journey.active_key,
    )


def _finish_turn(turn: ShoppingTurn, output: ShoppingAnswer) -> TurnDraft:
    context, answer = turn.context, turn.answer
    if output.safety:
        return TurnDraft(safety_notice(output.safety))

    if answer:
        _resolve_item_checks(answer, output)
        if answer.result:
            selected = resolve_turn_selection(
                turn, output, includes_question=bool(answer.asked_measurement),
            ).ordered
            # 상품 판정은 그대로 두고 대화에서 권할 상품만 별도로 구성한다.
            result = answer.result.model_copy(update={"recommended": selected})
            if selected:
                result.blocked_by_reason = None
            answer = replace(answer, result=result)
    if answer and answer.asked_measurement:
        previous = answer.preview_chest(context)
        if (previous is None and answer.result
                and not (answer.result.recommended or answer.result.needs_check)):
            answer.result = None
        answer.previous_chest_cm = previous if answer.result is not None else None
        answer.reply = _result_reply(
            output, answer.result, include_question=True,
            previous_chest=answer.previous_chest_cm,
            measurement_question_text=answer.measurement_question_text,
            initial_measurement=bool(answer.initial_measurement_ids),
        )
        return answer
    if (turn.needs_remeasurement and output.action == "ask"
            and output.measurement_target in turn.context.remeasure):
        target = output.measurement_target
        question = measurement_prompt(target, remeasure=True)
        return TurnDraft(
            _result_reply(output, include_question=True, measurement_question_text=question),
            asked_measurement=target, measurement_question_text=question,
        )

    guidance = output.message()
    if answer and answer.result is None:
        if turn.state.unresolved_constraint or turn.state.scope:
            return answer
        if guidance and output.action in ("ask", "reply"):
            return TurnDraft(
                guidance, quick_replies=output.quick_replies if output.action == "ask" else [],
            )
        return answer
    if answer and answer.result and (output.action == "results" or answer.initial_measurement_ids):
        answer.reply = _result_reply(output, answer.result) if guidance else "\n".join(
            dict.fromkeys([
                answer.reply or _fallback_result_reply(answer.result, answer.conditions),
                *_result_notices(answer.result),
            ]),
        )
        answer.conditions = condition_labels(turn.state.scope, context.categories)
        if output.has_follow_up_question():
            answer.quick_replies = output.quick_replies
        return answer

    if output.action == "ask" and not answer:
        conditions = output.conditions
        turn.search.state = SearchState(
            ingredient_limits=turn.state.retained_ingredients(),
            scope=turn.state.scope,
            pending_conditions=[*turn.state.pending_conditions, *conditions],
        )
    if not answer and output.action == "ask" and output.measurement_target:
        question = measurement_prompt(output.measurement_target)
        return TurnDraft(
            output.model_copy(update={"headline": ""}).message(question=question),
            asked_measurement=output.measurement_target, measurement_question_text=question,
        )
    if output.action == "ask" and guidance:
        return TurnDraft(guidance, quick_replies=output.quick_replies)
    return TurnDraft(guidance or "찾으시는 상품과 조건을 알려 주세요.")


def _recover_answer(turn: ShoppingTurn) -> ShoppingAnswer | None:
    """AI가 규칙을 거듭 어겨 답을 못 냈을 때, 서버가 확인한 변화와 실측 질문은 잃지 않는다."""
    searches = [item.answer for item in turn.items.values()] or [turn.answer]
    target = None
    for answer in searches:
        if answer and (target := answer.remeasurement_target()):
            break
    if not (turn.applied_change_kinds or target
            or any(a and a.initial_measurement_ids for a in searches)):
        return None
    turn.recovering_answer = True
    notice = "알려주신 변화를 이번 대화에 반영했어요." if turn.applied_change_kinds else ""
    target = target or turn.primary_remeasurement
    if target:
        return ShoppingAnswer(action="ask", measurement_target=target, reply=notice)
    return ShoppingAnswer(
        action="reply", reply=f"{notice} 더 찾으시는 상품이 있으면 말씀해 주세요.",
    )


def finish_shopping_reply(
    turn: ShoppingTurn, output: ShoppingAnswer, journey: ShoppingTable,
) -> TurnDraft:
    try:
        return _finish_selection(turn, output, journey)
    except InvalidProductSelection:
        if not isinstance(output, EvaluationAnswer):
            raise
        # 검증 종료 후 자격이 바뀌면 모델을 다시 호출하거나 이전 선택을 저장하지 않는다.
        return TurnDraft("상품 조건이 바뀌어 다시 확인해야 해요.")


def _finish_selection(
    turn: ShoppingTurn, output: ShoppingAnswer, journey: ShoppingTable,
) -> TurnDraft:
    if output.safety:
        return _finish_turn(turn, output)
    if uses_table_picks(turn, output) or any(i.confirmed_from_table for i in turn.items.values()):
        return _finish_items(turn, output, journey)
    if turn.items:
        item = next(iter(turn.items.values()))
        if len(turn.items) == 1 and item.answer is turn.answer:
            turn.search = item
        elif output.action == "results" or any(
            search.answer and search.answer.result for search in turn.items.values()
        ):
            return _finish_items(turn, output, journey)

    answer = _finish_turn(turn, output)
    answer.searched_key = remember_item_search(
        turn, turn.search, journey, chat_picks=answer.result.recommended if answer.result else [],
    )
    return answer
