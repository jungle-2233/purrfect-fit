from typing import Annotated, Literal
from uuid import UUID

from fastapi import APIRouter, Depends, Query

from app.auth.dependencies import CurrentUserStrict, ensure_allowed_origin
from app.consults import seller_service as service
from app.consults import vets
from app.consults.schemas import AnswerCreate, HospitalCreate, VetConsultRead
from app.core.db import DbSession

router = APIRouter(
    prefix="/seller/consults", tags=["AI 건강 상담"], dependencies=[Depends(ensure_allowed_origin)]
)


@router.get("")
def list_consults(
    db: DbSession,
    user: CurrentUserStrict,
    view: Literal["open", "mine"],
    limit: Annotated[int, Query(ge=1, le=50)] = 20,
    offset: Annotated[int, Query(ge=0)] = 0,
) -> list[VetConsultRead]:
    """open은 지금 맡을 수 있는 상담, mine은 우리 병원이 맡았거나 답한 상담이다."""
    read = service.list_open if view == "open" else service.list_mine
    return read(db, user.user_id, limit, offset)


@router.post("/hospital", status_code=204)
def open_hospital(data: HospitalCreate, db: DbSession, user: CurrentUserStrict) -> None:
    """병원으로 입점한다. 가게가 없는 판매자 계정만 할 수 있다."""
    vets.open_hospital(db, user.user_id, data)


@router.post("/{consult_id}/claim")
def claim(consult_id: UUID, db: DbSession, user: CurrentUserStrict) -> VetConsultRead:
    """맡으면 5시간 동안 우리 병원만 답할 수 있다."""
    return service.claim(db, user.user_id, consult_id)


@router.post("/{consult_id}/answer")
def answer(
    consult_id: UUID, data: AnswerCreate, db: DbSession, user: CurrentUserStrict
) -> VetConsultRead:
    return service.answer(db, user.user_id, consult_id, data.answer)


@router.post("/{consult_id}/follow-up-answer")
def answer_follow_up(
    consult_id: UUID, data: AnswerCreate, db: DbSession, user: CurrentUserStrict
) -> VetConsultRead:
    return service.answer_follow_up(db, user.user_id, consult_id, data.answer)
