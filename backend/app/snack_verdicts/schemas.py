from typing import Literal

from app.core.schemas import ApiModel

Verdict = Literal["safe", "has", "unknown"]
Reason = Literal[
    "pet_allergy_unknown",  # 강아지의 알레르기를 모른다
    "no_ingredients",  # 상품에 읽은 원료가 없다
    "unlisted_allergy",  # 원료 코드가 없는 알레르기가 있다
    "unread_ingredient",  # 원료 코드가 없는 원료가 있다
    "egg_with_chicken",  # 닭 알레르기인데 계란이 들어 있다
]


class IngredientVerdict(ApiModel):
    raw_name: str  # 상품에 적힌 이름 그대로
    verdict: Verdict


class ProductSnackVerdict(ApiModel):
    verdict: Verdict
    reason: Reason | None  # unknown일 때만 있다. 여러 개면 위 목록에서 먼저 나오는 것
    allergens: list[str]  # has일 때, 상품에 들어 있는 강아지의 알레르기 이름
    ingredients: list[IngredientVerdict]  # 상품에 적힌 순서가 아니다
