from typing import Annotated
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy import select

from app.auth.dependencies import CurrentUserStrict, ensure_allowed_origin
from app.core.db import DbSession
from app.seller import orders_service
from app.seller.models import SellerStore
from app.seller.orders_schemas import (
    DelayNoticeRequest,
    DeliverOrderRequest,
    SellerOrderListResponse,
    SellerOrderSchema,
    ShipOrderRequest,
    UpdateOrderTrackingRequest,
)


def _require_seller_store(
    db: DbSession,
    user: CurrentUserStrict,
) -> SellerStore:
    store = db.scalar(select(SellerStore).where(SellerStore.user_id == user.user_id))
    if store is None:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="판매자 권한이 필요한 페이지입니다.",
        )
    return store


StoreDep = Annotated[SellerStore, Depends(_require_seller_store)]

orders_router = APIRouter()


@orders_router.get("/orders", response_model=SellerOrderListResponse)
def list_orders(
    db: DbSession,
    store: StoreDep,
    order_status: str | None = Query(default=None, alias="status"),
    q: str | None = Query(default=None),
    limit: int = Query(default=20, ge=1, le=200),
    offset: int = Query(default=0, ge=0),
) -> SellerOrderListResponse:
    return orders_service.get_seller_orders(
        db,
        store.id,
        order_status=order_status,
        q=q,
        limit=limit,
        offset=offset,
    )


@orders_router.post(
    "/orders/{order_id}/confirm",
    response_model=SellerOrderSchema,
    dependencies=[Depends(ensure_allowed_origin)],
)
def confirm_order(order_id: UUID, db: DbSession, store: StoreDep) -> SellerOrderSchema:
    return orders_service.confirm_order(db, order_id, store.id)


@orders_router.post(
    "/orders/{order_id}/delay",
    response_model=SellerOrderSchema,
    dependencies=[Depends(ensure_allowed_origin)],
)
def notify_delay(
    order_id: UUID, payload: DelayNoticeRequest, db: DbSession, store: StoreDep
) -> SellerOrderSchema:
    """발송이 늦어진다고 구매자에게 종 알림을 보낸다."""
    return orders_service.notify_delay(db, order_id, payload, store.id)


@orders_router.post(
    "/orders/{order_id}/ship",
    response_model=SellerOrderSchema,
    dependencies=[Depends(ensure_allowed_origin)],
)
def ship_order(
    order_id: UUID, payload: ShipOrderRequest, db: DbSession, store: StoreDep
) -> SellerOrderSchema:
    return orders_service.ship_order(db, order_id, payload, store.id)


@orders_router.patch(
    "/orders/{order_id}/tracking",
    response_model=SellerOrderSchema,
    dependencies=[Depends(ensure_allowed_origin)],
)
def update_order_tracking(
    order_id: UUID, payload: UpdateOrderTrackingRequest, db: DbSession, store: StoreDep
) -> SellerOrderSchema:
    return orders_service.update_order_tracking(db, order_id, payload, store.id)


@orders_router.post(
    "/orders/{order_id}/deliver",
    response_model=SellerOrderSchema,
    dependencies=[Depends(ensure_allowed_origin)],
)
def deliver_order(
    order_id: UUID, payload: DeliverOrderRequest, db: DbSession, store: StoreDep
) -> SellerOrderSchema:
    return orders_service.deliver_order(db, order_id, payload.shipment, store.id)
