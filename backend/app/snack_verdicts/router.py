from uuid import UUID

from fastapi import APIRouter, Depends

from app.auth.dependencies import ensure_allowed_origin
from app.core.db import DbSession
from app.snack_verdicts import service
from app.snack_verdicts.schemas import ProductSnackVerdict
from app.users.service import CurrentUserId

router = APIRouter(
    prefix="/pets/{pet_id}/snack-verdicts",
    tags=["간식 판정"],
    dependencies=[Depends(ensure_allowed_origin)],
)


@router.get("/{product_id}")
def get_snack_verdict(
    pet_id: UUID, product_id: UUID, db: DbSession, user_id: CurrentUserId
) -> ProductSnackVerdict:
    return service.get_snack_verdict(db, user_id, pet_id, product_id)
