"""상품 사진에서 원료를 읽어 보여 주고, 원하면 상품에 저장한다. 사진 여러 장은 한 상품으로 본다.

uv run python -m app.products.read_photo "상품 이름" 사진1.jpg 사진2.jpg
uv run python -m app.products.read_photo --save <상품 번호> "상품 이름" 사진1.jpg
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
from app.products.ingredients import read_ingredients
from app.products.label_photo import LabelText, read_label
from app.products.service import save_label_ingredients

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


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("name", help="상품 이름. 여러 맛이 적힌 사진에서 맞는 원료를 고른다")
    parser.add_argument("photos", nargs="+", type=Path)
    parser.add_argument("--save", type=UUID, metavar="상품번호")
    args = parser.parse_args()

    try:
        label = asyncio.run(ask_ai(args.name, [load_photo(path) for path in args.photos]))
    except AiCallError as error:
        raise SystemExit(f"AI를 부르지 못했습니다. {error}") from error
    if label.raw_ingredients is None:
        raise SystemExit(MESSAGES[label.status])

    print(f"읽은 글자: {label.raw_ingredients}")
    for row in read_ingredients(label.raw_ingredients, dict(list_aliases())):
        print(f"  {row.ingredient_code or '모름'}: {row.raw_name}")

    if args.save is None:
        return
    if input("사진과 비교해 보세요. 이대로 저장할까요? (y/N) ").strip().lower() != "y":
        raise SystemExit("저장하지 않았습니다.")
    try:
        with Session(engine) as session:
            rows = save_label_ingredients(session, args.save, label.raw_ingredients)
    except NoResultFound as error:
        raise SystemExit(f"상품을 찾을 수 없습니다: {args.save}") from error
    except ValueError as error:
        raise SystemExit(str(error)) from error
    print(f"원료 {len(rows)}줄을 저장했습니다.")


if __name__ == "__main__":
    main()
