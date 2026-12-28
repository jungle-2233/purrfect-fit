from collections import defaultdict
from uuid import UUID

from fastapi import HTTPException
from sqlalchemy.orm import Session

from app.pets import service as pets
from app.pets.schemas import PetRead
from app.products import service as products
from app.products.ingredients import names_in
from app.products.schemas import Ingredient, ProductDetail
from app.snack_verdicts.schemas import IngredientVerdict, ProductSnackVerdict, Reason, Verdict

# 먹는 상품의 공통코드 CATEGORY. 이 상품만 판정한다
EDIBLE = {"food", "snack", "health"}


def get_snack_verdict(
    db: Session, user_id: UUID, pet_id: UUID, product_id: UUID
) -> ProductSnackVerdict:
    pet = pets.get_pet(db, user_id, pet_id)
    product = products.get_product(db, product_id)
    if product is None:
        raise HTTPException(404, "상품을 찾을 수 없습니다.")
    if product.category not in EDIBLE:
        raise HTTPException(422, "먹는 상품만 판정할 수 있습니다.")
    return judge_allergy(pet, product)


def judge_allergy(pet: PetRead, product: ProductDetail) -> ProductSnackVerdict:
    """추천과 상품 상세가 함께 쓴다. 먹는 상품(EDIBLE)만 넣는다."""
    verdict, reason, allergens = _judge(pet, product.ingredients)
    # "육류(닭고기, 쇠고기)"처럼 여러 줄로 저장된 원료를 하나로 모은다
    rows = defaultdict(list)
    for row in product.ingredients:
        rows[row.raw_name].append(row)
    return ProductSnackVerdict(
        verdict=verdict,
        reason=reason,
        allergens=allergens,
        ingredients=[
            IngredientVerdict(raw_name=raw_name, verdict=_judge(pet, same)[0])
            for raw_name, same in rows.items()
        ],
    )


def _judge(pet: PetRead, rows: list[Ingredient]) -> tuple[Verdict, Reason | None, list[str]]:
    """판정, 모르는 이유, 들어 있는 알레르기. 규칙은 docs/data-format/verdict.md의 표와 같다."""
    if pet.allergy_status == "none":
        return "safe", None, []

    codes = {row.ingredient_code for row in rows}
    names = {name for row in rows for name in names_in(row.raw_name)}
    # 원료 사전에 없어 코드가 null이어도 적힌 이름이 똑같으면 들어 있는 것이다
    allergens = [
        allergy.name
        for allergy in pet.allergies
        if (allergy.code is not None and allergy.code in codes)
        or not names.isdisjoint(names_in(allergy.name))
    ]
    if allergens:
        return "has", None, allergens

    allergy_codes = {allergy.code for allergy in pet.allergies}
    reason: Reason | None = None
    if pet.allergy_status != "has" or not allergy_codes:
        reason = "pet_allergy_unknown"
    elif not rows:
        reason = "no_ingredients"
    elif None in allergy_codes:
        reason = "unlisted_allergy"
    elif None in codes:
        reason = "unread_ingredient"
    elif "chicken" in allergy_codes and "egg" in codes:
        reason = "egg_with_chicken"
    return "unknown" if reason else "safe", reason, []
