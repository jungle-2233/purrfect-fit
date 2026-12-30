from uuid import UUID

from fastapi import APIRouter, Depends

from app.auth.dependencies import ensure_allowed_origin
from app.core.db import DbSession
from app.places import quotes
from app.places.schemas import QuoteRead, QuoteRequest
from app.users.service import CurrentUserId

router = APIRouter(prefix="/places", tags=["업체"], dependencies=[Depends(ensure_allowed_origin)])


@router.post("/{place_id}/quote")
def get_quote(
    place_id: UUID, data: QuoteRequest, db: DbSession, user_id: CurrentUserId
) -> QuoteRead:
    """우리 아이의 예상 금액과 소요 시간. 저장하거나 자리를 잡지 않는다."""
    return quotes.get_quote(db, user_id, place_id, data)
