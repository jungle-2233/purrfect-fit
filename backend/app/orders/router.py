from fastapi import APIRouter

from app.core.db import DbSession
from app.orders import service
from app.orders.schemas import PurchaseRead
from app.users.service import CurrentUserId

router = APIRouter(prefix="/orders", tags=["orders"])


@router.get("/me")
def list_my_purchases(db: DbSession, user_id: CurrentUserId) -> list[PurchaseRead]:
    return service.list_purchases(db, user_id)
