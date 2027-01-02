from uuid import UUID

from fastapi import APIRouter, Depends

from app.auth.dependencies import CurrentUserStrict, ensure_allowed_origin
from app.core.db import DbSession
from app.seller import product_sizes, products_service
from app.seller.product_photos import PRODUCT_BODY, ProductUpload
from app.seller.product_schemas import (
    ProductCreated,
    SaleStatusUpdate,
    SizeReview,
    SizeTableInput,
)
from app.users.service import CurrentUserId

products_router = APIRouter(prefix="/products", dependencies=[Depends(ensure_allowed_origin)])


# 사진을 받는 동안 DB 자리를 잡지 않게, 로그인은 토큰만 보고 db는 form 뒤에 적는다
@products_router.post("", status_code=201, openapi_extra=PRODUCT_BODY)
def create_product(user_id: CurrentUserId, form: ProductUpload, db: DbSession) -> ProductCreated:
    """상품과 사진, 직접 적은 사이즈를 한 번에 저장한다."""
    return products_service.create_product(db, user_id, form)


@products_router.put("/{product_id}/sale-status", status_code=204)
def set_sale_status(
    product_id: UUID, data: SaleStatusUpdate, db: DbSession, user: CurrentUserStrict
) -> None:
    products_service.set_sale_status(db, user.user_id, product_id, data.sale_status)


@products_router.get("/{product_id}/sizes")
def get_sizes(product_id: UUID, db: DbSession, user: CurrentUserStrict) -> SizeReview:
    """AI가 읽은 사이즈와 사진. 옷만 볼 수 있다."""
    return product_sizes.get_review(db, user.user_id, product_id)


@products_router.put("/{product_id}/sizes", status_code=204)
def approve_sizes(
    product_id: UUID, data: SizeTableInput, db: DbSession, user: CurrentUserStrict
) -> None:
    """사진을 보고 확인하거나 직접 적은 사이즈를 저장한다. 이미 저장된 사이즈는 못 고친다."""
    product_sizes.approve_sizes(db, user.user_id, product_id, data)
