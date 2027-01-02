"""관리자가 산책 모임의 신고를 확인하고 처리한다."""

from collections.abc import Collection
from uuid import UUID

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.penpals.matching import now
from app.penpals.reports import dog_names
from app.walks.models import WalkReport
from app.walks.schemas import ReportDetail, ReportList, ReportSummary

PAGE_SIZE = 50


def list_reports(db: Session, admin_id: UUID, status: str, page: int) -> ReportList:
    # 관리자도 회원이다. 신고당한 관리자가 누가 신고했는지 알 수 없게 자기 신고는 숨긴다
    rows = db.scalars(
        select(WalkReport)
        .where(WalkReport.status == status, WalkReport.reported_user_id != admin_id)
        .order_by(WalkReport.created_at.desc(), WalkReport.id)
        .offset((page - 1) * PAGE_SIZE)
        .limit(PAGE_SIZE + 1)
    ).all()
    has_more, rows = len(rows) > PAGE_SIZE, rows[:PAGE_SIZE]
    counts = _report_counts(db, {row.reported_user_id for row in rows})
    return ReportList(
        items=[_summary(row, counts[row.reported_user_id]) for row in rows],
        page=page,
        has_more=has_more,
    )


def read_report(db: Session, admin_id: UUID, report_id: UUID) -> ReportDetail | None:
    row = _find(db, admin_id, report_id)
    if row is None:
        return None
    reported_id, reporter_id = row.reported_user_id, row.reporter_user_id
    reported = row.evidence["reported"]
    return ReportDetail(
        **_summary(row, _report_counts(db, {reported_id})[reported_id]).model_dump(),
        reporter_dog_name=dog_names(db, {reporter_id}).get(reporter_id),
        handled_at=row.handled_at,
        starts_at=row.evidence["starts_at"],
        meeting_spot=row.evidence["meeting_spot"],
        notices=row.evidence["notices"],
        is_reported_host=reported["is_host"],
        walk_greeting=reported["walk_greeting"],
        walk_bite=reported["walk_bite"],
    )


def handle(db: Session, admin_id: UUID, report_id: UUID) -> ReportDetail | None:
    """처리함으로 바꾼다. 다시 보내도 90일을 세는 때는 처음 처리한 때 그대로다."""
    row = _find(db, admin_id, report_id, lock=True)
    if row is None:
        return None
    if row.status == "received":
        row.status, row.handled_by, row.handled_at = "handled", admin_id, now()
        db.commit()
    return read_report(db, admin_id, report_id)


def _find(
    db: Session, admin_id: UUID, report_id: UUID, *, lock: bool = False
) -> WalkReport | None:
    query = select(WalkReport).where(
        WalkReport.id == report_id, WalkReport.reported_user_id != admin_id
    )
    return db.scalar(query.with_for_update() if lock else query)


def _summary(row: WalkReport, report_count: int) -> ReportSummary:
    reason, _, detail = row.reason.partition(": ")  # "danger: 적은 글"
    return ReportSummary(
        report_id=row.id,
        status=row.status,
        reason=reason,
        detail=detail or None,
        created_at=row.created_at,
        reported_dog_name=row.evidence["reported"]["pet_name"],
        report_count=report_count,
    )


def _report_counts(db: Session, user_ids: Collection[UUID]) -> dict[UUID, int]:
    query = (
        select(WalkReport.reported_user_id, func.count())
        .where(WalkReport.reported_user_id.in_(user_ids))
        .group_by(WalkReport.reported_user_id)
    )
    return {user_id: count for user_id, count in db.execute(query)}
