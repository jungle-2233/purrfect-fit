"""모델에 공개할 유효 프로필."""

from datetime import datetime

from app.pet_changes.schemas import Measurement
from app.pets.schemas import PetRead
from app.pets.service import KST


def age_months(pet: PetRead) -> int | None:
    birth = pet.birth_date
    if not birth:
        return None
    today = datetime.now(KST).date()
    return (today.year - birth.year) * 12 + today.month - birth.month - int(today.day < birth.day)


def profile_state(pet: PetRead, remeasure: tuple[Measurement, ...]) -> dict:
    """판정에 쓰는 현재값만 공개한다. 변화 이력과 이전 치수는 현재값에 섞지 않는다."""
    return {
        "name": pet.name,
        "breed": pet.breed,
        "age_months": age_months(pet),
        "is_birth_date_estimated": pet.is_birth_date_estimated,
        "weight_kg": pet.weight_kg,
        "neck_cm": pet.neck_cm,
        "chest_cm": pet.chest_cm,
        "back_cm": pet.back_cm,
        "remeasure": list(remeasure),
        "preferences": {
            "like": sorted(pet.preferences.like),
            "dislike": sorted(pet.preferences.dislike),
        },
        "allergy_status": pet.allergy_status,
        "allergies": sorted(item.name for item in pet.allergies),
    }
