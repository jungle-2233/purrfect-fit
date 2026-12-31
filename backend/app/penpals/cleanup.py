"""보관 기간이 지난 펜팔과 신고를 지운다. 서버가 켜져 있는 동안 main.py가 뒤에서 돌린다."""

import asyncio
import logging
from datetime import timedelta

from sqlalchemy import delete, func
from sqlalchemy.exc import SQLAlchemyError
from sqlalchemy.orm import Session

from app.core.db import engine
from app.penpals.matching import KEEP, now
from app.penpals.models import Penpal, PenpalReport

EVERY_SECONDS = 60 * 60
REPORT_KEEP = timedelta(days=90)  # 처리한 신고를 남겨 두는 기간

logger = logging.getLogger(__name__)


async def clean() -> None:
    while True:
        try:
            await asyncio.to_thread(_clean_once)
        except SQLAlchemyError as error:
            logger.error("지난 펜팔을 지우지 못했습니다: %s", type(error).__name__)
        await asyncio.sleep(EVERY_SECONDS)


def _clean_once() -> None:
    with Session(engine) as db:
        delete_expired(db)


def delete_expired(db: Session) -> None:
    """끝난 지 30일이 지난 펜팔을 편지와 함께, 처리한 지 90일이 지난 신고를 지운다."""
    # 답장 기한이 지난 첫 편지는 DB에 waiting으로 남아 있을 수 있어 기한을 끝난 때로 본다.
    # active의 reply_due_at은 첫 편지의 옛 기한이라 보지 않는다
    ended_at = func.coalesce(Penpal.ended_at, Penpal.reply_due_at)
    db.execute(delete(Penpal).where(Penpal.status != "active", ended_at <= now() - KEEP))
    db.execute(delete(PenpalReport).where(PenpalReport.handled_at <= now() - REPORT_KEEP))
    db.commit()
