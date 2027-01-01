from collections.abc import Callable
from dataclasses import replace

from app.pets.schemas import PetRead
from app.recommendations.suitability.contracts import ProductRecord, SizeResult
from app.size_verdicts.manual import manual_size_check

PART_LABELS: dict[str, str] = {
    "neck_cm": "목둘레",
    "chest_cm": "가슴둘레",
    "back_cm": "등길이",
}


def manual_check_for_product(record: ProductRecord) -> str | None:
    product = record.detail
    return manual_size_check(
        category=product.category, tags=product.tags,
        category_detail=record.category_detail,
    )


def compare_with_profile(
    pet: PetRead, comparable_parts: tuple[str, ...], previous_chest_cm: float | None,
    compare: Callable[[PetRead], SizeResult],
) -> SizeResult:
    missing = tuple(part for part in comparable_parts if getattr(pet, part) is None)
    use_previous = previous_chest_cm is not None and "chest_cm" in missing
    profile = pet.model_copy(update={"chest_cm": previous_chest_cm}) if use_previous else pet
    return replace(
        compare(profile), missing_profile_parts=missing, used_previous_measurement=use_previous,
    )
