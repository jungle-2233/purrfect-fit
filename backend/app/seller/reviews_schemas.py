from datetime import datetime
from uuid import UUID

from pydantic import Field

from app.core.schemas import ApiModel


class SellerReviewSummarySchema(ApiModel):
    total_count: int
    average_rating: float | None = None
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
    product_category: str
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
    seller_reply: str = Field(max_length=2000)
