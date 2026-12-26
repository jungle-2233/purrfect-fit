import re
import unicodedata
from collections.abc import Iterable

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.products.models import IngredientAlias


def clean_name(name: str) -> str:
    """원료 이름을 비교할 모양으로 정리한다. 예: 닭 고기 -> 닭고기, Chicken 30% -> chicken

    shortcut: PR 196의 normalize_name과 같다. 196이 dev에 합쳐지면 이 함수를 지우고 그것을 쓴다.
    """
    name = re.sub(r"\d+(\.\d+)?\s*%", "", unicodedata.normalize("NFC", name))
    return re.sub(r"\s", "", name).lower()


def find_ingredient_codes(db: Session, names: Iterable[str]) -> dict[str, str]:
    """정리한 이름마다 원료 코드를 찾는다. 사전에 없는 이름은 결과에 없다."""
    query = select(IngredientAlias.alias, IngredientAlias.ingredient_code).where(
        IngredientAlias.alias.in_({clean_name(name) for name in names})
    )
    return {alias: code for alias, code in db.execute(query)}
