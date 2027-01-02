"""보관 기간이 지난 산책 모임과 신고를 지운다. 서버가 켜져 있는 동안 main.py가 뒤에서 돌린다."""

import asyncio
import logging

from sqlalchemy import delete, func
from sqlalchemy.exc import SQLAlchemyError
from sqlalchemy.orm import Session

from app.core.db import engine
from app.penpals.cleanup import REPORT_KEEP
from app.penpals.matching import now
from app.walks.models import Walk, WalkReport
from app.walks.service import ENDS_AT, KEEP

EVERY_SECONDS = 60 * 60

logger = logging.getLogger(__name__)


async def clean() -> None:
    while True:
        try:
            await asyncio.to_thread(_clean_once)
        except SQLAlchemyError as error:
            logger.error("지난 산책 모임을 지우지 못했습니다: %s", type(error).__name__)
        await asyncio.sleep(EVERY_SECONDS)


def _clean_once() -> None:
    with Session(engine) as db:
        delete_expired(db)


def delete_expired(db: Session) -> None:
    """끝나거나 취소된 지 30일이 지난 모임과, 처리한 지 90일이 지난 신고를 지운다.

    참가와 공지는 DB가 모임과 함께 지운다.
    """
    db.execute(delete(Walk).where(func.coalesce(Walk.cancelled_at, ENDS_AT) <= now() - KEEP))
    db.execute(delete(WalkReport).where(WalkReport.handled_at <= now() - REPORT_KEEP))
    db.commit()
