"""품목별 선택을 확정하고 다음 질문에 이어갈 품목을 정한다."""

from uuid import UUID

from app.recommendations.io.presentation import (
    _fallback_result_reply,
    _result_notices,
    _result_reply,
    measurement_prompt,
)
from app.recommendations.io.structured_response import ShoppingAnswer
from app.recommendations.policies.recommendation_selection.candidates import (
    resolve_item_recommendations,
    resolve_recommendations,
)
from app.recommendations.policies.recommendation_selection.checks import (
    _item_candidates,
    _resolve_item_checks,
)
from app.recommendations.policies.search_conditions.scope import SearchState, condition_labels
from app.recommendations.policies.shopping_table.rows import ShoppingTable
from app.recommendations.schemas import EvaluatedProductView, RecommendationResultView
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
    cards_by_item = (
        resolve_item_recommendations(_item_candidates(turn), output)
        if output.action == "results" else {}
    )
    unique_cards: dict[UUID, EvaluatedProductView] = {}
    for cards in cards_by_item.values():
        for card in cards:
            unique_cards.setdefault(card.product_id, card)
    if output.product_ids:
        selected = [unique_cards[pid] for pid in output.product_ids]
    else:
        selected = list(unique_cards.values())
    result = RecommendationResultView(pet_id=turn.context.pet_id, recommended=selected)
    pending = None
    pending_key = None
    pending_answer = None
    for item_key, item in turn.items.items():
        scope, answer = item.state.scope, item.answer
        if not scope or not answer:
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
        cards = cards_by_item.get(item_key, [])
        checks = answer.result.needs_check[:MAX_CHECK_CARDS_PER_ITEM]
        excluded = answer.result.excluded[:MAX_EXCLUDED_CARDS_PER_ITEM]
        key = item.saved_key
        if key:
            journey.active_key = key
        journey.remember_search(
            scope, [*cards, *checks, *excluded],
            previous_scope=journey.searches[key] if key else None,
        )
        if answer is pending_answer:
            pending_key = journey.active_key
        result.needs_check.extend(checks)
        result.excluded.extend(excluded)
        turn.search.state = item.state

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
    return TurnDraft(
        reply, result=result, previous_chest_cm=previous_chest,
        asked_measurement=pending_answer.asked_measurement if pending_answer else None,
        measurement_question_text=measurement_question_text,
        quick_replies=output.quick_replies if output.action == "ask" and pending is None else [],
        searched_key="all" if len(turn.items) > 1 else journey.active_key,
    )


def _finish_turn(turn: ShoppingTurn, output: ShoppingAnswer) -> TurnDraft:
    context, answer = turn.context, turn.answer
    if output.safety == "urgent":
        return TurnDraft("즉시 동물병원에 연락해 진료를 받아 주세요. 응급 상황일 수 있어요.")
    if output.safety == "medical":
        return TurnDraft("진단이나 치료, 약 사용은 아이의 상태를 아는 수의사와 상의해 주세요.")

    if answer:
        _resolve_item_checks(answer, output)
        if answer.result and (answer.asked_measurement or output.action == "results"):
            selected = resolve_recommendations(
                turn.search.candidates, output.product_ids,
                has_explanation=bool(answer.asked_measurement) or bool(output.message()),
            )
            answer.result.recommended = selected
            if selected:
                answer.result.blocked_by_reason = None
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
        if output.action == "ask":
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
    if not (turn.changes or target or any(a and a.initial_measurement_ids for a in searches)):
        return None
    notice = "알려주신 변화를 이번 대화에 반영했어요." if turn.changes else ""
    target = target or turn.primary_remeasurement
    if target:
        return ShoppingAnswer(action="ask", measurement_target=target, reply=notice)
    return ShoppingAnswer(
        action="reply", reply=f"{notice} 더 찾으시는 상품이 있으면 말씀해 주세요.",
    )


def finish_shopping_reply(
    turn: ShoppingTurn, output: ShoppingAnswer, journey: ShoppingTable,
) -> TurnDraft:
    if turn.items and not output.safety:
        if len(turn.items) == 1:
            item = next(iter(turn.items.values()))
            if item.answer is turn.answer:
                turn.search = item
                if output.item_picks:
                    output = output.model_copy(update={
                        "product_ids": output.item_picks[0].product_ids, "item_picks": [],
                    })
                return _finish_turn(turn, output)
        if output.action == "results" or any(
            item.answer and item.answer.initial_measurement_ids for item in turn.items.values()
        ):
            return _finish_items(turn, output, journey)
        # 질문만 한 경우에도 실측 대기 중인 품목의 조건과 임시 판정을 함께 보존한다.
        if output.action == "ask" and output.measurement_target in turn.context.remeasure:
            pending = None
            for item in turn.items.values():
                if not item.answer:
                    continue
                target = item.answer.remeasurement_target(output.measurement_target)
                if target == output.measurement_target:
                    pending = item
                    break
                if target and pending is None:
                    pending = item
            if pending:
                turn.search = pending
    return _finish_turn(turn, output)
