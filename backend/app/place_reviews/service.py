from decimal import ROUND_HALF_UP, Decimal
from uuid import UUID

from fastapi import HTTPException
from sqlalchemy import func, select
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.orm import Session

from app.pets.models import Pet
from app.place_reviews.models import PlaceReview
from app.place_reviews.schemas import (
    MyReview,
    MyReviews,
    PlaceReviews,
    PublicReview,
    ReviewCreate,
    ReviewSort,
    ServiceType,
)
from app.places.models import Place, PlaceService
from app.reservations.models import Reservation
from app.seller.models import SellerStore

_DEMO_PLACE = (
    Place.is_demo.is_(True),
    ~Place.categories.contains(["hospital"]),
    Place.categories.contains(["grooming"]) | Place.categories.contains(["hotel"]),
)
_RECENT = (PlaceReview.created_at.desc(), PlaceReview.id.desc())
_PUBLIC_COLUMNS = (
    PlaceReview.id.label("place_review_id"),
    func.coalesce(Reservation.quote_snapshot["serviceName"].astext, PlaceService.name).label(
        "service_name"
    ),
    PlaceService.service_type,
    PlaceReview.rating,
    PlaceReview.content,
    PlaceReview.created_at,
)


def _my_reviews(user_id: UUID):
    return (
        select(
            *_PUBLIC_COLUMNS,
            Reservation.id.label("reservation_id"),
            Place.id.label("place_id"),
            Place.name.label("place_name"),
            Pet.name.label("pet_name"),
        )
        .select_from(PlaceReview)
        .join(Reservation, Reservation.id == PlaceReview.reservation_id)
        .join(PlaceService, PlaceService.id == Reservation.service_id)
        .join(Place, Place.id == PlaceService.place_id)
        .join(Pet, Pet.id == Reservation.pet_id)
        .where(Reservation.user_id == user_id, *_DEMO_PLACE)
    )


def create_review(db: Session, user_id: UUID, reservation_id: UUID, data: ReviewCreate) -> MyReview:
    status = db.scalar(
        select(Reservation.status)
        .join(PlaceService, Reservation.service_id == PlaceService.id)
        .join(Place, Place.id == PlaceService.place_id)
        .where(Reservation.id == reservation_id, Reservation.user_id == user_id, *_DEMO_PLACE)
    )
    if status is None:
        raise HTTPException(404, "예약을 찾을 수 없습니다.")
    if status != "completed":
        raise HTTPException(409, "이용 완료된 예약에만 후기를 작성할 수 있습니다.")

    # 동시 요청도 예약별 고유 제약으로 처리한다. 다른 DB 오류는 중복으로 처리하지 않는다.
    review_id = db.scalar(
        insert(PlaceReview)
        .values(reservation_id=reservation_id, rating=data.rating, content=data.content)
        .on_conflict_do_nothing(index_elements=[PlaceReview.reservation_id])
        .returning(PlaceReview.id)
    )
    if review_id is None:
        raise HTTPException(409, "이미 후기를 작성한 예약입니다.")
    review = MyReview.model_validate(
        db.execute(_my_reviews(user_id).where(PlaceReview.id == review_id)).one()
    )
    db.commit()
    return review


def my_reviews(db: Session, user_id: UUID, service_type: ServiceType | None) -> MyReviews:
    stmt = _my_reviews(user_id).order_by(*_RECENT)
    if service_type:
        stmt = stmt.where(PlaceService.service_type == service_type)
    reviews = [MyReview.model_validate(row) for row in db.execute(stmt)]
    return MyReviews(review_count=len(reviews), reviews=reviews)


def place_reviews(
    db: Session,
    place_id: UUID,
    sort: ReviewSort,
    page: int,
    page_size: int,
    *,
    seller_id: UUID | None = None,
) -> PlaceReviews:
    place = select(Place.id).where(Place.id == place_id, *_DEMO_PLACE)
    if seller_id is None:
        place = place.where(Place.is_active.is_(True))
    else:
        place = place.join(SellerStore, SellerStore.id == Place.store_id).where(
            SellerStore.user_id == seller_id
        )
    if db.scalar(place) is None:
        raise HTTPException(404, "업체를 찾을 수 없습니다.")

    # 공개·판매자 조회에는 보호자와 반려견 정보를 가져오지 않는다.
    stmt = (
        select(*_PUBLIC_COLUMNS)
        .select_from(PlaceReview)
        .join(Reservation, Reservation.id == PlaceReview.reservation_id)
        .join(PlaceService, PlaceService.id == Reservation.service_id)
        .where(PlaceService.place_id == place_id)
    )
    counts = stmt.with_only_columns(PlaceReview.rating, func.count()).group_by(PlaceReview.rating)
    distribution = dict.fromkeys(range(1, 6), 0)
    distribution.update(db.execute(counts).all())
    total = sum(distribution.values())
    points = sum(stars * count for stars, count in distribution.items())

    if sort == "high":
        stmt = stmt.order_by(PlaceReview.rating.desc())
    elif sort == "low":
        stmt = stmt.order_by(PlaceReview.rating.asc())
    rows = db.execute(stmt.order_by(*_RECENT).offset((page - 1) * page_size).limit(page_size))
    average = None
    if total:
        average = float((Decimal(points) / total).quantize(Decimal("0.1"), rounding=ROUND_HALF_UP))
    return PlaceReviews(
        place_id=place_id,
        average_rating=average,
        review_count=total,
        rating_distribution=distribution,
        page=page,
        page_size=page_size,
        reviews=[PublicReview.model_validate(row) for row in rows],
    )
