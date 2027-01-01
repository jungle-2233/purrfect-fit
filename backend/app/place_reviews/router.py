from typing import Annotated
from uuid import UUID

from fastapi import APIRouter, Depends, Query, Response

from app.auth.dependencies import CurrentUserStrict, ensure_allowed_origin
from app.core.db import DbSession
from app.place_reviews import service
from app.place_reviews.schemas import (
    MyReview,
    MyReviews,
    PlaceReviews,
    ReviewCreate,
    ReviewSort,
    ServiceType,
)
from app.users.service import CurrentUserId

router = APIRouter(tags=["업체 이용 후기"])
Page = Annotated[int, Query(ge=1, le=2147483647)]
PageSize = Annotated[int, Query(alias="pageSize", ge=1, le=100)]


@router.post(
    "/reservations/{reservation_id}/review",
    status_code=201,
    dependencies=[Depends(ensure_allowed_origin)],
)
def create_review(
    reservation_id: UUID, data: ReviewCreate, db: DbSession, user_id: CurrentUserId
) -> MyReview:
    return service.create_review(db, user_id, reservation_id, data)


@router.get("/me/place-reviews")
def my_reviews(
    db: DbSession,
    user_id: CurrentUserId,
    response: Response,
    service_type: Annotated[ServiceType | None, Query(alias="serviceType")] = None,
) -> MyReviews:
    response.headers["Cache-Control"] = "no-store"
    return service.my_reviews(db, user_id, service_type)


@router.get("/places/{place_id}/reviews")
def public_reviews(
    place_id: UUID,
    db: DbSession,
    sort: ReviewSort = "recent",
    page: Page = 1,
    page_size: PageSize = 10,
) -> PlaceReviews:
    return service.place_reviews(db, place_id, sort, page, page_size)


@router.get("/seller/places/{place_id}/reviews")
def seller_reviews(
    place_id: UUID,
    db: DbSession,
    user: CurrentUserStrict,
    response: Response,
    sort: ReviewSort = "recent",
    page: Page = 1,
    page_size: PageSize = 10,
) -> PlaceReviews:
    response.headers["Cache-Control"] = "no-store"
    return service.place_reviews(db, place_id, sort, page, page_size, seller_id=user.user_id)
