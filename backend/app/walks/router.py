from typing import Annotated
from uuid import UUID

from fastapi import APIRouter, Depends, Query, Response

from app.auth.dependencies import ensure_allowed_origin
from app.core.db import DbSession
from app.users.service import CurrentUserId
from app.walks import safety, service
from app.walks.schemas import (
    JoinInput,
    NoticeInput,
    OpenInput,
    ReportInput,
    TemperInput,
    WalkState,
)


def no_store(response: Response) -> None:
    response.headers["Cache-Control"] = "no-store"


router = APIRouter(
    prefix="/walks",
    tags=["walks"],
    dependencies=[Depends(ensure_allowed_origin), Depends(no_store)],
)


@router.get("")
def get_state(
    pet_id: Annotated[UUID, Query(alias="petId")], db: DbSession, user_id: CurrentUserId
) -> WalkState:
    """강아지의 산책 성향, 신청할 수 있는 모임, 내가 확정된 모임."""
    return service.get_state(db, user_id, pet_id)


@router.put("/temper")
def save_temper(data: TemperInput, db: DbSession, user_id: CurrentUserId) -> WalkState:
    return service.save_temper(db, user_id, data)


@router.post("")
def open_walk(data: OpenInput, db: DbSession, user_id: CurrentUserId) -> WalkState:
    return service.open_walk(db, user_id, data)


@router.post("/{walk_id}/join")
def join(walk_id: UUID, data: JoinInput, db: DbSession, user_id: CurrentUserId) -> WalkState:
    return service.join(db, user_id, walk_id, data)


@router.post("/{walk_id}/leave")
def leave(walk_id: UUID, db: DbSession, user_id: CurrentUserId) -> WalkState:
    """참가자가 자기 참가를 취소한다."""
    return service.leave(db, user_id, walk_id)


@router.post("/{walk_id}/cancel")
def cancel(walk_id: UUID, db: DbSession, user_id: CurrentUserId) -> WalkState:
    """모임장이 모임을 취소한다."""
    return service.cancel(db, user_id, walk_id)


@router.post("/{walk_id}/notices")
def send_notice(
    walk_id: UUID, data: NoticeInput, db: DbSession, user_id: CurrentUserId
) -> WalkState:
    """모임장이 참가자에게 공지한다."""
    return service.send_notice(db, user_id, walk_id, data)


@router.post("/{walk_id}/members/{member_id}/block")
def block(walk_id: UUID, member_id: UUID, db: DbSession, user_id: CurrentUserId) -> WalkState:
    return safety.block(db, user_id, walk_id, member_id)


@router.post("/{walk_id}/members/{member_id}/report")
def report(
    walk_id: UUID, member_id: UUID, data: ReportInput, db: DbSession, user_id: CurrentUserId
) -> WalkState:
    """신고하면 차단도 함께 한다."""
    return safety.report(db, user_id, walk_id, member_id, data)
