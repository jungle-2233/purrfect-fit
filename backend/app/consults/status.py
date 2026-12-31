"""상담의 상태는 저장하지 않고 시각으로 계산한다."""

from datetime import datetime, timedelta

from app.consults.models import Consult
from app.consults.schemas import Status

HOLD = timedelta(hours=5)  # 단골을 기다리는 시간이자, 맡은 병원이 답할 시간
FOLLOW_UP_WITHIN = timedelta(days=7)


def status_of(row: Consult, now: datetime) -> Status | None:
    if row.sent_at is None:
        return None
    if row.follow_up_answered_at is not None:
        return "done"
    if row.follow_up_at is not None:
        return "asked"
    if row.answered_at is not None:
        return "answered" if now <= row.answered_at + FOLLOW_UP_WITHIN else "done"
    if row.claimed_at is not None and now < row.claimed_at + HOLD:
        return "taken"
    return "sent"
