from uuid import uuid4

import pytest

from app.pets.models import Pet
from app.products.models import Product, ProductIngredient, ProductOption
from app.recommendations.policies.product_suitability import evaluate_shopping_turn
from app.recommendations.policies.search_conditions.scope import SearchScope
from app.recommendations.schemas import ShoppingResults, ShoppingRow
from app.users.models import User

_TRAINING_REASON = "확인된 급여 용도: 훈련용 간식"


@pytest.fixture
def feeding_case(db):
    user = User(email=f"{uuid4()}@example.com", display_name="보호자")
    db.add(user)
    db.flush()
    pet = Pet(user_id=user.id, name="콩이", allergy_status="none")
    db.add(pet)

    def add_snack(*, tags=()):
        product = Product(
            name="훈련용 간식 조사 표본",
            brand="테스트",
            category="snack",
            price=3000,
            s3_key="test/snack",
            tags=list(tags),
        )
        db.add(product)
        db.flush()
        db.add_all([
            ProductIngredient(
                product_id=product.id, raw_name="닭고기", ingredient_code="chicken",
            ),
            ProductOption(product_id=product.id, name="단일", stock=1, sort_order=0),
        ])
        db.flush()
        return product

    return pet, add_snack


@pytest.mark.parametrize(("allergy_status", "bucket", "allergy_reason"), [
    ("none", "recommended", "등록된 알레르기 없음"),
    ("unknown", "needs_check", "강아지 알레르기 정보가 등록되지 않았습니다."),
])
def test_verified_snack_purpose_is_separate_from_allergy(
    db, feeding_case, allergy_status, bucket, allergy_reason,
):
    pet, add_snack = feeding_case
    pet.allergy_status = allergy_status
    add_snack(tags=["training_treat"])
    scope = SearchScope(category_code="snack", query="조사 표본", traits={"training_treat": True})

    result = evaluate_shopping_turn(db, pet.user_id, pet.id, scope)

    [item] = getattr(result, bucket)
    assert item.allergy.reason == allergy_reason
    assert allergy_reason in item.reasons
    assert _TRAINING_REASON in item.reasons
    payload = ShoppingResults(
        recommended=result.recommended, needs_check=result.needs_check, excluded=[],
    ).model_dump(mode="json", by_alias=True)
    [public_card] = payload["recommended" if bucket == "recommended" else "needsCheck"]
    [table_card] = ShoppingRow(key="1", label="간식", cards=[item]).model_dump(
        mode="json", by_alias=True,
    )["cards"]
    assert public_card["verifiedFeedingPurpose"] == table_card["verifiedFeedingPurpose"] == (
        "training_treat"
    )


def test_verified_snack_purpose_does_not_override_excluded_ingredient(db, feeding_case):
    pet, add_snack = feeding_case
    add_snack(tags=["training_treat"])
    scope = SearchScope(
        category_code="snack",
        query="조사 표본",
        traits={"training_treat": True},
        excluded_ingredients=["닭"],
    )

    result = evaluate_shopping_turn(db, pet.user_id, pet.id, scope)

    assert not result.recommended
    [item] = result.excluded
    assert item.allergy.status == "has"
    assert item.conflict_reasons == [item.allergy.reason]
    assert _TRAINING_REASON not in item.reasons
    assert "verifiedFeedingPurpose" not in item.model_dump(mode="json", by_alias=True)


def test_snack_name_is_not_verified_purpose_evidence(db, feeding_case):
    pet, add_snack = feeding_case
    add_snack()
    scope = SearchScope(
        category_code="snack", query="조사 표본", preferred_tags=["training_treat"],
    )

    result = evaluate_shopping_turn(db, pet.user_id, pet.id, scope)

    [item] = result.recommended
    assert _TRAINING_REASON not in item.reasons
    assert "verifiedFeedingPurpose" not in item.model_dump(mode="json", by_alias=True)


def test_purpose_is_not_confirmed_outside_the_requested_use(db, feeding_case):
    pet, add_snack = feeding_case
    add_snack(tags=["training_treat"])
    result = evaluate_shopping_turn(
        db, pet.user_id, pet.id, SearchScope(category_code="snack", query="조사 표본"),
    )
    [item] = result.recommended
    assert "verifiedFeedingPurpose" not in item.model_dump(mode="json", by_alias=True)


def test_preferred_purpose_only_adds_evidence_for_snacks(db, feeding_case):
    pet, add_snack = feeding_case
    snack = add_snack(tags=["training_treat"])
    food = add_snack(tags=["training_treat"])
    food.category = "food"
    db.flush()

    scope = SearchScope(category_code="", query="조사 표본", preferred_tags=["training_treat"])
    result = evaluate_shopping_turn(db, pet.user_id, pet.id, scope)

    by_id = {item.product_id: item for item in result.recommended}
    assert by_id[snack.id].verified_feeding_purpose == "training_treat"
    assert by_id[snack.id].reasons[-1] == _TRAINING_REASON
    assert by_id[food.id].verified_feeding_purpose is None
    assert _TRAINING_REASON not in by_id[food.id].reasons
