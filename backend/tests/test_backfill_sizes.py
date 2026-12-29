from uuid import uuid4

import pytest
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.codes.seed import sync_codes
from app.core.db import engine
from app.products.backfill_sizes import fill_sizes
from app.products.models import Product, ProductOption
from app.products.seed import load_products, seed_products
from app.products.service import get_product


@pytest.mark.parametrize(
    "source,stretchy,measurements",
    [
        ("prod-baileypet-snowpop", False, [(29, 40, 24), (33, 45, 27), (37, 51, 32)]),
        ("prod-moyapet-vest", None, [(None, 30, 20), (None, 35, 25), (None, 40, 30)]),
        ("prod-dogwag-tweed", None, [(None, 32, 23), (None, 36, 26), (None, 40, 28)]),
        ("prod-fleece-allinone", True, [(26, 32, 23), (30, 38, 28), (34, 44, 32)]),
    ],
)
def test_backfill_preserves_existing_options(source, stretchy, measurements):
    row = next(p for p in load_products() if p.source_product_id == source)
    row.product_id = uuid4()
    old = row.model_copy(deep=True)
    old.sizes = []
    old.is_stretchy = old.size_measure_type = None
    for option in old.options:
        option.size_label = None
    with Session(engine) as db:
        sync_codes(db)
        seed_products(db, [old])
        options = select(ProductOption).filter_by(product_id=row.product_id)
        saved = db.scalars(options).all()
        saved[0].stock = 1
        saved[1].extra_price = 500
        before = {o.id: (o.stock, o.extra_price) for o in saved}
        assert fill_sizes(db, row) == 3
        assert fill_sizes(db, row) == 0
        db.expire_all()
        detail = get_product(db, row.product_id)
        assert detail.is_stretchy is stretchy and detail.size_measure_type == "garment"
        assert [(s.neck_cm, s.chest_cm, s.back_cm) for s in detail.sizes] == measurements
        sizes = {s.size_label: s.size_id for s in detail.sizes}
        assert list(sizes) == list("SML")
        assert {o.name: o.size_id for o in detail.options} == {
            opt.name: sizes[opt.size_label] for opt in row.options
        }
        assert {o.id: (o.stock, o.extra_price) for o in db.scalars(options)} == before


@pytest.mark.parametrize("source", ["prod-moyapet-vest", "prod-dogwag-tweed"])
def test_vest_preserves_existing_stretch(db, source):
    row = next(p for p in load_products() if p.source_product_id == source)
    row.product_id = uuid4()
    seed_products(db, [row])
    product = db.get(Product, row.product_id)
    product.is_stretchy = True
    db.flush()
    assert fill_sizes(db, row) == 0
    db.refresh(product)
    assert product.is_stretchy is True


def test_stretch_conflict(db):
    row = next(p for p in load_products() if p.source_product_id == "prod-fleece-allinone")
    row.product_id = uuid4()
    seed_products(db, [row])
    db.get(Product, row.product_id).is_stretchy = False
    with pytest.raises(ValueError, match="신축성"):
        fill_sizes(db, row)


def test_neckwarmer_waits_for_measurement_confirmation():
    row = next(p for p in load_products() if p.source_product_id == "prod-dogi-neckwarmer")
    assert not row.sizes
    assert {option.name.split()[-1] for option in row.options} == set("SML")
    assert all(option.size_label is None for option in row.options)
