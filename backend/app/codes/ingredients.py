from collections.abc import Iterable

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.products.ingredients import normalize_name
from app.products.models import IngredientAlias


def find_ingredient_codes(db: Session, names: Iterable[str]) -> dict[str, str]:
    """정리한 이름마다 원료 코드를 찾는다. 사전에 없는 이름은 결과에 없다."""
    query = select(IngredientAlias.alias, IngredientAlias.ingredient_code).where(
        IngredientAlias.alias.in_({normalize_name(name) for name in names})
    )
    return {alias: code for alias, code in db.execute(query)}
