"""상품 하나의 3D 옷을 만든다. 상품을 등록하면 watch.py가 저절로 부른다.

손으로 다시 만들 때
- 저장된 사진으로: uv run python -m app.product_models.make <상품 번호>
- 내 컴퓨터의 사진으로: uv run python -m app.product_models.make <상품 번호> 상세1.jpg

순서: 상세 사진 나누기 → 색상마다 사진 고르고 다시 보기(AI) → 점과 부품 읽기(AI)
→ 3D 자료 만들기 → 저장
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
from app.product_models.choose_photos import Chooser, Chosen
from app.product_models.maker import CannotMakeError, ask_maker, pack, unpack, views_of
from app.product_models.patience import is_misread, is_rejected
from app.product_models.read_clothes import PickedColor, Reading, read_photos

ROUNDS = 6  # 자세가 다른 색을 따로 읽는 횟수. AI 비용이 끝없이 늘지 않게 한다

FLAT = "back", "belly"  # 바닥에 펼친 옷의 사진
BELLY_MISREAD = "cannot_make: belly"  # 옷 만드는 서버(doubt.py)가 배 쪽 사진만 이상하다고 한 이유

logger = logging.getLogger(__name__)


async def make_model(
    product_id: UUID, photos: list[Image] | None = None, *, again: bool = False
) -> str:
    """3D 옷을 만들어 저장한다.

    돌려주는 값: ready, failed, 잠깐 막혀 나중에 다시 만들면 busy, 이미 만들고 있으면 processing
    """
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
        status, unused = "ready", await _with_db(service.save_ready, product_id, rows)
    except Exception as error:  # noqa: BLE001 - 상품 하나가 실패해도 다음 상품은 계속 만든다
        reason = _reason(error)
        logger.error("3D 옷을 만들지 못했습니다: %s (%s)", product_id, reason)
        await _with_db(service.save_failed, product_id, reason)
        status, unused = "busy" if reason in service.PASSING else "failed", saved
    for key in unused:
        await asyncio.to_thread(delete_image, key)
    return status


async def _make_clothes(source: service.Source, photos: list[Image]) -> list[dict[str, Any]]:
    if not photos:
        raise CannotMakeError("no_photo")
    if not source.sizes:
        raise CannotMakeError("no_sizes")
    cut = await ask_maker("/panels", {"photos": [pack(photo) for photo in photos]})
    panels, sheet = [unpack(panel) for panel in cut["panels"]], unpack(cut["sheet"])
    chooser = Chooser(source.name, sheet, panels)
    picked = await chooser.pick() or await chooser.pick(again=True)
    left = _unique_names(_sold_here(source.name, picked))
    if not left:
        raise CannotMakeError("no_clothes_photo")
    made: list[dict[str, Any]] = []
    failure: Exception | None = None
    for _ in range(ROUNDS):
        if not left:
            break
        try:
            chosen = await chooser.choose(left[0])
            if chosen is None:
                raise CannotMakeError("no_clothes_photo")
            clothes = await _make_colors(source, chosen, left[1:], chooser.panels)
        except (AiCallError, CannotMakeError) as error:
            if isinstance(error, AiCallError) and error.code == "rate_limited":
                raise  # 남은 색도 막힌다. 색을 빼고 저장하지 않고 나중에 통째로 다시 만든다
            failure, left = error, left[1:]  # 한 색이 안 되어도 나머지 색은 만든다
            continue
        made += clothes
        done = [cloth["color"] for cloth in clothes]
        left = [color for color in left if color.name not in done]
    if failure is not None and not made:
        raise failure
    return made


async def _make_colors(
    source: service.Source, chosen: Chosen, others: list[PickedColor], panels: list[Image]
) -> list[dict[str, Any]]:
    """정한 사진을 AI로 읽어, 자세가 같은 색들을 한꺼번에 만든다. 자세가 다른 색은 빠진다.

    펼친 사진으로 두 번 다 잘못 읽으면, 옷만 옆으로 눕혀 찍은 사진이 있을 때 그것으로 만든다.
    강아지가 입은 옆모습은 비스듬한 사진이 많아 이때는 쓰지 않는다.
    """
    color, more = chosen.color, [panels[number] for number in chosen.more]
    if color.back is not None:
        same_kind = [color, *(other for other in others if other.back is not None)]
        try:
            return await _make_from(source, _shots(same_kind, panels, FLAT), more)
        except (AiCallError, CannotMakeError) as error:
            if color.side is None or chosen.is_worn or not is_misread(error):
                raise
            logger.info("펼친 사진 대신 옆모습으로 만듭니다: %s", source.product_id)
    same_kind = [color, *(other for other in others if other.back is None)]
    return await _make_from(source, _shots(same_kind, panels, ("side",)), more)


type Shots = list[tuple[str, dict[str, Image]]]  # 색 이름과 그 색의 사진


def _shots(colors: list[PickedColor], panels: list[Image], sides: tuple[str, ...]) -> Shots:
    shots = []
    for color in colors:
        numbers = {side: getattr(color, side) for side in sides}
        shots.append(
            (color.name, {side: panels[n] for side, n in numbers.items() if n is not None})
        )
    return shots


async def _make_from(
    source: service.Source, shots: Shots, more: list[Image]
) -> list[dict[str, Any]]:
    """첫 색의 사진을 읽어 만든다. 자리를 잘못 읽었으면 한 번 더 읽는다."""
    views = await views_of(shots[0][1])

    async def make(reading: Reading, shots: Shots) -> list[dict[str, Any]]:
        body = {
            "colors": [
                {"name": name, "photos": {side: pack(photo) for side, photo in photos.items()}}
                for name, photos in shots
            ],
            "reading": reading.model_dump(exclude_none=True),
            "sizes": source.sizes,
            "sizeMeasureType": source.size_measure_type,
        }
        return (await ask_maker("/make", body))["clothes"]

    for attempt in (1, 2):
        reading = None
        try:
            reading = await read_photos(views, more)
            return await make(reading, shots)
        except (AiCallError, CannotMakeError) as error:
            if not is_misread(error):
                raise
            if attempt == 1:
                logger.info("자리를 잘못 읽어 한 번 더 읽습니다: %s", source.product_id)
                continue
            if reading is None or not str(error).startswith(BELLY_MISREAD):
                raise
        # 등 쪽은 제대로 읽었다. 배 쪽 사진이 없는 옷처럼 등 쪽 사진만으로 만든다
        logger.info("배 쪽 사진을 빼고 만듭니다: %s", source.product_id)
        only_back = [(name, {"back": photos["back"]}) for name, photos in shots]
        return await make(reading.model_copy(update={"belly": None}), only_back)
    raise AssertionError("여기까지 오지 않는다")


def _sold_here(product_name: str, colors: list[PickedColor]) -> list[PickedColor]:
    """상품 이름에 적힌 색이 있으면 그 색만 남긴다. 상세 사진에는 따로 파는 다른 색도 나온다."""
    named = [color for color in colors if color.name and color.name in product_name]
    return named or colors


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


async def _with_db(work: Callable[..., Any], *args: Any, **kwargs: Any) -> Any:
    """DB 작업 하나를 짧은 세션에서 한다. 기다리는 동안 서버가 멈추지 않게 다른 스레드를 쓴다."""

    def run() -> Any:
        with Session(engine) as db:
            return work(db, *args, **kwargs)

    return await asyncio.to_thread(run)


def _reason(error: Exception) -> str:
    """DB와 로그에 남길 이유. 예상하지 못한 에러는 종류만 남긴다."""
    if isinstance(error, CannotMakeError):
        # 까닭이 없는 글자는 예전 실패로 보고 다시 만든다(service.py). 되풀이하지 않게 한다
        return "cannot_make: unknown" if str(error) == service.OLD_FAILURE else str(error)
    if isinstance(error, AiCallError):
        return "ai_rejected" if is_rejected(error) else f"ai_{error.code}"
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
