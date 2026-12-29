import json
import sys
from uuid import uuid4

import pytest
from pydantic import ValidationError
from sqlalchemy import select

from app.products import import_ingredients as command
from app.products.models import Product, ProductIngredient


@pytest.fixture(autouse=True)
def same_connection(db, monkeypatch):
    # 명령의 커밋과 롤백은 저장점까지만 적용되고, 테스트가 끝나면 모두 되돌려진다
    monkeypatch.setattr(command, "engine", db.connection())
    monkeypatch.setattr(
        command,
        "Session",
        lambda bind, **kw: type(db)(bind, **{"join_transaction_mode": "create_savepoint", **kw}),
    )


def add_product(db, name="닭 간식", category="snack", raw=None):
    product = Product(
        id=uuid4(),
        name=name,
        brand="시험",
        category=category,
        price=1000,
        s3_key="products/test/main.jpg",
        tags=[],
        raw_ingredients=raw,
    )
    db.add(product)
    db.commit()
    return product


def row(product_id, name="닭 간식", raw="닭고기, 소"):
    return {"productId": str(product_id), "name": name, "rawIngredients": raw}


def file_of(*rows):
    return json.dumps(rows).encode()


def saved_of(db, *products):
    """상품마다 적힌 원료 글자와 저장된 줄"""
    ids = [product.id for product in products]
    db.expire_all()
    texts = db.execute(select(Product.id, Product.raw_ingredients).where(Product.id.in_(ids)))
    lines = db.execute(
        select(ProductIngredient.id, ProductIngredient.product_id, ProductIngredient.raw_name)
        .where(ProductIngredient.product_id.in_(ids))
        .order_by(ProductIngredient.id)
    )
    return {key: text for key, text in texts}, lines.all()


def test_preview_then_apply_twice(db):
    first, second = add_product(db), add_product(db, name="[NEW신상] [무료배송] 닭 간식")
    data = file_of(row(first.id), row(second.id, name="[창고대방출] 닭 간식"))
    before = saved_of(db, first, second)
    assert command.import_ingredients(data) == (2, {})
    assert saved_of(db, first, second) == before == ({first.id: None, second.id: None}, [])

    assert command.import_ingredients(data, apply=True) == (2, {})
    after = saved_of(db, first, second)
    assert after[0] == {first.id: "닭고기, 소", second.id: "닭고기, 소"}
    assert sorted(line.raw_name for line in after[1]) == ["닭고기", "닭고기", "소", "소"]

    assert command.import_ingredients(data, apply=True) == (0, {command.HAS_INGREDIENTS: 2})
    assert saved_of(db, first, second) == after


def test_skips_and_never_overwrites(db):
    written = add_product(db, raw="소")
    analyzed = add_product(db)
    db.add(ProductIngredient(product_id=analyzed.id, raw_name="소", ingredient_code="beef"))
    db.commit()
    renamed = add_product(db, name="소 간식")
    toy = add_product(db, category="toy")
    guide = add_product(db, category="food", raw="상세페이지 참조")
    products = (written, analyzed, renamed, toy)
    before = saved_of(db, *products)
    data = file_of(*(row(product.id) for product in (*products, guide)), row(uuid4()))
    assert command.import_ingredients(data, apply=True) == (
        1,
        {
            command.NOT_FOUND: 1,
            command.OTHER_NAME: 1,
            command.NOT_EDIBLE: 1,
            command.HAS_INGREDIENTS: 2,
        },
    )
    assert saved_of(db, *products) == before
    assert saved_of(db, guide)[0] == {guide.id: "닭고기, 소"}  # 안내만 적힌 글은 원료가 아니다


def test_failure_undoes_everything(db, monkeypatch):
    first, second = add_product(db), add_product(db)
    before = saved_of(db, first, second)
    save = command.save_label_ingredients

    def fail_on_second(session, product_id, *args):
        if product_id == second.id:
            assert session.get_one(Product, first.id).raw_ingredients == "닭고기, 소"
            raise RuntimeError("도중에 실패")
        return save(session, product_id, *args)

    monkeypatch.setattr(command, "save_label_ingredients", fail_on_second)
    with pytest.raises(RuntimeError, match="도중에 실패"):
        command.import_ingredients(file_of(row(first.id), row(second.id)), apply=True)
    assert saved_of(db, first, second) == before


@pytest.mark.parametrize("raw", ["", "  ", "상세페이지 참조"])
def test_empty_ingredients_stop_everything(db, raw):
    product = add_product(db)
    before = saved_of(db, product)
    with pytest.raises(ValidationError, match="원료가 비어"):
        command.import_ingredients(file_of(row(product.id), row(uuid4(), raw=raw)), apply=True)
    assert saved_of(db, product) == before


def test_wrong_files_stop(db):
    product = add_product(db)
    before = saved_of(db, product)
    with pytest.raises(ValueError, match="겹칩니다"):
        command.import_ingredients(file_of(row(product.id), row(product.id)), apply=True)
    with pytest.raises(ValidationError):
        command.import_ingredients(file_of({"productId": str(product.id)}), apply=True)
    with pytest.raises(ValueError, match="비어 있습니다"):
        command.import_ingredients(b"[]", apply=True)
    assert saved_of(db, product) == before


def test_reads_local_file_or_s3(db, monkeypatch, tmp_path, capsys):
    product = add_product(db)
    data = file_of(row(product.id))
    path = tmp_path / "ingredients.json"
    path.write_bytes(data)
    keys = []
    monkeypatch.setattr(command, "read_catalog", lambda key: keys.append(key) or data)
    for source in (str(path), "raw/ingredients-80.json"):
        monkeypatch.setattr(sys, "argv", ["import_ingredients", source])
        command.main()
        assert "검증 후 롤백 | 원료 저장 1개, 건너뜀 0개" in capsys.readouterr().out
    assert keys == ["raw/ingredients-80.json"]
    assert saved_of(db, product)[0] == {product.id: None}
