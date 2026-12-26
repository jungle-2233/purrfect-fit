from uuid import UUID

from fastapi import APIRouter, Depends

from app.auth.dependencies import ensure_allowed_origin
from app.core.db import DbSession
from app.size_verdicts import service
from app.size_verdicts.schemas import ProductSizeVerdict
from app.users.service import CurrentUserId

router = APIRouter(
    prefix="/pets/{pet_id}/size-verdicts",
    tags=["사이즈 판정"],
    dependencies=[Depends(ensure_allowed_origin)],
)


@router.get("/{product_id}")
def get_size_verdict(
    pet_id: UUID, product_id: UUID, db: DbSession, user_id: CurrentUserId
) -> ProductSizeVerdict:
    return service.get_size_verdict(db, user_id, pet_id, product_id)
