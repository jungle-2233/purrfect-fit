from typing import Annotated
from uuid import UUID

from fastapi import APIRouter, Depends, Path, Query

from app.auth.dependencies import ensure_allowed_origin
from app.core.db import DbSession
from app.core.images import IMAGE_BODY, ImageUpload
from app.reviews import service
from app.reviews.schemas import ReviewCreate, ReviewList, ReviewRead, ReviewUpdate
from app.users.service import CurrentUserId

router = APIRouter(tags=["reviews"], dependencies=[Depends(ensure_allowed_origin)])


@router.get("/products/{product_id}/reviews")
def list_product_reviews(
    product_id: UUID,
    db: DbSession,
    limit: Annotated[int, Query(ge=1, le=100)] = 20,
    offset: Annotated[int, Query(ge=0)] = 0,
) -> ReviewList:
    """상품의 후기를 최신순으로 준다. 로그인하지 않아도 볼 수 있다."""
    return service.list_product_reviews(db, product_id, limit, offset)


@router.get("/reviews/me")
def list_my_reviews(db: DbSession, user_id: CurrentUserId) -> list[ReviewRead]:
    return service.list_my_reviews(db, user_id)


@router.post("/reviews", status_code=201)
def create_review(data: ReviewCreate, db: DbSession, user_id: CurrentUserId) -> ReviewRead:
    return service.create_review(db, user_id, data)


@router.patch("/reviews/{review_id}")
def update_review(
    review_id: UUID, data: ReviewUpdate, db: DbSession, user_id: CurrentUserId
) -> ReviewRead:
    return service.update_review(db, user_id, review_id, data)


@router.delete("/reviews/{review_id}", status_code=204)
def delete_review(review_id: UUID, db: DbSession, user_id: CurrentUserId) -> None:
    service.delete_review(db, user_id, review_id)


@router.post("/reviews/{review_id}/images", status_code=201, openapi_extra=IMAGE_BODY)
def add_image(
    review_id: UUID, db: DbSession, user_id: CurrentUserId, image: ImageUpload
) -> ReviewRead:
    """후기에 사진 한 장을 더한다. 5장까지 올릴 수 있다."""
    return service.add_image(db, user_id, review_id, image)


@router.delete("/reviews/{review_id}/images/{position}")
def remove_image(
    review_id: UUID, position: Annotated[int, Path(ge=0)], db: DbSession, user_id: CurrentUserId
) -> ReviewRead:
    """후기의 사진 한 장을 지운다. position은 imageUrls에서의 자리(0부터)다."""
    return service.remove_image(db, user_id, review_id, position)
