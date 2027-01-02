from typing import Annotated
from uuid import UUID

from fastapi import APIRouter, Depends
from sqlalchemy.orm import Session

from app.auth.dependencies import ensure_allowed_origin
from app.consults import service, vets
from app.consults.reading import Reading, read_question
from app.consults.schemas import (
    ConsultCreate,
    ConsultRead,
    FollowUpCreate,
    RegularVetUpdate,
    VetRead,
)
from app.core.db import DbSession, engine
from app.users.service import CurrentUserId

router = APIRouter(
    prefix="/consults", tags=["AI 건강 상담"], dependencies=[Depends(ensure_allowed_origin)]
)


@router.get("/vets")
def list_vets(db: DbSession, user_id: CurrentUserId) -> list[VetRead]:
    """단골로 고를 수 있는 병원. 내 단골은 isRegular가 참이다."""
    return vets.list_vets(db, user_id)


@router.put("/regular-vet", status_code=204)
def set_regular_vet(data: RegularVetUpdate, db: DbSession, user_id: CurrentUserId) -> None:
    """단골은 1곳이라 다시 고르면 바뀐다. 이미 보낸 상담은 그대로다."""
    vets.set_regular(db, user_id, data.place_id)


@router.delete("/regular-vet", status_code=204)
def remove_regular_vet(db: DbSession, user_id: CurrentUserId) -> None:
    vets.remove_regular(db, user_id)


@router.get("")
def list_consults(db: DbSession, user_id: CurrentUserId) -> list[ConsultRead]:
    """수의사에게 보낸 내 상담. 최신순이다."""
    return service.list_sent(db, user_id)


def check_briefly(data: ConsultCreate, user_id: CurrentUserId) -> bool:
    """LLM을 기다리는 동안 DB 연결을 잡지 않게, 확인을 먼저 끝내고 닫는다."""
    with Session(engine) as db:
        return service.needs_reading(db, user_id, data)


async def read_if_new(
    data: ConsultCreate,
    user_id: CurrentUserId,
    is_new: Annotated[bool, Depends(check_briefly)],
) -> Reading | None:
    # 이미 답한 질문은 저장된 상담을 돌려주므로 다시 읽지 않는다
    return await read_question(data, user_id) if is_new else None


@router.post("", status_code=201)
def ask(
    data: ConsultCreate,
    # LLM을 기다리는 동안 DB 연결을 잡지 않게 db보다 앞에 둔다
    reading: Annotated[Reading | None, Depends(read_if_new)],
    db: DbSession,
    user_id: CurrentUserId,
) -> ConsultRead:
    """검토한 자료로 먼저 답한다. 증상을 덧붙일 때는 앞의 말까지 이어 붙여 새 번호로 보낸다."""
    return service.ask(db, user_id, data, reading)


@router.post("/{consult_id}/send")
def send(consult_id: UUID, db: DbSession, user_id: CurrentUserId) -> ConsultRead:
    """수의사에게 보낸다. 단골이 있으면 5시간 동안 단골만 맡을 수 있다."""
    return service.send(db, user_id, consult_id)


@router.post("/{consult_id}/open")
def open_to_all(consult_id: UUID, db: DbSession, user_id: CurrentUserId) -> ConsultRead:
    """다른 수의사에게도 바로 물어본다."""
    return service.open_to_all(db, user_id, consult_id)


@router.post("/{consult_id}/follow-up")
def follow_up(
    consult_id: UUID, data: FollowUpCreate, db: DbSession, user_id: CurrentUserId
) -> ConsultRead:
    """답변을 받은 뒤 7일 안에 한 번만 더 물을 수 있다."""
    return service.follow_up(db, user_id, consult_id, data.question)


@router.delete("/{consult_id}", status_code=204)
def remove(consult_id: UUID, db: DbSession, user_id: CurrentUserId) -> None:
    """수의사가 맡기 전까지만 지울 수 있다."""
    service.remove(db, user_id, consult_id)
