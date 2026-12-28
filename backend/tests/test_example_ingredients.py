from uuid import uuid4

import pytest
from sqlalchemy import select
from sqlalchemy.engine import make_url
from sqlalchemy.orm import Session

from app.codes.seed import sync_codes
from app.core.db import engine
from app.products import refresh_snack_ingredients as snacks
from app.products import seed_example_ingredients as examples
from app.products.aliases import sync_aliases
from app.products.models import Product, ProductIngredient
from app.products.seed import load_products, seed_products
from app.products.service import save_ingredients


def test_local_guard_and_ids():
    assert len(examples.example_product_ids()) == 3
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
        first = db.get(Product, ids["prod-wisetail-food"])
        first.raw_ingredients = "기존 원문"
        protected = ids["prod-pposiraegi-cube"]
        db.add(ProductIngredient(product_id=protected, raw_name="기존 원료"))
        db.flush()
        assert examples._seed_examples(db) == 1
        assert examples._seed_examples(db) == 0
        assert first.raw_ingredients == "기존 원문"
        assert db.get(Product, protected).raw_ingredients is None
        assert db.get(Product, ids["harness-padding-vest"]).raw_ingredients is None
        query = select(ProductIngredient).where(
            ProductIngredient.product_id == ids["prod-jogong-goatmilk"]
        )
        assert (
            db.get(Product, ids["prod-jogong-goatmilk"]).raw_ingredients
            == "산양유 50%, 타피오카 전분 40%, 식물성 글리세린 10%"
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
            assert examples._seed_examples(db) == 3
            db.commit()
            query = select(ProductIngredient).where(ProductIngredient.product_id.in_(ids))
            assert db.scalar(query) is None
            for row in rows:
                if row.category in {"food", "snack"}:
                    save_ingredients(db, row.product_id)
            saved = db.scalars(query).all()
            assert len(saved) == 16
            codes = {i.raw_name: i.ingredient_code for i in saved}
            assert codes["닭가슴살 100%"] == "chicken"
            assert codes["유산균배양건조물"] is None
            assert "고구마 10%" not in codes
            assert codes["타피오카 전분 40%"] == "tapioca"
            assert codes["기타 원료 미기재"] is None
            assert examples._seed_examples(db) == 0
        outer.rollback()


@pytest.mark.parametrize("legacy", [False, True])
def test_refresh_snacks(monkeypatch, legacy):
    rows = [r for r in load_products() if r.source_product_id in snacks.OLD_EXAMPLES]
    for row in rows:
        row.product_id = uuid4()
    monkeypatch.setattr(snacks, "load_products", lambda: rows)
    with (
        engine.connect() as conn,
        conn.begin() as outer,
        Session(conn, join_transaction_mode="create_savepoint") as db,
    ):
        sync_codes(db)
        sync_aliases(db)
        seed_products(db, rows)
        if legacy:
            for row in rows:
                db.get_one(Product, row.product_id).raw_ingredients = snacks.OLD_EXAMPLES[
                    row.source_product_id
                ]
                db.flush()
                save_ingredients(db, row.product_id)
        assert snacks.refresh(db) == 3
        assert snacks.refresh(db) == 0
        for row in rows:
            assert db.get_one(Product, row.product_id).raw_ingredients == row.raw_ingredients
            codes = db.scalars(
                select(ProductIngredient.ingredient_code).where(
                    ProductIngredient.product_id == row.product_id
                )
            ).all()
            assert set(codes) == (
                {"chicken"} if row.source_product_id == "prod-penefit-chicken" else {"salmon", None}
            )

        first = db.get_one(Product, rows[0].product_id)
        first.raw_ingredients = "직접 입력"
        db.flush()
        with pytest.raises(ValueError, match="기존 원문"):
            snacks.refresh(db)
        first.raw_ingredients = rows[0].raw_ingredients
        db.add(ProductIngredient(product_id=first.id, raw_name="직접 입력"))
        db.flush()
        with pytest.raises(ValueError, match="개별 원료"):
            snacks.refresh(db)
        # 기존 시드 재현 중 save_ingredients가 커밋한 데이터도 남기지 않는다.
        outer.rollback()
