from datetime import date, datetime
from typing import Literal
from uuid import UUID

from pydantic import Field

from app.core.schemas import ApiModel

OrderStatus = Literal["new", "preparing", "shipping", "delivered"]


class SellerOrderItemSchema(ApiModel):
    order_item_id: UUID
    product_id: UUID
    option_id: UUID
    name: str
    option: str
    quantity: int
    unit_price: int
    status: OrderStatus
    carrier: str | None = None
    tracking_number: str | None = None
    confirmed_at: datetime | None = None
    shipped_at: datetime | None = None
    delivered_at: datetime | None = None


class SellerOrderSchema(ApiModel):
    order_id: UUID
    order_code: str
    created_at: datetime
    status: OrderStatus
    is_partial_store_order: bool = False
    recipient_name: str
    phone: str
    postal_code: str
    address: str
    address_detail: str | None = None
    delivery_request: str | None = None
    payment_method: str
    subtotal: int
    shipping: int
    total: int
    carrier: str | None = None
    tracking_number: str | None = None
    confirmed_at: datetime | None = None
    shipped_at: datetime | None = None
    delivered_at: datetime | None = None
    delayed_until: date | None = None  # 구매자에게 알린 발송 예정일. 알린 적이 없으면 null
    items: list[SellerOrderItemSchema]


class SellerOrderCountsSchema(ApiModel):
    all: int
    new: int
    preparing: int
    shipping: int
    delivered: int


class SellerOrderListResponse(ApiModel):
    counts: SellerOrderCountsSchema
    total_count: int
    limit: int
    offset: int
    orders: list[SellerOrderSchema]


class ShipOrderRequest(ApiModel):
    carrier: str = Field(min_length=1, max_length=50)
    tracking_number: str


class ShipmentSelector(ApiModel):
    carrier: str | None
    tracking_number: str | None


class DeliverOrderRequest(ApiModel):
    shipment: ShipmentSelector


class DelayNoticeRequest(ApiModel):
    ship_date: date
    reason: Literal["restock", "busy", "carrier"]


class UpdateOrderTrackingRequest(ShipOrderRequest):
    shipment: ShipmentSelector
