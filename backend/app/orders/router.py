from typing import Annotated
from uuid import UUID

from fastapi import APIRouter, HTTPException, Query, Response
from fastapi.responses import JSONResponse

from app.core.db import DbSession
from app.orders import receipts, service
from app.orders.schemas import (
    AttemptInput,
    CreateOrderInput,
    DeliveryRead,
    PurchaseRead,
    ReceiptRead,
)
from app.users.service import CurrentUserId

router = APIRouter(prefix="/orders", tags=["orders"])


@router.get("/me")
def list_my_purchases(db: DbSession, user_id: CurrentUserId) -> list[PurchaseRead]:
    return service.list_purchases(db, user_id)


@router.post("", response_model=ReceiptRead)
def create_order(
    body: CreateOrderInput, buyer: service.AuthenticatedCheckout, response: Response
) -> ReceiptRead | JSONResponse:
    receipts.check_account(buyer, body.expected_user_id)
    response.headers["Cache-Control"] = "no-store"
    try:
        order_id = buyer.create(
            body.checkout.model_dump(),
            [service.OrderSelection(**item.model_dump()) for item in body.items],
            idempotency_key=body.idempotency_key,
            calculate_shipping=receipts.shipping_fee,
        )
    except HTTPException as exc:
        conflict = exc.__cause__
        if not isinstance(conflict, service.OrderConflictError):
            raise
        issues = []
        for issue in conflict.issues:
            codes = []
            if issue.stock is None:
                codes.append("unavailable")
            else:
                if issue.stock < issue.requested_quantity:
                    codes.append("out_of_stock")
                if issue.unit_price != issue.selection.expected_unit_price:
                    codes.append("price_changed")
            issues.append(
                {
                    "productId": str(issue.selection.product_id),
                    "optionId": str(issue.selection.option_id),
                    "codes": codes,
                }
            )
        return JSONResponse({"detail": exc.detail, "issues": issues}, status_code=409)
    return receipts.receipt(buyer, order_id)


@router.post("/attempt")
def lookup_attempt(
    body: AttemptInput, buyer: service.AuthenticatedCheckout, response: Response
) -> ReceiptRead | None:
    """새로고침 후 배송지 원문 없이 이전 시도의 저장 여부만 확인한다."""
    receipts.check_account(buyer, body.expected_user_id)
    response.headers["Cache-Control"] = "no-store"
    order = buyer.find_attempt(body.idempotency_key)
    return receipts.receipt(buyer, order.id) if order else None


@router.get("/recent-addresses")
def recent_addresses(
    buyer: service.AuthenticatedCheckout,
    response: Response,
    expected_user_id: Annotated[UUID, Query(alias="expectedUserId")],
) -> list[DeliveryRead]:
    receipts.check_account(buyer, expected_user_id)
    response.headers["Cache-Control"] = "no-store"
    return receipts.recent_addresses(buyer)
