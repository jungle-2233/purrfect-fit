"""AI가 옷의 자리를 얼마나 맞게 짚는지 정답과 견준다. prompts.py나 모델을 바꾼 뒤에 돌린다.

uv run python -m app.product_models.measure <정답 폴더>

정답 폴더에는 옷마다 <이름>.json이 있다.
{ "photos": { "back": "사진 파일", … }, "reading": read_clothes.py의 Reading과 같은 모양 }
사진은 저장소에 넣지 않는다. 옷 한 벌에 AI를 2~3번 부르므로 비용이 든다.
"""

import argparse
import asyncio
import json
from pathlib import Path
from statistics import mean

from app.core.ai import AiCallError, close_shared_models
from app.core.images import Image, to_image
from app.product_models.read_clothes import (
    BackOutline,
    Reading,
    SideOutline,
    read_clothes,
    read_side,
)

GRID = 100  # 사진을 가로세로 이만큼으로 나눈 칸마다 몸판의 안인지 본다
AT_ONCE = 1  # 한꺼번에 읽는 옷의 수. 무료 키는 1분에 부를 수 있는 횟수가 적다
TOLD = ("kind", "sleeves", "legs", "strappy", "hood", "lapel", "skirt", "ring", "quilt", "fluffy")

type Line = list[list[int]]


def body(outline: BackOutline | SideOutline) -> Line:
    """몸판을 한 바퀴 도는 선"""
    if isinstance(outline, SideOutline):
        return [*outline.back, *outline.hem, *outline.belly[::-1], *outline.neck[::-1]]
    return [*outline.neck, *outline.right, *outline.hem[::-1], *outline.left[::-1]]


def overlap(told: Line, answer: Line) -> float:
    """두 몸판이 겹친 넓이 / 합친 넓이. 1이면 똑같다."""
    mine, right = _cells(told), _cells(answer)
    return len(mine & right) / max(1, len(mine | right))


def same_details(told: Reading, answer: Reading) -> dict[str, bool]:
    """부품마다 있고 없음과 종류를 맞게 읽었는지"""

    def simple(reading: Reading, name: str) -> object:
        value = getattr(reading.details, name)
        return value if isinstance(value, bool | str) else value is not None

    return {name: simple(told, name) == simple(answer, name) for name in TOLD}


def _cells(loop: Line) -> set[tuple[int, int]]:
    """선 안에 가운데가 들어가는 칸들"""
    inside = set()
    for row in range(GRID):
        y = (row + 0.5) * 1000 / GRID
        ends = sorted(
            x0 + (y - y0) * (x1 - x0) / (y1 - y0)
            for (x0, y0), (x1, y1) in zip(loop, [*loop[1:], loop[0]], strict=True)
            if (y0 <= y) != (y1 <= y)
        )
        for left, right in zip(ends[::2], ends[1::2], strict=True):
            inside |= {(row, x) for x in range(GRID) if left <= (x + 0.5) * 1000 / GRID < right}
    return inside


def _photo(path: Path) -> Image:
    photo = to_image(path.read_bytes())
    if photo is None:
        raise SystemExit(f"JPG, PNG, WebP 사진이 아닙니다: {path}")
    return photo


async def _measure_one(path: Path) -> tuple[dict[str, float], dict[str, bool]] | None:
    told = json.loads(path.read_text(encoding="utf-8"))
    answer = Reading.model_validate(told["reading"])
    photos = {side: _photo(path.parent / name) for side, name in told["photos"].items()}
    try:
        if "side" in photos:
            read = await read_side(photos["side"])
        else:
            read = await read_clothes(photos["back"], photos.get("belly"))
    except AiCallError as error:
        print(f"{path.stem}: 읽지 못함 ({error.code})")
        return None
    shares = {
        side: overlap(body(getattr(read, side)), body(getattr(answer, side))) for side in photos
    }
    details = same_details(read, answer)
    wrong = [name for name, is_same in details.items() if not is_same]
    shown = ", ".join(f"{side} {share:.0%}" for side, share in shares.items())
    print(f"{path.stem}: {shown}, 틀린 부품: {', '.join(wrong) or '없음'}")
    return shares, details


async def _main(folder: Path) -> None:
    slots = asyncio.Semaphore(AT_ONCE)

    async def one(path: Path):
        async with slots:
            return await _measure_one(path)

    try:
        paths = sorted(folder.glob("*.json"))
        results = await asyncio.gather(*(one(path) for path in paths))
    finally:
        await close_shared_models()
    read = [result for result in results if result is not None]
    if not read:
        raise SystemExit("읽은 옷이 없습니다.")
    for side in ("back", "belly", "side"):
        shares = [shares[side] for shares, _ in read if side in shares]
        if shares:
            print(f"{side} 겹침: 평균 {mean(shares):.1%}, 가장 낮은 옷 {min(shares):.1%}")
    print(f"부품: {mean(mean(details.values()) for _, details in read):.1%} 맞음")
    print(f"읽지 못한 옷: {len(results) - len(read)}벌")


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("folder", type=Path, metavar="정답폴더")
    asyncio.run(_main(parser.parse_args().folder))
