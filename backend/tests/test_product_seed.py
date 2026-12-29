"""로컬 PostgreSQL에서 변경을 커밋하지 않고 초기 적재를 검증한다."""

from uuid import uuid4

import pytest
from pydantic import ValidationError
from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.codes.seed import sync_codes
from app.core.db import engine
from app.products import seed
from app.products.models import Product, ProductOption, ProductSize
from app.products.seed import SeedProduct, Size, load_products, seed_products


def test_main_image_limit(tmp_path, monkeypatch):
    data = tmp_path / "backend/app/products/data/products.json"
    data.parent.mkdir(parents=True)
    data.write_bytes(seed.DATA.read_bytes())
    monkeypatch.setattr(seed, "DATA", data)
    source = tmp_path / "frontend/public" / load_products()[0].source_image_path[1:]
    source.parent.mkdir(parents=True)
    with source.open("wb") as file:
        file.truncate(seed.MAX_IMAGE_BYTES)
    load_products()
    with source.open("ab") as file:
        file.write(b"x")
    with pytest.raises(ValueError, match="용량 초과"):
        load_products()


def test_description_storage():
    data = load_products()[0].model_dump(by_alias=True)
    text = {"type": "text", "text": "상품 상세"}
    data["productId"] = uuid4()
    image = {"type": "image", "s3Key": f"products/{data['productId']}/detail/01.webp"}
    for blocks in ([image], [text] * 20 + [image] * 10):
        SeedProduct.model_validate({**data, "description": blocks})
    row = SeedProduct.model_validate({**data, "description": [text, image, text]})
    with Session(engine) as db:
        sync_codes(db)
        seed_products(db, [row])
        assert db.get(Product, row.product_id).description == [
            text,
            {"type": "image", "s3_key": image["s3Key"]},
            text,
        ]


def test_detail_key_must_belong_to_product():
    data = load_products()[0].model_dump(by_alias=True)
    data["description"] = [{"type": "image", "s3Key": f"products/{uuid4()}/detail/01.png"}]
    with pytest.raises(ValidationError, match="상세 이미지 경로"):
        SeedProduct.model_validate(data)


@pytest.mark.parametrize(
    "blocks",
    [
        [],
        [{"type": "text", "text": " "}],
        [{"type": "image"}],
        [{"type": "text", "text": "상품"}] * 21,
        [{"type": "image", "s3Key": "a.jpg"}] * 11,
        *[
            [{"type": "image", "s3Key": key}]
            for key in ("https://example.com/a.jpg", "/a.png", "../b.jpeg", "a.svg", "a.jpg?sig=1")
        ],
    ],
)
def test_invalid_description(blocks):
    data = load_products()[0].model_dump(by_alias=True)
    with pytest.raises(ValidationError, match="description"):
        SeedProduct.model_validate({**data, "description": blocks})


@pytest.mark.parametrize("part", ["neck", "chest", "back"])
def test_size_range(part):
    data = {"sizeLabel": "M", "sortOrder": 0, f"{part}MinCm": 33, "adjustableParts": [part]}
    for high in (None, 32):
        with pytest.raises(ValidationError, match="최댓값"):
            Size.model_validate({**data, f"{part}Cm": high})
    Size.model_validate({**data, f"{part}Cm": 33})


@pytest.mark.parametrize(
    "invalid",
    [
        {"sizes": [{"sizeLabel": "M", "sortOrder": 0, "widthCm": 0}]},
        {"sizes": [{"sizeLabel": "M", "sortOrder": 0, "sleeveCm": -1}]},
        {"isStretchy": "false"},
        {"sizeMeasureType": "unknown"},
        {"sizeMeasureType": "body"},
    ],
)
def test_invalid_measurements(invalid):
    with pytest.raises(ValidationError):
        SeedProduct.model_validate({**load_products()[0].model_dump(by_alias=True), **invalid})


@pytest.mark.parametrize("field", ["chestCm", "backCm", "sizeLabel"])
def test_required_garment_fields(field):
    data = load_products()[0].model_dump(by_alias=True)
    data["sizes"][0].pop(field)
    with pytest.raises(ValidationError):
        SeedProduct.model_validate(data)


def test_poncho_and_stretch():
    data = load_products()[0].model_dump(by_alias=True)
    data["sizes"][0]["chestCm"] = None
    row = SeedProduct.model_validate({**data, "isPoncho": True})
    assert row.sizes[0].chest_cm is None
    data["sizes"][0]["neckMinCm"] = 15
    with pytest.raises(ValidationError, match="물리적으로"):
        SeedProduct.model_validate({**data, "isPoncho": True, "isStretchy": True})


@pytest.mark.parametrize("fields", [{}, {"sizeLabel": None}, {"sizeLabel": "XXL"}])
def test_invalid_option_size(fields):
    data = load_products()[0].model_dump(by_alias=True)
    option = data["options"][0]
    option.pop("sizeLabel")
    option.update(fields)
    with pytest.raises(ValidationError, match="sizeLabel"):
        SeedProduct.model_validate(data)


def test_no_size_table_requires_explicit_null():
    data = next(p for p in load_products() if not p.sizes).model_dump(by_alias=True)
    data["options"][0]["sizeLabel"] = "M"
    with pytest.raises(ValidationError, match="sizeLabel"):
        SeedProduct.model_validate(data)


def test_garment_size_storage():
    data = load_products()[0].model_dump(by_alias=True)
    row = SeedProduct.model_validate(
        {
            **data,
            "productId": uuid4(),
            "isStretchy": False,
            "options": [
                {**data["options"][i], "name": name, "sizeLabel": "M"}
                for i, name in enumerate(["베이지 / M", "블랙 / M"])
            ],
            "sizes": [
                {
                    "sizeLabel": "M",
                    "sortOrder": 0,
                    "neckCm": 26,
                    "backCm": 30,
                    "adjustableParts": ["chest"],
                    "chestMinCm": 33,
                    "chestCm": 38,
                    "sleeveCm": 6.5,
                    "widthCm": 25,
                }
            ],
        }
    )
    with Session(engine) as db:
        sync_codes(db)
        seed_products(db, [row])
        product = db.get(Product, row.product_id)
        assert product.is_stretchy is False and product.size_measure_type == "garment"
        size = db.scalars(select(ProductSize).where(ProductSize.product_id == row.product_id)).one()
        assert size.neck_cm == 26 and size.back_cm == 30
        links = db.scalars(
            select(ProductOption.size_id).where(ProductOption.product_id == row.product_id)
        ).all()
        assert links == [size.id, size.id]
        assert (size.chest_min_cm, size.chest_cm, size.sleeve_cm, size.width_cm) == (
            33,
            38,
            6.5,
            25,
        )


def test_raw_ingredients_on_first_insert():
    data = load_products()[0].model_dump(by_alias=True, exclude={"raw_ingredients"})
    rows = [
        SeedProduct.model_validate({**data, "productId": uuid4(), **fields})
        for fields in ({}, {"rawIngredients": None}, {"rawIngredients": "테스트 원료 100%"})
    ]
    with Session(engine) as db:
        sync_codes(db)
        assert seed_products(db, rows) == 3
        assert [db.get(Product, row.product_id).raw_ingredients for row in rows] == [
            None,
            None,
            "테스트 원료 100%",
        ]


def test_seed_preserves_stock_and_links_sizes():
    rows = load_products()
    for row in rows:
        row.product_id = uuid4()
    ids = [row.product_id for row in rows]
    with Session(engine) as db:
        sync_codes(db)
        assert seed_products(db, rows) == 18
        options = select(ProductOption).where(ProductOption.product_id.in_(ids))
        saved = db.scalars(options).all()
        assert len(saved) == 73
        sizes = db.scalars(select(ProductSize).where(ProductSize.product_id.in_(ids))).all()
        assert len(sizes) == 18
        by_label = {(s.product_id, s.size_label): s.id for s in sizes}
        labels = {(p.product_id, o.name): o.size_label for p in rows for o in p.options}
        for option in saved:
            label = labels[option.product_id, option.name]
            assert option.size_id == by_label.get((option.product_id, label))
        for row in rows:
            assert db.get(Product, row.product_id).s3_key == f"products/{row.product_id}/main.png"
        saved[0].stock = 7
        db.flush()
        assert seed_products(db, rows) == 0
        db.refresh(saved[0])
        assert saved[0].stock == 7
        assert len(db.scalars(options).all()) == 73


def test_unknown_category():
    row = load_products()[0]
    row.category = "missing-category"
    with Session(engine) as db, pytest.raises(ValueError, match="CATEGORY"):
        seed_products(db, [row])


def test_invalid_option_rolls_back_all_products():
    rows = load_products()[:2]
    for row in rows:
        row.product_id = uuid4()
    # 입력 검증을 통과한 뒤 DB 제약에서 실패하는 경우를 재현한다.
    rows[-1].options[0].stock = -1
    with Session(engine) as db:
        sync_codes(db)
        with pytest.raises(IntegrityError), db.begin_nested():
            seed_products(db, rows)
        assert all(db.get(Product, row.product_id) is None for row in rows)
