"""마치기, 거절, 차단, 신고. 산책 모임의 차단도 block_user를 쓴다."""

from uuid import UUID

from sqlalchemy import select, tuple_
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.orm import Session

from app.penpals.matching import KEEP, is_open, lock_members, now
from app.penpals.models import Penpal, PenpalLetter, PenpalReport, UserBlock
from app.penpals.schemas import PenpalState, ReportInput
from app.penpals.service import (
    find_visible,
    get_state,
    lock_penpal,
    not_found,
    notify,
    other_side,
)


def end(db: Session, user_id: UUID, penpal_id: UUID) -> PenpalState:
    row = lock_penpal(db, user_id, penpal_id)
    if find_visible(db, user_id, penpal_id) is None:
        raise not_found()
    is_decline = row.status == "waiting" and row.receiver_user_id == user_id
    _finish(db, row, user_id, "declined" if is_decline else "finished")
    db.commit()
    return get_state(db, user_id)


def block(db: Session, user_id: UUID, penpal_id: UUID) -> PenpalState:
    _block(db, user_id, penpal_id)
    db.commit()
    return get_state(db, user_id)


def report(db: Session, user_id: UUID, penpal_id: UUID, data: ReportInput) -> PenpalState:
    """신고하면 차단도 함께 한다. 편지를 복사해 두어 펜팔이 지워져도 남는다."""
    row = _block(db, user_id, penpal_id)
    query = select(PenpalLetter).where(PenpalLetter.penpal_id == penpal_id)
    letters = db.scalars(query.order_by(PenpalLetter.created_at, PenpalLetter.id))
    db.add(
        PenpalReport(
            reporter_user_id=user_id,
            reported_user_id=other_side(row, user_id)[0],
            reason=f"other: {data.detail}" if data.reason == "other" else data.reason,
            letters=[
                {
                    "letter_id": str(letter.id),
                    "sender_user_id": str(letter.sender_user_id),
                    "body": letter.body,
                    "created_at": letter.created_at.isoformat(),
                }
                for letter in letters
            ],
        )
    )
    db.commit()
    return get_state(db, user_id)


def _block(db: Session, user_id: UUID, penpal_id: UUID) -> Penpal:
    row = lock_penpal(db, user_id, penpal_id)
    is_visible = find_visible(db, user_id, penpal_id) is not None
    if not is_visible and not _is_late_first_letter(row, user_id):
        raise not_found()
    # 이미 처리한 신고를 다시 받지 않는다
    if not _save_block(db, user_id, other_side(row, user_id)[0]):
        raise not_found()
    if is_visible:
        _finish(db, row, user_id, "blocked")
    return row


def block_user(db: Session, user_id: UUID, other_id: UUID) -> None:
    """펜팔 밖에서 차단한다. 펜팔 중이면 함께 끝낸다. 저장(commit)은 부르는 쪽이 한다."""
    lock_members(db, user_id, other_id)
    _save_block(db, user_id, other_id)
    pair = tuple_(Penpal.sender_user_id, Penpal.receiver_user_id)
    both = [(user_id, other_id), (other_id, user_id)]
    if row := db.scalar(select(Penpal).where(is_open(), pair.in_(both))):
        _finish(db, row, user_id, "blocked")


def _save_block(db: Session, user_id: UUID, other_id: UUID) -> bool:
    """이미 차단했으면 False."""
    added = db.scalar(
        insert(UserBlock)
        .values(blocker_user_id=user_id, blocked_user_id=other_id)
        .on_conflict_do_nothing(index_elements=["blocker_user_id", "blocked_user_id"])
        .returning(UserBlock.id)
    )
    return added is not None


def _is_late_first_letter(row: Penpal, user_id: UUID) -> bool:
    """받은 첫 편지는 답장 기한이 지나 사라져도 30일까지 차단하고 신고할 수 있다."""
    is_silent = row.status == "waiting" or row.end_reason == "no_reply"
    return is_silent and row.receiver_user_id == user_id and row.reply_due_at > now() - KEEP


def _finish(db: Session, row: Penpal, user_id: UUID, reason: str) -> None:
    if row.status == "ended":  # 상대가 먼저 끝냈다
        return
    row.status, row.end_reason = "ended", reason
    row.ended_at, row.ended_by_user_id = now(), user_id
    if reason != "declined":
        notify(db, row, user_id, "penpal_ended", row.id, "보호자와의 펜팔이 끝났어요.")
