from uuid import UUID

from fastapi import APIRouter

from app.core.db import DbSession
from app.product_models import service
from app.product_models.schemas import ProductClothes

router = APIRouter(prefix="/products", tags=["product-models"])


@router.get("/{product_id}/clothes")
def get_clothes(product_id: UUID, db: DbSession) -> ProductClothes:
    """상품의 색상별 3D 옷. 다시 만드는 중이거나 실패했어도 전에 만든 옷이 있으면 함께 보낸다."""
    return service.get_clothes(db, product_id)
