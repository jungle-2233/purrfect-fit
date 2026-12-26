"""상품 사진에서 원료를 읽어 보여 주고, 원하면 상품에 저장한다. 사진 여러 장은 한 상품으로 본다.

보기만: uv run python -m app.products.read_photo --name "상품 이름" 사진1.jpg 사진2.jpg
저장: uv run python -m app.products.read_photo --save <상품 번호> 사진1.jpg

저장할 때는 상품 이름을 받지 않고 DB에서 읽는다. 이름과 번호가 다른 상품을 가리키지 않게 한다.
"""

import argparse
import asyncio
from pathlib import Path
from uuid import UUID

from sqlalchemy.exc import NoResultFound
from sqlalchemy.orm import Session

from app.core.ai import AiCallError, close_shared_models
from app.core.db import engine
from app.core.images import Image
from app.products.aliases import list_aliases
from app.products.ingredients import ReadIngredient, read_ingredients, split_ingredients
from app.products.label_photo import LabelText, read_label
from app.products.models import Product
from app.products.service import read_with_saved_aliases, save_label_ingredients

MESSAGES = {
    "not_listed": "사진에 원료 목록이 없습니다.",
    "unreadable": "원료 목록을 끝까지 읽을 수 없습니다. 더 선명한 사진이 필요합니다.",
}


def load_photo(path: Path) -> Image:
    """이름은 .jpg인데 내용은 WebP인 사진이 많아, 파일 첫머리를 보고 형식을 정한다."""
    try:
        data = path.read_bytes()
    except OSError as error:
        raise SystemExit(f"사진을 열 수 없습니다: {path}") from error
    if data.startswith(b"\xff\xd8\xff"):
        return Image(data, "jpg")
    if data.startswith(b"\x89PNG\r\n\x1a\n"):
        return Image(data, "png")
    if data.startswith(b"RIFF") and data[8:12] == b"WEBP":
        return Image(data, "webp")
    raise SystemExit(f"JPG, PNG, WebP 사진만 읽을 수 있습니다: {path}")


async def ask_ai(name: str, photos: list[Image]) -> LabelText:
    try:
        return await read_label(name, photos)
    finally:
        await close_shared_models()


def read_text(name: str, photos: list[Image]) -> str:
    try:
        label = asyncio.run(ask_ai(name, photos))
    except AiCallError as error:
        raise SystemExit(f"AI를 부르지 못했습니다. {error}") from error
    if label.raw_ingredients is None:
        raise SystemExit(MESSAGES[label.status])
    return label.raw_ingredients


def show(text: str, rows: list[ReadIngredient]) -> None:
    print(f"읽은 글자: {text}")
    for row in rows:
        print(f"  {row.ingredient_code or '모름'}: {row.raw_name}")


def read_and_save(product_id: UUID, photos: list[Image]) -> None:
    with Session(engine) as session:
        product = session.get(Product, product_id)
        if product is None:
            raise SystemExit(f"상품을 찾을 수 없습니다: {product_id}")
        if split_ingredients(product.raw_ingredients or ""):
            raise SystemExit("이미 원료가 적힌 상품이라 저장하지 않았습니다.")
        name, brand = product.name, product.brand

    text = read_text(name, photos)
    try:
        with Session(engine) as session:
            rows = read_with_saved_aliases(session, text)
        show(text, rows)
        print(f"저장할 상품: {brand} / {name} ({product_id})")
        reply = input("상품과 원료를 사진과 비교해 보세요. 이대로 저장할까요? (y/N) ")
        if reply.strip().lower() != "y":
            raise SystemExit("저장하지 않았습니다.")
        with Session(engine) as session:
            save_label_ingredients(session, product_id, text, rows)
    except NoResultFound as error:  # 확인하는 동안 상품이 지워졌다
        raise SystemExit(f"상품을 찾을 수 없습니다: {product_id}") from error
    except ValueError as error:
        raise SystemExit(str(error)) from error
    print(f"원료 {len(rows)}줄을 저장했습니다.")


def main() -> None:
    parser = argparse.ArgumentParser()
    target = parser.add_mutually_exclusive_group(required=True)
    target.add_argument("--name", metavar="상품이름", help="저장하지 않고 읽은 결과만 본다")
    target.add_argument(
        "--save", type=UUID, metavar="상품번호", help="확인한 뒤 이 상품에 저장한다"
    )
    parser.add_argument("photos", nargs="+", type=Path)
    args = parser.parse_args()

    photos = [load_photo(path) for path in args.photos]
    if args.save:
        read_and_save(args.save, photos)
        return
    text = read_text(args.name, photos)
    show(text, read_ingredients(text, dict(list_aliases())))


if __name__ == "__main__":
    main()
