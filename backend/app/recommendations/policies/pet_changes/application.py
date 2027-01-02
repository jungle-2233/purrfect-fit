"""알레르기와 별도로 요청한 구매 조건을 관리한다."""

from asyncio import to_thread
from collections.abc import Callable
from dataclasses import replace

from sqlalchemy.orm import Session

from app.core.db import engine
from app.pet_changes.agent.application import CHANGE_LABELS, AllergyCorrection, matching_allergy
from app.pet_changes.schemas import ChangeKind, Measurement
from app.pets.schemas import PetRead
from app.products.ingredients import normalize_name
from app.recommendations.policies.search_conditions.scope import (
    RequestedCondition,
    SearchState,
)
from app.recommendations.ports import load_alias_map
from app.recommendations.turn_state import ShoppingTurn
from app.snack_verdicts.service import EDIBLE


def refresh_after_change(
    turn: ShoppingTurn, *, pet: PetRead, previous_chest_cm: float | None,
    remeasure: tuple[Measurement, ...], applied_change_kinds: tuple[ChangeKind, ...],
    added_allergies: tuple[str, ...],
    correction: AllergyCorrection | None,
) -> None:
    """기존 판정의 근거가 바뀌면 이번 턴의 후보와 상세 조회 자격을 함께 폐기한다."""
    turn.context = replace(
        turn.context, session_pet=pet, previous_chest_cm=previous_chest_cm, remeasure=remeasure,
    )
    turn.applied_change_kinds = applied_change_kinds
    turn.added_allergies = added_allergies
    turn.allergy_correction = correction

    if turn.on_progress:
        for label in dict.fromkeys(CHANGE_LABELS[kind] for kind in applied_change_kinds):
            turn.on_progress({"kind": "changeChecked", "target": f"{pet.name}의 {label}"})

    turn.search.answer = None
    turn.search.clear_candidates()
    # 평가 중인 품목은 근거만 폐기한다. 프로필 변경으로 구매 요구가 해제되지는 않는다.
    for key, item in list(turn.items.items()):
        if item.evaluation:
            item.answer = None
            item.clear_candidates()
            item.confirmed_from_table = False
        else:
            del turn.items[key]
    turn.detail_ids.clear()
    turn.republish_table_preview()


def _purchase_conditions(
    pet: PetRead | None, conditions: list[RequestedCondition], session_factory: type[Session],
) -> list[RequestedCondition]:
    # 알레르기는 유효 프로필에서 매번 판정한다. 검색 상태에는 별도의 구매 조건만 남긴다.
    def may_duplicate_allergy(item: RequestedCondition) -> bool:
        return item.kind == "ingredient" and item.negated and not item.independent_of_allergy

    if not pet or not pet.allergies or not any(may_duplicate_allergy(item) for item in conditions):
        return conditions
    with session_factory(engine) as db:
        aliases = load_alias_map(db)
    return [item for item in conditions if not (
        may_duplicate_allergy(item) and item.value and matching_allergy(item.value, pet, aliases)
    )]


def _drop_excluded(
    names: list[str], excluded: list[str], session_factory: type[Session],
) -> list[str]:
    """닭과 닭고기처럼 이름이 달라도 같은 원료면 뺀다."""
    with session_factory(engine) as db:
        aliases = load_alias_map(db)
    codes = {aliases.get(normalize_name(name)) for name in excluded} - {None}
    return [name for name in names if aliases.get(normalize_name(name)) not in codes]


async def _verify_ingredient_limits(
    previous: SearchState, state: SearchState, pet: PetRead | None,
    unknown_ingredients: Callable[[list[str]], list[str]], session_factory: type[Session],
) -> SearchState:
    if state.unresolved_constraint and not state.pending_override:
        return state

    retained = previous.retained_ingredients()
    limits = state.retained_ingredients()
    verify = [name for name in limits if name not in retained]
    if state.scope and state.scope.category_filter in EDIBLE:
        verify = limits
    if state.scope:
        verify = [*verify, *state.scope.required_ingredients]
    if verify and (unknown := await to_thread(unknown_ingredients, verify)):
        reason = f"원료 사전에서 ‘{', '.join(unknown)}’을 확인할 수 없어요. 원료명을 알려 주세요."
        return previous.model_copy(update={
            "unresolved_constraint": reason, "pending_override": None,
        })
    state.ingredient_limits = limits
    # 전에 포함하라고 한 원료라도 나중에 제외하거나 알레르기로 알리면 더는 요구하지 않는다.
    excluded = [*limits, *(a.name for a in pet.allergies)] if pet else limits
    if excluded and state.scope and previous.scope and previous.scope.required_ingredients:
        earlier = previous.scope.required_ingredients
        kept = await to_thread(_drop_excluded, earlier, excluded, session_factory)
        state.scope.required_ingredients = [
            name for name in state.scope.required_ingredients
            if name in kept or name not in earlier
        ]
    return state
