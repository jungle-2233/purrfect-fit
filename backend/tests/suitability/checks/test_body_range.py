from uuid import uuid4

from app.pets.schemas import PetRead
from app.recommendations.suitability.checks.body_range import body_range_result, compare_body_ranges


def test_missing_seller_bound_does_not_trigger_previous_measurement(make_record, size):
    record = make_record("outdoor", ["harness"])
    record.detail.size_measure_type = "body"
    size.neck_cm = size.back_cm = None
    record.detail.sizes.append(size)
    pet = PetRead(pet_id=uuid4(), name="콩이")

    result = compare_body_ranges(record, pet, "chest", 36, body_range_result)
    assert result.requires_manual_check
    assert not result.used_previous_measurement
    assert not result.missing_dog_parts
