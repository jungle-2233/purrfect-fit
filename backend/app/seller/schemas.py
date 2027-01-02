from datetime import datetime
from typing import Annotated, Literal
from uuid import UUID

from pydantic import StringConstraints

from app.core.schemas import ApiModel
from app.pets.schemas import StrictModel, Text
from app.seller.product_schemas import SizeStatus

SaleStatus = Literal["on_sale", "sold_out", "pending_review"]
InspectionStatus = Literal["verified", "needs_review", "unconfirmed"]


class SellerStoreSchema(ApiModel):
    store_id: UUID
    store_name: str


class StoreCreate(StrictModel):
    name: Annotated[Text, StringConstraints(max_length=50, pattern=r"^[^\x00]*$")]


class SellerAccessResponse(ApiModel):
    status: str
    store_id: UUID
    store_name: str
    is_hospital_waiting: bool  # 면허 확인을 기다리는 병원


class SellerDashboardBadgesSchema(ApiModel):
    pending_orders: int
    preparing_orders: int
    pending_qna: int
    unanswered_reviews: int
    pending_inspections: int
    fit_corrections: int


class SellerDashboardKpisSchema(ApiModel):
    today_new_orders: int
    preparing_orders: int
    unanswered_qna: int
    unanswered_reviews: int
    pending_inspections: int


class UrgentRequestSchema(ApiModel):
    request_id: UUID
    product_id: UUID
    product_name: str
    type: Literal["ai_extract", "fit_correction", "ingredient_check"]
    title: str
    summary: str
    severity: Literal["warn", "danger"]
    target_href: str


class ProductOptionSchema(ApiModel):
    option_id: UUID
    name: str
    stock: int


class DashboardProductItemSchema(ApiModel):
    product_id: UUID
    name: str
    brand: str
    category: str
    category_name: str
    category_detail: str | None = None
    price: int
    stock: int  # 옵션 재고의 합
    options: list[ProductOptionSchema]
    sale_status: SaleStatus
    inspection_status: InspectionStatus
    pending_cell_count: int
    published_spec_version: int
    size_status: SizeStatus | None  # 옷이 아니면 null
    image_url: str
    updated_at: datetime


class SellerDashboardResponse(ApiModel):
    store: SellerStoreSchema
    badges: SellerDashboardBadgesSchema
    kpis: SellerDashboardKpisSchema
    urgent_requests: list[UrgentRequestSchema]
    products: list[DashboardProductItemSchema]
