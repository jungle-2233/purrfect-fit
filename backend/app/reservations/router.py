from uuid import UUID

from fastapi import APIRouter, Depends, Response

from app.auth.dependencies import CurrentUserStrict, ensure_allowed_origin
from app.core.db import DbSession
from app.reservations import history, service
from app.reservations.schemas import (
    ReservationCreate,
    ReservationDetail,
    ReservationRead,
    ReservationSummary,
    SellerStatusRead,
    SellerStatusUpdate,
)
from app.users.service import CurrentUserId

router = APIRouter(
    prefix="/reservations",
    tags=["예약"],
    dependencies=[Depends(ensure_allowed_origin)],
)


@router.post("", status_code=201)
def create_reservation(
    data: ReservationCreate, db: DbSession, user_id: CurrentUserId
) -> ReservationRead:
    return service.create_reservation(db, user_id, data)


@router.get("")
def list_reservations(
    db: DbSession, user_id: CurrentUserId, response: Response
) -> list[ReservationSummary]:
    response.headers["Cache-Control"] = "no-store"
    return history.list_reservations(db, user_id)


@router.get("/{reservation_id}")
def get_reservation(
    reservation_id: UUID, db: DbSession, user_id: CurrentUserId, response: Response
) -> ReservationDetail:
    response.headers["Cache-Control"] = "no-store"
    return history.get_reservation(db, user_id, reservation_id)


@router.patch("/{reservation_id}/cancel")
def cancel_reservation(
    reservation_id: UUID, db: DbSession, user_id: CurrentUserId
) -> ReservationDetail:
    return history.cancel_reservation(db, user_id, reservation_id)


seller_router = APIRouter(
    prefix="/seller/reservations", tags=["예약"], dependencies=[Depends(ensure_allowed_origin)]
)


@seller_router.get("")
def list_seller_reservations(
    db: DbSession, user: CurrentUserStrict, response: Response
) -> list[ReservationSummary]:
    response.headers["Cache-Control"] = "no-store"
    return history.list_seller_reservations(db, user.user_id)


@seller_router.get("/{reservation_id}")
def get_seller_reservation(
    reservation_id: UUID, db: DbSession, user: CurrentUserStrict, response: Response
) -> ReservationDetail:
    response.headers["Cache-Control"] = "no-store"
    return history.get_seller_reservation(db, user.user_id, reservation_id)


@seller_router.patch("/{reservation_id}/status")
def change_status(
    reservation_id: UUID, data: SellerStatusUpdate, db: DbSession, user: CurrentUserStrict
) -> SellerStatusRead:
    return service.change_status(db, user.user_id, reservation_id, data)
