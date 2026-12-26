from datetime import UTC, datetime, timedelta
from uuid import uuid4

import pytest
from fastapi.testclient import TestClient
from sqlalchemy.orm import Session

from app.core.db import engine, get_db
from app.main import app
from app.products.models import Product


@pytest.fixture
def db():
    with engine.connect() as connection, connection.begin() as transaction:
        with Session(connection, join_transaction_mode="create_savepoint") as session:
            yield session
        transaction.rollback()


@pytest.fixture
def client(db):
    app.dependency_overrides[get_db] = lambda: db
    try:
        with TestClient(app) as client:
            yield client
    finally:
        del app.dependency_overrides[get_db]


def add_product(db, name, price=100, category="clothes", **values):
    product = Product(
        name=name,
        brand="테스트",
        price=price,
        category=category,
        s3_key="products/a b.jpg",
        **values,
    )
    db.add(product)
    db.flush()
    return product.id


def test_search_and_pagination(client, db):
    prefix = str(uuid4())
    now = datetime.now(UTC)
    for i in range(21):
        add_product(db, f"{prefix}%{i}", price=i, created_at=now - timedelta(seconds=i))
    add_product(db, prefix + "X")
    add_product(db, prefix + "%", category="food")
    params = {"q": prefix.upper() + "%", "category": "clothes"}
    first = client.get("/api/products", params=params).json()
    assert first["total"] == 21
    assert first["page"] == 1
    assert first["pageSize"] == 20
    assert [p["price"] for p in first["items"]] == list(range(20))
    for sort, last in [("priceAsc", 20), ("priceDesc", 0)]:
        page = client.get("/api/products", params={**params, "page": 2, "sort": sort}).json()
        assert [p["price"] for p in page["items"]] == [last]
    assert client.get("/api/products", params={**params, "page": 3}).json()["items"] == []
