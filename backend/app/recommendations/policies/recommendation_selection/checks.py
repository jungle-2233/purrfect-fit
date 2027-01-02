"""확인 카드의 노출 범위와 실측 대기, 추천 선택의 유효성을 판단한다."""

from dataclasses import dataclass
from uuid import UUID

from pydantic_ai import ModelRetry

from app.recommendations.io.presentation import measurement_prompt
from app.recommendations.io.structured_response import ShoppingAnswer
from app.recommendations.policies.recommendation_selection.candidates import (
    InvalidProductSelection,
    recommendation_candidates,
    resolve_item_recommendations,
    resolve_recommendations,
)
from app.recommendations.schemas import EvaluatedProductView, RecommendationResultView
from app.recommendations.turn_state import (
    MAX_CHECK_CARDS_PER_ITEM,
    ShoppingTurn,
    TurnDraft,
)

MAX_VISIBLE_CHECKS = 2


def _visible_checks(result: RecommendationResultView) -> list[EvaluatedProductView]:
    """도구에 공개한 순서와 선택 가능한 범위를 일치시킨다."""
    return result.needs_check[:MAX_VISIBLE_CHECKS]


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
    if turn.needs_remeasurement:
        # 화면에서 빠지는 후보도 재측정 질문의 근거이므로 필터링 전에 치수를 보존한다.
        waiting = []
        for card in [*result.recommended, *result.needs_check, *result.excluded]:
            if card.conflict_reasons:
                continue
            required = tuple(
                part for part in turn.context.remeasure if part in card.size.missing_profile_parts
            )
            if required:
                waiting.append(card)
                answer.remeasurements_by_product[card.product_id] = required
    elif turn.stock is None:
        waiting = [
            card for card in result.needs_check
            if card.size.missing_profile_parts
            and not (card.conflict_reasons or card.is_sold_out or card.size.requires_manual_check)
        ]
        answer.initial_measurement_ids = {card.product_id for card in waiting}
    else:
        waiting = []

    result.needs_check = (
        [item for item in result.needs_check if item.product_id in answer.initial_measurement_ids]
        + [item for item in result.needs_check
           if item.product_id not in answer.initial_measurement_ids and _has_actionable_check(item)]
    )
    return waiting


def _resolve_item_checks(answer: TurnDraft, output: ShoppingAnswer) -> None:
    """품목별로 직접 확인 대상과 실측 대기를 확정한다. 다른 품목의 선택은 무시한다."""
    if not answer.result:
        return
    checks = answer.result.needs_check
    chosen = {item.product_id for item in _visible_checks(answer.result)} & set(output.check_ids)
    if chosen and output.measurement_target is None:
        answer.remeasurements_by_product = {
            pid: parts for pid, parts in answer.remeasurements_by_product.items() if pid in chosen
        }
    if target := answer.remeasurement_target(output.measurement_target):
        answer.asked_measurement = target
        answer.measurement_question_text = measurement_prompt(target, remeasure=True)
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
        raise ModelRetry("여러 품목에 나온 후보입니다. 범위를 좁히거나 check_ids에서 빼세요.")


@dataclass(frozen=True)
class ResolvedSelection:
    ordered: list[EvaluatedProductView]
    by_item: dict[str, list[EvaluatedProductView]]


def resolve_turn_selection(
    turn: ShoppingTurn, output: ShoppingAnswer, *, includes_question: bool = False,
) -> ResolvedSelection:
    """모델 응답 검사와 최종 조립 모두 그 시점의 공개 후보로 다시 판단한다."""
    if output.action != "results":
        return ResolvedSelection([], {})

    if turn.items or uses_table_picks(turn, output):
        available = _item_candidates(turn)
        if uses_table_picks(turn, output):
            available = {**turn.table_picks, **available}
        by_item = resolve_item_recommendations(available, output)
        unique = {}
        for cards in by_item.values():
            for card in cards:
                unique.setdefault(card.product_id, card)
        # 평면 응답은 품목을 넘나드는 모델의 원래 순서를 복원한다.
        ordered = ([unique[pid] for pid in output.product_ids]
                   if output.product_ids else list(unique.values()))
        return ResolvedSelection(ordered, by_item)

    if output.item_picks:
        raise InvalidProductSelection("item_key 없는 단일 검색에는 product_ids를 사용하세요.")
    if not turn.answer:
        raise InvalidProductSelection("먼저 상품을 조회하거나 상품 선택 없이 답하세요.")
    if turn.answer.result is None:
        if output.product_ids:
            raise InvalidProductSelection("최신 recommended의 product_id만 중복 없이 선택하세요.")
        return ResolvedSelection([], {})

    selected = resolve_recommendations(
        turn.search.candidates, output.product_ids,
        has_explanation=includes_question or bool(output.message()),
    )
    return ResolvedSelection(selected, {})


def validate_selection(turn: ShoppingTurn, output: ShoppingAnswer) -> ShoppingAnswer:
    # 안전 안내는 상품 선택이나 생성 문구를 사용하지 않는다.
    if output.safety:
        return output

    if output.action is None:
        searches = turn.items.values() if turn.items else (turn.search,)
        has_search_results = any(
            search.answer and search.answer.result is not None for search in searches
        )
        if output.product_ids or output.item_picks or output.check_ids:
            action = "results"
        elif output.has_follow_up_question() or output.measurement_target is not None:
            action = "ask"
        elif has_search_results and not output.stock_action:
            action = "results"
        else:
            action = "reply"
        output = output.model_copy(update={"action": action})

    ids = output.product_ids
    _validate_check_selection(turn, output)
    if output.action != "results":
        if ids or output.item_picks:
            raise ModelRetry(
                "action을 보내지 마세요. 사용자에게 물을 내용은 follow_up_question에, "
                "직접 권할 상품만 product_ids 또는 item_picks에 담으세요."
            )
        return output

    try:
        resolve_turn_selection(turn, output)
    except InvalidProductSelection as error:
        raise ModelRetry(str(error)) from error
    return output


def _item_candidates(turn: ShoppingTurn) -> dict[str, dict[UUID, EvaluatedProductView]]:
    return {key: item.candidates for key, item in turn.items.items()}


def uses_table_picks(turn: ShoppingTurn, output: ShoppingAnswer) -> bool:
    """새 조건·프로필 또는 새 검색 결과가 생기면 첫 판정의 선택 권한을 넘기지 않는다."""
    if turn.items and not turn.answer:
        return False
    if (not turn.table_picks or output.action != "results" or output.conditions
            or not (output.product_ids or output.item_picks)
            or turn.applied_change_kinds or turn.stock or turn.allergy_correction):
        return False
    if not turn.items:
        return turn.answer is None
    return all(item.confirmed_from_table for item in turn.items.values())


def _visible_candidates(turn: ShoppingTurn) -> list[EvaluatedProductView]:
    if not turn.answer or not turn.answer.result:
        return []
    result = turn.answer.result
    visible = recommendation_candidates(result, peer_review_ranking=turn.answer.peer_review_ranking)
    return visible + _visible_checks(result)
