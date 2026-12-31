"""수락 기한을 넘긴 예약을 취소한다. 잔여 수량은 기존 점유 조건으로 계산한다."""

import asyncio
import logging
from datetime import UTC, datetime

from sqlalchemy import select, tuple_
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
    query = (
        select(Reservation)
        .where(Reservation.status == "pending", Reservation.approval_expires_at <= now)
        .order_by(Reservation.approval_expires_at, Reservation.id)
        .limit(BATCH_SIZE)
        .with_for_update(skip_locked=True)
        .execution_options(populate_existing=True)
    )
    expired = 0
    page = query
    while True:
        rows = db.scalars(page).all()
        if not rows:
            return expired
        # 실패한 행도 이번 순회에서는 지나간다. 커밋 전에 다음 조회 기준을 보관한다.
        cursor = (rows[-1].approval_expires_at, rows[-1].id)
        for row in rows:
            reservation_id = row.id
            try:
                # 예약 상태와 양쪽 알림만 함께 되돌리고 다른 예약은 계속 처리한다.
                with db.begin_nested():
                    row.status = "canceled"
                    row.canceled_by = "system"
                    row.canceled_at = now
                    row.cancellation_reason = "approval_timeout"
                    notify_reservation(db, row)
            except Exception:
                logger.exception("예약 %s 만료 실패. 다음 주기에 재시도합니다.", reservation_id)
            else:
                expired += 1
        db.commit()
        if len(rows) < BATCH_SIZE:
            return expired
        page = query.where(tuple_(Reservation.approval_expires_at, Reservation.id) > cursor)


def _run_cycle() -> int:
    with Session(engine) as db:
        return expire_pending(db)


async def watch() -> None:
    while True:
        try:
            await asyncio.to_thread(_run_cycle)
        except Exception:
            logger.exception("예약 만료 처리 실패. 다음 주기에 재시도합니다.")
        await asyncio.sleep(POLL_SECONDS)
