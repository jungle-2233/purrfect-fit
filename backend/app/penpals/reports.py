"""관리자가 신고를 확인하고 이용을 정지한다."""

from collections.abc import Collection
from uuid import UUID

from sqlalchemy import func, select
from sqlalchemy.dialects.postgresql import distinct_on
from sqlalchemy.orm import Session

from app.penpals.matching import lock_members, now
from app.penpals.models import PenpalMember, PenpalReport
from app.penpals.schemas import (
    HandleInput,
    ReportDetail,
    ReportedLetter,
    ReportList,
    ReportSummary,
)
from app.pets.models import Pet

PAGE_SIZE = 50


def list_reports(db: Session, admin_id: UUID, status: str, page: int) -> ReportList:
    # 관리자도 회원이다. 신고당한 관리자가 누가 신고했는지 알 수 없게 자기 신고는 숨긴다
    rows = db.scalars(
        select(PenpalReport)
        .where(PenpalReport.status == status, PenpalReport.reported_user_id != admin_id)
        .order_by(PenpalReport.created_at.desc(), PenpalReport.id)
        .offset((page - 1) * PAGE_SIZE)
        .limit(PAGE_SIZE + 1)
    ).all()
    has_more, rows = len(rows) > PAGE_SIZE, rows[:PAGE_SIZE]
    user_ids = {row.reported_user_id for row in rows}
    names = dog_names(db, user_ids)
    counts = _report_counts(db, user_ids)
    suspended = _suspended(db, user_ids)
    return ReportList(
        items=[
            _summary(
                row,
                names.get(row.reported_user_id),
                counts[row.reported_user_id],
                row.reported_user_id in suspended,
            )
            for row in rows
        ],
        page=page,
        has_more=has_more,
    )


def read_report(db: Session, admin_id: UUID, report_id: UUID) -> ReportDetail | None:
    row = _find(db, admin_id, report_id)
    if row is None:
        return None
    reported_id = row.reported_user_id
    names = dog_names(db, {row.reporter_user_id, reported_id})
    summary = _summary(
        row,
        names.get(reported_id),
        _report_counts(db, {reported_id})[reported_id],
        reported_id in _suspended(db, {reported_id}),
    )
    return ReportDetail(
        **summary.model_dump(),
        reporter_dog_name=names.get(row.reporter_user_id),
        handled_at=row.handled_at,
        letters=[
            ReportedLetter(
                letter_id=letter["letter_id"],
                is_reported=letter["sender_user_id"] == str(reported_id),
                body=letter["body"],
                created_at=letter["created_at"],
            )
            for letter in row.letters
        ],
    )


def handle(
    db: Session, admin_id: UUID, report_id: UUID, data: HandleInput
) -> ReportDetail | None:
    """처리함으로 바꾸고, 정지하거나 푼다. 이미 처리한 신고로도 정지를 바꿀 수 있다."""
    row = _find(db, admin_id, report_id, lock=True)
    if row is None:
        return None
    if row.status == "received":  # 90일은 처음 처리한 때부터 센다
        row.status, row.handled_by, row.handled_at = "handled", admin_id, now()
    member = lock_members(db, row.reported_user_id).get(row.reported_user_id)
    if member and data.is_suspended is True and member.suspended_at is None:
        # 참여도 함께 꺼서 뽑기와 첫 편지를 막는다. 정지를 풀면 본인이 다시 켠다
        member.suspended_at, member.is_on = now(), False
    elif member and data.is_suspended is False:
        member.suspended_at = None
    db.commit()
    return read_report(db, admin_id, report_id)


def _find(
    db: Session, admin_id: UUID, report_id: UUID, *, lock: bool = False
) -> PenpalReport | None:
    query = select(PenpalReport).where(
        PenpalReport.id == report_id, PenpalReport.reported_user_id != admin_id
    )
    return db.scalar(query.with_for_update() if lock else query)


def _summary(
    row: PenpalReport, dog_name: str | None, report_count: int, is_suspended: bool
) -> ReportSummary:
    reason, _, detail = row.reason.partition(": ")  # "other: 적은 글"
    return ReportSummary(
        report_id=row.id,
        status=row.status,
        reason=reason,
        detail=detail or None,
        created_at=row.created_at,
        reported_dog_name=dog_name,
        report_count=report_count,
        is_suspended=is_suspended,
    )


def dog_names(db: Session, user_ids: Collection[UUID]) -> dict[UUID, str]:
    """먼저 등록한 강아지의 이름. 개개팅에는 이 강아지로 참여한다"""
    query = (
        select(Pet.user_id, Pet.name)
        .where(Pet.user_id.in_(user_ids))
        .ext(distinct_on(Pet.user_id))
        .order_by(Pet.user_id, Pet.created_at, Pet.id)
    )
    return {user_id: name for user_id, name in db.execute(query)}


def _report_counts(db: Session, user_ids: Collection[UUID]) -> dict[UUID, int]:
    query = (
        select(PenpalReport.reported_user_id, func.count())
        .where(PenpalReport.reported_user_id.in_(user_ids))
        .group_by(PenpalReport.reported_user_id)
    )
    return {user_id: count for user_id, count in db.execute(query)}


def _suspended(db: Session, user_ids: Collection[UUID]) -> set[UUID]:
    query = select(PenpalMember.user_id).where(
        PenpalMember.user_id.in_(user_ids), PenpalMember.suspended_at.is_not(None)
    )
    return set(db.scalars(query))
