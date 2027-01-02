"""한 턴 동안 도구와 응답 처리가 공유하는 품목별 검색 결과와 대화 상태."""

from collections.abc import Callable
from dataclasses import dataclass, field
from functools import cached_property
from typing import Literal, NotRequired, TypedDict
from uuid import UUID

from app.pet_changes.agent.application import CHEST_QUESTION as _CHEST_QUESTION
from app.pet_changes.agent.application import AllergyCorrection
from app.pet_changes.schemas import ChangeKind, Measurement
from app.recommendations.basket import WearEvidence
from app.recommendations.policies.recommendation_selection.candidates import (
    PeerReviewRanking,
    recommendation_candidates,
)
from app.recommendations.policies.requirement_evaluation import CheckedProduct, PurchaseEvaluation
from app.recommendations.policies.search_conditions.scope import (
    SearchScope,
    SearchState,
    TurnContext,
    UserRequirements,
)
from app.recommendations.policies.stock_replacement.candidates import StockAlternative, StockSearch
from app.recommendations.schemas import EvaluatedProductView, RecommendationResultView, WornPreview

_INITIAL_CHEST_QUESTION = "사이즈를 확인하려면 가슴둘레가 필요해요. 지금 재면 몇 cm인가요?"
MAX_CHECK_CARDS_PER_ITEM = 3
MAX_EXCLUDED_CARDS_PER_ITEM = 3


@dataclass
class TurnDraft:
    reply: str
    searched_key: str | None = field(default=None, kw_only=True)
    minimum_base_price: int | None = field(default=None, kw_only=True)
    conditions: list[str] = field(default_factory=list)
    result: RecommendationResultView | None = None
    quick_replies: list[str] = field(default_factory=list)
    previous_chest_cm: float | None = None
    experiences: WearEvidence = field(default_factory=dict)
    evidence: dict[UUID, dict] = field(default_factory=dict)
    checked_products: dict[UUID, CheckedProduct] = field(default_factory=dict, kw_only=True)
    peer_review_ranking: PeerReviewRanking | None = field(default=None, kw_only=True)
    asked_measurement: Measurement | None = None
    remeasurements_by_product: dict[UUID, tuple[Measurement, ...]] = field(default_factory=dict)
    initial_measurement_ids: set[UUID] = field(default_factory=set)
    stock_cards: list[StockAlternative] | None = None
    measurement_question_text: str = _CHEST_QUESTION

    @cached_property
    def visible_recommendations(self) -> tuple[EvaluatedProductView, ...]:
        """이번 조회의 공개 순서를 고정한다. 재검색은 새 TurnDraft에서 다시 정한다."""
        if self.result is None:
            return ()
        return tuple(recommendation_candidates(
            self.result, peer_review_ranking=self.peer_review_ranking,
        ))

    def remeasurement_target(self, preferred: Measurement | None = None) -> Measurement | None:
        """검색에서 확인한 치수 중 모델이 요청한 값 또는 첫 후보의 우선 치수를 고른다."""
        if not self.remeasurements_by_product:
            return self.asked_measurement
        parts = self.remeasurements_by_product.values()
        if preferred and any(preferred in required for required in parts):
            return preferred
        return next(iter(parts))[0]

    def preview_chest(self, context: TurnContext) -> float | None:
        """이전 가슴둘레는 해당 치수를 다시 묻는 상품의 임시 판정에만 쓴다."""
        target = self.asked_measurement or self.remeasurement_target()
        return context.previous_chest_cm if target == "chest_cm" else None


class CheckedProgress(TypedDict):
    kind: Literal["changeChecked", "catalogChecked"]
    target: str
    count: NotRequired[int]


class Guidance(TypedDict):
    kind: Literal["guidance"]
    text: str


class TablePreview(TypedDict):
    kind: Literal["tablePreview"]
    petId: str
    sessionId: str
    table: list[dict]


TurnProgress = CheckedProgress | Guidance | TablePreview
ProgressCallback = Callable[[TurnProgress], None]


@dataclass
class ItemSearch:
    """한 품목의 최초 조건과 재검색으로 확인한 후보."""

    state: SearchState
    answer: TurnDraft | None = None
    requirements: UserRequirements | None = None
    candidates: dict[UUID, EvaluatedProductView] = field(default_factory=dict)
    saved_key: str | None = None
    confirmed_from_table: bool = False
    # 모델에 공개한 candidates와 달리 표에는 공개 한도 밖의 추천 가능 상품도 남긴다.
    table_candidates: dict[UUID, EvaluatedProductView] = field(default_factory=dict)
    evaluation: PurchaseEvaluation | None = None

    def clear_candidates(self) -> None:
        self.candidates.clear()
        self.table_candidates.clear()
        if self.evaluation:
            self.evaluation.invalidate()

    def revoke_product(self, pid: UUID) -> None:
        self.candidates.pop(pid, None)
        self.table_candidates.pop(pid, None)


@dataclass
class ShoppingTurn:
    """상품 판정에 필요한 사실과 후보. 변화 원문과 저장할 기록은 소유하지 않는다."""

    context: TurnContext
    previous: SearchState
    retry_deadline: float
    stock: StockSearch | None = None
    session_id: UUID | None = None
    applied_change_kinds: tuple[ChangeKind, ...] = field(default=(), init=False)
    added_allergies: tuple[str, ...] = field(default=(), init=False)
    allergy_correction: AllergyCorrection | None = field(default=None, init=False)
    asked_measurement: Measurement | None = None
    recovering_answer: bool = False
    on_progress: ProgressCallback | None = None
    publish_table: Callable[["ShoppingTurn"], None] | None = None
    has_table_preview: bool = False
    guidance: str = ""
    preview: WornPreview | None = None
    search: ItemSearch = field(init=False)
    multiple_items_requested: bool = False
    items: dict[str, ItemSearch] = field(default_factory=dict)
    saved_scopes: dict[str, SearchScope] = field(default_factory=dict)
    previous_evaluations: dict[str, PurchaseEvaluation] = field(default_factory=dict)
    saved_categories: dict[str, set[str]] = field(default_factory=dict)
    requested_saved_key: str | None = None
    table_results: dict[str, RecommendationResultView] = field(default_factory=dict)
    table_picks: dict[str, dict[UUID, EvaluatedProductView]] = field(default_factory=dict)
    detail_ids: set[UUID] = field(default_factory=set)

    def __post_init__(self) -> None:
        self.search = ItemSearch(self.previous)

    @property
    def can_search(self) -> bool:
        """쇼핑만 사용하는 경우에는 다른 업무의 검증을 기다리지 않는다."""
        return True

    def republish_table_preview(self) -> None:
        if self.publish_table and self.has_table_preview:
            self.publish_table(self)

    @property
    def last_search(self) -> ItemSearch:
        return next((s for s in self.items.values() if s.answer is self.answer), self.search)

    @property
    def requires_review(self) -> bool:
        return any(s.evaluation and s.evaluation.requires_review
                   for s in (self.search, *self.items.values()))

    @property
    def state(self) -> SearchState:
        return self.search.state

    @property
    def answer(self) -> TurnDraft | None:
        return self.search.answer

    @property
    def needs_remeasurement(self) -> bool:
        return bool(self.context.remeasure)

    @property
    def primary_remeasurement(self) -> Measurement | None:
        return self.context.remeasure[0] if self.context.remeasure else None
