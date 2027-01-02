from typing import Annotated
from uuid import UUID

from fastapi import APIRouter, Depends

from app.auth.dependencies import (
    CurrentUserStrict,
    ensure_allowed_origin,
    get_current_claims,
    get_current_user_strict,
)
from app.auth.security import AccessTokenClaims
from app.core.db import DbSession
from app.seller import product_features, product_sizes, products_service
from app.seller.product_photos import PRODUCT_BODY, ProductUpload
from app.seller.product_schemas import (
    ProductChoices,
    ProductCreated,
    SaleStatusUpdate,
    SizeReview,
    SizeTableInput,
    StockUpdate,
)

products_router = APIRouter(prefix="/products", dependencies=[Depends(ensure_allowed_origin)])


@products_router.get("/choices")
def get_choices(db: DbSession, _: CurrentUserStrict) -> ProductChoices:
    """상품 등록 화면에서 고를 카테고리와 특징"""
    return product_features.read_choices(db)


# 사진을 받는 동안 DB 자리를 잡지 않게, 토큰만 먼저 보고 세션은 사진을 다 받은 뒤 확인한다
@products_router.post("", status_code=201, openapi_extra=PRODUCT_BODY)
def create_product(
    claims: Annotated[AccessTokenClaims, Depends(get_current_claims)],
    form: ProductUpload,
    db: DbSession,
) -> ProductCreated:
    """상품과 사진, 직접 적은 사이즈를 한 번에 저장한다."""
    user = get_current_user_strict(db, claims)
    return products_service.create_product(db, user.user_id, form)


@products_router.put("/{product_id}/sale-status", status_code=204)
def set_sale_status(
    product_id: UUID, data: SaleStatusUpdate, db: DbSession, user: CurrentUserStrict
) -> None:
    products_service.set_sale_status(db, user.user_id, product_id, data.sale_status)


@products_router.put("/{product_id}/options/{option_id}/stock", status_code=204)
def set_stock(
    product_id: UUID, option_id: UUID, data: StockUpdate, db: DbSession, user: CurrentUserStrict
) -> None:
    """옵션 하나의 재고를 고친다. 화면을 연 뒤 재고가 바뀌었으면 409를 보낸다."""
    products_service.set_stock(db, user.user_id, product_id, option_id, data)


@products_router.get("/{product_id}/sizes")
def get_sizes(product_id: UUID, db: DbSession, user: CurrentUserStrict) -> SizeReview:
    """AI가 읽은 사이즈와 사진. 옷만 볼 수 있다."""
    return product_sizes.get_review(db, user.user_id, product_id)


@products_router.put("/{product_id}/sizes", status_code=204)
def approve_sizes(
    product_id: UUID, data: SizeTableInput, db: DbSession, user: CurrentUserStrict
) -> None:
    """사진을 보고 확인하거나 직접 적은 사이즈를 저장한다. 이미 저장된 사이즈는 고친다."""
    product_sizes.approve_sizes(db, user.user_id, product_id, data)
