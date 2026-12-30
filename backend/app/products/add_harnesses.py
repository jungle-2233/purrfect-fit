"""하네스 상품을 넣고, 이미 있는 하네스에는 비어 있는 사이즈표만 채운다.

python -m app.products.add_harnesses [--apply]
기본은 검사만 하고 되돌린다. 기존 상품의 이름, 가격, 재고, 옵션 이름은 바꾸지 않는다.
대표 사진은 S3의 products/<상품 번호>/main.*에 먼저 올려 둔다.
"""

import argparse
from pathlib import Path

from sqlalchemy import exists, select
from sqlalchemy.orm import Session

from app.core.db import engine
from app.products.models import Product, ProductOption, ProductSize
from app.products.seed import SeedProduct, insert_products, parse_products
from app.products.size_table import size_in_option

DATA = Path(__file__).with_name("data") / "harnesses.json"


def fill_empty_sizes(db: Session, row: SeedProduct) -> bool:
    """사이즈가 하나도 없는 상품에만 표를 넣고 옵션과 잇는다. 이미 있으면 그대로 두고 False."""
    product = db.get_one(Product, row.product_id, with_for_update=True)
    if db.scalar(select(exists().where(ProductSize.product_id == product.id))):
        return False
    sizes = {
        spec.size_label: ProductSize(
            product_id=product.id, **spec.model_dump(exclude={"adjustable_parts"})
        )
        for spec in row.sizes
    }
    product.size_measure_type = row.size_measure_type
    db.add_all(sizes.values())
    db.flush()
    for option in db.scalars(select(ProductOption).filter_by(product_id=product.id)):
        size = sizes.get(option.name) or sizes.get(size_in_option(option.name) or "")
        if size and option.size_id is None:
            option.size_id = size.id
    return True


def add_harnesses(db: Session, rows: list[SeedProduct]) -> tuple[int, int]:
    """(새로 넣은 상품 수, 사이즈표를 채운 기존 상품 수)"""
    added = {row.product_id for row in insert_products(db, rows)}
    filled = [fill_empty_sizes(db, row) for row in rows if row.product_id not in added]
    return len(added), sum(filled)


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--apply", action="store_true", help="검사한 뒤 DB에 저장")
    apply = parser.parse_args().apply
    with Session(engine) as db, db.begin() as transaction:
        added, filled = add_harnesses(db, parse_products(DATA.read_bytes()))
        if not apply:
            transaction.rollback()
    print(f"{'저장 완료' if apply else '검사만 함'} | 새 상품 {added}개, 사이즈표 채움 {filled}개")


if __name__ == "__main__":
    main()
