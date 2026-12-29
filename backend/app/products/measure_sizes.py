"""사이즈표를 얼마나 맞게 읽는지 정답과 견준다. size_photo.py의 글이나 모델을 바꾼 뒤에 돌린다.

uv run python -m app.products.measure_sizes <정답 폴더> [--only 이름 …]

정답 폴더에는 옷마다 <이름>.json이 있다.
{ "name": "상품 이름", "photos": ["사진 파일", …], "measure": "garment" 또는 null,
  "sizes": [{ "size": "S", "neck": 22, "chest": [30, 32], "back": 20 }] }
치수가 [작은 값, 큰 값]이면 범위다. measure는 옷을 쟀다고 글로 적혀 있을 때만 garment다.
tools/dog-clothes의 서버를 켜고 .env에 DOG_CLOTHES_URL을 적어야 한다. DB는 쓰지 않는다.
옷 하나에 AI를 세 번 부르므로 비용이 든다.

가장 중요한 숫자는 "틀린 채 저장될 옷"이다. 0이어야 한다. 숫자가 다르거나, 옷을 쟀다는 글이 없는데
옷 치수라고 한 것이다. 확인으로 넘긴 옷과 일부만 저장한 옷은 모르는 사이즈를 비워 두므로 틀린 것이
아니다. "기준을 놓친 옷"은 숫자는 맞지만 사이즈 추천이 나오지 않는다.
"""

import argparse
import asyncio
import json
from pathlib import Path
from typing import Any

from app.core.ai import AiCallError, close_shared_models
from app.core.images import Image, to_image
from app.product_models.maker import is_maker_ready
from app.product_models.patience import patiently
from app.products.size_table import PARTS, SizeRow, check_table, size_name, table_text
from app.products.watch_sizes import read_twice


def answer_rows(sizes: list[dict[str, Any]]) -> list[SizeRow]:
    def pair(value: Any) -> tuple[float | None, float | None]:
        return tuple(value) if isinstance(value, list) else (None, value)

    return [
        SizeRow(size_name(size["size"]), *(pair(size.get(part)) for part in PARTS))
        for size in sizes
    ]


def _photo(path: Path) -> Image:
    photo = to_image(path.read_bytes())
    if photo is None:
        raise SystemExit(f"JPG, PNG, WebP 사진이 아닙니다: {path}")
    return photo


async def _measure_one(path: Path) -> str:
    """돌려주는 값: 맞음, 놓침(기준), 일부, 틀림, 확인(저장하지 않음), 막힘(AI를 못 부름)"""
    told = json.loads(path.read_text(encoding="utf-8"))
    rows = answer_rows(told["sizes"])
    sold = {row.label for row in rows}
    photos = [_photo(path.parent / name) for name in told["photos"]]
    try:
        read = await patiently(lambda: read_twice(told["name"], photos, sold), "사이즈표 재기")
    except AiCallError as error:
        print(f"{path.stem}: 막힘 ({error.code})")
        return "막힘"
    if read.reason is not None or read.table is None:
        print(f"{path.stem}: 확인으로 넘김 ({read.reason})")
        return "확인"
    # 옷 치수면 범위를 작은 값으로 바꾸므로, 정답도 읽은 기준으로 정리한다
    kind = read.table.measure_type
    right, _ = check_table(rows, kind, sold)
    wrong = [row for row in read.table.rows if row not in right.rows]
    lost = sorted({row.label for row in right.rows} - {row.label for row in read.table.rows})
    # 옷 치수일 때만 추천에 쓴다. 근거가 없는데 옷 치수라고 하면 잘못된 추천이 된다
    if wrong or (kind and not told["measure"]):
        print(f"{path.stem}: 틀림 (기준 {kind or '모름'})\n{table_text(read.table)}")
        print(f"  정답: {table_text(right)}")
        return "틀림"
    if lost:
        print(f"{path.stem}: 일부만 저장 (비워 둔 사이즈 {', '.join(lost)}, {read.left_out})")
        return "일부"
    print(f"{path.stem}: 맞음 ({len(read.table.rows)}줄, 기준 {kind or '모름'})")
    return "놓침" if told["measure"] and not kind else "맞음"


async def _main(folder: Path, only: list[str] | None) -> None:
    paths = [path for path in sorted(folder.glob("*.json")) if not only or path.stem in only]
    if not paths:
        raise SystemExit("정답이 없습니다.")
    if not await is_maker_ready():
        raise SystemExit("tools/dog-clothes의 서버를 켜고 .env에 DOG_CLOTHES_URL을 적어 주세요.")
    try:
        # 무료 키는 1분에 부를 수 있는 횟수가 적어 하나씩 읽는다
        results = [await _measure_one(path) for path in paths]
    finally:
        await close_shared_models()
    print(
        f"옷 {len(results)}벌: 맞게 저장 {results.count('맞음') + results.count('놓침')}"
        f"(그중 기준을 놓친 옷 {results.count('놓침')}), 일부만 저장 {results.count('일부')}, "
        f"확인으로 넘김 {results.count('확인')}, 막힘 {results.count('막힘')}\n"
        f"틀린 채 저장될 옷: {results.count('틀림')}"
    )


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("folder", type=Path, metavar="정답폴더")
    parser.add_argument("--only", nargs="*", metavar="이름")
    args = parser.parse_args()
    asyncio.run(_main(args.folder, args.only))
