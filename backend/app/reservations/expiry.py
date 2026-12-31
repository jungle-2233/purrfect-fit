"""수락 기한을 넘긴 예약을 취소한다. 잔여 수량은 기존 점유 조건으로 계산한다."""

import asyncio
import logging
from datetime import UTC, datetime

from sqlalchemy import select
from sqlalchemy.exc import SQLAlchemyError
from sqlalchemy.orm import Session

from app.core.db import engine
from app.reservations.models import Reservation
from app.reservations.notifications import notify_reservation

logger = logging.getLogger(__name__)
BATCH_SIZE = 100
POLL_SECONDS = 30


def expire_pending(db: Session) -> int:
    now = datetime.now(UTC)
    # 신청 때 저장한 기한은 신청 24시간 후와 이용 시작 중 이른 시각이다.
    # 다른 서버나 판매자·보호자가 처리 중인 행은 다음 주기에 다시 확인한다.
    rows = db.scalars(
        select(Reservation)
        .where(Reservation.status == "pending", Reservation.approval_expires_at <= now)
        .order_by(Reservation.approval_expires_at, Reservation.id)
        .limit(BATCH_SIZE)
        .with_for_update(skip_locked=True)
        .execution_options(populate_existing=True)
    ).all()
    for row in rows:
        row.status = "canceled"
        row.canceled_by = "system"
        row.canceled_at = now
        row.cancellation_reason = "approval_timeout"
        notify_reservation(db, row)
    db.commit()
    return len(rows)


def _run_batch() -> int:
    with Session(engine) as db:
        return expire_pending(db)


async def watch() -> None:
    while True:
        try:
            count = await asyncio.to_thread(_run_batch)
        except SQLAlchemyError:
            logger.exception("예약 만료 처리 실패. 다음 주기에 재시도합니다.")
        else:
            if count == BATCH_SIZE:
                continue
        await asyncio.sleep(POLL_SECONDS)
