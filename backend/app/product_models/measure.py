"""AI가 옷의 자리를 얼마나 맞게 짚는지 정답과 견준다. prompts.py나 모델을 바꾼 뒤에 돌린다.

uv run python -m app.product_models.measure <정답 폴더> [--only 17 165] [--save <폴더>]

옷 만드는 서버(tools/dog-clothes)를 켜고 .env의 DOG_CLOTHES_URL을 채워야 한다.
AI가 짚은 점으로 그 서버가 선을 그린다.
정답 폴더에는 옷마다 <이름>.json이 있다.
{ "photos": { "back": "사진 파일", … }, "reading": 그 서버의 /outline이 돌려주는 것과 같은 모양,
  "raised": { "back": [{ "what": "wing", "box": [왼쪽, 위, 오른쪽, 아래] }, …], … } }
reading에 details가 없으면 부품은 재지 않고, raised가 없으면 튀어나온 부품은 재지 않는다.
사진은 저장소에 넣지 않는다. 옷 한 벌에 AI를 3~5번 부르므로 비용이 든다.
--only는 적은 이름의 옷만 재고, --save는 AI가 짚은 점과 네모를 옷마다 파일로 남긴다.
"""

import argparse
import asyncio
import json
from pathlib import Path
from statistics import mean
from typing import Any

from app.core.ai import AiCallError, close_shared_models
from app.core.images import Image, to_image
from app.product_models.maker import CannotMakeError, ask_maker, pack, views_of
from app.product_models.patience import is_misread
from app.product_models.read_clothes import Reading, read_photos

GRID = 100  # 사진을 가로세로 이만큼으로 나눈 칸마다 몸판의 안인지 본다
AT_ONCE = 1  # 한꺼번에 읽는 옷의 수. 무료 키는 1분에 부를 수 있는 횟수가 적다
TOLD = ("kind", "sleeves", "legs", "strappy", "hood", "lapel", "skirt", "ring", "quilt", "fluffy")
SAME_PART = 0.3  # 네모가 정답과 이만큼 겹치면 그 부품을 찾은 것으로 본다

type Line = list[list[float]]


def body(outline: dict[str, Any]) -> Line:
    """몸판을 한 바퀴 도는 선"""
    if "facing" in outline:  # 옆모습 사진
        return [*outline["back"], *outline["hem"], *outline["belly"][::-1], *outline["neck"][::-1]]
    return [*outline["neck"], *outline["right"], *outline["hem"][::-1], *outline["left"][::-1]]


def overlap(told: Line, answer: Line) -> float:
    """두 몸판이 겹친 넓이 / 합친 넓이. 1이면 똑같다."""
    mine, right = _cells(told), _cells(answer)
    return len(mine & right) / max(1, len(mine | right))


def same_details(told: dict[str, Any], answer: dict[str, Any]) -> dict[str, bool]:
    """부품마다 있고 없음과 종류를 맞게 읽었는지"""

    def simple(details: dict[str, Any], name: str) -> object:
        value = details[name]
        return value if isinstance(value, bool | str) else value is not None

    return {name: simple(told, name) == simple(answer, name) for name in TOLD}


def match_raised(
    told: list[dict[str, Any]], answer: list[dict[str, Any]]
) -> tuple[list[str], list[str], list[str]]:
    """튀어나온 부품의 이름을 찾은 것, 빠뜨린 것, 정답에 없는 것으로 나눈다."""
    left, found, missed = list(told), [], []
    for part in answer:
        same = [one for one in left if one["what"] == part["what"]]
        best = max(same, key=lambda one: _box_overlap(one["box"], part["box"]), default=None)
        if best is None or _box_overlap(best["box"], part["box"]) < SAME_PART:
            missed.append(part["what"])
        else:
            left.remove(best)
            found.append(part["what"])
    return found, missed, [one["what"] for one in left]


def _box_overlap(one: list[int], other: list[int]) -> float:
    sizes = [(box[2] - box[0]) * (box[3] - box[1]) for box in (one, other)]
    wide = min(one[2], other[2]) - max(one[0], other[0])
    tall = min(one[3], other[3]) - max(one[1], other[1])
    both = max(0, wide) * max(0, tall)
    return both / max(1, sum(sizes) - both)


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


async def _measure_one(
    path: Path, save: Path | None
) -> tuple[dict[str, float], dict[str, bool], tuple[int, int, int]] | None:
    told = json.loads(path.read_text(encoding="utf-8"))
    answer = told["reading"]
    photos = {side: _photo(path.parent / name) for side, name in told["photos"].items()}
    packed = {side: pack(photo) for side, photo in photos.items()}
    try:
        views = await views_of(photos)
        for attempt in (1, 2):  # make.py처럼, 잘못 읽었으면 한 번 더 읽는다
            try:
                reading = await read_photos(views)
                if save is not None:
                    save.mkdir(parents=True, exist_ok=True)
                    text = reading.model_dump_json(indent=1)
                    (save / path.name).write_text(text, encoding="utf-8")
                read = await ask_maker(
                    "/outline", {"photos": packed, "reading": reading.model_dump(exclude_none=True)}
                )
                break
            except (AiCallError, CannotMakeError) as error:
                if attempt == 2 or not is_misread(error):
                    raise
                print(f"{path.stem}: 이상해서 한 번 더 읽음 ({error})")
    except (AiCallError, CannotMakeError) as error:
        reason = error.code if isinstance(error, AiCallError) else str(error)
        print(f"{path.stem}: 읽지 못함 ({reason})")
        return None
    shares = {side: overlap(body(read[side]), body(answer[side])) for side in photos}
    details = same_details(read["details"], answer["details"]) if "details" in answer else {}
    wrong = [name for name, is_same in details.items() if not is_same]
    shown = ", ".join(f"{side} {share:.0%}" for side, share in shares.items())
    print(
        f"{path.stem}: {shown}" + (f", 틀린 부품: {', '.join(wrong) or '없음'}" if details else "")
    )
    return shares, details, _measure_raised(reading, told.get("raised") or {})


def _measure_raised(reading: Reading, answer: dict[str, Any]) -> tuple[int, int, int]:
    """튀어나온 부품을 찾은 수, 빠뜨린 수, 정답에 없는데 답한 수"""
    counts = [0, 0, 0]
    for side, parts in answer.items():
        told = [part.model_dump() for part in getattr(reading, side).raised]
        names = match_raised(told, parts)
        counts = [count + len(some) for count, some in zip(counts, names, strict=True)]
        found, missed, extra = (", ".join(some) or "없음" for some in names)
        print(f"  {side}의 튀어나온 부품: 찾음 {found} / 빠뜨림 {missed} / 정답에 없음 {extra}")
    found, missed, extra = counts
    return found, missed, extra


async def _main(folder: Path, only: list[str] | None = None, save: Path | None = None) -> None:
    slots = asyncio.Semaphore(AT_ONCE)

    async def one(path: Path):
        async with slots:
            return await _measure_one(path, save)

    try:
        paths = [path for path in sorted(folder.glob("*.json")) if not only or path.stem in only]
        results = await asyncio.gather(*(one(path) for path in paths))
    finally:
        await close_shared_models()
    read = [result for result in results if result is not None]
    if not read:
        raise SystemExit("읽은 옷이 없습니다.")
    for side in ("back", "belly", "side"):
        shares = [shares[side] for shares, _, _ in read if side in shares]
        if shares:
            print(f"{side} 겹침: 평균 {mean(shares):.1%}, 가장 낮은 옷 {min(shares):.1%}")
    if parts := [mean(details.values()) for _, details, _ in read if details]:
        print(f"부품: {mean(parts):.1%} 맞음")
    found, missed, extra = (
        sum(counts) for counts in zip(*(raised for *_, raised in read), strict=True)
    )
    if found + missed + extra:
        print(f"튀어나온 부품: {found + missed}개 가운데 {found}개 찾음, 정답에 없는 것 {extra}개")
    print(f"읽지 못한 옷: {len(results) - len(read)}벌")


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("folder", type=Path, metavar="정답폴더")
    parser.add_argument("--only", nargs="*", metavar="이름")
    parser.add_argument("--save", type=Path, metavar="폴더")
    args = parser.parse_args()
    asyncio.run(_main(args.folder, args.only, args.save))
