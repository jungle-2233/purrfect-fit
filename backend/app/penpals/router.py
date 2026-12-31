from uuid import UUID

from fastapi import APIRouter, Depends, Response

from app.auth.dependencies import ensure_allowed_origin
from app.core.db import DbSession
from app.penpals import endings, service
from app.penpals.schemas import (
    FirstLetterInput,
    JoinInput,
    LetterInput,
    LetterRead,
    PenpalState,
    ReadInput,
    ReportInput,
    UnreadRead,
)
from app.users.service import CurrentUserId


def no_store(response: Response) -> None:
    response.headers["Cache-Control"] = "no-store"


router = APIRouter(
    prefix="/penpals",
    tags=["penpals"],
    dependencies=[Depends(ensure_allowed_origin), Depends(no_store)],
)


@router.get("")
def get_state(db: DbSession, user_id: CurrentUserId) -> PenpalState:
    """개개팅 상태 전체. 보이는 상대를 더 만날 수 없으면 다른 상대로 바꿔 준다."""
    return service.get_state(db, user_id)


@router.get("/unread")
def has_unread(db: DbSession, user_id: CurrentUserId) -> UnreadRead:
    """헤더의 빨간 점을 보여 줄지."""
    return service.has_unread(db, user_id)


@router.post("")
def write_first(data: FirstLetterInput, db: DbSession, user_id: CurrentUserId) -> PenpalState:
    return service.write_first(db, user_id, data)


@router.post("/join")
def join(data: JoinInput, db: DbSession, user_id: CurrentUserId) -> PenpalState:
    return service.join(db, user_id, data)


@router.post("/leave")
def leave(db: DbSession, user_id: CurrentUserId) -> PenpalState:
    """새 연결만 멈춘다. 하던 펜팔은 남는다."""
    return service.leave(db, user_id)


@router.post("/redraw")
def redraw(db: DbSession, user_id: CurrentUserId) -> PenpalState:
    return service.redraw(db, user_id)


@router.get("/{penpal_id}/letters")
def list_letters(penpal_id: UUID, db: DbSession, user_id: CurrentUserId) -> list[LetterRead]:
    return service.list_letters(db, user_id, penpal_id)


@router.post("/{penpal_id}/letters")
def reply(
    penpal_id: UUID, data: LetterInput, db: DbSession, user_id: CurrentUserId
) -> LetterRead:
    return service.reply(db, user_id, penpal_id, data)


@router.patch("/{penpal_id}/read", status_code=204)
def mark_read(penpal_id: UUID, data: ReadInput, db: DbSession, user_id: CurrentUserId) -> None:
    """보낸 번호의 편지까지 읽은 것으로 바꾼다."""
    service.mark_read(db, user_id, penpal_id, data.letter_id)


@router.post("/{penpal_id}/end")
def end(penpal_id: UUID, db: DbSession, user_id: CurrentUserId) -> PenpalState:
    """펜팔을 마친다. 답장 전인 받은 첫 편지면 거절이 된다."""
    return endings.end(db, user_id, penpal_id)


@router.post("/{penpal_id}/block")
def block(penpal_id: UUID, db: DbSession, user_id: CurrentUserId) -> PenpalState:
    return endings.block(db, user_id, penpal_id)


@router.post("/{penpal_id}/report")
def report(
    penpal_id: UUID, data: ReportInput, db: DbSession, user_id: CurrentUserId
) -> PenpalState:
    return endings.report(db, user_id, penpal_id, data)
