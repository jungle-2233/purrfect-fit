"""새로 등록된 사료·간식·영양제의 원료를 저절로 읽는다. main.py가 서버 뒤에서 돌린다.

상품을 어떻게 등록했는지와 상관없이 DB에 들어온 상품이면 읽는다.
- raw_ingredients에 원료가 적혀 있으면 AI 없이 나눠서 저장한다.
- 비어 있으면 AI가 상품 사진을 두 번 읽는다. 두 번이 같을 때만 저장하고, 아니면 저장하지 않고
  확인할 목록(label_checks.py)에 남긴다.
READ_LABELS_PER_DAY가 0이면 돌지 않는다. AI를 기다리는 동안에는 DB를 붙잡지 않는다.
"""

import asyncio
import logging
from collections.abc import Callable, Collection
from typing import Any, NamedTuple
from uuid import UUID

from pydantic_ai.exceptions import ModelQuotaExceededError
from sqlalchemy.exc import NoResultFound, SQLAlchemyError
from sqlalchemy.orm import Session

from app.core.ai import AiCallError
from app.core.config import settings
from app.core.db import engine
from app.core.images import Image
from app.core.storage import load_image
from app.product_models.patience import is_rejected, why
from app.products import label_checks
from app.products.ingredients import ReadIngredient, normalize_name
from app.products.label_checks import Label
from app.products.label_photo import read_label
from app.products.service import read_with_saved_aliases, save_ingredients

EVERY_SECONDS = 5
REST_SECONDS = 60  # AI나 DB가 막혔을 때. 계속 막히면 두 배씩 늘린다
LONGEST_REST = 60 * 60
RETRY_SECONDS = 6 * 60 * 60  # 읽지 못한 상품은 이만큼 뒤에 다시 읽는다. 그동안 다른 상품을 읽는다
MAX_PHOTO_BYTES = 14_000_000  # 한 번에 보낼 수 있는 크기. 보낼 때 약 1.3배가 된다

logger = logging.getLogger(__name__)


class Outcome(NamedTuple):
    """사진을 읽은 결과. reason이 있으면 사람이 확인해야 한다."""

    text: str | None
    reason: str | None


async def watch() -> None:
    watcher = Watcher()
    while True:
        await asyncio.sleep(await watcher.step())


class Watcher:
    """상품을 하나씩 읽는다. 막힌 상품과 막힌 횟수는 서버가 켜져 있는 동안만 기억한다.

    사이즈표 읽기(watch_sizes.py)도 이것을 물려받아 쓴다. 고르기와 읽기만 다르다.
    """

    subject = "원료"  # 로그에 적을 이름

    def __init__(self) -> None:
        self._skipped: dict[UUID, float] = {}  # 상품 번호: 다시 읽어도 되는 시각
        self._blocked = 0

    async def find(self, skipped: Collection[UUID]) -> Any:
        """읽을 상품 하나. product_id가 있어야 한다. 없으면 None"""
        return await with_db(label_checks.next_label, skipped, settings.read_labels_per_day)

    async def read(self, found: Any) -> None:
        """상품 하나를 읽어 저장하거나 확인할 목록에 남긴다."""
        await _read(found)

    async def step(self) -> float:
        """상품 하나를 읽는다. 돌려주는 값: 다음에 찾아볼 때까지 쉴 시간(초)"""
        now = asyncio.get_running_loop().time()
        self._skipped = {key: until for key, until in self._skipped.items() if until > now}
        label = None
        try:
            label = await self.find(set(self._skipped))
            if label is None:
                self._blocked = 0
                return EVERY_SECONDS
            await self.read(label)
        except AiCallError as error:
            # 한도나 설정 때문에 막혔으면 상품 탓이 아니므로 같은 상품을 다시 읽는다
            if label is not None and error.code not in ("rate_limited", "unconfigured"):
                self._skipped[label.product_id] = now + RETRY_SECONDS
            logger.warning("%s 읽기를 쉽니다: %s", self.subject, why(error))
            return self._rest(spent=isinstance(error.__cause__, ModelQuotaExceededError))
        except SQLAlchemyError as error:
            logger.error("%s 읽기: DB 오류 %s", self.subject, type(error).__name__)
            return self._rest()
        except Exception as error:  # noqa: BLE001 - 상품 하나가 실패해도 다음 상품은 계속 읽는다
            if label is None:  # 예: 원료 사전이 비었다
                logger.error("%s 읽기를 시작하지 못했습니다: %s", self.subject, error)
                return self._rest()
            self._skipped[label.product_id] = now + RETRY_SECONDS
            logger.error(
                "%s 읽기 실패: %s (%s)", self.subject, label.product_id, type(error).__name__
            )
            return 0
        self._blocked = 0
        return 0

    def _rest(self, *, spent: bool = False) -> float:
        """spent = 오늘 한도를 다 썼는지"""
        self._blocked += 1
        if spent:
            return LONGEST_REST
        return min(REST_SECONDS * 2 ** min(self._blocked - 1, 10), LONGEST_REST)


async def _read(label: Label) -> None:
    if label.has_text:
        await with_db(save_ingredients, label.product_id)
        logger.info("적혀 있던 원료를 저장했습니다: %s", label.product_id)
        return
    photos = await asyncio.gather(
        *(asyncio.to_thread(load_image, key) for key in label.photo_keys)
    )
    if None in photos:  # 사진이 아직 올라오는 중일 수 있다. 빠진 사진에 원료가 있을 수 있다
        raise FileNotFoundError("상품 사진을 모두 열지 못했습니다.")
    outcome, rows = await _read_photos(label, photos)
    if outcome.reason is None and outcome.text is not None:
        saved = await with_db(label_checks.save_read, label.product_id, outcome.text, rows)
        logger.info("사진의 원료 %s: %s", "저장" if saved else "이미 있음", label.product_id)
        return
    await with_db(label_checks.save_needs_check, label.product_id, outcome.reason, outcome.text)
    logger.info("원료를 사람이 확인해야 합니다: %s (%s)", label.product_id, outcome.reason)


async def _read_photos(
    label: Label, photos: list[Image]
) -> tuple[Outcome, list[ReadIngredient]]:
    if sum(len(photo.data) for photo in photos) > MAX_PHOTO_BYTES:
        return Outcome(None, "사진이 너무 커서 읽지 못했어요."), []
    readings: list[tuple[str, list[ReadIngredient]]] = []
    for _ in range(2):
        try:
            answer = await read_label(label.name, photos)
        except AiCallError as error:
            if error.code == "validation_error" or is_rejected(error):  # 다시 불러도 같다
                return Outcome(None, "AI가 이 사진을 읽지 못했어요."), []
            raise
        if answer.raw_ingredients is None:
            first = readings[0][0] if readings else None
            if answer.status == "not_listed" and first is None:
                return Outcome(None, "사진에 원료 목록이 없어요."), []
            return Outcome(first, "원료 목록을 끝까지 읽지 못했어요."), []
        rows = await with_db(read_with_saved_aliases, answer.raw_ingredients)
        readings.append((answer.raw_ingredients, rows))

    (text, rows), (again, rows_again) = readings
    if not rows:  # "상세페이지 참조"처럼 안내만 적혀 있다
        return Outcome(text, "원료 이름이 적혀 있지 않아요."), []
    if _comparable(rows) != _comparable(rows_again):
        return Outcome(text, f"두 번 읽은 원료가 달라요. 다시 읽은 글자: {again}"), []
    missing = label.named_codes - {row.ingredient_code for row in rows}
    if missing:  # 다른 맛의 목록을 읽었거나 원료를 빠뜨렸을 수 있다
        return Outcome(text, "상품 이름에 있는 원료가 읽은 목록에 없어요."), []
    return Outcome(text, None), rows


def _comparable(rows: list[ReadIngredient]) -> list[tuple[str, str | None]]:
    """띄어쓰기와 비율은 판정에 쓰지 않으므로 달라도 같은 것으로 본다."""
    return [(normalize_name(row.raw_name), row.ingredient_code) for row in rows]


async def with_db(work: Callable[..., Any], *args: Any) -> Any:
    """DB 작업 하나를 짧은 세션에서 한다. 서버가 멈추지 않게 다른 스레드를 쓴다."""

    def run() -> Any:
        try:
            with Session(engine) as db:
                return work(db, *args)
        except NoResultFound:  # 읽는 사이에 상품이 지워졌다
            return None

    return await asyncio.to_thread(run)
