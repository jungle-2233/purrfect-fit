"""상품의 원료를 파일에서 넣는다. AI를 부르지 않는다.

uv run python -m app.products.import_ingredients raw/ingredients-80.json [--apply]

내 컴퓨터에 있는 파일이면 그 파일을, 아니면 S3의 raw/에서 읽는다.
기본은 검증 후 롤백하고, --apply를 붙이면 한 번에 저장한다. 이미 원료가 있는 상품은 덮어쓰지 않는다.
"""

import argparse
import re
from collections import Counter
from pathlib import Path
from uuid import UUID

from pydantic import ConfigDict, Field, TypeAdapter, field_validator
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.db import engine, import_models
from app.core.schemas import ApiModel
from app.products.import_s3 import read_catalog
from app.products.ingredients import split_ingredients
from app.products.models import Product, ProductIngredient
from app.products.service import read_with_saved_aliases, save_label_ingredients
from app.snack_verdicts.service import EDIBLE

NOT_FOUND = "DB에 없는 상품"
OTHER_NAME = "이름이 다른 상품"
NOT_EDIBLE = "사료, 간식, 건강 상품이 아님"
HAS_INGREDIENTS = "이미 원료가 있는 상품"


class IngredientRow(ApiModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)

    product_id: UUID
    name: str = Field(min_length=1)
    raw_ingredients: str

    @field_validator("raw_ingredients")
    @classmethod
    def check_listed(cls, text: str) -> str:
        if not split_ingredients(text):  # "상세페이지 참조"처럼 안내만 적힌 글도 원료가 아니다
            raise ValueError("원료가 비어 있습니다.")
        return text


def parse_rows(data: bytes) -> list[IngredientRow]:
    rows = TypeAdapter(list[IngredientRow]).validate_json(data)
    if not rows:
        raise ValueError("원료 목록이 비어 있습니다.")
    repeated = [str(key) for key, n in Counter(row.product_id for row in rows).items() if n > 1]
    if repeated:
        raise ValueError(f"productId가 겹칩니다: {', '.join(repeated)}")
    return rows


def import_ingredients(data: bytes, *, apply: bool = False) -> tuple[int, Counter[str]]:
    """(저장한 상품 수, 건너뛴 이유별 상품 수)를 돌려준다."""
    rows = parse_rows(data)
    ids = [row.product_id for row in rows]
    saved = 0
    skipped: Counter[str] = Counter()
    with Session(engine) as db, db.begin() as transaction:
        # 확인한 뒤 저장하기 전에 다른 사람이 원료를 적지 못하게 끝날 때까지 상품을 잠근다
        products = {
            product.id: product
            for product in db.execute(
                select(Product.id, Product.name, Product.category, Product.raw_ingredients)
                .where(Product.id.in_(ids))
                .order_by(Product.id)
                .with_for_update()
            )
        }
        analyzed = set(
            db.scalars(
                select(ProductIngredient.product_id).where(ProductIngredient.product_id.in_(ids))
            )
        )
        for row in rows:
            product = products.get(row.product_id)
            if product is None:
                skipped[NOT_FOUND] += 1
            elif _plain_name(product.name) != _plain_name(row.name):
                skipped[OTHER_NAME] += 1
            elif product.category not in EDIBLE:
                skipped[NOT_EDIBLE] += 1
            elif split_ingredients(product.raw_ingredients or "") or product.id in analyzed:
                skipped[HAS_INGREDIENTS] += 1
            else:
                # save_label_ingredients의 commit은 저장점까지만 적용한다.
                with Session(db.connection(), join_transaction_mode="create_savepoint") as nested:
                    confirmed = read_with_saved_aliases(nested, row.raw_ingredients)
                    save_label_ingredients(nested, product.id, row.raw_ingredients, confirmed)
                saved += 1
        if not apply:
            transaction.rollback()
    return saved, skipped


def _plain_name(name: str) -> str:
    """이름 앞에 붙는 "[무료배송]" 같은 말을 뺀다."""
    return re.sub(r"^(?:\s*\[[^\]]*\])+", "", name).strip()


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("source", help="파일 경로 또는 S3 키. 예: raw/ingredients-80.json")
    parser.add_argument("--apply", action="store_true", help="검증 후 DB에 저장")
    args = parser.parse_args()
    import_models()
    path = Path(args.source)
    data = path.read_bytes() if path.is_file() else read_catalog(args.source)
    saved, skipped = import_ingredients(data, apply=args.apply)
    mode = "저장 완료" if args.apply else "검증 후 롤백"
    print(f"{mode} | 원료 저장 {saved}개, 건너뜀 {skipped.total()}개")
    for reason in (NOT_FOUND, OTHER_NAME, NOT_EDIBLE, HAS_INGREDIENTS):
        print(f"  {reason}: {skipped[reason]}개")


if __name__ == "__main__":
    main()
