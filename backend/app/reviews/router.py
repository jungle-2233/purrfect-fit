from typing import Annotated
from uuid import UUID

from fastapi import APIRouter, BackgroundTasks, Depends, Query, Request
from sqlalchemy.orm import Session

from app.auth.dependencies import ensure_allowed_origin, get_current_claims
from app.core.db import DbSession
from app.core.images import IMAGE_BODY, ImageUpload
from app.pets import service as pets_service
from app.reviews import ai, service, summary
from app.reviews.schemas import (
    ReviewCreate,
    ReviewList,
    ReviewRead,
    ReviewSummaryRead,
    ReviewUpdate,
)
from app.users.service import CurrentUserId

router = APIRouter(tags=["reviews"], dependencies=[Depends(ensure_allowed_origin)])


@router.get("/products/{product_id}/reviews")
def list_product_reviews(
    product_id: UUID,
    request: Request,
    db: DbSession,
    limit: Annotated[int, Query(ge=1, le=100)] = 20,
    offset: Annotated[int, Query(ge=0)] = 0,
    pet_id: Annotated[UUID | None, Query(alias="petId")] = None,
) -> ReviewList:
    """상품의 후기를 최신순으로 준다. 로그인하지 않아도 볼 수 있다.

    petId를 보내면 그 강아지와 가까운 아이의 후기를 앞에 둔다. 이때는 로그인해야 한다.
    """
    pet = None
    if pet_id is not None:
        pet = pets_service.get_pet(db, get_current_claims(request).user_id, pet_id)
    return service.list_product_reviews(db, product_id, limit, offset, pet)


@router.get("/products/{product_id}/review-summary")
def read_review_summary(
    product_id: UUID,
    db: DbSession,
    user_id: CurrentUserId,
    pet_id: Annotated[UUID, Query(alias="petId")],
) -> ReviewSummaryRead:
    """그 강아지와 비슷한 아이들의 후기를 세어 준다. 요약 글은 저장된 것이 있을 때만 준다."""
    return summary.read_summary(db, user_id, product_id, pet_id)


@router.post("/products/{product_id}/review-summary")
async def create_review_summary(
    product_id: UUID,
    user_id: CurrentUserId,
    pet_id: Annotated[UUID, Query(alias="petId")],
) -> ReviewSummaryRead:
    """요약 글이 없으면 AI로 만들어 저장하고, 조회와 같은 형식으로 준다.

    AI가 실패해도 에러가 아니라 pros가 null인 요약을 준다. DbSession을 쓰지 않아
    AI를 기다리는 동안 DB 연결을 붙잡지 않는다.
    """
    return await ai.create_summary(user_id, product_id, pet_id)


@router.get("/reviews/me")
def list_my_reviews(db: DbSession, user_id: CurrentUserId) -> list[ReviewRead]:
    return service.list_my_reviews(db, user_id)


@router.post("/reviews", status_code=201)
def create_review(
    data: ReviewCreate, db: DbSession, user_id: CurrentUserId, background: BackgroundTasks
) -> ReviewRead:
    review = service.create_review(db, user_id, data)
    _extract_later(background, db, review)
    return review


@router.patch("/reviews/{review_id}")
def update_review(
    review_id: UUID,
    data: ReviewUpdate,
    db: DbSession,
    user_id: CurrentUserId,
    background: BackgroundTasks,
) -> ReviewRead:
    review = service.update_review(db, user_id, review_id, data)
    _extract_later(background, db, review)
    return review


@router.delete("/reviews/{review_id}", status_code=204)
def delete_review(review_id: UUID, db: DbSession, user_id: CurrentUserId) -> None:
    service.delete_review(db, user_id, review_id)


@router.post("/reviews/{review_id}/images", status_code=201, openapi_extra=IMAGE_BODY)
def add_image(
    review_id: UUID, db: DbSession, user_id: CurrentUserId, image: ImageUpload
) -> ReviewRead:
    """후기에 사진 한 장을 더한다. 5장까지 올릴 수 있다."""
    return service.add_image(db, user_id, review_id, image)


@router.delete("/reviews/{review_id}/images/{image_id}")
def remove_image(
    review_id: UUID, image_id: UUID, db: DbSession, user_id: CurrentUserId
) -> ReviewRead:
    """후기의 사진 한 장을 지운다. image_id는 응답 imageIds의 사진 번호다."""
    return service.remove_image(db, user_id, review_id, image_id)


def _extract_later(background: BackgroundTasks, db: Session, review: ReviewRead) -> None:
    """응답을 보낸 뒤 후기 글에서 속성을 뽑는다. 보호자는 AI를 기다리지 않는다."""
    if review.content and review.aspects is None:
        # 요청의 DB 세션은 뒤에 도는 일까지 끝나야 닫힌다. AI를 기다리기 전에 연결을 돌려준다
        db.commit()
        background.add_task(ai.extract_review, review.review_id)
