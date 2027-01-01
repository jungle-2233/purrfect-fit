from uuid import uuid4

import pytest

from app.pets.schemas import PetRead
from app.products.schemas import Ingredient
from app.recommendations.suitability.checks.ingredients import judge_recommendation_allergy


@pytest.mark.parametrize("category", ["food", "snack", "health"])
def test_confirmed_exclusion_beats_unknown_ingredients(make_record, category):
    record = make_record(category)
    record.detail.ingredients = [
        Ingredient(raw_name="미확인", ingredient_code=None),
        Ingredient(raw_name="닭고기", ingredient_code="chicken"),
    ]
    pet = PetRead(pet_id=uuid4(), name="콩이", allergy_status="none")
    result = judge_recommendation_allergy(record, pet, ["닭"], {"닭": "chicken"})
    assert result.status == "has"
    assert result.matched_ingredients == ["닭고기"]
