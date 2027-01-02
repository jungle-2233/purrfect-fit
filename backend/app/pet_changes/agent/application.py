"""변화 검증과 이번 대화의 유효값. 소비자가 이 값에 따른 재판정 범위를 정한다."""

from dataclasses import dataclass, field
from typing import Literal, TypedDict, get_args
from uuid import UUID

from pydantic_ai import ModelRetry, ToolCallPart
from sqlalchemy.orm import Session

from app.codes.ingredients import find_ingredient_codes
from app.core.db import engine
from app.pet_changes import service as pet_changes
from app.pet_changes.schemas import ChangeInput, ChangeRead, ChangesRead, Measurement
from app.pets.schemas import Allergy, PetRead
from app.pets.service import get_pet
from app.products.ingredients import normalize_name

from .reported import ReportedChange

CHEST_QUESTION = "체중이 달라졌다고 하셔서요. 지금 가슴둘레를 재면 몇 cm인가요?"


class AllergyCorrection(TypedDict):
    name: str
    status: Literal["confirmation_required", "profile_edit_required", "not_found"]


@dataclass(frozen=True)
class MeasurementQuestion:
    reply: str
    asked_measurement: Measurement


@dataclass
class ChangeTurn:
    user_id: UUID
    pet_id: UUID
    session_id: UUID | None
    message: str
    session_pet: PetRead | None
    known_changes: list[ChangeRead] = field(default_factory=list)
    asked_measurement: Measurement | None = None
    remeasure: tuple[Measurement, ...] = ()
    previous_chest_cm: float | None = None
    changes: list[ChangeInput] = field(default_factory=list, init=False)
    allergy_correction: AllergyCorrection | None = field(default=None, init=False)
    measurement_question: MeasurementQuestion | None = field(default=None, init=False)
    awaiting_change_validation: bool = field(default=False, init=False)

    def begin_validation(self, calls: list[ToolCallPart]) -> ToolCallPart | None:
        changes = [p for p in calls if p.tool_name == "record_pet_changes"]
        if not changes:
            return None
        if len(changes) > 1:
            raise ModelRetry("변화를 발생 순서대로 모아 record_pet_changes 한 번에 보내세요.")

        # 단독 빈 요청은 새 대기를 만들지도, 앞선 실패로 남은 대기를 풀지도 않는다.
        if len(calls) != 1 or changes[0].args_as_dict() != {"changes": []}:
            self.awaiting_change_validation = True
        return changes[0]

    def validate_question(self, target: Measurement | None) -> MeasurementQuestion | None:
        if self.awaiting_change_validation:
            if self.measurement_question:
                return self.measurement_question
            raise ModelRetry("변화 검증이 끝나지 않았어요. 원문을 확인하고 다시 전달하세요.")
        if target and getattr(self.session_pet, target, None) is not None:
            raise ModelRetry(f"현재 {CHANGE_LABELS[target]} 값이 확인됐어요. 실측 요청은 빼세요.")
        return None


def previous_measurement(metadata: dict) -> Measurement | None:
    # 새 형식에 명시한 대상이 낯설거나 이미 종료됐으면 옛 질문을 되살리지 않는다.
    if "asked_measurement" in metadata:
        target = metadata["asked_measurement"]
        return target if target in get_args(Measurement) else None
    return "chest_cm" if metadata.get("asked_chest") is True else None


CHANGE_LABELS = {
    "no_allergy": "알레르기",
    "weight_gain": "체중 변화", "weight_loss": "체중 변화", "weight_kg": "체중",
    "neck_cm": "목둘레", "chest_cm": "가슴둘레", "back_cm": "등길이", "allergy": "알레르기",
}


def read_change_context(
    db: Session, user_id: UUID, pet_id: UUID, session_id: UUID,
) -> tuple[PetRead, ChangesRead, float | None]:
    pet = pet_changes.effective_pet(db, user_id, pet_id, session_id)
    known = pet_changes.read_changes(db, user_id, pet_id, session_id)
    pet, previous_chest = apply_known_changes(pet, known.remeasure)
    return pet, known, previous_chest


def apply_known_changes(
    pet: PetRead, remeasure: list[Measurement], previous: float | None = None,
) -> tuple[PetRead, float | None]:
    """이전 치수는 임시 판정에만 넘기고 현재 프로필과 교체 후보에는 같은 값을 적용한다."""
    previous_chest = None
    if "chest_cm" in remeasure:
        previous_chest = pet.chest_cm or previous
    if remeasure:
        pet = pet.model_copy(update=dict.fromkeys(remeasure))
    return pet, previous_chest


def apply_reported_changes(
    turn: ChangeTurn, changes: list[ReportedChange], corrected_allergy: str | None,
    session_factory: type[Session],
) -> dict:
    pet = turn.session_pet
    if (pet is None or turn.session_id is None or not (changes or corrected_allergy)
            or turn.changes or turn.allergy_correction):
        raise ModelRetry("이번 턴의 확정된 변화만 한 번에 전달하세요.")
    measurements = {c.kind: c for c in turn.known_changes if c.value is not None}
    try:
        verified = [
            c.verified(turn.session_id, turn.message,
                       asked_measurement=turn.asked_measurement,
                       previous=measurements.get(c.kind)
                       if c.corrects_value == getattr(pet, c.kind, None) else None)
            for c in changes
        ]
    except ValueError as error:
        if len(changes) == 1 and changes[0].value is not None and changes[0].kind in (
            "chest_cm", "back_cm", "neck_cm", "weight_kg",
        ):
            kind = changes[0].kind
            turn.measurement_question = measurement_question(kind)
            return {"applied": [], "error": turn.measurement_question.reply}
        raise ModelRetry("변화 종류와 값, 원료명, 실측 질문 여부를 확인하세요.") from error

    # 정정은 기존 측정 시점을 유지한다. 체중 변화 전 기록을 고쳐도 재측정이 되지 않는다.
    remeasure = pet_changes.required_measurements(turn.known_changes, verified)
    if "chest_cm" in remeasure and any(
        c.kind == "chest_cm" and c.corrects_value is not None for c in changes
    ):
        turn.measurement_question = MeasurementQuestion(CHEST_QUESTION, "chest_cm")
        return {"applied": [], "error": CHEST_QUESTION}

    previous_allergy = pet.allergy_status
    correction = None
    with session_factory(engine) as db:
        if corrected_allergy:
            correction = _check_allergy_correction(db, turn, pet, corrected_allergy)
        pet = pet_changes.apply_changes(db, pet, verified)
    # 기록 요청만으로 적용을 단정하지 않는다. 기존 제한이나 동시 추가한 원료가 우선이다.
    if previous_allergy != "unknown" or pet.allergy_status != "none":
        verified = [c for c in verified if c.kind != "no_allergy"]
    pet, previous = apply_known_changes(pet, remeasure, turn.previous_chest_cm)
    turn.session_pet = pet
    turn.previous_chest_cm = previous
    turn.remeasure = tuple(remeasure)
    turn.changes = verified
    turn.allergy_correction = correction
    turn.measurement_question = None
    turn.awaiting_change_validation = False
    return {
        "applied": [c.model_dump(include={"kind", "name", "value"}, exclude_none=True)
                     for c in verified],
        "is_saved": False, "chest_cm": pet.chest_cm, "allergy_status": pet.allergy_status,
        "allergies": [allergy.name for allergy in pet.allergies],
        **({"allergy_correction": turn.allergy_correction} if turn.allergy_correction else {}),
        "remeasure": remeasure,
    }


def measurement_question(target: Measurement) -> MeasurementQuestion:
    unit = "kg" if target == "weight_kg" else "cm"
    reply = f"지금 잰 {CHANGE_LABELS[target]} 값을 {unit}로 알려 주세요."
    return MeasurementQuestion(reply, target)


def matching_allergy(name: str, pet: PetRead, aliases: dict[str, str]) -> Allergy | None:
    normalized = normalize_name(name)
    code = aliases.get(normalized)
    return next((a for a in pet.allergies if (
        normalize_name(a.name) == normalized or (code is not None and a.code == code)
    )), None)


def _check_allergy_correction(
    db: Session, context: ChangeTurn, pet: PetRead, name: str,
) -> AllergyCorrection:
    aliases = find_ingredient_codes(db, [name])
    allergy = matching_allergy(name, pet, aliases)
    if not allergy:
        return {"name": name, "status": "not_found"}
    profile = get_pet(db, context.user_id, context.pet_id)
    if matching_allergy(name, profile, aliases):
        return {"name": allergy.name, "status": "profile_edit_required"}
    return {"name": allergy.name, "status": "confirmation_required"}
