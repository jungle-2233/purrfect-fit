"""미리 뽑아 둔 상품 태그를 파일에서 더한다. 이미 있는 태그는 지우지 않는다.

기본 실행은 검증 후 롤백하고, --apply를 붙이면 공통코드와 함께 저장한다. 상품을 먼저 적재해야 한다.
uv run python -m app.products.import_tags clothes-tags-draft.json other-tags-draft.json --apply
"""

import argparse
from pathlib import Path
from uuid import UUID

from pydantic import TypeAdapter
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.codes.seed import sync_codes
from app.core.db import engine, import_models
from app.core.schemas import ApiModel
from app.products.models import Product
from app.products.tags import validate_tags


class AddTag(ApiModel):
    tag: str


class ProductTags(ApiModel):
    product_id: UUID
    name: str
    add_tags: list[AddTag]


def import_tags(db: Session, path: Path) -> tuple[int, int]:
    """(더한 태그 수, 이미 있어 그대로 둔 태그 수)를 돌려준다. 실패 시 호출자가 전체를 롤백한다."""
    rows = TypeAdapter(list[ProductTags]).validate_json(path.read_bytes())
    sync_codes(db)
    saved = {
        product.id: product
        for product in db.scalars(
            select(Product)
            .where(Product.id.in_([row.product_id for row in rows]))
            .order_by(Product.id)
            .with_for_update()
        )
    }
    added = kept = 0
    for row in rows:
        product = saved.get(row.product_id)
        if product is None:
            raise ValueError(f"적재되지 않은 상품: {row.product_id} {row.name}")
        new = [item.tag for item in row.add_tags if item.tag not in product.tags]
        try:
            product.tags = validate_tags([*product.tags, *new])
        except ValueError as error:
            raise ValueError(f"{row.product_id} {row.name}: {error}") from error
        added += len(new)
        kept += len(row.add_tags) - len(new)
    db.flush()
    return added, kept


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("paths", type=Path, nargs="+", help="상품 태그 JSON 경로")
    parser.add_argument("--apply", action="store_true", help="검증 후 한 번에 저장")
    args = parser.parse_args()
    import_models()
    with Session(engine) as db:
        results = [(path.name, *import_tags(db, path)) for path in args.paths]
        if args.apply:
            db.commit()
    mode = "저장 완료" if args.apply else "검증 후 롤백"
    for name, added, kept in results:
        print(f"{mode} | {name}: 더함 {added}개, 이미 있어 그대로 둠 {kept}개")


if __name__ == "__main__":
    main()
