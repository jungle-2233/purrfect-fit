from uuid import uuid4

from app.pets.schemas import PetRead
from app.recommendations.suitability.checks.garment import judge_garment_size


def test_previous_chest_is_marked_even_when_garment_fits(make_record, size):
    product = make_record("clothes").detail
    product.size_measure_type = "garment"
    product.sizes.append(size)
    pet = PetRead(pet_id=uuid4(), name="콩이", neck_cm=24, back_cm=28)
    result = judge_garment_size(
        product, pet, check_purchase_option=False,
        check_boundary_option=False, previous_chest_cm=36,
    )
    assert result.status == "fit"
    assert result.used_previous_measurement
    assert result.missing_profile_parts == ("chest_cm",)
    assert pet.chest_cm is None
