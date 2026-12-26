from typing import Annotated
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy import select

from app.auth.dependencies import CurrentUserStrict, ensure_allowed_origin
from app.core.db import DbSession
from app.seller import reviews_service
from app.seller.models import SellerStore
from app.seller.reviews_schemas import (
    ReplyReviewRequest,
    SellerReviewItemSchema,
    SellerReviewListResponse,
)


def _require_seller_store(
    db: DbSession,
    user: CurrentUserStrict,
) -> SellerStore:
    store = db.scalar(select(SellerStore).where(SellerStore.user_id == user.user_id))
    if store is None:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="판매자 권한이 필요한 페이지입니다.",
        )
    return store


StoreDep = Annotated[SellerStore, Depends(_require_seller_store)]

reviews_router = APIRouter()


@reviews_router.get("/reviews", response_model=SellerReviewListResponse)
def list_reviews(db: DbSession, store: StoreDep) -> SellerReviewListResponse:
    return reviews_service.get_seller_reviews(db, store.id)


@reviews_router.post(
    "/reviews/{review_id}/reply",
    response_model=SellerReviewItemSchema,
    dependencies=[Depends(ensure_allowed_origin)],
)
def reply_review(
    review_id: UUID,
    payload: ReplyReviewRequest,
    db: DbSession,
    store: StoreDep,
) -> SellerReviewItemSchema:
    return reviews_service.reply_review(db, review_id, payload, store.id)
