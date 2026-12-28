"""로컬 시연 전용. 실제 포장지와 다른 원료이므로 일반 상품 시드에서 호출하지 않는다."""

import json
from functools import cache
from uuid import UUID

from sqlalchemy import select
from sqlalchemy.engine import URL
from sqlalchemy.orm import Session

from app.core.db import engine
from app.products.models import Product, ProductIngredient
from app.products.seed import DATA, load_products


@cache
def example_product_ids() -> frozenset[UUID]:
    keys = json.loads(DATA.with_name("example_ingredients.json").read_text(encoding="utf-8"))
    return frozenset(row.product_id for row in load_products() if row.source_product_id in keys)


def is_example_product(product_id: UUID) -> bool:
    return product_id in example_product_ids()


def check_local(url: URL) -> None:
    # Compose의 로컬 포트와 내부 서비스만 허용한다. URL 쿼리로 host 우회도 차단한다.
    endpoints = {("localhost", 5433), ("127.0.0.1", 5433), ("db", 5432)}
    if url.database != "purrfect" or (url.host, url.port) not in endpoints or url.query:
        raise ValueError("로컬 Compose DB에서만 예시 원료를 적용할 수 있습니다.")


def seed_examples(db: Session) -> int:
    check_local(db.get_bind().engine.url)
    return _seed_examples(db)


def _seed_examples(db: Session) -> int:
    # 와이즈테일·뽀시래기·조공만 로컬 시연용 원료를 사용한다.
    examples = json.loads(DATA.with_name("example_ingredients.json").read_text(encoding="utf-8"))
    targets = {
        row.product_id: (row.category, examples[row.source_product_id])
        for row in load_products()
        if row.source_product_id in examples and row.category in {"food", "snack"}
    }
    if len(targets) != 3 or len(examples) != 3:
        raise ValueError("예시 원료 3개와 상품 ID 매핑을 확인하세요.")
    products = db.scalars(
        select(Product).where(Product.id.in_(targets)).order_by(Product.id).with_for_update()
    ).all()
    if len(products) != len(targets):
        raise ValueError("먼저 app.products.seed로 상품을 등록하세요.")

    added = 0
    for product in products:
        category, raw = targets[product.id]
        if not is_example_product(product.id) or product.category != category:
            raise ValueError(f"예시 상품 분류 불일치: {product.id}")
        # 원문 또는 분석 결과 중 하나라도 있으면 실제 데이터일 수 있으므로 덮어쓰지 않는다.
        existing = db.scalar(
            select(ProductIngredient.id).where(ProductIngredient.product_id == product.id).limit(1)
        )
        if product.raw_ingredients is not None or existing is not None:
            continue
        # 비율을 포함한 원문만 저장한다. 별칭 해석과 개별 행 저장은 #196의
        # app.products.read_ingredients에서 수행한다. 상품별 commit을 이 트랜잭션에 섞지 않는다.
        product.raw_ingredients = raw
        added += 1
    return added


if __name__ == "__main__":
    with Session(engine) as session, session.begin():
        count = seed_examples(session)
    print(f"로컬 예시 원문 {count}개 적용, {3 - count}개 유지 (실제 원료 아님, 분석 별도)")
