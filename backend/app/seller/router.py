from typing import Annotated
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy import select

from app.auth.dependencies import CurrentUserStrict, ensure_allowed_origin
from app.core.db import DbSession
from app.seller import service
from app.seller.models import SellerStore
from app.seller.schemas import (
    DecideInspectionRequest,
    ReplyReviewRequest,
    ResolveQnaRequest,
    ResolveQnaResponse,
    SellerAccessResponse,
    SellerDashboardResponse,
    SellerInspectionItemSchema,
    SellerInspectionListResponse,
    SellerOrderListResponse,
    SellerOrderSchema,
    SellerProductDetailResponse,
    SellerProductUpsertRequest,
    SellerQnaResponse,
    SellerReviewItemSchema,
    SellerReviewListResponse,
    ShipOrderRequest,
)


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


@router.get("/access", response_model=SellerAccessResponse)
def check_seller_access(store: SellerStoreDep) -> SellerAccessResponse:
    """현재 로그인 계정의 판매자센터 접근 권한을 확인한다."""
    return SellerAccessResponse(status="ok", store_id=store.id, store_name=store.store_name)


@router.get("/dashboard", response_model=SellerDashboardResponse)
def get_dashboard(db: DbSession, store: SellerStoreDep) -> SellerDashboardResponse:
    return service.get_seller_dashboard(db, store.id)


@router.get("/products/{product_id}", response_model=SellerProductDetailResponse)
def get_product(
    product_id: UUID, db: DbSession, store: SellerStoreDep
) -> SellerProductDetailResponse:
    return service.get_seller_product(db, product_id, store.id)


@router.post(
    "/products",
    response_model=SellerProductDetailResponse,
    status_code=201,
    dependencies=[Depends(ensure_allowed_origin)],
)
def create_product(
    payload: SellerProductUpsertRequest, db: DbSession, store: SellerStoreDep
) -> SellerProductDetailResponse:
    return service.create_seller_product(db, payload, store.id)


@router.put(
    "/products/{product_id}",
    response_model=SellerProductDetailResponse,
    dependencies=[Depends(ensure_allowed_origin)],
)
def update_product(
    product_id: UUID,
    payload: SellerProductUpsertRequest,
    db: DbSession,
    store: SellerStoreDep,
) -> SellerProductDetailResponse:
    return service.update_seller_product(db, product_id, payload, store.id)


@router.post(
    "/products/{product_id}/ai-extract",
    response_model=SellerProductDetailResponse,
    dependencies=[Depends(ensure_allowed_origin)],
)
def extract_product_specs(
    product_id: UUID, db: DbSession, store: SellerStoreDep
) -> SellerProductDetailResponse:
    return service.trigger_ai_extract(db, product_id, store.id)


@router.get("/orders", response_model=SellerOrderListResponse)
def list_orders(
    db: DbSession,
    store: SellerStoreDep,
    order_status: str | None = Query(default=None, alias="status"),
    q: str | None = Query(default=None),
    limit: int = Query(default=50, ge=1, le=200),
    offset: int = Query(default=0, ge=0),
) -> SellerOrderListResponse:
    return service.get_seller_orders(
        db,
        store.id,
        order_status=order_status,
        q=q,
        limit=limit,
        offset=offset,
    )


@router.post(
    "/orders/{order_id}/confirm",
    response_model=SellerOrderSchema,
    dependencies=[Depends(ensure_allowed_origin)],
)
def confirm_order(
    order_id: UUID, db: DbSession, store: SellerStoreDep
) -> SellerOrderSchema:
    return service.confirm_order(db, order_id, store.id)


@router.post(
    "/orders/{order_id}/ship",
    response_model=SellerOrderSchema,
    dependencies=[Depends(ensure_allowed_origin)],
)
def ship_order(
    order_id: UUID, payload: ShipOrderRequest, db: DbSession, store: SellerStoreDep
) -> SellerOrderSchema:
    return service.ship_order(db, order_id, payload, store.id)


@router.post(
    "/orders/{order_id}/deliver",
    response_model=SellerOrderSchema,
    dependencies=[Depends(ensure_allowed_origin)],
)
def deliver_order(
    order_id: UUID, db: DbSession, store: SellerStoreDep
) -> SellerOrderSchema:
    return service.deliver_order(db, order_id, store.id)


@router.get("/qna", response_model=SellerQnaResponse)
def list_qna(db: DbSession, store: SellerStoreDep) -> SellerQnaResponse:
    return service.get_seller_qna(db, store.id)


@router.post(
    "/qna/{inquiry_id}/resolve",
    response_model=ResolveQnaResponse,
    dependencies=[Depends(ensure_allowed_origin)],
)
def resolve_qna(
    inquiry_id: UUID,
    payload: ResolveQnaRequest,
    db: DbSession,
    store: SellerStoreDep,
) -> ResolveQnaResponse:
    return service.resolve_qna_cluster(db, inquiry_id, payload, store.id)


@router.get("/inspections", response_model=SellerInspectionListResponse)
def list_inspections(db: DbSession, store: SellerStoreDep) -> SellerInspectionListResponse:
    return service.get_seller_inspections(db, store.id)


@router.post(
    "/inspections/{inspection_id}/decide",
    response_model=SellerInspectionItemSchema,
    dependencies=[Depends(ensure_allowed_origin)],
)
def decide_inspection(
    inspection_id: UUID,
    payload: DecideInspectionRequest,
    db: DbSession,
    store: SellerStoreDep,
) -> SellerInspectionItemSchema:
    return service.decide_inspection(db, inspection_id, payload, store.id)


@router.get("/reviews", response_model=SellerReviewListResponse)
def list_reviews(db: DbSession, store: SellerStoreDep) -> SellerReviewListResponse:
    return service.get_seller_reviews(db, store.id)


@router.post(
    "/reviews/{review_id}/reply",
    response_model=SellerReviewItemSchema,
    dependencies=[Depends(ensure_allowed_origin)],
)
def reply_review(
    review_id: UUID,
    payload: ReplyReviewRequest,
    db: DbSession,
    store: SellerStoreDep,
) -> SellerReviewItemSchema:
    return service.reply_review(db, review_id, payload, store.id)
