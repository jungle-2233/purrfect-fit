"""새로 등록된 옷의 사이즈표를 상품 사진에서 저절로 읽는다. main.py가 서버 뒤에서 돌린다.

상품을 어떻게 등록했는지와 상관없이, 사이즈가 없는 옷이 DB에 있으면 읽는다.
AI가 표의 자리를 찾으면 그 자리만 잘라 키워 두 번 읽는다. 두 번이 같고 숫자가 이상하지 않을 때만
저장한다. 아니면 비워 두고 확인할 목록(size_checks.py)에 남긴다.
저장하면 사이즈 추천과 3D 옷 만들기(product_models)가 이어서 쓴다.
READ_SIZES_PER_DAY가 0이면 돌지 않는다. 사진을 자르는 서버(DOG_CLOTHES_URL)가 켜져 있어야 한다.
AI를 기다리는 동안에는 DB를 붙잡지 않는다.
"""

import asyncio
import logging
from collections.abc import Collection, Sequence
from dataclasses import dataclass, field
from uuid import UUID

from app.core.ai import AiCallError
from app.core.config import settings
from app.core.images import Image
from app.core.storage import load_image
from app.product_models.maker import CannotMakeError, is_maker_ready
from app.product_models.patience import is_rejected
from app.products import size_checks
from app.products.size_checks import Unsized
from app.products.size_photo import enlarge, find_size_table, read_size_table
from app.products.size_table import (
    MeasureType,
    SizeRow,
    SizeTable,
    SizeTableError,
    check_table,
    table_text,
)
from app.products.watch_labels import MAX_PHOTO_BYTES, Watcher, with_db

NOT_READ = {
    "not_listed": "사진에 사이즈표가 없어요.",
    "not_clothes": "몸통에 입는 옷이 아니에요.",
    "unreadable": "사이즈표를 끝까지 읽지 못했어요.",
}

logger = logging.getLogger(__name__)


@dataclass(frozen=True)
class Outcome:
    """사진을 읽은 결과. reason이 있으면 저장하지 않는다."""

    table: SizeTable | None = None
    left_out: list[str] = field(default_factory=list)
    reason: str | None = None


async def watch() -> None:
    watcher = SizeWatcher()
    while True:
        await asyncio.sleep(await watcher.step())


class SizeWatcher(Watcher):
    subject = "사이즈표"

    async def find(self, skipped: Collection[UUID]) -> Unsized | None:
        found = await with_db(size_checks.next_unsized, skipped, settings.read_sizes_per_day)
        if found is not None and not await is_maker_ready():
            raise _maker_off()
        return found

    async def read(self, found: Unsized) -> None:
        photos = await asyncio.gather(
            *(asyncio.to_thread(load_image, key) for key in found.photo_keys)
        )
        if None in photos:  # 사진이 아직 올라오는 중일 수 있다. 빠진 사진에 표가 있을 수 있다
            raise FileNotFoundError("상품 사진을 모두 열지 못했습니다.")
        outcome = await read_twice(found.name, photos, found.sold)
        if outcome.reason is None and outcome.table is not None:
            saved = await with_db(
                size_checks.save_table, found.product_id, outcome.table, outcome.left_out
            )
            logger.info("사이즈표 %s: %s", "저장" if saved else "이미 있음", found.product_id)
            return
        text = table_text(outcome.table) if outcome.table else None
        await with_db(size_checks.save_needs_check, found.product_id, outcome.reason, text)
        logger.info("사이즈표를 사람이 확인해야 합니다: %s (%s)", found.product_id, outcome.reason)


async def read_twice(name: str, photos: Sequence[Image], sold: set[str]) -> Outcome:
    """표를 찾아 두 번 읽고 견준다. AI나 사진을 자르는 서버가 막힌 것이면 AiCallError를 낸다."""
    if sum(len(photo.data) for photo in photos) > MAX_PHOTO_BYTES:
        return Outcome(reason="사진이 너무 커서 읽지 못했어요.")
    readings: list[tuple[list[SizeRow], MeasureType | None]] = []
    try:
        found = await find_size_table(name, photos)
        if found.status != "found":
            return Outcome(reason=NOT_READ[found.status])
        pieces = await enlarge(photos, found.areas)
        for _ in range(2):
            answer = await read_size_table(name, pieces)
            if answer.status != "read":
                return Outcome(reason=NOT_READ["unreadable"])  # 자리를 잘못 찾은 것일 수 있다
            readings.append(answer.numbers())
    except AiCallError as error:
        if error.code == "validation_error" or is_rejected(error):  # 다시 불러도 같다
            return Outcome(reason="AI가 이 사진을 읽지 못했어요.")
        raise
    except CannotMakeError as error:
        if str(error) == "bad_photo":
            return Outcome(reason="열 수 없는 사진이 있어요.")
        raise _maker_off() from error
    except SizeTableError as error:
        return Outcome(reason=str(error))
    (rows, kind), (rows_again, kind_again) = readings
    if rows != rows_again:
        return Outcome(reason=f"두 번 읽은 표가 달라요. {_difference(rows, rows_again)}")
    if kind != kind_again:
        # 숫자는 확실하므로 저장하되, 무엇을 잰 것인지는 모른다고 적는다. 추천에는 안 쓰인다
        kind = None
    try:
        return Outcome(*check_table(rows, kind, sold))
    except SizeTableError as error:
        return Outcome(SizeTable(tuple(rows), kind), reason=str(error))


def _maker_off() -> AiCallError:
    """상품 탓이 아니므로 AI 설정이 없을 때처럼 쉬었다가 같은 상품을 다시 읽게 한다."""
    return AiCallError("unconfigured", "사진을 자르는 서버(DOG_CLOTHES_URL)가 꺼져 있음")


def _difference(rows: list[SizeRow], again: list[SizeRow]) -> str:
    """두 번 읽은 표에서 다른 줄만 보여 준다."""
    only_first = [row for row in rows if row not in again]
    only_again = [row for row in again if row not in rows]
    return " ↔ ".join(
        table_text(SizeTable(tuple(side), None)).partition("\n")[2].replace("\n", ", ") or "없음"
        for side in (only_first, only_again)
    )
