"""확인 카드의 노출 범위와 실측 대기, 추천 선택의 유효성을 판단한다."""

from uuid import UUID

from pydantic_ai import ModelRetry

from app.pet_changes.schemas import Measurement
from app.recommendations.io.structured_response import MAX_ITEM_PICKS, ShoppingAnswer
from app.recommendations.policies.pet_changes.application import _CHANGE_LABELS
from app.recommendations.policies.recommendation_selection.candidates import (
    InvalidProductSelection,
    recommendation_candidates,
    resolve_item_recommendations,
    resolve_recommendations,
)
from app.recommendations.schemas import EvaluatedProductView, RecommendationResultView
from app.recommendations.turn_state import (
    _INITIAL_CHEST_QUESTION,
    MAX_CHECK_CARDS_PER_ITEM,
    ShoppingTurn,
    TurnDraft,
)


def _visible_checks(result: RecommendationResultView) -> list[EvaluatedProductView]:
    """도구에 공개한 순서와 선택 가능한 범위를 일치시킨다."""
    return result.needs_check[:2]


def _has_actionable_check(item: EvaluatedProductView) -> bool:
    size = item.size
    if not item.needs_check_action:
        return False
    if item.allergy.status == "unknown":
        return True
    if size.status == "fit" or (size.status == "ambiguous" and size.closest_size_id):
        return True
    # A partial garment chart gives the owner a specific measurement to ask for.
    return size.requires_manual_check or (
        not size.missing_dog_parts and 0 < len(size.missing_product_parts) < 3
    )


def prepare_item_checks(
    turn: ShoppingTurn, answer: TurnDraft, result: RecommendationResultView,
) -> list[EvaluatedProductView]:
    """최초 실측과 재측정 후보를 구분하고 답변에서 사용할 질문 근거를 남긴다."""
    if turn.needs_remeasurement or turn.context.previous_chest_cm is not None:
        waiting = _remeasurement_candidates(result, turn.context.remeasure)
    elif turn.stock is None:
        waiting = [
            card for card in result.needs_check
            if card.size.missing_profile_parts
            and not (card.conflict_reasons or card.is_sold_out or card.size.requires_manual_check)
        ]
        answer.initial_measurement_ids = {card.product_id for card in waiting}
    else:
        waiting = []

    if not answer.initial_measurement_ids:
        answer.remeasurement_ids = {card.product_id for card in waiting}
    result.needs_check = (
        [item for item in result.needs_check if item.product_id in answer.initial_measurement_ids]
        + [item for item in result.needs_check
           if item.product_id not in answer.initial_measurement_ids and _has_actionable_check(item)]
    )
    return waiting


def _pick_remeasurement_target(
    answer: TurnDraft, output: ShoppingAnswer, remeasure: tuple[Measurement, ...],
) -> Measurement:
    if output.measurement_target and output.measurement_target in remeasure:
        return output.measurement_target
    if answer.asked_measurement:
        return answer.asked_measurement
    if answer.result and answer.remeasurement_ids:
        waiting = [
            card for card in answer.result.needs_check
            if card.product_id in answer.remeasurement_ids
        ]
        for part in remeasure:
            if any(part in card.size.missing_profile_parts for card in waiting):
                return part
    return remeasure[0] if remeasure else "chest_cm"


def _resolve_item_checks(
    answer: TurnDraft, output: ShoppingAnswer, remeasure: tuple[Measurement, ...] = (),
) -> None:
    """품목별로 직접 확인 대상과 실측 대기를 확정한다. 다른 품목의 선택은 무시한다."""
    if not answer.result:
        return
    checks = answer.result.needs_check
    chosen = {item.product_id for item in _visible_checks(answer.result)} & set(output.check_ids)
    if chosen and output.measurement_target is None:
        answer.remeasurement_ids.intersection_update(chosen)
    if answer.needs_remeasurement_question:
        target = _pick_remeasurement_target(answer, output, remeasure)
        answer.asked_measurement = target
        if target != "chest_cm":
            answer.measurement_question_text = measurement_prompt(target)
    elif output.measurement_target and any(
        card.product_id in answer.initial_measurement_ids
        and output.measurement_target in card.size.missing_profile_parts for card in checks
    ):
        answer.asked_measurement = output.measurement_target
        answer.measurement_question_text = measurement_prompt(output.measurement_target)
    # 원료·안전 안내는 직접 확인할 치수 후보의 선택과 독립적이다.
    answer.result.needs_check = [
        item for item in checks
        if item.product_id in chosen or item.product_id in answer.initial_measurement_ids
        or item.size.status == "not_applicable"
        or (not chosen and not item.size.requires_manual_check)
    ]
    if answer.initial_measurement_ids:
        # 최초 응답에도 대화 재조회와 같은 품목별 카드 상한을 적용한다.
        answer.result.needs_check = answer.result.needs_check[:MAX_CHECK_CARDS_PER_ITEM]


def _validate_check_selection(turn: ShoppingTurn, output: ShoppingAnswer) -> None:
    selected = set(output.check_ids)
    if not selected:
        return
    shown = [
        card.product_id
        for search in (turn.items.values() if turn.items else [turn.search])
        if search.answer and search.answer.result
        for card in _visible_checks(search.answer.result)
    ]
    recommended = set(output.product_ids)
    recommended.update(pid for pick in output.item_picks for pid in pick.product_ids)
    if (output.action != "results" or len(selected) != len(output.check_ids)
            or not selected.issubset(shown) or selected.intersection(recommended)):
        raise ModelRetry("check_ids에는 최신 needs_check의 ID만 추천과 중복 없이 넣으세요.")
    if any(shown.count(pid) > 1 for pid in selected):
        raise ModelRetry("여러 품목에 나온 후보입니다. 범위를 좁히거나 선택을 보류하세요.")


def measurement_prompt(target: str) -> str:
    if target == "chest_cm":
        return _INITIAL_CHEST_QUESTION
    unit = "kg" if target == "weight_kg" else "cm"
    return f"지금 잰 {_CHANGE_LABELS[target]} 값을 {unit}로 알려 주세요."


def validate_selection(turn: ShoppingTurn, output: ShoppingAnswer) -> ShoppingAnswer:
    # 안전 안내는 상품 선택이나 생성 문구를 사용하지 않는다.
    if output.safety:
        return output

    if turn.awaiting_change_validation:
        if question := turn.measurement_question:
            return ShoppingAnswer(action="ask", reply=question.reply)
        raise ModelRetry("변화 검증이 끝나지 않았어요. 원문을 확인하고 다시 전달하세요.")

    answer = turn.answer
    target = output.measurement_target
    if target and getattr(turn.context.session_pet, target, None) is not None:
        raise ModelRetry(f"현재 {_CHANGE_LABELS[target]} 값이 확인됐어요. 실측 요청은 빼세요.")
    ids = output.product_ids
    _validate_check_selection(turn, output)
    if output.action != "results":
        if ids or output.item_picks:
            raise ModelRetry("조회 없이 특정 상품을 추천할 수 없어요. 일반적인 기준만 안내하세요.")
        return output

    try:
        if turn.items:
            resolve_item_recommendations(_item_candidates(turn), output)
        elif output.item_picks:
            raise InvalidProductSelection("item_key 없는 단일 검색에는 product_ids를 사용하세요.")
        elif not answer:
            raise InvalidProductSelection("먼저 상품을 조회하거나 상품 선택 없이 답하세요.")
        elif answer.result is None:
            if ids:
                raise InvalidProductSelection(
                    "최신 recommended의 product_id만 중복 없이 선택하세요."
                )
        else:
            if len(ids) > MAX_ITEM_PICKS:
                raise InvalidProductSelection("한 품목에서 최대 3개만 고르세요.")
            resolve_recommendations(
                turn.search.candidates, ids, has_explanation=bool(output.message()),
            )
    except InvalidProductSelection as error:
        raise ModelRetry(str(error)) from error
    return output


def _remeasurement_candidates(
    result: RecommendationResultView, required: tuple[Measurement, ...] = (),
) -> list[EvaluatedProductView]:
    """치수 판정의 근거로 질문하되, 구매를 막는 다른 사유가 있으면 질문을 보류한다."""
    required_parts = set(required) or {"chest_cm"}
    return [
        card for card in [*result.recommended, *result.needs_check, *result.excluded]
        if any(part in required_parts for part in card.size.missing_profile_parts)
        and not card.conflict_reasons
    ]


def _item_candidates(turn: ShoppingTurn) -> dict[str, dict[UUID, EvaluatedProductView]]:
    return {key: item.candidates for key, item in turn.items.items()}


def _visible_candidates(turn: ShoppingTurn) -> list[EvaluatedProductView]:
    if not turn.answer or not turn.answer.result:
        return []
    result = turn.answer.result
    return recommendation_candidates(result) + _visible_checks(result)
