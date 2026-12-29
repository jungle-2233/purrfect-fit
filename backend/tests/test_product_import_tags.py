import json

import pytest

from app.products.import_tags import import_tags
from app.products.models import Product


@pytest.fixture
def product(db):
    product = Product(
        category="clothes",
        name="테스트 옷",
        brand="테스트",
        price=10000,
        s3_key="t.jpg",
        tags=["waterproof", "no_leg_insertion"],
    )
    db.add(product)
    db.flush()
    return product


@pytest.fixture
def file(tmp_path):
    def write(product_id, *tags):
        path = tmp_path / "tags.json"
        row = {"productId": str(product_id), "name": "테스트 옷"}
        row["addTags"] = [{"tag": tag, "evidence": "설명"} for tag in tags]
        path.write_text(json.dumps([row]))
        return path

    return write


def test_adds_missing_tags_once(db, product, file):
    path = file(product.id, "waterproof", "reflective")

    assert import_tags(db, path) == (1, 1)
    assert import_tags(db, path) == (0, 2)

    db.refresh(product)
    assert product.tags == ["waterproof", "no_leg_insertion", "reflective"]


@pytest.mark.parametrize(
    ("tags", "message"),
    [
        (["nothing"], "미등록 PRODUCT_TAG"),
        (["reflective", "reflective"], "중복된 상품 태그"),
        (["leg_insertion"], "다리 끼움 없음"),
    ],
)
def test_stops_on_a_bad_tag(db, product, file, tags, message):
    with pytest.raises(ValueError, match=message):
        import_tags(db, file(product.id, *tags))


def test_stops_on_an_unknown_product(db, file):
    with pytest.raises(ValueError, match="적재되지 않은 상품"):
        import_tags(db, file("00000000-0000-0000-0000-000000000000", "reflective"))
