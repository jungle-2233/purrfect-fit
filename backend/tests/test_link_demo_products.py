from uuid import uuid4

import pytest
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.codes.seed import sync_codes
from app.core.db import engine
from app.products.models import ProductOption
from app.products.seed import load_products, seed_products
from app.products.service import get_product
from app.seller import link_demo_products as linker
from app.seller.models import SellerProductConfig, SellerStore
from app.seller.service import get_seller_dashboard
from app.users.models import User


@pytest.fixture
def demo(monkeypatch):
    # 실제 데모 스토어가 이미 연결된 환경에서도 별도 UUID로 검증한다.
    rows = [p.model_copy(update={"product_id": uuid4()}) for p in load_products()]
    email = f"{uuid4()}@example.com"
    monkeypatch.setattr(linker, "load_products", lambda: rows)
    monkeypatch.setattr(linker, "DEMO_SELLER_EMAIL", email)
    with Session(engine) as db:
        sync_codes(db)
        user = User(email=email, display_name="테스트")
        db.add(user)
        db.flush()
        yield db, rows, SellerStore(user_id=user.id, store_name="테스트")


def test_link_preserves_catalog_and_existing_settings(demo):
    db, rows, store = demo
    db.add(store)
    seed_products(db, rows)
    ids = {p.product_id for p in rows}
    stocks = select(ProductOption).where(ProductOption.product_id.in_(ids))
    for option in db.scalars(stocks):
        if option.product_id == rows[0].product_id:
            option.stock = 0
    db.flush()
    before = {pid: get_product(db, pid) for pid in ids}
    assert before[rows[0].product_id].is_sold_out
    assert linker.link_demo_products(db) == 18
    assert {pid: get_product(db, pid) for pid in ids} == before
    assert len(get_seller_dashboard(db, store.id).products) == 18
    configs = list(db.scalars(select(SellerProductConfig).filter_by(store_id=store.id)))
    assert {c.product_id for c in configs} == ids
    assert all(c.sale_status == "on_sale" and c.search_keywords == [] for c in configs)
    saved = configs[0]
    saved.sale_status = "sold_out"
    saved.search_keywords = ["기존"]
    db.flush()
    assert linker.link_demo_products(db) == 0
    db.refresh(saved)
    assert saved.sale_status == "sold_out" and saved.search_keywords == ["기존"]


def test_missing_store_or_product_stops_before_writing(demo):
    db, rows, store = demo
    seed_products(db, rows[:-1])
    with pytest.raises(ValueError, match="app.seller.seed"):
        linker.link_demo_products(db)
    db.add(store)
    db.flush()
    with pytest.raises(ValueError, match=str(rows[-1].product_id)):
        linker.link_demo_products(db)
    assert not db.new
    assert db.scalar(select(SellerProductConfig).filter_by(store_id=store.id)) is None


def test_other_store_blocks_entire_batch(demo):
    db, rows, store = demo
    other = SellerStore(store_name="다른 스토어")
    db.add_all([store, other])
    seed_products(db, rows)
    original = SellerProductConfig(product_id=rows[-1].product_id, store_id=other.id)
    db.add(original)
    db.flush()
    with pytest.raises(ValueError, match="다른 스토어"):
        linker.link_demo_products(db)
    assert db.scalar(select(SellerProductConfig).filter_by(store_id=store.id)) is None
    db.refresh(original)
    assert original.store_id == other.id
