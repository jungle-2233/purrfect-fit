from typing import Annotated, Literal
from uuid import UUID

from pydantic import (
    AfterValidator,
    BeforeValidator,
    Field,
    PrivateAttr,
    StringConstraints,
    computed_field,
    model_validator,
)

from app.core.schemas import ApiModel
from app.pet_agent.schemas import ChatMessageView
from app.size_verdicts.schemas import ProductSizeVerdict
from app.snack_verdicts.schemas import Reason

BucketKind = Literal["recommended", "needs_check", "excluded"]
SizeStatus = Literal["fit", "ambiguous", "unfit", "unknown", "not_applicable"]
AllergyStatus = Literal["safe", "has", "unknown", "not_applicable"]
PreferenceChecks = dict[
    Literal["leg_insertion", "rustling", "thickness_thick"], Literal["conflict", "unknown"]
]
SizeAvailability = Literal["available", "sold_out", "unlinked"]
ProductTab = Literal["clothes", "harness", "food", "snack", "gear"]  # 콩이 화면의 종류 탭


class ReviewSummaryItem(ApiModel):
    """docs/data-format/review.md 확정 형식: 문장마다 근거 후기 ID를 붙인다."""

    text: str
    review_ids: list[str] = Field(default_factory=list)


class ShoppingSize(ApiModel):
    status: SizeStatus
    recommended_size_id: UUID | None = None
    recommended_size_label: str | None = None
    closest_size_id: UUID | None = None
    closest_size_label: str | None = None
    availability: SizeAvailability | None = None
    missing_dog_parts: list[str] = Field(default_factory=list)
    missing_product_parts: list[str] = Field(default_factory=list)
    limiting_part: Literal["neck", "chest", "back"] | None = None
    slack_cm: float | None = None
    chest_slack_cm: float | None = None
    requires_manual_check: bool = Field(default=False, exclude=True)


class SizeJudgmentView(ShoppingSize):
    missing_profile_parts: tuple[str, ...] = Field(default=(), exclude=True)
    limiting_part: Literal["neck", "chest", "back"] | None = Field(default=None, exclude=True)
    slack_cm: float | None = Field(default=None, exclude=True)
    reason: str
    is_recommended_size_sold_out: bool = False


class ShoppingAllergy(ApiModel):
    status: AllergyStatus
    registered_status: Literal["unknown", "none", "has"] | None = None
    checked_allergies: list[str] = Field(default_factory=list)
    matched_ingredients: list[str] = Field(default_factory=list)
    unknown_ingredients: list[str] = Field(default_factory=list)
    reason_code: Reason | None = None
    checked_exclusions: list[str] = Field(default_factory=list)


class AllergyJudgmentView(ShoppingAllergy):
    registered_status: Literal["unknown", "none", "has"] | None = Field(default=None, exclude=True)
    checked_allergies: list[str] = Field(default_factory=list, exclude=True)
    reason_code: Reason | None = Field(default=None, exclude=True)
    checked_exclusions: list[str] = Field(default_factory=list, exclude=True)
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


class ShoppingProduct(ApiModel):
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
    size: ShoppingSize
    allergy: ShoppingAllergy
    verified_feeding_purpose: Literal["training_treat"] | None = Field(
        default=None, exclude_if=lambda purpose: purpose is None,
    )
    matched_likes: list[str] = Field(default_factory=list)
    preference_checks: PreferenceChecks = Field(default_factory=dict)


class EvaluatedProductView(ShoppingProduct):
    # 홈과 목록의 기존 응답은 그대로 유지한다. 채팅은 ShoppingProduct로 직렬화한다.
    matched_likes: list[str] = Field(default_factory=list, exclude=True)
    preference_checks: PreferenceChecks = Field(default_factory=dict, exclude=True)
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
    _purchase_history: dict = PrivateAttr(default_factory=dict)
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
    # 넣으면 사이즈를 판정할 수 있는 아이 치수. 상품 치수도 모자라면 넣어도 소용없어 비운다
    missing_dog_parts: list[str] = Field(default_factory=list)


class FirstScreenView(ApiModel):
    pet_id: UUID
    products: list[FirstScreenProduct] = Field(default_factory=list)  # 탭마다 보여 줄 순서


class StockEntry(ApiModel):
    pet_id: UUID
    product_id: UUID
    option_id: UUID
    quantity: int = Field(gt=0, le=2147483647)


class StockSession(ApiModel):
    session_id: UUID


class Replacement(ApiModel):
    approval_id: UUID | None = None
    source_product_id: UUID
    source_option_id: UUID
    quantity: int
    product_id: UUID
    option_id: UUID
    unit_price: int
    approved: bool
    offer_revision: str | None = None
    option_name: str | None = None


class ReplacementConfirmation(ApiModel):
    offer_revision: Annotated[str, StringConstraints(min_length=1, max_length=200)]
    source_product_id: UUID
    source_option_id: UUID
    product_id: UUID
    option_id: UUID
    quantity: int = Field(gt=0)
    unit_price: int = Field(ge=0)


# 하나만 보내던 화면과 하나만 저장한 대화도 읽는다.
ProductIds = Annotated[
    list[UUID], BeforeValidator(lambda v: v if isinstance(v, list) else [v]),
]


class TableSelection(ApiModel):
    key: str
    product_id: UUID | None


class ShoppingRow(ApiModel):
    fittings: dict[UUID, ProductSizeVerdict] = Field(default_factory=dict)
    chest_cm: float | None = None
    previous_chest: bool = False
    notices: dict[UUID, str] = Field(default_factory=dict)
    selected_option_id: UUID | None = None
    key: str
    label: str
    cards: list[ShoppingProduct]
    selected_ids: list[UUID] = Field(default_factory=list)
    quantity: int = 1

    @computed_field
    @property
    def selected_id(self) -> UUID | None:
        """품절 교체처럼 하나만 고르는 행과 이전 화면이 쓰는, 마지막에 고른 상품."""
        return self.selected_ids[-1] if self.selected_ids else None


class WornPreview(ApiModel):
    product_id: UUID
    size_label: Annotated[str, StringConstraints(min_length=1, max_length=100)]


class BudgetSelectionLine(ApiModel):
    key: str
    product_id: UUID
    option_id: UUID
    quantity: Annotated[int, Field(strict=True, gt=0)]


def _unique_budget_selection_lines(lines: list[BudgetSelectionLine]) -> list[BudgetSelectionLine]:
    identities = {(line.key, line.product_id, line.option_id) for line in lines}
    if len(identities) != len(lines):
        raise ValueError("같은 품목의 동일 옵션은 수량을 합쳐 보내 주세요.")
    return lines


BudgetSelectionLines = Annotated[
    list[BudgetSelectionLine], AfterValidator(_unique_budget_selection_lines),
]


class ShoppingBudgetSelection(ApiModel):
    target_amount: Annotated[int, Field(strict=True, ge=0)] | None
    lines: BudgetSelectionLines


class ShoppingBudgetSummary(ShoppingBudgetSelection):
    subtotal: int | None
    over_by: int | None


class BudgetAdjustmentPreviewRequest(ApiModel):
    pet_id: UUID
    fixed_lines: BudgetSelectionLines


class BudgetAdjustmentPreview(ApiModel):
    target_amount: int | None
    fixed_subtotal: int | None
    remaining_amount: int | None
    fixed_over_by: int | None


class BudgetAlternativesRequest(BudgetAdjustmentPreviewRequest):
    adjustable_item_keys: Annotated[set[str], Field(min_length=1)]


BudgetAlternativeStage = Literal["same_product_option", "one_item", "multiple_items"]


class BudgetAlternativeProposal(ApiModel):
    stage: BudgetAlternativeStage
    lines: BudgetSelectionLines
    subtotal: int


class BudgetAlternativesView(ApiModel):
    status: Literal["within_budget", "proposed", "not_found", "unconfirmed"] = "unconfirmed"
    target_amount: int | None = None
    current_subtotal: int | None = None
    fixed_subtotal: int | None = None
    fixed_over_by: int | None = None
    proposal: BudgetAlternativeProposal | None = None
    minimum_shortfall: int | None = None


class SaveSelectionsRequest(ApiModel):
    pet_id: UUID
    selections: dict[str, ProductIds]
    budget_selection: ShoppingBudgetSelection | None = None


class PlaceSearchLocation(ApiModel):
    latitude: float = Field(ge=-90, le=90)
    longitude: float = Field(ge=-180, le=180)
    label: Annotated[
        str, StringConstraints(strip_whitespace=True, min_length=1, max_length=150)
    ] | None = None


class ShoppingTurnRequest(ApiModel):
    preview: WornPreview | None = None
    pet_id: UUID
    message: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=500)]
    session_id: UUID | None = None
    # 산책 모임 준비 대화를 시작하는 첫 요청에만 보낸다. 이후에는 서버가 대화에서 읽는다.
    walk_id: UUID | None = None
    selection: TableSelection | None = None
    # 일반 상품만 동기화한다. 생략하면 기존 선택 유지, 빈 객체면 모두 해제.
    selections: dict[str, ProductIds] | None = None
    replacement_confirmation: ReplacementConfirmation | None = None
    place_search_location: PlaceSearchLocation | None = None

    @model_validator(mode="before")
    @classmethod
    def reject_removed_branch(cls, data: object) -> object:
        # 구형 요청을 그대로 실행하면 사용자가 보존하려던 원본 대화가 변경된다.
        if isinstance(data, dict) and "branch" in data:
            raise ValueError("대화 분기는 지원하지 않아요. branch를 빼고 보내 주세요.")
        return data

    @model_validator(mode="after")
    def check_walk(self):
        if self.walk_id and self.session_id:
            raise ValueError("산책 모임은 새 대화를 시작할 때만 연결할 수 있어요.")
        return self

    @model_validator(mode="after")
    def check_replacement_confirmation(self):
        if self.replacement_confirmation and (self.session_id is None or self.selection):
            raise ValueError("교체 승인은 기존 대화에서 상품 선택과 별도로 보내야 해요.")
        return self


class ShoppingResults(ApiModel):
    recommended: list[ShoppingProduct]
    needs_check: list[ShoppingProduct]
    excluded: list[ShoppingProduct]


class SessionMeasurements(ApiModel):
    """현재 판정에 쓰는 치수. 재측정 전의 참고값은 상품별 미리보기에만 둔다."""

    neck_cm: float | None
    chest_cm: float | None
    back_cm: float | None
    weight_kg: float | None


class PanelTarget(ApiModel):
    key: str
    product_id: UUID | None = None


class ShoppingTurnResponse(ApiModel):
    panel_target: PanelTarget | None = None
    measurements: SessionMeasurements
    replacement: Replacement | None = None
    replacement_unavailable: bool = False
    table: list[ShoppingRow] = Field(default_factory=list)
    status: Literal["evaluated", "clarification"]
    pet_id: UUID
    reply: str
    quick_replies: list[str] = Field(default_factory=list)
    conditions: list[str] = Field(default_factory=list)
    active_conditions: list[str] = Field(default_factory=list)
    result: ShoppingResults | None = None
    session_id: UUID


class SelectionView(ApiModel):
    measurements: SessionMeasurements
    table: list[ShoppingRow] = Field(default_factory=list)
    session_id: UUID
    pet_id: UUID
    replacement: Replacement | None = None
    replacement_unavailable: bool = False
    budget_summary: ShoppingBudgetSummary | None = None


class ChatSessionView(SelectionView):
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
