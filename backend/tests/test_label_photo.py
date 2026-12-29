import asyncio
from contextlib import nullcontext
from uuid import uuid4

import pytest
from pydantic_ai.messages import BinaryContent, ModelResponse, ToolCallPart
from pydantic_ai.models.function import FunctionModel
from sqlalchemy import select

from app.core.ai import AiCallError
from app.core.images import Image
from app.products import label_photo, read_photo
from app.products.label_photo import read_label
from app.products.models import IngredientAlias, Product, ProductIngredient
from app.products.read_photo import load_photo
from app.products.service import read_with_saved_aliases, save_label_ingredients

PHOTO = Image(b"\xff\xd8\xff", "jpg")


@pytest.fixture
def ai(monkeypatch):
    """정해 둔 답을 차례로 돌려주는 가짜 AI. 받은 메시지를 돌려준다."""
    answers, seen = [], []

    def reply(messages, info):
        seen.append(messages)
        return ModelResponse([ToolCallPart(info.output_tools[0].name, answers.pop(0))])

    monkeypatch.setattr(label_photo, "resolve_photo_model", lambda: (FunctionModel(reply), "fake"))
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


def save(db, product, text):
    return save_label_ingredients(db, product.id, text, read_with_saved_aliases(db, text))


def test_saves_text_and_ingredients(db):
    product = add_product(db)
    save(db, product, "닭고기 60%, 정제소금")
    assert product.raw_ingredients == "닭고기 60%, 정제소금"
    rows = db.scalars(select(ProductIngredient).where(ProductIngredient.product_id == product.id))
    assert {(row.raw_name, row.ingredient_code) for row in rows} == {
        ("닭고기 60%", "chicken"),
        ("정제소금", None),
    }


def test_replaces_a_note_that_is_not_ingredients(db):
    product = add_product(db, "상세페이지 참조")
    save(db, product, "닭고기")
    assert product.raw_ingredients == "닭고기"


def test_never_overwrites_written_ingredients(db):
    product = add_product(db, "연어 100%")
    with pytest.raises(ValueError):
        save(db, product, "닭고기")
    assert product.raw_ingredients == "연어 100%"


@pytest.fixture
def run(db, ai, tmp_path, monkeypatch):
    """명령을 실행한다. 가짜 AI는 text를 읽었다고 답하고, 사람은 저장하겠다고 답한다."""
    photo = tmp_path / "라벨.jpg"
    photo.write_bytes(PHOTO.data)
    monkeypatch.setattr(read_photo, "Session", lambda engine: nullcontext(db))

    def run(*args, text="닭고기", before_yes=lambda: None):
        def confirm(message):
            before_yes()
            return "y"

        ai[0].append(answer("read", text))
        monkeypatch.setattr("builtins.input", confirm)
        monkeypatch.setattr("sys.argv", ["read_photo", *map(str, args), str(photo)])
        read_photo.main()

    return run


def test_save_reads_the_name_from_db_and_shows_the_target(db, ai, run, capsys):
    product = add_product(db)
    run("--save", product.id)
    assert ai[1][0][0].parts[0].content[0] == "상품 이름: 간식"
    assert f"저장할 상품: 테스트 / 간식 ({product.id})" in capsys.readouterr().out
    assert product.raw_ingredients == "닭고기"


def test_save_refuses_a_separate_name(db, ai, run):
    product = add_product(db)
    with pytest.raises(SystemExit):
        run("--name", "연어 간식", "--save", product.id)
    assert not ai[1]
    assert product.raw_ingredients is None


@pytest.mark.parametrize("raw_ingredients", ["연어 100%", None])
def test_save_stops_before_asking_ai(db, ai, run, raw_ingredients):
    product_id = add_product(db, raw_ingredients).id if raw_ingredients else uuid4()
    with pytest.raises(SystemExit):
        run("--save", product_id)
    assert not ai[1]


def test_preview_uses_the_same_aliases_as_saving(db, run, capsys):
    db.add(IngredientAlias(alias="별난고기", ingredient_code="chicken"))  # DB에만 있는 이름
    product = add_product(db)
    run("--save", product.id, text="별난고기")
    assert "chicken: 별난고기" in capsys.readouterr().out
    codes = select(ProductIngredient.ingredient_code).where(
        ProductIngredient.product_id == product.id
    )
    assert db.scalars(codes).all() == ["chicken"]


def test_does_not_save_when_aliases_change_before_yes(db, run):
    product_id = add_product(db).id
    db.commit()

    def change():
        db.get(IngredientAlias, "닭고기").ingredient_code = "beef"
        db.commit()

    with pytest.raises(SystemExit, match="사전이 바뀌어"):
        run("--save", product_id, before_yes=change)
    db.rollback()
    assert db.get(Product, product_id).raw_ingredients is None
    assert not db.scalars(
        select(ProductIngredient).where(ProductIngredient.product_id == product_id)
    ).all()


def test_tells_when_product_is_deleted_before_yes(db, run):
    product = add_product(db)

    def remove():
        db.delete(product)
        db.flush()

    with pytest.raises(SystemExit, match="상품을 찾을 수 없습니다"):
        run("--save", product.id, before_yes=remove)
