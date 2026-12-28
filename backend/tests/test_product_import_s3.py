from io import BytesIO
from unittest.mock import Mock
from uuid import uuid4

import pytest
from pydantic import TypeAdapter
from sqlalchemy import select

from app.products import import_s3
from app.products.models import Product
from app.products.seed import SeedProduct, load_products


def test_read_catalog(monkeypatch):
    client = Mock()
    body = BytesIO(b"[]")
    client.get_object.return_value = {"Body": body}
    monkeypatch.setattr(import_s3.settings, "s3_bucket", "test-bucket")
    monkeypatch.setattr(import_s3, "_s3", lambda: client)
    with pytest.raises(ValueError, match="raw/"):
        import_s3.read_catalog("products/data.json")
    assert import_s3.read_catalog("raw/products-617.json") == b"[]"
    client.get_object.assert_called_once_with(Bucket="test-bucket", Key="raw/products-617.json")
    assert body.closed


def test_import_transaction(db, monkeypatch):
    connection = db.connection()
    monkeypatch.setattr(import_s3, "engine", connection)
    monkeypatch.setattr(
        import_s3,
        "Session",
        lambda bind: type(db)(bind, join_transaction_mode="create_savepoint"),
    )
    rows = load_products()[:2]
    for p in rows:
        p.product_id = uuid4()
        p.source_image_path = "/" + p.main_image_key
        p.description = [
            import_s3.ImageBlock(type="image", s3_key=(f"products/{p.product_id}/detail/01.jpg"))
        ]
    data = TypeAdapter(list[SeedProduct]).dump_json(rows, by_alias=True)
    query = select(Product.id).where(Product.id.in_([p.product_id for p in rows]))
    assert import_s3.import_catalog(data) == (2, 0)
    assert not db.scalars(query).all()
    original = import_s3.seed_products

    def fail_after_first(session, products):
        original(session, products[:1])
        raise RuntimeError("중간 실패")

    with monkeypatch.context() as patch:
        patch.setattr(import_s3, "seed_products", fail_after_first)
        with pytest.raises(RuntimeError, match="중간 실패"):
            import_s3.import_catalog(data, apply=True)
    assert not db.scalars(query).all()
    assert import_s3.import_catalog(data, apply=True) == (2, 0)
    assert import_s3.import_catalog(data, apply=True) == (0, 2)
    assert len(db.scalars(query).all()) == 2
