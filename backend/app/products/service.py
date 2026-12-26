from collections.abc import Collection
from urllib.parse import quote
from uuid import UUID

from sqlalchemy import delete, select
from sqlalchemy.orm import Session

from app.codes.models import CommonCode
from app.core.config import settings
from app.products.ingredients import ReadIngredient, read_ingredients
from app.products.models import IngredientAlias, Product, ProductIngredient


def image_url(key: str) -> str:
    return f"{settings.image_base_url.rstrip('/')}/{quote(key.lstrip('/'))}"


def check_ingredient_codes(db: Session, codes: Collection[str]) -> None:
    """공통코드 INGREDIENT에 없는 코드가 있으면 에러를 낸다.

    DB가 검사하지 않아 저장하기 전에 부른다.
    """
    known = db.scalars(select(CommonCode.code).where(CommonCode.group_code == "INGREDIENT"))
    if unknown := set(codes) - set(known):
        raise ValueError(
            f"공통코드에 없는 원료 코드: {', '.join(sorted(unknown))}. "
            "먼저 uv run python -m app.codes.seed 를 실행하세요."
        )


def save_ingredients(db: Session, product_id: UUID) -> list[ReadIngredient]:
    """상품의 raw_ingredients를 읽어 product_ingredients를 새로 채운다. 예전 줄은 지운다.

    저장한 줄을 돌려준다. 빈 목록이면 상품에 원료가 적혀 있지 않은 것이다.
    """
    # 같은 상품을 동시에 읽어도 줄이 두 번 들어가지 않게 끝날 때까지 상품을 잠근다
    product = db.get_one(Product, product_id, with_for_update=True, populate_existing=True)
    aliases = {row.alias: row.ingredient_code for row in db.scalars(select(IngredientAlias))}
    if not aliases:  # 사전이 비면 모든 원료가 "모름"으로 저장된다
        raise ValueError(
            "원료 사전이 비어 있습니다. 먼저 uv run python -m app.products.aliases 를 실행하세요."
        )
    rows = read_ingredients(product.raw_ingredients or "", aliases)
    check_ingredient_codes(db, {row.ingredient_code for row in rows if row.ingredient_code})

    db.execute(delete(ProductIngredient).where(ProductIngredient.product_id == product_id))
    db.add_all(ProductIngredient(product_id=product_id, **row._asdict()) for row in rows)
    db.commit()
    return rows
