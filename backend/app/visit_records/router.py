from typing import Annotated
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Query, Response
from sqlalchemy.orm import Session

from app.auth.dependencies import (
    CurrentUserStrict,
    ensure_allowed_origin,
    get_current_claims,
    get_current_user_strict,
)
from app.auth.security import AccessTokenClaims
from app.core.ai import AiCallError
from app.core.db import DbSession, engine
from app.users.service import CurrentUserId
from app.visit_records import service
from app.visit_records.form import RECORD_BODY, RecordUpload
from app.visit_records.polish import polish_memo
from app.visit_records.schemas import (
    MyRecordRead,
    PolishInput,
    PolishRead,
    SellerRecordRead,
    VisitRecordRead,
)

router = APIRouter(tags=["미용·숙박 기록"], dependencies=[Depends(ensure_allowed_origin)])
SELLER_RECORD = "/seller/reservations/{reservation_id}/record"
MY_RECORD = "/reservations/{reservation_id}/record"


def get_target(
    reservation_id: UUID, claims: Annotated[AccessTokenClaims, Depends(get_current_claims)]
) -> service.Target:
    """사진이나 AI를 기다리는 동안 DB 연결을 잡지 않게, 로그인과 예약 확인을 먼저 끝내고 닫는다."""
    with Session(engine) as db:
        user = get_current_user_strict(db, claims)
        return service.get_target(db, user.user_id, reservation_id)


TargetDep = Annotated[service.Target, Depends(get_target)]


@router.get(SELLER_RECORD)
def get_seller_record(
    reservation_id: UUID, db: DbSession, user: CurrentUserStrict, response: Response
) -> SellerRecordRead:
    response.headers["Cache-Control"] = "no-store"
    return service.get_seller_record(db, user.user_id, reservation_id)


@router.post(SELLER_RECORD, status_code=201, openapi_extra=RECORD_BODY)
def create_record(target: TargetDep, form: RecordUpload, db: DbSession) -> VisitRecordRead:
    """이용을 마친 예약에 한 번만 남긴다. 사진의 위치 정보는 저장하기 전에 지운다."""
    return service.create_record(db, target, form.data, form.photos)


@router.post(f"{SELLER_RECORD}/polish")
async def polish(_target: TargetDep, data: PolishInput) -> PolishRead:
    """메모만 다듬어 돌려준다. 저장하지 않으므로 사장님이 확인한 뒤 기록으로 보낸다."""
    try:
        return PolishRead(memo=await polish_memo(data.memo))
    except AiCallError as error:
        raise HTTPException(
            503, "지금은 다듬을 수 없어요. 적은 메모 그대로 보낼 수 있어요."
        ) from error


@router.get(MY_RECORD)
def get_record(
    reservation_id: UUID, db: DbSession, user_id: CurrentUserId, response: Response
) -> MyRecordRead | None:
    """가게가 남긴 기록. 없으면 null이다."""
    response.headers["Cache-Control"] = "no-store"
    return service.get_record(db, user_id, reservation_id)


@router.delete(MY_RECORD, status_code=204)
def delete_record(
    reservation_id: UUID,
    record_id: Annotated[UUID, Query(alias="recordId")],
    db: DbSession,
    user_id: CurrentUserId,
) -> None:
    """보호자가 본 기록과 사진을 모두 지운다."""
    service.delete_record(db, user_id, reservation_id, record_id)
