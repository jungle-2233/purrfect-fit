import asyncio

import pytest
from pydantic_ai.messages import BinaryContent, ModelResponse, ToolCallPart
from pydantic_ai.models.function import FunctionModel
from sqlalchemy import select

from app.core.ai import AiCallError
from app.core.images import Image
from app.products import label_photo
from app.products.label_photo import read_label
from app.products.models import Product, ProductIngredient
from app.products.read_photo import load_photo
from app.products.service import save_label_ingredients

PHOTO = Image(b"\xff\xd8\xff", "jpg")


@pytest.fixture
def ai(monkeypatch):
    """정해 둔 답을 차례로 돌려주는 가짜 AI. 받은 메시지를 돌려준다."""
    answers, seen = [], []

    def reply(messages, info):
        seen.append(messages)
        return ModelResponse([ToolCallPart(info.output_tools[0].name, answers.pop(0))])

    monkeypatch.setattr(label_photo, "resolve_model", lambda: (FunctionModel(reply), "fake"))
    return answers, seen


def answer(status, text=None):
    return {"status": status, "raw_ingredients": text}


def test_sends_name_and_every_photo_in_full_size(ai):
    answers, seen = ai
    answers.append(answer("read", "계육 62%, 식물성 글리세\n린 5%"))
    label = asyncio.run(read_label("연어 간식", [PHOTO, PHOTO]))
    assert label.raw_ingredients == "계육 62%, 식물성 글리세 린 5%"
    content = seen[0][0].parts[0].content
    assert content[0] == "상품 이름: 연어 간식"
    photos = [part for part in content if isinstance(part, BinaryContent)]
    assert len(photos) == 2
    assert all(photo.vendor_metadata == label_photo.FULL_SIZE for photo in photos)


@pytest.mark.parametrize("status", ["not_listed", "unreadable"])
def test_no_text_unless_read(ai, status):
    ai[0].append(answer(status))
    assert asyncio.run(read_label("연어 간식", [PHOTO])).raw_ingredients is None


@pytest.mark.parametrize("wrong", [answer("unreadable", "닭고기, 소"), answer("read", " ")])
def test_asks_again_when_status_and_text_disagree(ai, wrong):
    answers, seen = ai
    answers += [wrong, answer("unreadable")]
    assert asyncio.run(read_label("연어 간식", [PHOTO])).status == "unreadable"
    assert len(seen) == 2


def test_gives_up_after_one_retry(ai):
    ai[0].extend([answer("read"), answer("read")])
    with pytest.raises(AiCallError) as error:
        asyncio.run(read_label("연어 간식", [PHOTO]))
    assert error.value.code == "validation_error"


def test_needs_a_photo():
    with pytest.raises(ValueError):
        asyncio.run(read_label("연어 간식", []))


@pytest.mark.parametrize(
    ("data", "extension"),
    [
        (b"\xff\xd8\xff", "jpg"),
        (b"\x89PNG\r\n\x1a\n", "png"),
        (b"RIFF\x00\x00\x00\x00WEBPVP8 ", "webp"),
    ],
)
def test_photo_format_comes_from_content(tmp_path, data, extension):
    photo = tmp_path / "이름은 다름.jpg"
    photo.write_bytes(data)
    assert load_photo(photo) == Image(data, extension)


def test_refuses_other_files(tmp_path):
    photo = tmp_path / "사진 아님.jpg"
    photo.write_bytes(b"GIF89a")
    with pytest.raises(SystemExit):
        load_photo(photo)


def add_product(db, raw_ingredients=None):
    product = Product(
        name="간식", brand="테스트", category="snack", price=1000, s3_key="a.png",
        raw_ingredients=raw_ingredients,
    )  # fmt: skip
    db.add(product)
    db.flush()
    return product


def test_saves_text_and_ingredients(db):
    product = add_product(db)
    save_label_ingredients(db, product.id, "닭고기 60%, 정제소금")
    assert product.raw_ingredients == "닭고기 60%, 정제소금"
    rows = db.scalars(select(ProductIngredient).where(ProductIngredient.product_id == product.id))
    assert {(row.raw_name, row.ingredient_code) for row in rows} == {
        ("닭고기 60%", "chicken"),
        ("정제소금", None),
    }


def test_replaces_a_note_that_is_not_ingredients(db):
    product = add_product(db, "상세페이지 참조")
    save_label_ingredients(db, product.id, "닭고기")
    assert product.raw_ingredients == "닭고기"


def test_never_overwrites_written_ingredients(db):
    product = add_product(db, "연어 100%")
    with pytest.raises(ValueError):
        save_label_ingredients(db, product.id, "닭고기")
    assert product.raw_ingredients == "연어 100%"
