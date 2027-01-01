"""자격을 확인한 병원이 상담을 맡고 답한다."""

from datetime import UTC, datetime
from uuid import UUID

from fastapi import HTTPException
from sqlalchemy import ColumnElement, and_, func, or_, select, update
from sqlalchemy.orm import Session

from app.consults import vets
from app.consults.models import Consult
from app.consults.schemas import VetConsultRead
from app.consults.service import base_fields
from app.consults.status import HOLD
from app.notifications.service import create_notification

GUARDIAN_LINK = "/community?consult={}"


def list_open(db: Session, user_id: UUID, limit: int, offset: int) -> list[VetConsultRead]:
    """지금 맡을 수 있는 상담. 오래 기다린 것부터 준다."""
    place_id = vets.my_hospital(db, user_id).id
    waiting_since = func.coalesce(Consult.follow_up_at, Consult.sent_at)
    return _list(db, place_id, _claimable(place_id), (waiting_since,), limit, offset)


def list_mine(db: Session, user_id: UUID, limit: int, offset: int) -> list[VetConsultRead]:
    """우리 병원이 맡았거나 답한 상담. 아직 답하지 않은 것을 먼저, 그다음 최신순으로 준다."""
    place_id = vets.my_hospital(db, user_id).id
    mine = or_(Consult.claimed_place_id == place_id, Consult.answered_place_id == place_id)
    is_waiting = or_(
        Consult.answered_at.is_(None),
        and_(Consult.follow_up_at.is_not(None), Consult.follow_up_answered_at.is_(None)),
    )
    order = (is_waiting.desc(), Consult.claimed_at.desc())
    return _list(db, place_id, mine, order, limit, offset)


def claim(db: Session, user_id: UUID, consult_id: UUID) -> VetConsultRead:
    """상담을 맡는다. 두 병원이 동시에 눌러도 UPDATE 한 번이라 한 곳만 맡는다."""
    place_id = vets.my_hospital(db, user_id).id
    claimed = db.scalar(
        update(Consult)
        .where(Consult.id == consult_id, _claimable(place_id))
        .values(claimed_place_id=place_id, claimed_at=datetime.now(UTC))
        .returning(Consult.id)
        .execution_options(synchronize_session=False)
    )
    row = db.get(Consult, consult_id, populate_existing=True)
    # 이미 우리가 맡은 상담이면 다시 누른 것이라 그대로 돌려준다
    if claimed is None and (row is None or row.claimed_place_id != place_id):
        if row is not None and row.open_at is not None and row.open_at <= datetime.now(UTC):
            raise HTTPException(409, "다른 수의사가 먼저 맡은 상담입니다.")
        raise _not_found()
    db.commit()
    return _read(row, place_id)


def answer(db: Session, user_id: UUID, consult_id: UUID, text: str) -> VetConsultRead:
    hospital = vets.my_hospital(db, user_id)
    row = _lock_mine(db, hospital.id, consult_id)
    if row.vet_answer != text:  # 같은 답변이 다시 오면 그대로 돌려준다
        if row.answered_at is not None:
            raise HTTPException(409, "이미 답변한 상담입니다.")
        row.answered_place_id = hospital.id
        row.vet_name = hospital.vet_name
        row.vet_answer = text
        row.answered_at = datetime.now(UTC)
        _notify_guardian(db, row, "consult_answered", "수의사의 답변이 도착했어요.")
        db.commit()
    return _read(row, hospital.id)


def answer_follow_up(db: Session, user_id: UUID, consult_id: UUID, text: str) -> VetConsultRead:
    hospital = vets.my_hospital(db, user_id)
    row = _lock_mine(db, hospital.id, consult_id)
    if row.follow_up_answer != text:
        if row.follow_up_at is None or row.follow_up_answered_at is not None:
            raise HTTPException(409, "답변할 추가 질문이 없습니다.")
        row.follow_up_vet_name = hospital.vet_name
        row.follow_up_answer = text
        row.follow_up_answered_at = datetime.now(UTC)
        _notify_guardian(db, row, "consult_follow_up_answered", "추가 질문의 답변이 도착했어요.")
        db.commit()
    return _read(row, hospital.id)


def _claimable(place_id: UUID) -> ColumnElement[bool]:
    now = datetime.now(UTC)
    expired = now - HOLD
    first = and_(
        Consult.sent_at.is_not(None),
        Consult.answered_at.is_(None),
        or_(Consult.open_at <= now, Consult.regular_place_id == place_id),
        or_(Consult.claimed_at.is_(None), Consult.claimed_at <= expired),
    )
    # 추가 질문은 첫 답변을 한 병원이 5시간 동안 답하지 않으면 다른 병원도 맡는다
    follow_up = and_(
        Consult.follow_up_at <= expired,
        Consult.claimed_at <= expired,
        Consult.follow_up_answered_at.is_(None),
    )
    return or_(first, follow_up)


def _lock_mine(db: Session, place_id: UUID, consult_id: UUID) -> Consult:
    """맡은 지 5시간이 지났어도 다른 병원이 맡기 전이면 쓰던 답변을 보낼 수 있다."""
    row = db.scalar(
        select(Consult)
        .where(Consult.id == consult_id, Consult.claimed_place_id == place_id)
        .with_for_update()
    )
    if row is None:
        raise _not_found()
    return row


def _notify_guardian(db: Session, row: Consult, type: str, message: str) -> None:
    create_notification(
        db,
        user_id=row.user_id,
        event_key=f"{type}:{row.id}",
        type=type,
        message=message,
        link=GUARDIAN_LINK.format(row.id),
    )


def _list(
    db: Session,
    place_id: UUID,
    condition: ColumnElement[bool],
    order: tuple[ColumnElement, ...],
    limit: int,
    offset: int,
) -> list[VetConsultRead]:
    query = select(Consult).where(condition).order_by(*order, Consult.id)
    return [_read(row, place_id) for row in db.scalars(query.limit(limit).offset(offset))]


def _read(row: Consult, place_id: UUID) -> VetConsultRead:
    is_mine = row.claimed_place_id == place_id
    return VetConsultRead(
        **base_fields(row, datetime.now(UTC)),
        vet_name=row.vet_name,
        summary=row.summary,
        answer_draft=row.answer_draft if is_mine else None,
        is_mine=is_mine,
        answer_by=_answer_by(row) if is_mine else None,
        is_from_regular=row.regular_place_id == place_id,
    )


def _answer_by(row: Consult) -> datetime | None:
    """맡은 병원이 답할 기한. 추가 질문은 질문이 온 때와 맡은 때 중 늦은 쪽부터 센다."""
    if row.answered_at is None:
        return row.claimed_at + HOLD
    if row.follow_up_at is not None and row.follow_up_answered_at is None:
        return max(row.claimed_at, row.follow_up_at) + HOLD
    return None


def _not_found() -> HTTPException:
    return HTTPException(404, "상담을 찾을 수 없습니다.")
