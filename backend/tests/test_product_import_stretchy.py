import json

import pytest
from sqlalchemy.orm import Session

from app.products.import_stretchy import import_stretchy
from app.products.models import Product


@pytest.fixture
def add(db):
    def make(is_stretchy=None, category="clothes"):
        product = Product(
            category=category,
            name="테스트 옷",
            brand="테스트",
            price=10000,
            s3_key="t.jpg",
            is_stretchy=is_stretchy,
        )
        db.add(product)
        db.flush()
        return product

    return make


def data(*rows):
    return json.dumps(
        [
            {"productId": str(product_id), "name": "테스트 옷", "isStretchy": value}
            for product_id, value in rows
        ]
    ).encode()


def test_fills_only_empty_values(db, add):
    stretchy, stiff, saved, unknown = add(), add(), add(is_stretchy=False), add()
    file = data((stretchy.id, True), (stiff.id, False), (saved.id, True), (unknown.id, None))

    assert import_stretchy(db, file) == (2, 1, ["테스트 옷"])
    assert import_stretchy(db, file) == (0, 3, ["테스트 옷"])

    for product in (stretchy, stiff, saved, unknown):
        db.refresh(product)
    assert [p.is_stretchy for p in (stretchy, stiff, saved, unknown)] == [True, False, False, None]


def test_stops_on_a_bad_product(db, add):
    with pytest.raises(ValueError, match="적재되지 않은 상품"):
        import_stretchy(db, data(("00000000-0000-0000-0000-000000000000", True)))
    with pytest.raises(ValueError, match="옷이 아닌 상품"):
        import_stretchy(db, data((add(category="snack").id, True)))
    product = add()
    with pytest.raises(ValueError, match="두 번"):
        import_stretchy(db, data((product.id, True), (product.id, False)))


def test_saves_nothing_when_a_later_product_is_bad(db, add):
    good, bad = add(), add(category="snack")
    db.commit()

    def session():
        return Session(db.connection(), join_transaction_mode="create_savepoint")

    with pytest.raises(ValueError, match="옷이 아닌 상품"), session() as running:
        import_stretchy(running, data((good.id, True), (bad.id, True)))

    with session() as fresh:
        assert fresh.get(Product, good.id).is_stretchy is None
