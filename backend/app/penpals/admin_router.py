from typing import Annotated, Literal
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Query

from app.auth.dependencies import AdminUser, ensure_allowed_origin
from app.core.db import DbSession
from app.penpals import reports
from app.penpals.router import no_store
from app.penpals.schemas import HandleInput, ReportDetail, ReportList

router = APIRouter(
    prefix="/admin/penpal-reports",
    tags=["admin"],
    dependencies=[Depends(ensure_allowed_origin), Depends(no_store)],
)


@router.get("")
def list_reports(
    db: DbSession,
    admin: AdminUser,
    status: Literal["received", "handled"] = "received",
    page: Annotated[int, Query(ge=1, le=1_000_000)] = 1,
) -> ReportList:
    """개개팅 신고 목록. 새 신고부터 50건씩."""
    return reports.list_reports(db, admin.user_id, status, page)


@router.get("/{report_id}")
def read_report(report_id: UUID, db: DbSession, admin: AdminUser) -> ReportDetail:
    return _found(reports.read_report(db, admin.user_id, report_id))


@router.post("/{report_id}/handle")
def handle(report_id: UUID, data: HandleInput, db: DbSession, admin: AdminUser) -> ReportDetail:
    """처리함으로 바꾼다. isSuspended를 보내면 개개팅 이용을 정지하거나 푼다."""
    return _found(reports.handle(db, admin.user_id, report_id, data))


def _found(report: ReportDetail | None) -> ReportDetail:
    if report is None:
        raise HTTPException(404, "신고를 찾을 수 없어요.")
    return report
