import json

import pytest

from app.products.models import Product
from app.reviews.import_aspects import import_aspects
from app.reviews.models import Review

SMALL = {"aspect": "size", "value": "small", "quote": "가슴이 껴요"}


@pytest.fixture
def add(db):
    product = Product(
        category="clothing", name="테스트 옷", brand="테스트", price=10000, s3_key="t.jpg"
    )
    db.add(product)
    db.flush()

    def add(external_id, aspects=None):
        review = Review(
            product_id=product.id,
            source="collected",
            external_id=external_id,
            content="가슴이 껴요",
            aspects=aspects,
        )
        db.add(review)
        db.flush()
        return review

    return add


@pytest.fixture
def file(tmp_path):
    def write(*rows):
        path = tmp_path / "aspects.json"
        path.write_text(json.dumps([{"content": "가슴이 껴요", **row} for row in rows]))
        return path

    return write


def test_fills_only_empty_reviews(db, add, file):
    empty, nothing, done = add("t:1"), add("t:2"), add("t:3", [])
    before = empty.updated_at
    path = file(
        {"external_id": "t:1", "aspects": [SMALL]},
        {"external_id": "t:2", "aspects": []},
        {"external_id": "t:3", "aspects": [SMALL]},
    )

    assert import_aspects(db, path) == (2, 1)
    assert import_aspects(db, path) == (0, 3)

    db.expire_all()
    assert (empty.aspects, nothing.aspects, done.aspects) == ([SMALL], [], [])
    assert empty.updated_at == before


@pytest.mark.parametrize(
    ("row", "message"),
    [
        ({"external_id": "t:none", "aspects": []}, "적재되지 않은 후기"),
        ({"external_id": "t:1", "content": "다른 글", "aspects": []}, "후기 글과 다름"),
        ({"external_id": "t:1", "aspects": [{**SMALL, "value": "tiny"}]}, "쓸 수 없는 속성"),
        ({"external_id": "t:1", "aspects": [{**SMALL, "quote": "없는 말"}]}, "쓸 수 없는 속성"),
        ({"external_id": "t:1", "aspects": [SMALL, SMALL]}, "같은 속성이 겹침"),
    ],
)
def test_stops_on_a_bad_row(db, add, file, row, message):
    add("t:1")
    with pytest.raises(ValueError, match=message):
        import_aspects(db, file(row))
