from uuid import UUID

from fastapi import APIRouter, Depends, Response

from app.auth.dependencies import ensure_allowed_origin
from app.core.db import DbSession
from app.reservations import history, service
from app.reservations.schemas import (
    ReservationCreate,
    ReservationDetail,
    ReservationRead,
    ReservationSummary,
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
