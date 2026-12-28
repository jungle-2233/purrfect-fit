"""상품 하나의 3D 옷을 만든다. 상품을 등록하면 watch.py가 저절로 부른다.

손으로 다시 만들 때
- 저장된 사진으로: uv run python -m app.product_models.make <상품 번호>
- 내 컴퓨터의 사진으로: uv run python -m app.product_models.make <상품 번호> 상세1.jpg

순서: 상세 사진 나누기 → 색상마다 사진 고르기(AI) → 자리와 부품 읽기(AI) → 3D 자료 만들기 → 저장
AI와 옷 만드는 서버를 기다리는 동안에는 DB를 붙잡지 않는다.
"""

import argparse
import asyncio
import logging
from collections import Counter
from collections.abc import Callable
from pathlib import Path
from typing import Any
from uuid import UUID

from fastapi import HTTPException
from sqlalchemy.orm import Session

from app.core.ai import AiCallError, close_shared_models
from app.core.db import engine, import_models
from app.core.images import Image, to_image
from app.core.storage import delete_image, load_image, save_image
from app.product_models import service
from app.product_models.maker import CannotMakeError, ask_maker, pack, unpack
from app.product_models.read_clothes import PickedColor, pick_photos, read_clothes, read_side

ROUNDS = 6  # 자세가 다른 색을 따로 읽는 횟수. AI 비용이 끝없이 늘지 않게 한다
RETRIES, RETRY_SECONDS = 2, 20  # AI가 잠깐 막혔을 때 다시 부르는 횟수와 간격
BUSY = ("timeout", "rate_limited", "provider_error")

logger = logging.getLogger(__name__)


async def make_model(
    product_id: UUID, photos: list[Image] | None = None, *, again: bool = False
) -> str:
    """3D 옷을 만들어 저장한다. 돌려주는 값: ready, failed, 또는 이미 만들고 있으면 processing"""
    source = await _with_db(service.load_source, product_id)
    if source is None:
        logger.error("상품이 없습니다: %s", product_id)
        return "failed"
    if not await _with_db(service.start, product_id, again=again):
        return "processing"
    saved: list[str] = []
    try:
        if photos is None:
            loaded = await asyncio.gather(
                *(asyncio.to_thread(load_image, key) for key in source.photo_keys)
            )
            photos = [photo for photo in loaded if photo is not None]
        rows = []
        for cloth in await _make_clothes(source, photos):
            texture = unpack(cloth.pop("texture"))
            key = await asyncio.to_thread(save_image, f"clothes/{product_id}", texture)
            saved.append(key)
            cloth["item"] |= {"productId": str(product_id), "name": source.name}
            rows.append(cloth | {"s3_key": key})
        unused = await _with_db(service.save_ready, product_id, rows)
    except Exception as error:  # noqa: BLE001 - 상품 하나가 실패해도 다음 상품은 계속 만든다
        reason = _reason(error)
        logger.error("3D 옷을 만들지 못했습니다: %s (%s)", product_id, reason)
        await _with_db(service.save_failed, product_id, reason)
        unused = saved
    for key in unused:
        await asyncio.to_thread(delete_image, key)
    return "failed" if unused is saved else "ready"


async def _make_clothes(source: service.Source, photos: list[Image]) -> list[dict[str, Any]]:
    if not photos:
        raise CannotMakeError("no_photo")
    if not source.sizes:
        raise CannotMakeError("no_sizes")
    cut = await ask_maker("/panels", {"photos": [pack(photo) for photo in photos]})
    panels, sheet = [unpack(panel) for panel in cut["panels"]], unpack(cut["sheet"])
    left = _unique_names(await _patiently(lambda: pick_photos(source.name, sheet, len(panels))))
    if not left:
        raise CannotMakeError("no_clothes_photo")
    made: list[dict[str, Any]] = []
    failure: Exception | None = None
    for _ in range(ROUNDS):
        if not left:
            break
        # 펼친 사진이 있는 색과 옆모습만 있는 색은 읽는 방법이 달라 따로 만든다
        same_kind = [color for color in left if (color.back is None) == (left[0].back is None)]
        try:
            clothes = await _make_colors(source, same_kind, panels)
        except (AiCallError, CannotMakeError) as error:
            failure, left = error, left[1:]  # 한 색이 안 되어도 나머지 색은 만든다
            continue
        made += clothes
        done = [cloth["color"] for cloth in clothes]
        left = [color for color in left if color.name not in done]
    if failure is not None and not made:
        raise failure
    return made


async def _make_colors(
    source: service.Source, colors: list[PickedColor], panels: list[Image]
) -> list[dict[str, Any]]:
    """첫 색을 AI로 읽어, 자세가 같은 색들을 한꺼번에 만든다. 자세가 다른 색은 빠진다."""
    photos = [
        {
            side: panels[number]
            for side in ("back", "belly", "side")
            if (number := getattr(color, side)) is not None
        }
        for color in colors
    ]
    first = photos[0]
    for attempt in (1, 2):
        if "back" in first:
            reading = await _patiently(lambda: read_clothes(first["back"], first.get("belly")))
        else:
            reading = await _patiently(lambda: read_side(first["side"]))
        body = {
            "colors": [
                {"name": color.name, "photos": {side: pack(shot[side]) for side in shot}}
                for color, shot in zip(colors, photos, strict=True)
            ],
            "reading": reading.model_dump(),
            "sizes": source.sizes,
            "sizeMeasureType": source.size_measure_type,
        }
        try:
            return (await ask_maker("/make", body))["clothes"]
        except CannotMakeError as error:
            if attempt == 2 or str(error) != "cannot_make":
                raise
            logger.info("자리를 잘못 읽어 한 번 더 읽습니다: %s", source.product_id)
    raise AssertionError("여기까지 오지 않는다")


def _unique_names(colors: list[PickedColor]) -> list[PickedColor]:
    """색 이름이 같으면 뒤에 번호를 붙인다. 이름으로 색을 가려낸다."""
    seen: Counter[str] = Counter()
    named = []
    for color in colors:
        seen[color.name] += 1
        number = seen[color.name]
        named.append(
            color if number == 1 else color.model_copy(update={"name": f"{color.name} {number}"})
        )
    return named


async def _patiently(ask: Callable[[], Any]) -> Any:
    """AI가 잠깐 막혔으면 조금 기다렸다가 다시 부른다."""
    for attempt in range(RETRIES + 1):
        try:
            return await ask()
        except AiCallError as error:
            if error.code not in BUSY or attempt == RETRIES:
                raise
            await asyncio.sleep(RETRY_SECONDS * (attempt + 1))
    raise AssertionError("여기까지 오지 않는다")


async def _with_db(work: Callable[..., Any], *args: Any, **kwargs: Any) -> Any:
    """DB 작업 하나를 짧은 세션에서 한다. 기다리는 동안 서버가 멈추지 않게 다른 스레드를 쓴다."""

    def run() -> Any:
        with Session(engine) as db:
            return work(db, *args, **kwargs)

    return await asyncio.to_thread(run)


def _reason(error: Exception) -> str:
    """DB와 로그에 남길 이유. 예상하지 못한 에러는 종류만 남긴다."""
    if isinstance(error, CannotMakeError):
        return str(error)
    if isinstance(error, AiCallError):
        return f"ai_{error.code}"
    if isinstance(error, HTTPException):
        return "storage"
    return type(error).__name__


async def _main(product_id: UUID, paths: list[Path]) -> None:
    photos = [to_image(path.read_bytes()) for path in paths]
    if None in photos:
        raise SystemExit("JPG, PNG, WebP 사진만 읽을 수 있습니다.")
    try:
        status = await make_model(product_id, photos or None, again=True)
    finally:
        await close_shared_models()
    with Session(engine) as db:
        made = service.get_clothes(db, product_id).clothes
        reason = service.failure_reason(db, product_id)
    print(f"{status}: {', '.join(cloth.color for cloth in made) or '만든 옷 없음'} {reason or ''}")


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("product_id", type=UUID, metavar="상품번호")
    parser.add_argument("photos", nargs="*", type=Path, metavar="사진")
    args = parser.parse_args()
    import_models()
    asyncio.run(_main(args.product_id, args.photos))
