from uuid import uuid4

import pytest
from sqlalchemy import select
from sqlalchemy.engine import make_url
from sqlalchemy.orm import Session

from app.codes.seed import sync_codes
from app.core.db import engine
from app.products import seed_example_ingredients as examples
from app.products.aliases import sync_aliases
from app.products.models import Product, ProductIngredient
from app.products.seed import load_products, seed_products
from app.products.service import save_ingredients


def test_local_guard_and_ids():
    assert len(examples.example_product_ids()) == 18
    assert not examples.is_example_product(uuid4())
    with pytest.raises(ValueError, match="Compose"):
        examples.check_local(make_url("postgresql://remote:5433/purrfect"))


def test_example_ingredients(monkeypatch):
    # 별도 UUID로 복제해 개발자가 이미 적재한 상품에 의존하지 않는다.
    rows = load_products()
    for row in rows:
        row.product_id = uuid4()
    ids = {row.source_product_id: row.product_id for row in rows}
    monkeypatch.setattr(examples, "load_products", lambda: rows)
    monkeypatch.setattr(examples, "example_product_ids", lambda: frozenset(ids.values()))
    with Session(engine) as db:
        sync_codes(db)
        seed_products(db, rows)
        first = db.get(Product, ids["prod-drnuto-salmon"])
        first.raw_ingredients = "기존 원문"
        protected = ids["prod-thereal-salmon"]
        db.add(ProductIngredient(product_id=protected, raw_name="기존 원료"))
        db.flush()
        assert examples.seed_examples(db) == 4
        assert examples.seed_examples(db) == 0
        assert first.raw_ingredients == "기존 원문"
        assert db.get(Product, protected).raw_ingredients is None
        assert db.get(Product, ids["harness-padding-vest"]).raw_ingredients is None
        query = select(ProductIngredient).where(
            ProductIngredient.product_id == ids["prod-penefit-chicken"]
        )
        assert (
            db.get(Product, ids["prod-penefit-chicken"]).raw_ingredients == "닭, 기타 원료 미기재"
        )
        assert db.scalar(query) is None


def test_example_analysis_with_shared_parser(monkeypatch):
    rows = load_products()
    for row in rows:
        row.product_id = uuid4()
    ids = {row.product_id for row in rows}
    monkeypatch.setattr(examples, "load_products", lambda: rows)
    monkeypatch.setattr(examples, "example_product_ids", lambda: frozenset(ids))
    # #196은 상품마다 commit한다. 테스트의 바깥 트랜잭션은 종료 시 롤백한다.
    with engine.connect() as conn, conn.begin() as outer:
        with Session(conn, join_transaction_mode="create_savepoint") as db:
            sync_codes(db)
            sync_aliases(db)
            seed_products(db, rows)
            assert examples.seed_examples(db) == 6
            db.commit()
            query = select(ProductIngredient).where(ProductIngredient.product_id.in_(ids))
            assert db.scalar(query) is None
            for row in rows:
                if row.category in {"food", "snack"}:
                    save_ingredients(db, row.product_id)
            saved = db.scalars(query).all()
            assert len(saved) == 18
            codes = {i.raw_name: i.ingredient_code for i in saved}
            assert codes["로즈마리 추출물 2%"] == "rosemary"
            assert codes["타피오카 전분 40%"] == "tapioca"
            assert codes["기타 원료 미기재"] is None
            assert examples.seed_examples(db) == 0
        outer.rollback()
