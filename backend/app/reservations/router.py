from fastapi import APIRouter, Depends

from app.auth.dependencies import ensure_allowed_origin
from app.core.db import DbSession
from app.reservations import service
from app.reservations.schemas import ReservationCreate, ReservationRead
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
