"""옷의 신축성 값을 파일에서 채운다. 이미 값이 있는 상품은 덮어쓰지 않는다.

기본 실행은 검증 후 롤백하고, --apply를 붙이면 저장한다. 상품을 먼저 적재해야 한다.
uv run python -m app.products.import_stretchy clothes-stretchy-draft.json [--apply]
S3에 올린 파일은 raw/clothes-stretchy-draft.json처럼 적는다.
"""

import argparse
from pathlib import Path
from typing import NamedTuple
from uuid import UUID

from pydantic import StrictBool, TypeAdapter
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.db import engine, import_models
from app.core.schemas import ApiModel
from app.products.import_s3 import read_catalog
from app.products.models import Product


class ProductStretchy(ApiModel):
    product_id: UUID
    name: str
    is_stretchy: StrictBool | None


class Result(NamedTuple):
    filled: int
    kept: int
    unknown: list[str]


def import_stretchy(db: Session, data: bytes) -> Result:
    """실패 시 호출자가 전체를 롤백한다."""
    rows = TypeAdapter(list[ProductStretchy]).validate_json(data)
    if len({row.product_id for row in rows}) != len(rows):
        raise ValueError("파일에 같은 상품이 두 번 있습니다.")
    saved = {
        product.id: product
        for product in db.scalars(
            select(Product)
            .where(Product.id.in_([row.product_id for row in rows]))
            .order_by(Product.id)
            .with_for_update()
        )
    }
    filled = kept = 0
    unknown = []
    for row in rows:
        product = saved.get(row.product_id)
        if product is None:
            raise ValueError(f"적재되지 않은 상품: {row.product_id} {row.name}")
        if product.category != "clothes":
            raise ValueError(f"옷이 아닌 상품: {row.product_id} {row.name}")
        if product.is_stretchy is not None:
            kept += 1
        elif row.is_stretchy is None:
            unknown.append(row.name)
        else:
            product.is_stretchy = row.is_stretchy
            filled += 1
    db.flush()
    return Result(filled, kept, unknown)


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("path", help="신축성 JSON 경로 또는 S3의 raw/ 파일명")
    parser.add_argument("--apply", action="store_true", help="검증 후 한 번에 저장")
    args = parser.parse_args()
    data = read_catalog(args.path) if args.path.startswith("raw/") else Path(args.path).read_bytes()
    import_models()
    with Session(engine) as db:
        result = import_stretchy(db, data)
        if args.apply:
            db.commit()
    mode = "저장 완료" if args.apply else "검증 후 롤백"
    print(
        f"{mode} | 채움 {result.filled}개, 이미 있어 그대로 둠 {result.kept}개, "
        f"확인 필요 {len(result.unknown)}개"
    )
    for name in result.unknown:
        print(f"  확인 필요: {name}")


if __name__ == "__main__":
    main()
