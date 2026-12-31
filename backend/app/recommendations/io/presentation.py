"""추천 결과와 안내 문구를 사용자에게 표시할 답변으로 구성한다."""

from uuid import UUID

from app.pet_changes.schemas import Measurement
from app.recommendations.io.structured_response import ShoppingAnswer
from app.recommendations.policies.pet_changes.application import _CHANGE_LABELS
from app.recommendations.policies.search_conditions.scope import condition_labels
from app.recommendations.schemas import (
    EvaluatedProductView,
    RecommendationResultView,
    Replacement,
    SessionMeasurements,
    ShoppingResults,
    ShoppingRow,
    ShoppingTurnResponse,
)
from app.recommendations.turn_state import (
    _CHEST_QUESTION,
    _INITIAL_CHEST_QUESTION,
    AllergyCorrection,
    ShoppingTurn,
    TurnDraft,
)


def measurement_prompt(target: Measurement, *, remeasure: bool = False) -> str:
    if target == "chest_cm":
        return _CHEST_QUESTION if remeasure else _INITIAL_CHEST_QUESTION
    unit = "kg" if target == "weight_kg" else "cm"
    return f"지금 잰 {_CHANGE_LABELS[target]} 값을 {unit}로 알려 주세요."


def present_turn(
    session_id: UUID, turn: ShoppingTurn, answer: TurnDraft, table: list[ShoppingRow],
    replacement: Replacement | None, unavailable: bool,
) -> ShoppingTurnResponse:
    context, result = turn.context, answer.result
    return ShoppingTurnResponse(
        measurements=SessionMeasurements.model_validate(context.session_pet),
        table=table, replacement=replacement, replacement_unavailable=unavailable,
        status="evaluated" if result else "clarification",
        pet_id=context.pet_id, session_id=session_id, reply=answer.reply,
        quick_replies=answer.quick_replies,
        conditions=answer.conditions,
        active_conditions=condition_labels(turn.state.scope, context.categories),
        result=ShoppingResults(
            recommended=result.recommended, needs_check=result.needs_check,
            excluded=result.excluded,
        ) if result else None,
    )


def _blocked_summary(
    checks: list[EvaluatedProductView], excluded: list[EvaluatedProductView],
) -> str:
    missing = checks[0]
    sold = next((
        item for item in [*excluded, *checks]
        if item.is_sold_out or item.size.availability == "sold_out"
    ), None)
    reply = f"{missing.name}: {missing.reasons[0]}"
    if sold and sold is not missing:
        reply += f" {sold.name}: 품절이에요." if sold.is_sold_out else (
            f" {sold.name}의 맞는 사이즈는 품절이에요."
        )
    return reply


def _fallback_result_reply(result: RecommendationResultView, labels: list[str]) -> str:
    if result.recommended:
        return f"조건에 맞는 상품을 {len(result.recommended)}개 찾았어요."
    if result.needs_check:
        return _blocked_summary(result.needs_check, result.excluded)
    reason = result.blocked_by_reason or "지금 추천할 수 있는 상품을 찾지 못했어요."
    return " · ".join([*labels, reason])


def _result_notices(
    result: RecommendationResultView | None, *, previous_chest: float | None = None,
) -> list[str]:
    notices = []
    for item in result.recommended if result is not None else []:
        if item.size.status == "ambiguous":
            name = " ".join(item.name.split())
            reason = " ".join(item.size.reason.split())
            notices.append(f"착용 주의: {name} — {reason}")
    if previous_chest is not None:
        notices.append(f"이전 가슴둘레 {previous_chest:g}cm 기준의 임시 판정이에요.")
    return notices


def _result_reply(
    output: ShoppingAnswer, result: RecommendationResultView | None = None,
    *, include_question: bool = False, previous_chest: float | None = None,
    measurement_question_text: str = _CHEST_QUESTION, initial_measurement: bool = False,
) -> str:
    notices = _result_notices(result, previous_chest=previous_chest if include_question else None)
    question = measurement_question_text if include_question else ""
    if question and initial_measurement and output.action == "ask":
        # 최초 실측 요청에서는 서버 질문이 ask의 제목을 대신한다.
        output = output.model_copy(update={"headline": ""})
    return output.message(notices=notices, question=question)


def _describe_allergy_result(
    turn: ShoppingTurn, answer: TurnDraft, correction: AllergyCorrection | None,
) -> None:
    """상품 선택은 유지하고, 알레르기 변경이나 저장에 대한 안내는 확인된 결과로 작성한다."""
    parts = []
    if correction:
        name = correction["name"]
        notices = {
            "confirmation_required": f"{name} 알레르기 제한은 유지했어요. "
            "잘못 말한 내용이라면 ‘바뀐 내용 → 잘못 말했어요 → 제한 풀기’에서 확인해 주세요.",
            "profile_edit_required": f"{name} 알레르기 제한은 유지했어요. "
            "저장된 알레르기는 프로필에서 수정해 주세요.",
            "not_found": "정정할 알레르기 기록을 확인하지 못했어요. 기존 제한은 그대로예요.",
        }
        parts.append(notices[correction["status"]])

    added = [change.name for change in turn.changes if change.name]
    if added or any(change.kind == "no_allergy" for change in turn.changes):
        label = f"{', '.join(dict.fromkeys(added))} 알레르기" if added else "알레르기 없음"
        parts.append(f"이번 대화에 반영한 내용: {label}. 프로필에는 아직 저장하지 않았어요.")
        parts.append("계속 기억하려면 ‘바뀐 내용’에서 해당 항목을 골라 프로필에 저장해 주세요.")

    if answer.result:
        names = ", ".join(item.name for item in answer.result.recommended)
        if names:
            parts.append(f"추천 상품: {names}")
        elif not answer.asked_measurement:
            parts.append(_fallback_result_reply(answer.result, answer.conditions))
    elif turn.state.unresolved_constraint:
        parts.append(turn.state.unresolved_constraint)
    parts.extend(_result_notices(answer.result, previous_chest=answer.previous_chest_cm))
    if answer.asked_measurement:
        parts.append(answer.measurement_question_text)
    answer.reply = "\n".join(parts)
    answer.quick_replies = []
