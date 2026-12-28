from typing import Annotated, Literal
from uuid import UUID

from pydantic import Field, StringConstraints

from app.core.schemas import ApiModel
from app.products.schemas import ProductPage

BucketKind = Literal["recommended", "needs_check", "excluded"]
SizeStatus = Literal["fit", "ambiguous", "unfit", "unknown", "not_applicable"]
AllergyStatus = Literal["safe", "has", "unknown", "not_applicable"]
ClothingPurpose = Literal["general", "walking"]
SizeAvailability = Literal["available", "sold_out", "unlinked"]
ProductTab = Literal["clothes", "harness", "food", "snack", "gear"]  # 콩이 화면의 종류 탭


class ReviewSummaryItem(ApiModel):
    """docs/data-format/review.md 확정 형식: 문장마다 근거 후기 ID를 붙인다."""

    text: str
    review_ids: list[str] = Field(default_factory=list)


class SizeJudgmentView(ApiModel):
    status: SizeStatus
    recommended_size_id: UUID | None = None
    recommended_size_label: str | None = None
    closest_size_id: UUID | None = None
    closest_size_label: str | None = None
    reason: str
    is_recommended_size_sold_out: bool = False
    availability: SizeAvailability | None = None
    missing_dog_parts: list[str] = Field(default_factory=list)
    missing_product_parts: list[str] = Field(default_factory=list)


class AllergyJudgmentView(ApiModel):
    status: AllergyStatus
    matched_ingredients: list[str] = Field(default_factory=list)
    unknown_ingredients: list[str] = Field(default_factory=list)
    reason: str


class ReviewSummaryView(ApiModel):
    sample_count: int
    good_count: int
    satisfaction_rate: float | None = None
    ranking_score: float | None = None
    is_insufficient: bool
    pros: list[ReviewSummaryItem] | None = None
    cons: list[ReviewSummaryItem] | None = None
    size_opinion: str | None = None
    source_review_ids: list[str] = Field(default_factory=list)


class PurchaseStatusView(ApiModel):
    is_purchased: bool
    is_consumable: bool
    label: str | None = None


class EvaluatedProductView(ApiModel):
    product_id: UUID
    name: str
    brand: str
    category: str
    category_detail: str | None = None
    price: int
    image_url: str
    is_sold_out: bool = False
    tags: list[str] = Field(default_factory=list)
    bucket: BucketKind
    reasons: list[str] = Field(default_factory=list)
    warnings: list[str] = Field(default_factory=list)
    conflict_reasons: list[str] = Field(default_factory=list)
    needs_check_action: str | None = None
    is_pinned: bool = False
    is_safety_conflict: bool = False
    is_previous_mismatch: bool = False
    size: SizeJudgmentView
    allergy: AllergyJudgmentView
    review: ReviewSummaryView
    purchase: PurchaseStatusView


class RecommendationResultView(ApiModel):
    pet_id: UUID | None = None
    include_ambiguous: bool = False
    recommended: list[EvaluatedProductView] = Field(default_factory=list)
    needs_check: list[EvaluatedProductView] = Field(default_factory=list)
    excluded: list[EvaluatedProductView] = Field(default_factory=list)
    pinned_items: list[EvaluatedProductView] = Field(default_factory=list)
    previous_mismatches: list[EvaluatedProductView] = Field(default_factory=list)
    blocked_by_reason: str | None = None
    needs_profile_measurements: bool = False


class FirstScreenProduct(ApiModel):
    product_id: UUID
    name: str
    brand: str
    tab: ProductTab
    price: int
    image_url: str
    tags: list[str] = Field(default_factory=list)
    is_shoes: bool = False
    check: str | None = None  # 사기 전에 확인할 것. 없으면 null


class FirstScreenView(ApiModel):
    pet_id: UUID
    products: list[FirstScreenProduct] = Field(default_factory=list)  # 탭마다 보여 줄 순서


class ClothingTurnRequest(ApiModel):
    pet_id: UUID
    message: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=500)]
    session_id: UUID | None = None


class ClothingTurnResponse(ApiModel):
    status: Literal["evaluated", "searched", "clarification"]
    pet_id: UUID
    reply: str
    conditions: list[str] = Field(default_factory=list)
    active_conditions: list[str] = Field(default_factory=list)
    result: RecommendationResultView | None = None
    catalog_matches: ProductPage | None = None
    next_action: str | None = None
    session_id: UUID | None = None


class ChatMessageView(ApiModel):
    role: Literal["user", "assistant"]
    text: str


class ChatSessionView(ApiModel):
    session_id: UUID
    pet_id: UUID
    messages: list[ChatMessageView]
    active_conditions: list[str] = Field(default_factory=list)


class EvaluateRequest(ApiModel):
    pet_id: UUID | None = None
    category: str | None = None
    budget: int | None = Field(default=None, ge=0)
    like_traits: list[str] = Field(default_factory=list)
    dislike_traits: list[str] = Field(default_factory=list)
    excluded_ingredients: list[str] = Field(default_factory=list)
    pinned_product_ids: list[UUID] = Field(default_factory=list)
    previous_recommended_ids: list[UUID] = Field(default_factory=list)
    dismissed_mismatch_ids: list[UUID] = Field(default_factory=list)
    include_ambiguous: bool = False
