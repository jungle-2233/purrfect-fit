"""함께 참가한 사람을 차단하고 신고한다."""

from uuid import UUID

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.penpals.endings import block_user
from app.penpals.matching import now
from app.pets.models import Pet
from app.walks.models import Walk, WalkMember, WalkNotice, WalkReport
from app.walks.schemas import ReportInput, WalkState
from app.walks.service import ENDS_AT, KEEP, find_member, get_state, lock_walk, not_found


def block(db: Session, user_id: UUID, walk_id: UUID, member_id: UUID) -> WalkState:
    _, me, other = _find_pair(db, user_id, walk_id, member_id)
    block_user(db, user_id, other.user_id)
    db.commit()
    return get_state(db, user_id, me.pet_id)


def report(
    db: Session, user_id: UUID, walk_id: UUID, member_id: UUID, data: ReportInput
) -> WalkState:
    """신고하면 차단도 함께 한다. 한 모임에서 같은 사람은 한 번만 신고한다."""
    walk, me, other = _find_pair(db, user_id, walk_id, member_id)
    block_user(db, user_id, other.user_id)
    saved = select(WalkReport.id).where(
        WalkReport.reporter_user_id == user_id,
        WalkReport.reported_user_id == other.user_id,
        WalkReport.evidence["walk_id"].astext == str(walk_id),
    )
    if db.scalar(saved.limit(1)) is None:  # 저장돼 있으면 답을 못 받아 다시 보낸 요청
        db.add(
            WalkReport(
                reporter_user_id=user_id,
                reported_user_id=other.user_id,
                reason=f"{data.reason}: {data.detail}" if data.detail else data.reason,
                evidence=_copy_evidence(db, walk, other),
            )
        )
    db.commit()
    return get_state(db, user_id, me.pet_id)


def _find_pair(
    db: Session, user_id: UUID, walk_id: UUID, member_id: UUID
) -> tuple[Walk, WalkMember, WalkMember]:
    """모임을 잠그고 나와 상대의 참가를 찾는다. 둘 다 참가를 취소했어도 된다."""
    walk = lock_walk(db, walk_id)
    is_kept = select(func.coalesce(Walk.cancelled_at, ENDS_AT) > now() - KEEP)
    me = find_member(db, walk_id, user_id, is_active=False)
    other = db.get(WalkMember, member_id)
    if (
        me is None
        or other is None
        or other.walk_id != walk_id
        or other.user_id == user_id
        or not db.scalar(is_kept.where(Walk.id == walk_id))
    ):
        raise not_found()
    return walk, me, other


def _copy_evidence(db: Session, walk: Walk, other: WalkMember) -> dict[str, object]:
    """모임을 지우거나 성향을 고쳐도 팀이 확인할 수 있게 지금 내용을 복사한다."""
    pet = db.get_one(Pet, other.pet_id)
    notices = db.scalars(
        select(WalkNotice)
        .where(WalkNotice.walk_id == walk.id)
        .order_by(WalkNotice.created_at, WalkNotice.id)
    )
    return {
        "walk_id": str(walk.id),
        "starts_at": walk.starts_at.isoformat(),
        "meeting_spot": walk.meeting_spot,
        "notices": [
            {"body": one.body, "created_at": one.created_at.isoformat()} for one in notices
        ],
        "reported": {
            "is_host": other.user_id == walk.host_user_id,
            "pet_name": pet.name,
            "walk_greeting": pet.walk_greeting,
            "walk_bite": pet.walk_bite,
        },
    }
