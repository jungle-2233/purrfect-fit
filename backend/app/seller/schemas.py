from datetime import datetime
from typing import Any, Literal
from uuid import UUID

from pydantic import Field

from app.core.schemas import ApiModel

SaleStatus = Literal["on_sale", "sold_out", "pending_review"]
InspectionStatus = Literal["verified", "needs_review", "unconfirmed"]
CellStatus = Literal[
    "verified",
    "pending_anomaly",
    "pending_low_confidence",
    "missing_fixed",
    "approved",
    "rejected",
]
MeasureBasis = Literal["single_x2", "circumference", "unknown"]
OrderStatus = Literal["new", "preparing", "shipping", "delivered"]
InquiryType = Literal["size_missing", "ingredient_source", "measure_basis", "general"]
IngredientConfirmStatus = Literal[
    "unconfirmed",
    "pending_review",
    "confirmed_included",
    "confirmed_excluded",
]
InspectionType = Literal["ai_extract", "fit_correction"]
InspectionDecisionStatus = Literal["pending", "approved", "modified", "rejected"]


# --- 1. Dashboard & Product List (#155) ---


class SellerStoreSchema(ApiModel):
    store_id: UUID
    store_name: str


class SellerAccessResponse(ApiModel):
    status: str
    store_id: UUID
    store_name: str


class SellerDashboardBadgesSchema(ApiModel):
    pending_orders: int
    preparing_orders: int
    pending_qna: int
    pending_inspections: int
    fit_corrections: int


class SellerDashboardKpisSchema(ApiModel):
    today_new_orders: int
    preparing_orders: int
    unanswered_qna: int
    pending_inspections: int


class UrgentRequestSchema(ApiModel):
    id: UUID
    product_id: UUID
    product_name: str
    type: Literal["ai_extract", "fit_correction", "ingredient_check"]
    title: str
    summary: str
    severity: Literal["warn", "danger"]
    target_href: str


class DashboardProductItemSchema(ApiModel):
    product_id: UUID
    name: str
    brand: str
    category: str
    category_detail: str | None = None
    price: int
    stock: int
    sale_status: SaleStatus
    inspection_status: InspectionStatus
    pending_cell_count: int
    published_spec_version: int
    image_url: str
    updated_at: datetime


class SellerDashboardResponse(ApiModel):
    store: SellerStoreSchema
    badges: SellerDashboardBadgesSchema
    kpis: SellerDashboardKpisSchema
    urgent_requests: list[UrgentRequestSchema]
    products: list[DashboardProductItemSchema]


# --- 2. Product Register & AI Exception Gate (#156) ---


class SellerProductSizeSchema(ApiModel):
    size_id: UUID | None = None
    size_label: str
    neck_cm: float | None = None
    chest_cm: float | None = None
    back_cm: float | None = None
    sleeve_cm: float | None = None
    width_cm: float | None = None
    sort_order: int = 0


class SellerProductOptionSchema(ApiModel):
    option_id: UUID | None = None
    size_label: str | None = None
    name: str
    extra_price: int = 0
    stock: int = 0
    is_active: bool = True
    sort_order: int = 0


class SellerSpecCellSchema(ApiModel):
    cell_id: UUID
    size_label: str
    measure_key: str
    extracted_value: str | None = None
    confirmed_value: str | None = None
    confidence: float | None = None
    cell_status: CellStatus
    anomaly_reason: str | None = None
    crop_ref: str | None = None
    measure_basis: MeasureBasis = "unknown"
    is_published_synced: bool = False


class SellerSpecCellInputSchema(ApiModel):
    cell_id: UUID | None = None
    size_label: str
    measure_key: str
    extracted_value: str | None = None
    confirmed_value: str | None = None
    confidence: float | None = None
    cell_status: CellStatus
    anomaly_reason: str | None = None
    crop_ref: str | None = None
    measure_basis: MeasureBasis = "unknown"


class ShippingPolicySchema(ApiModel):
    shipping_fee: int = 3000
    free_threshold: int = 50000
    courier: str = "CJ대한통운"
    return_fee: int = 3000
    exchange_fee: int = 6000
    return_notice: str = ""


class SellerProductDetailResponse(ApiModel):
    product_id: UUID
    name: str
    brand: str
    category: str
    category_detail: str | None = None
    price: int
    image_url: str
    sale_status: SaleStatus
    is_stretchy: bool | None = None
    size_measure_type: Literal["garment", "body"] | None = None
    raw_ingredients: str | None = None
    raw_materials: str | None = None
    tags: list[str] = Field(default_factory=list)
    description: list[dict[str, Any]] = Field(default_factory=list)
    published_spec_version: int
    ai_extract_status: str
    sizes: list[SellerProductSizeSchema] = Field(default_factory=list)
    options: list[SellerProductOptionSchema] = Field(default_factory=list)
    spec_cells: list[SellerSpecCellSchema] = Field(default_factory=list)
    search_keywords: list[str] = Field(default_factory=list)
    notice_info: dict[str, str] = Field(default_factory=dict)
    shipping_policy: ShippingPolicySchema


class SellerProductUpsertRequest(ApiModel):
    name: str
    brand: str
    category: str
    category_detail: str | None = None
    price: int
    image_url: str = "/catalog/vest.png"
    sale_status: SaleStatus | None = None
    is_stretchy: bool | None = None
    size_measure_type: Literal["garment", "body"] | None = None
    raw_ingredients: str | None = None
    raw_materials: str | None = None
    tags: list[str] = Field(default_factory=list)
    description: list[dict[str, Any]] = Field(default_factory=list)
    sizes: list[SellerProductSizeSchema] = Field(default_factory=list)
    options: list[SellerProductOptionSchema] = Field(default_factory=list)
    spec_cells: list[SellerSpecCellInputSchema] | None = None
    search_keywords: list[str] = Field(default_factory=list)
    notice_info: dict[str, str] = Field(default_factory=dict)
    shipping_policy: ShippingPolicySchema = Field(default_factory=ShippingPolicySchema)
    action: Literal["draft", "publish"] = "draft"


# --- 3. Orders & Fulfillment (#157) ---


class SellerOrderItemSchema(ApiModel):
    item_id: UUID
    product_id: UUID
    name: str
    option: str
    quantity: int
    unit_price: int


class SellerOrderSchema(ApiModel):
    order_id: UUID
    order_code: str
    created_at: datetime
    status: OrderStatus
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
    items: list[SellerOrderItemSchema]


class SellerOrderCountsSchema(ApiModel):
    all: int
    new: int
    preparing: int
    shipping: int
    delivered: int


class SellerOrderListResponse(ApiModel):
    counts: SellerOrderCountsSchema
    orders: list[SellerOrderSchema]


class ShipOrderRequest(ApiModel):
    carrier: str
    tracking_number: str


# --- 4. Product Q&A & Spec Recovery (#158) ---


class SellerQnaSummarySchema(ApiModel):
    today_incoming: int
    ai_answered_count: int
    pending_seller_count: int
    pending_cluster_count: int


class SellerQnaClusterItemSchema(ApiModel):
    inquiry_id: UUID
    buyer_label: str
    question_text: str
    waiting_pet_count: int
    created_at: datetime


class SellerQnaClusterSchema(ApiModel):
    cluster_key: str
    representative_inquiry_id: UUID
    product_id: UUID
    product_name: str
    inquiry_type: InquiryType
    target_field: str | None = None
    size_label: str | None = None
    question_count: int
    waiting_pet_count: int
    ingredient_confirm_status: IngredientConfirmStatus
    sample_questions: list[str]
    inquiries: list[SellerQnaClusterItemSchema]


class SellerAiAnsweredSchema(ApiModel):
    inquiry_id: UUID
    product_id: UUID
    product_name: str
    inquiry_type: InquiryType
    buyer_label: str
    question_text: str
    ai_answer: str | None = None
    evidence_source: str | None = None
    answered_at: datetime | None = None


class SellerQnaResponse(ApiModel):
    summary: SellerQnaSummarySchema
    pending_clusters: list[SellerQnaClusterSchema]
    ai_answered_list: list[SellerAiAnsweredSchema]


class ResolveQnaRequest(ApiModel):
    action_type: Literal["set_size", "set_ingredient", "set_measure_basis", "reply_only"]
    resolved_value: str | None = None
    ingredient_confirm_status: Literal[
        "confirmed_included", "confirmed_excluded", "unconfirmed"
    ] | None = None
    measure_basis: Literal["single_x2", "circumference"] | None = None
    answer_text: str | None = None


class ResolveQnaResponse(ApiModel):
    resolved_count: int
    affected_waiting_pets: int
    qna: SellerQnaResponse


# --- 5. AI Inspections & Fit Corrections (#159) ---


class SellerInspectionItemSchema(ApiModel):
    inspection_id: UUID
    product_id: UUID
    product_name: str
    inspection_type: InspectionType
    target_field: str
    size_label: str | None = None
    current_value: str | None = None
    proposed_value: str | None = None
    applied_value: str | None = None
    crop_ref: str | None = None
    evidence_summary: str
    status: InspectionDecisionStatus
    decision_note: str | None = None
    resolved_at: datetime | None = None
    created_at: datetime


class SellerInspectionListResponse(ApiModel):
    pending_count: int
    fit_correction_count: int
    items: list[SellerInspectionItemSchema]


class DecideInspectionRequest(ApiModel):
    decision: Literal["approved", "modified", "rejected"]
    modified_value: str | None = None
    decision_note: str | None = None


# --- 6. Review Management (#160) ---


class SellerReviewSummarySchema(ApiModel):
    total_count: int
    average_rating: float
    unanswered_count: int
    fit_issue_count: int


class RepeatFitIssueProductSchema(ApiModel):
    product_id: UUID
    product_name: str
    issue_count: int


class SellerReviewItemSchema(ApiModel):
    review_id: UUID
    product_id: UUID
    product_name: str
    source: str
    rating: int | None = None
    content: str | None = None
    breed: str | None = None
    weight_kg: float | None = None
    chest_cm: float | None = None
    size_label: str | None = None
    answers: dict[str, str] | None = None
    image_urls: list[str] = Field(default_factory=list)
    seller_reply: str | None = None
    seller_replied_at: datetime | None = None
    seller_reply_updated_at: datetime | None = None
    created_at: datetime


class SellerReviewListResponse(ApiModel):
    summary: SellerReviewSummarySchema
    repeat_fit_issue_products: list[RepeatFitIssueProductSchema]
    reviews: list[SellerReviewItemSchema]


class ReplyReviewRequest(ApiModel):
    seller_reply: str
