from typing import Annotated

from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy import select

from app.auth.dependencies import CurrentUserStrict, ensure_allowed_origin
from app.consults.vets import is_waiting
from app.core.db import DbSession
from app.seller import fit_corrections, service
from app.seller.corrections_router import corrections_router
from app.seller.models import SellerStore
from app.seller.orders_router import orders_router
from app.seller.products_router import products_router
from app.seller.reviews_router import reviews_router
from app.seller.schemas import SellerAccessResponse, SellerDashboardResponse, StoreCreate
from app.seller.stores import open_store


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
router.include_router(corrections_router)


@router.post("/store", status_code=204, dependencies=[Depends(ensure_allowed_origin)])
def open_shop(data: StoreCreate, db: DbSession, user: CurrentUserStrict) -> None:
    """상품을 파는 쇼핑몰로 입점한다. 미용실·호텔은 /seller/places, 병원은 /seller/consults다."""
    open_store(db, user.user_id, data.name)
    db.commit()


@router.get("/access", response_model=SellerAccessResponse)
def check_seller_access(db: DbSession, store: SellerStoreDep) -> SellerAccessResponse:
    """현재 로그인 계정의 판매자센터 접근 권한을 확인한다."""
    return SellerAccessResponse(
        status="ok",
        store_id=store.id,
        store_name=store.store_name,
        is_hospital_waiting=is_waiting(db, store.id),
    )


@router.get("/dashboard", response_model=SellerDashboardResponse)
def get_dashboard(db: DbSession, store: SellerStoreDep) -> SellerDashboardResponse:
    fit_corrections.suggest(db, store.id)
    return service.get_seller_dashboard(db, store.id)
