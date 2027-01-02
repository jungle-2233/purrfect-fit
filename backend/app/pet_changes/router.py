from typing import Annotated
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Query
from psycopg import Error as PostgresError
from pydantic_ai.conversation_store import ConversationConflict

from app.auth.dependencies import ensure_allowed_origin
from app.core.db import DbSession
from app.pet_agent.runtime.conversation import load_chat
from app.pet_changes import recheck as rechecks
from app.pet_changes import service
from app.pet_changes.schemas import (
    ChangeInput,
    ChangesRead,
    FollowUpRead,
    RecheckInput,
    RecheckRead,
    SaveInput,
    SaveResult,
    VoidInput,
)
from app.users.service import CurrentUserId

router = APIRouter(
    prefix="/pets/{pet_id}",
    tags=["pets"],
    dependencies=[Depends(ensure_allowed_origin)],
)


@router.get("/changes")
def read_changes(
    pet_id: UUID,
    db: DbSession,
    user_id: CurrentUserId,
    session_id: Annotated[UUID, Query(alias="sessionId")],
) -> ChangesRead:
    return service.read_changes(db, user_id, pet_id, session_id)


@router.get("/follow-up")
def read_follow_up(pet_id: UUID, db: DbSession, user_id: CurrentUserId) -> FollowUpRead | None:
    """첫 화면에서 다시 물어볼 몸무게 변화 하나. 없으면 null이다."""
    return service.find_follow_up(db, user_id, pet_id)


@router.post("/changes", status_code=201)
def add_change(
    pet_id: UUID, data: ChangeInput, db: DbSession, user_id: CurrentUserId
) -> ChangesRead:
    """이번 대화의 판정에만 적용한다."""
    return service.add_change(db, user_id, pet_id, data)


@router.post("/changes/save")
def save_changes(
    pet_id: UUID, data: SaveInput, db: DbSession, user_id: CurrentUserId
) -> list[SaveResult]:
    """보호자가 체크한 변화를 프로필에 저장한다. 항목마다 성공과 실패를 알려 준다."""
    return service.save_changes(db, user_id, pet_id, data)


@router.post("/changes/{change_id}/void")
def void_change(
    pet_id: UUID, change_id: UUID, data: VoidInput, db: DbSession, user_id: CurrentUserId
) -> ChangesRead:
    """잘못 말한 변화를 무효로 한다."""
    return service.void_change(db, user_id, pet_id, change_id, data)


async def _in_open_chat(
    pet_id: UUID, data: RecheckInput, user_id: CurrentUserId
) -> RecheckInput:
    """이어지고 있는 대화인지 채팅과 같은 기준으로 확인한다. 아니면 404로 답한다.

    모르는 대화를 저장된 프로필로 판정하면 방금 말한 알레르기를 놓친 채 안전하다고 답할 수 있다.
    """
    if data.session_id is not None:
        try:
            await load_chat(user_id, pet_id, data.session_id)
        except ConversationConflict as error:
            raise HTTPException(
                409, "다른 요청으로 대화가 바뀌었어요. 다시 확인해 주세요."
            ) from error
        except PostgresError as error:
            raise HTTPException(
                503, "대화를 불러오지 못했어요. 잠시 후 다시 확인해 주세요."
            ) from error
    return data


@router.post("/recheck")
def recheck(
    pet_id: UUID,
    data: Annotated[RecheckInput, Depends(_in_open_chat)],
    db: DbSession,
    user_id: CurrentUserId,
) -> RecheckRead:
    """장바구니 상품과 최근 구매를 이 대화에서 말한 변화까지 넣어 다시 판정한다."""
    return rechecks.recheck(db, user_id, pet_id, data)
