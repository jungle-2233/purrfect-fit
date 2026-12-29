import json

import pytest
from fastapi import HTTPException
from pydantic import ValidationError
from sqlalchemy import func, select

from app.products.models import Product, ProductSize
from app.reviews.import_examples import import_examples
from app.reviews.models import Review


@pytest.fixture
def row(db):
    product = Product(
        category="clothes", name="테스트 옷", brand="테스트", price=10000, s3_key="t.jpg"
    )
    db.add(product)
    db.flush()
    db.add(ProductSize(product_id=product.id, size_label="M", sort_order=0))
    db.flush()

    def make(number=1, **changes):
        return {
            "product_id": str(product.id),
            "source": "example",
            "external_id": f"example:test:{number}",
            "answers": {"size": "just_right", "comfort": "comfortable"},
            "rating": 5,
            "content": "잘 맞아요.",
            "breed": "maltese",
            "weight_kg": 4.2,
            "chest_cm": 37.0,
            "size_label": "M",
            "created_at": "2026-12-03T12:00:00+09:00",
            **changes,
        }

    return make


def data(*rows):
    return json.dumps(rows).encode()


def count(db):
    return db.scalar(
        select(func.count(Review.id)).where(Review.external_id.like("example:test:%"))
    )


def test_adds_each_review_once(db, row):
    assert import_examples(db, data(row(1), row(2))) == (2, 0)
    assert import_examples(db, data(row(1, content="바뀐 글"), row(3))) == (1, 1)

    saved = db.scalar(select(Review).where(Review.external_id == "example:test:1"))
    assert (saved.source, saved.content, saved.size_label) == ("example", "잘 맞아요.", "M")
    assert count(db) == 3


@pytest.mark.parametrize(
    ("changes", "error"),
    [
        ({"source": "collected"}, ValidationError),
        ({"external_id": "petfriends:1"}, ValidationError),
        ({"product_id": "00000000-0000-0000-0000-000000000000"}, ValueError),
        ({"breed": "말티즈"}, ValueError),
        ({"size_label": "XL"}, ValueError),
        ({"size_label": None}, ValueError),
        ({"answers": {"size": "perfect", "comfort": "comfortable"}}, HTTPException),
        ({"external_id": "example:test:1"}, ValueError),
    ],
)
def test_saves_nothing_when_a_later_review_is_bad(db, row, changes, error):
    with pytest.raises(error):
        import_examples(db, data(row(1), row(2, **changes)))
    assert count(db) == 0
