from typing import Annotated

from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy import select

from app.auth.dependencies import CurrentUserStrict
from app.core.db import DbSession
from app.seller import service
from app.seller.models import SellerStore
from app.seller.orders_router import orders_router
from app.seller.products_router import products_router
from app.seller.reviews_router import reviews_router
from app.seller.schemas import SellerAccessResponse, SellerDashboardResponse


def require_seller_store(
    db: DbSession,
    user: CurrentUserStrict,
) -> SellerStore:
    """로그인 및 판매자 스토어 등록 여부를 검증한다."""
    store = db.scalar(select(SellerStore).where(SellerStore.user_id == user.user_id))
    if store is None:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="판매자 권한이 필요한 페이지입니다.",
        )
    return store


SellerStoreDep = Annotated[SellerStore, Depends(require_seller_store)]

router = APIRouter(prefix="/seller", tags=["seller"])
router.include_router(orders_router)
router.include_router(reviews_router)
router.include_router(products_router)


@router.get("/access", response_model=SellerAccessResponse)
def check_seller_access(store: SellerStoreDep) -> SellerAccessResponse:
    """현재 로그인 계정의 판매자센터 접근 권한을 확인한다."""
    return SellerAccessResponse(status="ok", store_id=store.id, store_name=store.store_name)


@router.get("/dashboard", response_model=SellerDashboardResponse)
def get_dashboard(db: DbSession, store: SellerStoreDep) -> SellerDashboardResponse:
    return service.get_seller_dashboard(db, store.id)
