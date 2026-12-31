"""검증된 발화를 이번 대화에 반영하고 기존 검색 결과를 무효화한다."""

from asyncio import to_thread
from collections.abc import Callable
from dataclasses import replace

from pydantic_ai import ModelRetry
from sqlalchemy.orm import Session

from app.core.db import engine
from app.pet_changes import service as pet_changes
from app.pet_changes.schemas import ChangesRead
from app.pets.schemas import Allergy, PetRead
from app.pets.service import get_pet
from app.products.ingredients import normalize_name
from app.recommendations.policies.pet_changes.reported import ReportedChange
from app.recommendations.policies.search_conditions.scope import (
    RequestedCondition,
    SearchState,
    TurnContext,
)
from app.recommendations.policies.stock_replacement.candidates import StockSearch
from app.recommendations.ports import load_alias_map
from app.recommendations.turn_state import (
    _CHEST_QUESTION,
    AllergyCorrection,
    ShoppingTurn,
    TurnDraft,
)
from app.snack_verdicts.service import EDIBLE

_CHANGE_LABELS = {
    "no_allergy": "알레르기",
    "weight_gain": "체중 변화", "weight_loss": "체중 변화", "weight_kg": "체중",
    "neck_cm": "목둘레", "chest_cm": "가슴둘레", "back_cm": "등길이", "allergy": "알레르기",
}


def apply_known_changes(
    pet: PetRead, known: ChangesRead, stock: StockSearch | None,
) -> tuple[PetRead, float | None]:
    """이전 치수는 임시 판정에만 넘기고 현재 프로필과 교체 후보에는 같은 값을 적용한다."""
    remeasure = "chest_cm" in known.remeasure
    previous_chest = pet.chest_cm if remeasure else None
    if remeasure:
        pet = pet.model_copy(update={"chest_cm": None})

    if stock:
        stock.weight_change = next((c.kind for c in reversed(known.changes)
                                    if c.kind in pet_changes.WEIGHT_CHANGES), None)
        stock.chest_cm = pet.chest_cm if stock.weight_change else None
        if not remeasure:
            stock.awaiting_chest = False
    return pet, previous_chest


def apply_reported_changes(
    turn: ShoppingTurn, changes: list[ReportedChange], corrected_allergy: str | None,
    session_factory: type[Session],
) -> dict:
    pet = turn.context.session_pet
    if (pet is None or turn.session_id is None or not (changes or corrected_allergy)
            or turn.changes or turn.allergy_correction):
        raise ModelRetry("이번 턴의 확정된 변화만 한 번에 전달하세요.")
    if corrected_allergy and turn.stock:
        raise ModelRetry("품절 교체 상담의 알레르기 정정은 최종 답변에 전달하세요.")
    try:
        verified = [
            c.verified(turn.session_id, turn.context.message, asked_chest=turn.asked_chest,
                       previous=turn.measurements.get(c.kind)
                       if c.corrects_value == getattr(pet, c.kind, None) else None)
            for c in changes
        ]
    except ValueError as error:
        if len(changes) == 1 and changes[0].value is not None and changes[0].kind in (
            "chest_cm", "back_cm", "neck_cm", "weight_kg",
        ):
            kind = changes[0].kind
            unit = "kg" if kind == "weight_kg" else "cm"
            turn.measurement_question = TurnDraft(
                f"지금 잰 {_CHANGE_LABELS[kind]} 값을 {unit}로 알려 주세요.",
                asked_chest=kind == "chest_cm",
            )
            return {"applied": [], "error": turn.measurement_question.reply}
        raise ModelRetry("변화 종류와 값, 원료명, 실측 질문 여부를 확인하세요.") from error

    # 정정은 기존 측정 시점을 유지한다. 체중 변화 전 기록을 고쳐도 재측정이 되지 않는다.
    pending = turn.remeasure_chest
    for change, reported in zip(verified, changes, strict=True):
        if change.kind in pet_changes.WEIGHT_CHANGES:
            pending = True
        elif change.kind == "chest_cm" and reported.corrects_value is not None and pending:
            turn.measurement_question = TurnDraft(_CHEST_QUESTION, asked_chest=True)
            return {"applied": [], "error": _CHEST_QUESTION}

    previous_allergy = pet.allergy_status
    correction = None
    with session_factory(engine) as db:
        if corrected_allergy:
            correction = _check_allergy_correction(db, turn.context, pet, corrected_allergy)
        pet = pet_changes.apply_changes(db, pet, verified)
    # 기록 요청만으로 적용을 단정하지 않는다. 기존 제한이나 동시 추가한 원료가 우선이다.
    if previous_allergy != "unknown" or pet.allergy_status != "none":
        verified = [c for c in verified if c.kind != "no_allergy"]
    stock = turn.stock
    for change in verified:
        if change.kind in pet_changes.WEIGHT_CHANGES:
            turn.has_weight_change = True
            turn.remeasure_chest = True
            if stock:
                stock.weight_change = change.kind
        elif change.kind == "chest_cm":
            turn.remeasure_chest = turn.has_weight_change and not change.happened_on
    previous_chest = turn.context.previous_chest_cm
    if turn.remeasure_chest:
        previous_chest = pet.chest_cm or previous_chest
        pet = pet.model_copy(update={"chest_cm": None})
    if stock:
        stock.chest_cm = pet.chest_cm if stock.weight_change else None
        stock.awaiting_chest = False

    turn.context = replace(turn.context, session_pet=pet,
                           previous_chest_cm=previous_chest if turn.remeasure_chest else None)
    turn.changes = verified
    turn.allergy_correction = correction
    turn.measurement_question = None
    turn.awaiting_change_validation = False
    if turn.on_progress:
        for label in dict.fromkeys(_CHANGE_LABELS[c.kind] for c in verified):
            turn.on_progress({"kind": "changeChecked", "target": f"{pet.name}의 {label}"})
    # 모델이 순서를 어겨 먼저 검색했다면 기존 후보로 답변하거나 승인할 수 없다.
    turn.search.answer = None
    turn.search.candidates.clear()
    turn.items.clear()
    turn.detail_ids.clear()
    return {
        "applied": [c.model_dump(include={"kind", "name", "value"}, exclude_none=True)
                     for c in verified],
        "is_saved": False, "chest_cm": pet.chest_cm, "allergy_status": pet.allergy_status,
        "allergies": [allergy.name for allergy in pet.allergies],
        **({"allergy_correction": turn.allergy_correction} if turn.allergy_correction else {}),
        "remeasure": ["chest_cm"] if turn.remeasure_chest else [],
        "instructions": "최종 allergy_status를 따르세요. 같이 요청한 검색은 반복하지 마세요.",
    }


def _matching_allergy(name: str, pet: PetRead, aliases: dict[str, str]) -> Allergy | None:
    normalized = normalize_name(name)
    code = aliases.get(normalized)
    return next((a for a in pet.allergies if (
        normalize_name(a.name) == normalized or (code is not None and a.code == code)
    )), None)


def _check_allergy_correction(
    db: Session, context: TurnContext, pet: PetRead, name: str,
) -> AllergyCorrection:
    aliases = load_alias_map(db)
    allergy = _matching_allergy(name, pet, aliases)
    if not allergy:
        return {"name": name, "status": "not_found"}
    profile = get_pet(db, context.user_id, context.pet_id)
    if _matching_allergy(name, profile, aliases):
        return {"name": allergy.name, "status": "profile_edit_required"}
    return {"name": allergy.name, "status": "confirmation_required"}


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
        may_duplicate_allergy(item) and item.value and _matching_allergy(item.value, pet, aliases)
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
