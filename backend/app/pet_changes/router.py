from typing import Annotated
from uuid import UUID

from fastapi import APIRouter, Depends, Query

from app.auth.dependencies import ensure_allowed_origin
from app.core.db import DbSession
from app.pet_changes import service
from app.pet_changes.schemas import ChangeInput, ChangesRead, SaveInput, SaveResult, VoidInput
from app.users.service import CurrentUserId

router = APIRouter(
    prefix="/pets/{pet_id}/changes",
    tags=["pets"],
    dependencies=[Depends(ensure_allowed_origin)],
)


@router.get("")
def read_changes(
    pet_id: UUID,
    db: DbSession,
    user_id: CurrentUserId,
    session_id: Annotated[UUID, Query(alias="sessionId")],
) -> ChangesRead:
    return service.read_changes(db, user_id, pet_id, session_id)


@router.post("", status_code=201)
def add_change(
    pet_id: UUID, data: ChangeInput, db: DbSession, user_id: CurrentUserId
) -> ChangesRead:
    """이번 대화의 판정에만 적용한다."""
    return service.add_change(db, user_id, pet_id, data)


@router.post("/save")
def save_changes(
    pet_id: UUID, data: SaveInput, db: DbSession, user_id: CurrentUserId
) -> list[SaveResult]:
    """보호자가 체크한 변화를 프로필에 저장한다. 항목마다 성공과 실패를 알려 준다."""
    return service.save_changes(db, user_id, pet_id, data)


@router.post("/{change_id}/void")
def void_change(
    pet_id: UUID, change_id: UUID, data: VoidInput, db: DbSession, user_id: CurrentUserId
) -> ChangesRead:
    """잘못 말한 변화를 무효로 한다."""
    return service.void_change(db, user_id, pet_id, change_id, data)
