"""판매자가 상품을 등록할 때 고르는 카테고리와 특징. 기준은 docs/data-format/product-tags.md"""

from fastapi import HTTPException
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.codes.models import CommonCode
from app.products.size_checks import CLOTHES
from app.products.tags import validate_tags
from app.seller.product_schemas import (
    CategoryChoice,
    FeatureChoice,
    ProductChoices,
    ProductCreate,
)

_FOOD = (
    "grain_free", "high_protein", "single_ingredient", "freeze_dried", "wet_food", "soft_texture",
    "small_pack", "probiotic", "omega3", "glucosamine", "lutein",
)  # fmt: skip
# 상품 종류마다 고를 수 있는 특징. 신발 태그는 isShoes로 넣으므로 여기에 없다
FEATURES: dict[str, tuple[str, ...]] = {
    "clothes": (
        "no_leg_insertion", "leg_insertion", "all_in_one", "back_zipper", "velcro", "pullover",
        "harness_compatible", "waterproof", "windproof", "cold_protection", "lightweight",
        "rustling", "thickness_thin", "thickness_thick",
    ),
    "outdoor": (
        "harness", "collar", "carrier", "walking", "travel", "transport", "breathable_mesh",
        "lightweight", "waterproof", "reflective", "foldable", "non_slip",
    ),
    "food": _FOOD,
    "snack": ("training_treat", "treat", "stick", "cube", *_FOOD),
    "health": ("probiotic", "omega3", "glucosamine", "lutein", "dental_care", "stick",
               "soft_texture", "small_pack"),
    "hygiene": ("unscented", "deodorizing", "dental_care", "small_pack"),
    "living": ("auto_feeder", "non_slip", "foldable", "cooling", "waterproof"),
    "toy": ("nosework", "squeaky", "catnip"),
}  # fmt: skip
SHOE_FEATURES = (
    "velcro", "waterproof", "cold_protection", "lightweight", "breathable_mesh", "non_slip",
    "reflective", "snowy_road", "winter", "walking",
)  # fmt: skip
# 함께 고를 수 없는 특징. validate_tags가 막는 조합과 같다
CONFLICTS = (
    ("thickness_thin", "thickness_thick"),
    ("no_leg_insertion", "leg_insertion"),
    ("no_leg_insertion", "all_in_one"),
)


def category_names(db: Session) -> dict[str, str]:
    """카테고리 코드와 이름. 보여 줄 순서대로 준다."""
    rows = db.scalars(
        select(CommonCode)
        .where(CommonCode.group_code == "CATEGORY")
        .order_by(CommonCode.sort_order, CommonCode.code)
    )
    return {row.code: row.name for row in rows}


def read_choices(db: Session) -> ProductChoices:
    names = {
        row.code: row.name
        for row in db.scalars(select(CommonCode).where(CommonCode.group_code == "PRODUCT_TAG"))
    }

    def choices(codes: tuple[str, ...]) -> list[FeatureChoice]:
        # 공통코드를 아직 맞추지 않은 DB에서는 없는 특징만 뺀다
        return [FeatureChoice(code=code, name=names[code]) for code in codes if code in names]

    return ProductChoices(
        categories=[
            CategoryChoice(code=code, name=name, features=choices(FEATURES.get(code, ())))
            for code, name in category_names(db).items()
        ],
        shoe_features=choices(SHOE_FEATURES),
        conflicts=CONFLICTS,
    )


def check_features(data: ProductCreate) -> None:
    allowed = SHOE_FEATURES if data.is_shoes else FEATURES.get(data.category, ())
    if not set(data.tags) <= set(allowed):
        raise HTTPException(422, "이 상품에 고를 수 없는 특징이 있습니다.")
    try:
        validate_tags(data.tags)
    except ValueError as error:
        raise HTTPException(422, str(error)) from error
    if data.is_stretchy is not None and (data.category != CLOTHES or data.is_shoes):
        raise HTTPException(422, "옷만 늘어나는 정도를 고를 수 있습니다.")
