"""펫 에이전트의 상품 검색과 추천 한 턴."""

import logging
from asyncio import CancelledError, create_task, shield, timeout, to_thread
from collections.abc import Callable
from copy import deepcopy
from dataclasses import dataclass, field, replace
from time import monotonic
from typing import Annotated, Literal, NotRequired, TypedDict
from uuid import UUID

from fastapi import HTTPException
from pydantic import Field
from pydantic_ai import Agent, Conversation, ModelResponse, ModelRetry, RunContext, ToolCallPart
from pydantic_ai.capabilities import AbstractCapability
from pydantic_ai.models import Model, ModelRequestContext
from pydantic_ai.usage import UsageLimits
from pydantic_ai_harness import WrapUpAtLimits
from sqlalchemy import select
from sqlalchemy.orm import Session, load_only

from app.codes.product_tags import PRODUCT_TAGS
from app.core.ai import AiCallError, resolve_model, run_agent_guarded
from app.core.db import engine
from app.pet_changes import service as pet_changes
from app.pet_changes.schemas import ChangeInput, ChangeRead, ChangesRead
from app.pets.schemas import Allergy, PetRead
from app.pets.service import get_pet
from app.products.ingredients import normalize_name
from app.products.models import Product
from app.products.schemas import ProductDetail
from app.products.service import _visible_products, get_product
from app.recommendations.answer_validation import (
    MAX_ITEM_PICKS,
    MAX_TURN_TOOLS,
    InvalidProductSelection,
    ShoppingAnswer,
    recommendation_candidates,
    resolve_item_recommendations,
    resolve_recommendations,
    update_candidates,
)
from app.recommendations.basket import personal_evidence
from app.recommendations.chat_changes import ReportedChange
from app.recommendations.chat_store import Chat, load_chat, save_chat, store_turn
from app.recommendations.ports import load_alias_map, load_visible_products
from app.recommendations.prompts import SHOPPING_INSTRUCTIONS
from app.recommendations.prompts import profile_prompt as _profile_prompt
from app.recommendations.prompts import turn_prompt as _turn_prompt
from app.recommendations.schemas import (
    ChatSessionView,
    EvaluatedProductView,
    PanelTarget,
    RecommendationResultView,
    Replacement,
    SessionMeasurements,
    ShoppingResults,
    ShoppingRow,
    ShoppingTurnRequest,
    ShoppingTurnResponse,
    TableSelection,
    WornPreview,
)
from app.recommendations.search_scope import (
    RequestedCondition,
    SearchArgumentError,
    SearchRequest,
    SearchScope,
    SearchState,
    TurnContext,
    UserRequirements,
    _is_valid_quote,
    condition_labels,
    exploration_scope,
    prepare_search,
)
from app.recommendations.service import (
    catalog_categories,
    clothing_dislike_codes,
    evaluate_shopping_turn,
)
from app.recommendations.stock_alternatives import (
    PendingStockQuestion,
    ShoppingTable,
    StockAlternative,
    StockSearch,
    find_stock_alternatives,
)
from app.reviews.models import Review
from app.reviews.service import list_product_reviews
from app.reviews.summary import close_fit
from app.size_verdicts.service import judge_product
from app.snack_verdicts.service import EDIBLE

logger = logging.getLogger(__name__)
RESPONSE_TARGET_SECONDS = 5.0
TURN_TIMEOUT_SECONDS = 30.0
FINALIZATION_RESERVE_SECONDS = 5.0
_CHEST_QUESTION = "체중이 달라졌다고 하셔서요. 지금 가슴둘레를 재면 몇 cm인가요?"
_INITIAL_CHEST_QUESTION = "사이즈를 확인하려면 가슴둘레가 필요해요. 지금 재면 몇 cm인가요?"
MAX_CHECK_CARDS_PER_ITEM = 3
MAX_DESCRIPTION_CHARS = 1500
MAX_REVIEW_CHARS = 400
MAX_REVIEW_EXAMPLES = 3


@dataclass
class TurnDraft:
    reply: str
    searched_key: str | None = field(default=None, kw_only=True)
    conditions: list[str] = field(default_factory=list)
    result: RecommendationResultView | None = None
    quick_replies: list[str] = field(default_factory=list)
    previous_chest_cm: float | None = None
    experiences: dict = field(default_factory=dict)
    evidence: dict[UUID, dict] = field(default_factory=dict)
    asked_chest: bool = False
    chest_check_ids: set[UUID] = field(default_factory=set)
    initial_chest_ids: set[UUID] = field(default_factory=set)
    stock_cards: list[StockAlternative] | None = None
    chest_question: str = _CHEST_QUESTION

    @property
    def needs_chest_question(self) -> bool:
        return self.asked_chest or bool(self.chest_check_ids)


def _visible_checks(result: RecommendationResultView) -> list[EvaluatedProductView]:
    """도구에 공개한 순서와 선택 가능한 범위를 일치시킨다."""
    return result.needs_check[:2]


class TurnProgress(TypedDict):
    kind: Literal["changeChecked", "catalogChecked"]
    target: str
    count: NotRequired[int]


ProgressCallback = Callable[[TurnProgress], None]

_CHANGE_LABELS = {
    "no_allergy": "알레르기",
    "weight_gain": "체중 변화", "weight_loss": "체중 변화", "weight_kg": "체중",
    "neck_cm": "목둘레", "chest_cm": "가슴둘레", "back_cm": "등길이", "allergy": "알레르기",
}


@dataclass
class ItemSearch:
    """한 품목의 최초 조건과 재검색으로 확인한 후보."""

    state: SearchState
    answer: TurnDraft | None = None
    requirements: UserRequirements | None = None
    candidates: dict[UUID, EvaluatedProductView] = field(default_factory=dict)
    saved_key: str | None = None


class AllergyCorrection(TypedDict):
    name: str
    status: Literal["confirmation_required", "profile_edit_required", "not_found"]


@dataclass
class ShoppingTurn:
    context: TurnContext
    previous: SearchState
    retry_deadline: float
    stock: StockSearch | None = None
    session_id: UUID | None = None
    changes: list[ChangeInput] = field(default_factory=list)
    allergy_correction: AllergyCorrection | None = None
    remeasure_chest: bool = False
    asked_chest: bool = False
    has_weight_change: bool = False
    measurements: dict[str, ChangeRead] = field(default_factory=dict)
    measurement_question: TurnDraft | None = None
    awaiting_change_validation: bool = False
    on_progress: ProgressCallback | None = None
    preview: WornPreview | None = None
    search: ItemSearch = field(init=False)
    items: dict[str, ItemSearch] = field(default_factory=dict)
    saved_scopes: dict[str, SearchScope] = field(default_factory=dict)
    detail_ids: set[UUID] = field(default_factory=set)

    def __post_init__(self) -> None:
        self.search = ItemSearch(self.previous)

    @property
    def state(self) -> SearchState:
        return self.search.state

    @property
    def answer(self) -> TurnDraft | None:
        return self.search.answer


class ShoppingToolOrder(AbstractCapability[ShoppingTurn]):
    """한 응답의 도구들은 같은 턴을 수정하므로 변화 검증부터 순차 실행한다."""

    async def after_model_request(
        self, ctx: RunContext[ShoppingTurn], *, request_context: ModelRequestContext,
        response: ModelResponse,
    ) -> ModelResponse:
        calls = [p for p in response.parts if isinstance(p, ToolCallPart)]
        if len(calls) > 1 and any(p.tool_name == "final_result" for p in calls):
            raise ModelRetry("도구 요청과 최종 답변을 분리하세요. 먼저 필요한 도구만 요청하세요.")

        searches = [p for p in calls if p.tool_name == "search_products"]
        if len(searches) > 1 and any(not p.args_as_dict().get("target") for p in searches):
            raise ModelRetry("품목마다 target에 new 또는 기존 item_key를 지정하세요.")
        changes = [p for p in calls if p.tool_name == "record_pet_changes"]
        if not changes:
            return response
        if len(changes) > 1:
            raise ModelRetry("변화를 발생 순서대로 모아 record_pet_changes 한 번에 보내세요.")

        # 단독 빈 요청은 인자 검증에서 거절하되, 다음 답변까지 막지 않는다.
        # 검색이 같이 왔거나 앞선 변화 검증이 실패했다면 기존 차단을 유지한다.
        if len(calls) == 1 and changes[0].args_as_dict() == {"changes": []}:
            return response
        ctx.deps.awaiting_change_validation = True
        if calls[0] is changes[0]:
            return response

        # 추론·텍스트 부분과 도구 ID는 유지한다.
        ordered = iter([changes[0], *(p for p in calls if p is not changes[0])])
        return replace(response, parts=[
            next(ordered) if isinstance(p, ToolCallPart) else p for p in response.parts
        ])


shopper = Agent(
    deps_type=ShoppingTurn, output_type=ShoppingAnswer,
    instructions=SHOPPING_INSTRUCTIONS, retries=1,
    model_settings={"parallel_tool_calls": True},
    capabilities=[ShoppingToolOrder(), WrapUpAtLimits(
        prompt="추가 조회 없이 지금까지 확인한 근거로 최종 답변을 주세요.",
    )],
)


def _read_shopping_context(
    user_id: UUID, pet_id: UUID, session_id: UUID, stock: StockSearch | None,
) -> tuple[PetRead, dict[str, str], ChangesRead, float | None]:
    with Session(engine) as db:
        pet = pet_changes.effective_pet(db, user_id, pet_id, session_id)
        known = pet_changes.read_changes(db, user_id, pet_id, session_id)
        remeasure = "chest_cm" in known.remeasure
        weight = next((c.kind for c in reversed(known.changes)
                       if c.kind in pet_changes.WEIGHT_CHANGES), None)
        previous_chest = pet.chest_cm if remeasure else None
        if remeasure:
            pet = pet.model_copy(update={"chest_cm": None})
        if stock:
            stock.weight_change = weight
            stock.chest_cm = pet.chest_cm if weight else None
            if not remeasure:
                stock.awaiting_chest = False
        return pet, catalog_categories(db), known, previous_chest


@shopper.tool(sequential=True)
def record_pet_changes(
    ctx: RunContext[ShoppingTurn], changes: list[ReportedChange],
    corrected_allergy: Annotated[str | None, Field(
        description="일반 추천에서 잘못 말한 기존 알레르기 원료명. 해제 승인이 아니다.",
        min_length=1, max_length=100,
    )] = None,
) -> dict:
    """새 변화 또는 기존 알레르기 정정을 전달한다. 상품 요청도 있으면 검색을 함께 보낸다."""
    turn = ctx.deps
    pet = turn.context.session_pet
    if (pet is None or turn.session_id is None or not (changes or corrected_allergy)
            or turn.changes or turn.allergy_correction):
        raise ModelRetry("이번 턴의 확정된 변화만 한 번에 전달하세요.")
    if corrected_allergy and turn.stock:
        raise ModelRetry("품절 교체 상담의 알레르기 정정은 최종 답변에 전달하세요.")
    try:
        verified = [
            c.verified(turn.session_id, turn.context.message, asked_chest=turn.asked_chest,
                       previous=turn.measurements.get(c.kind)
                       if c.corrects_value == getattr(pet, c.kind, None) else None)
            for c in changes
        ]
    except ValueError as error:
        if len(changes) == 1 and changes[0].value is not None and changes[0].kind in (
            "chest_cm", "back_cm", "neck_cm", "weight_kg",
        ):
            kind = changes[0].kind
            unit = "kg" if kind == "weight_kg" else "cm"
            turn.measurement_question = TurnDraft(
                f"지금 잰 {_CHANGE_LABELS[kind]} 값을 {unit}로 알려 주세요.",
                asked_chest=kind == "chest_cm",
            )
            return {"applied": [], "error": turn.measurement_question.reply}
        raise ModelRetry("변화 종류와 값, 원료명, 실측 질문 여부를 확인하세요.") from error

    # 정정은 기존 측정 시점을 유지한다. 체중 변화 전 기록을 고쳐도 재측정이 되지 않는다.
    pending = turn.remeasure_chest
    for change, reported in zip(verified, changes, strict=True):
        if change.kind in pet_changes.WEIGHT_CHANGES:
            pending = True
        elif change.kind == "chest_cm" and reported.corrects_value is not None and pending:
            turn.measurement_question = TurnDraft(_CHEST_QUESTION, asked_chest=True)
            return {"applied": [], "error": _CHEST_QUESTION}

    previous_allergy = pet.allergy_status
    correction = None
    with Session(engine) as db:
        if corrected_allergy:
            correction = _check_allergy_correction(db, turn.context, pet, corrected_allergy)
        pet = pet_changes.apply_changes(db, pet, verified)
    # 기록 요청만으로 적용을 단정하지 않는다. 기존 제한이나 동시 추가한 원료가 우선이다.
    if previous_allergy != "unknown" or pet.allergy_status != "none":
        verified = [c for c in verified if c.kind != "no_allergy"]
    stock = turn.stock
    for change in verified:
        if change.kind in pet_changes.WEIGHT_CHANGES:
            turn.has_weight_change = True
            turn.remeasure_chest = True
            if stock:
                stock.weight_change = change.kind
        elif change.kind == "chest_cm":
            turn.remeasure_chest = turn.has_weight_change and not change.happened_on
    previous_chest = turn.context.previous_chest_cm
    if turn.remeasure_chest:
        previous_chest = pet.chest_cm or previous_chest
        pet = pet.model_copy(update={"chest_cm": None})
    if stock:
        stock.chest_cm = pet.chest_cm if stock.weight_change else None
        stock.awaiting_chest = False

    turn.context = replace(turn.context, session_pet=pet,
                           previous_chest_cm=previous_chest if turn.remeasure_chest else None)
    turn.changes = verified
    turn.allergy_correction = correction
    turn.measurement_question = None
    turn.awaiting_change_validation = False
    if turn.on_progress:
        for label in dict.fromkeys(_CHANGE_LABELS[c.kind] for c in verified):
            turn.on_progress({"kind": "changeChecked", "target": f"{pet.name}의 {label}"})
    # 모델이 순서를 어겨 먼저 검색했다면 기존 후보로 답변하거나 승인할 수 없다.
    turn.search.answer = None
    turn.search.candidates.clear()
    turn.items.clear()
    turn.detail_ids.clear()
    return {
        "applied": [c.model_dump(include={"kind", "name", "value"}, exclude_none=True)
                     for c in verified],
        "is_saved": False, "chest_cm": pet.chest_cm, "allergy_status": pet.allergy_status,
        "allergies": [allergy.name for allergy in pet.allergies],
        **({"allergy_correction": turn.allergy_correction} if turn.allergy_correction else {}),
        "remeasure": ["chest_cm"] if turn.remeasure_chest else [],
        "instructions": "최종 allergy_status를 따르세요. 같이 요청한 검색은 반복하지 마세요.",
    }


def _record_changes(user_id: UUID, pet_id: UUID, session_id: UUID,
                    changes: list[ChangeInput], branch_from: UUID | None) -> None:
    with Session(engine) as db:
        pet_changes.record_chat_changes(
            db, user_id, pet_id, session_id, changes, branch_from=branch_from,
        )


def _unknown_ingredients(names: list[str]) -> list[str]:
    with Session(engine) as db:
        aliases = load_alias_map(db)
        return [name for name in names if normalize_name(name) not in aliases]


def _matching_allergy(name: str, pet: PetRead, aliases: dict[str, str]) -> Allergy | None:
    normalized = normalize_name(name)
    code = aliases.get(normalized)
    return next((a for a in pet.allergies if (
        normalize_name(a.name) == normalized or (code is not None and a.code == code)
    )), None)


def _check_allergy_correction(
    db: Session, context: TurnContext, pet: PetRead, name: str,
) -> AllergyCorrection:
    aliases = load_alias_map(db)
    allergy = _matching_allergy(name, pet, aliases)
    if not allergy:
        return {"name": name, "status": "not_found"}
    profile = get_pet(db, context.user_id, context.pet_id)
    if _matching_allergy(name, profile, aliases):
        return {"name": allergy.name, "status": "profile_edit_required"}
    return {"name": allergy.name, "status": "confirmation_required"}


def _purchase_conditions(
    pet: PetRead | None, conditions: list[RequestedCondition],
) -> list[RequestedCondition]:
    # 알레르기는 유효 프로필에서 매번 판정한다. 검색 상태에는 별도의 구매 조건만 남긴다.
    def may_duplicate_allergy(item: RequestedCondition) -> bool:
        return item.kind == "ingredient" and item.negated and not item.independent_of_allergy

    if not pet or not pet.allergies or not any(may_duplicate_allergy(item) for item in conditions):
        return conditions
    with Session(engine) as db:
        aliases = load_alias_map(db)
    return [item for item in conditions if not (
        may_duplicate_allergy(item) and item.value and _matching_allergy(item.value, pet, aliases)
    )]


def _drop_excluded(names: list[str], excluded: list[str]) -> list[str]:
    """닭과 닭고기처럼 이름이 달라도 같은 원료면 뺀다."""
    with Session(engine) as db:
        aliases = load_alias_map(db)
    codes = {aliases.get(normalize_name(name)) for name in excluded} - {None}
    return [name for name in names if aliases.get(normalize_name(name)) not in codes]


def _read_shopping_result(
    context: TurnContext, scope: SearchScope, check_deadline: Callable[[], None] | None,
) -> RecommendationResultView:
    return _evaluate_candidates(context, scope, check_deadline=check_deadline)


def _evaluate_candidates(
    context: TurnContext, scope: SearchScope, *, candidate_ids: set[UUID] | None = None,
    check_deadline: Callable[[], None] | None = None,
) -> RecommendationResultView:
    with Session(engine) as db:
        return evaluate_shopping_turn(
            db, context.user_id, context.pet_id, scope, check_deadline=check_deadline,
            chest_cm=context.chest_cm, previous_chest_cm=context.previous_chest_cm,
            session_pet=context.session_pet,
            candidate_ids=candidate_ids,
        )


def _has_actionable_check(item: EvaluatedProductView) -> bool:
    size = item.size
    if not item.needs_check_action:
        return False
    if item.allergy.status == "unknown":
        return True
    if size.status == "fit" or (size.status == "ambiguous" and size.closest_size_id):
        return True
    # A partial garment chart gives the owner a specific measurement to ask for.
    return size.requires_manual_check or (
        not size.missing_dog_parts and 0 < len(size.missing_product_parts) < 3
    )


def _resolve_item_checks(answer: TurnDraft, output: ShoppingAnswer) -> None:
    """품목별로 직접 확인 대상과 실측 대기를 확정한다. 다른 품목의 선택은 무시한다."""
    if not answer.result:
        return
    checks = answer.result.needs_check
    chosen = {item.product_id for item in _visible_checks(answer.result)} & set(output.check_ids)
    if chosen and output.measurement_target is None:
        answer.chest_check_ids.intersection_update(chosen | answer.initial_chest_ids)
    answer.asked_chest = answer.needs_chest_question
    # 원료·안전 안내는 직접 확인할 치수 후보의 선택과 독립적이다.
    answer.result.needs_check = [
        item for item in checks
        if item.product_id in chosen or item.product_id in answer.initial_chest_ids
        or item.size.status == "not_applicable"
        or (not chosen and not item.size.requires_manual_check)
    ]
    if answer.initial_chest_ids:
        # 최초 응답에도 대화 재조회와 같은 품목별 카드 상한을 적용한다.
        answer.result.needs_check = answer.result.needs_check[:MAX_CHECK_CARDS_PER_ITEM]


def _blocked_summary(
    checks: list[EvaluatedProductView], excluded: list[EvaluatedProductView],
) -> str:
    missing = checks[0]
    sold = next((
        item for item in [*excluded, *checks]
        if item.is_sold_out or item.size.availability == "sold_out"
    ), None)
    reply = f"{missing.name}: {missing.reasons[0]}"
    if sold and sold is not missing:
        reply += f" {sold.name}: 품절이에요." if sold.is_sold_out else (
            f" {sold.name}의 맞는 사이즈는 품절이에요."
        )
    return reply


def _fit_summaries(db: Session, pet: PetRead, ids: set[UUID]) -> dict[UUID, dict]:
    if not ids or pet.chest_cm is None:
        return {}

    grouped: dict[UUID, list[Review]] = {}
    for row in db.scalars(
        select(Review)
        .options(load_only(Review.product_id, Review.pet_id, Review.chest_cm, Review.size_label,
                           Review.answers, Review.aspects))
        .where(Review.product_id.in_(ids), Review.source != "example",
               Review.chest_cm.is_not(None), Review.size_label.is_not(None))
    ):
        grouped.setdefault(row.product_id, []).append(row)

    return {pid: fit.model_dump() for pid, rows in grouped.items() if (fit := close_fit(rows, pet))}


def _search_evidence(
    db: Session, context: TurnContext, ids: set[UUID], sized: set[UUID],
) -> dict[UUID, dict]:
    """검색에서 공개한 상위 후보만 묶어 읽는다. 판매자 문구는 판정에 사용하지 않는다."""
    summaries = {}
    if sized:
        pet = context.session_pet or get_pet(db, context.user_id, context.pet_id)
        if context.chest_cm is not None:
            pet = pet.model_copy(update={"chest_cm": context.chest_cm})
        summaries = _fit_summaries(db, pet, sized)

    evidence = {}
    for product in db.scalars(_visible_products().where(Product.id.in_(ids))):
        description = "\n".join(
            block["text"].strip() for block in product.description or []
            if block.get("type") == "text" and block.get("text", "").strip()
        )
        fields = {
            "description": description, "raw_materials": product.raw_materials,
            "raw_ingredients": product.raw_ingredients,
        }
        facts = {name: value[:240] for name, value in fields.items() if value}
        facts["truncated_fields"] = [k for k, v in fields.items() if v and len(v) > 240]
        if product.is_stretchy is not None:
            facts["is_stretchy"] = product.is_stretchy
        if product.id in sized:
            facts["close_fit"] = summaries.get(product.id)
        evidence[product.id] = facts
    return evidence


async def _evaluate_search(
    context: TurnContext, scope: SearchScope, *, check_deadline: Callable[[], None] | None,
) -> TurnDraft:
    result = await to_thread(_read_shopping_result, context, scope, check_deadline)
    # 전체 탐색에서는 실제 먹거리 후보가 있을 때만 제외 원료를 적용 조건으로 표시한다.
    if scope.category_filter is None and not any(
        item.category in EDIBLE
        for bucket in (result.recommended, result.needs_check, result.excluded)
        for item in bucket
    ):
        scope.excluded_ingredients = []
    labels = condition_labels(scope, context.categories)
    if scope.exploration_query:
        labels.append(scope.exploration_query)
    if scope.prefer_cheaper:
        result.recommended.sort(key=lambda item: item.price)
    if not result.recommended:
        result.needs_check.sort(key=lambda item: not (
            item.size.availability == "available"
            and "unknown" in item.preference_checks.values()
        ))
    visible_checks = [item for item in result.needs_check if _has_actionable_check(item)]
    # 카드에 노출할 수 없는 치수표 누락 등의 사유도 모델에 전달한다.
    if not result.recommended and not visible_checks and result.needs_check:
        reason = result.needs_check[0].needs_check_action
        if reason:
            result.blocked_by_reason = " ".join(filter(None, [result.blocked_by_reason, reason]))
    answer = TurnDraft("", labels, result)
    visible = recommendation_candidates(result) + visible_checks[:2]
    candidates = visible + result.excluded[:2]
    sizes = {item.product_id: item.size.recommended_size_id or item.size.closest_size_id
             for item in candidates if item.size.recommended_size_id or item.size.closest_size_id}
    ids = {item.product_id for item in visible[:3]}
    if ids or sizes:
        def read_evidence():
            if check_deadline:
                check_deadline()
            with Session(engine) as db:
                own = personal_evidence(db, context.user_id, context.pet_id, sizes) if sizes else {}
                evidence = _search_evidence(db, context, ids, ids & sizes.keys()) if ids else {}
                return own, evidence

        answer.experiences, answer.evidence = await to_thread(read_evidence)
    return answer


def _fallback_result_reply(result: RecommendationResultView, labels: list[str]) -> str:
    if result.recommended:
        return f"조건에 맞는 상품을 {len(result.recommended)}개 찾았어요."
    if result.needs_check:
        return _blocked_summary(result.needs_check, result.excluded)
    reason = result.blocked_by_reason or "지금 추천할 수 있는 상품을 찾지 못했어요."
    return " · ".join([*labels, reason])


def _validate_check_selection(turn: ShoppingTurn, output: ShoppingAnswer) -> None:
    selected = set(output.check_ids)
    if not selected:
        return
    shown = [
        card.product_id
        for search in (turn.items.values() if turn.items else [turn.search])
        if search.answer and search.answer.result
        for card in _visible_checks(search.answer.result)
    ]
    recommended = set(output.product_ids)
    recommended.update(pid for pick in output.item_picks for pid in pick.product_ids)
    if (output.action != "results" or len(selected) != len(output.check_ids)
            or not selected.issubset(shown) or selected.intersection(recommended)):
        raise ModelRetry("check_ids에는 최신 needs_check의 ID만 추천과 중복 없이 넣으세요.")
    if any(shown.count(pid) > 1 for pid in selected):
        raise ModelRetry("여러 품목에 나온 후보입니다. 범위를 좁히거나 선택을 보류하세요.")


@shopper.output_validator
def validate_product_ids(ctx: RunContext[ShoppingTurn], output: ShoppingAnswer) -> ShoppingAnswer:
    # 안전 안내는 상품 선택이나 생성 문구를 사용하지 않는다.
    if output.safety:
        return output

    if ctx.deps.awaiting_change_validation:
        if question := ctx.deps.measurement_question:
            return ShoppingAnswer(action="ask", reply=question.reply)
        raise ModelRetry("변화 검증이 끝나지 않았어요. 원문을 확인하고 다시 전달하세요.")

    turn = ctx.deps
    answer = turn.answer
    ids = output.product_ids
    _validate_check_selection(turn, output)
    if output.action != "results":
        if ids or output.item_picks:
            raise ModelRetry("조회 없이 특정 상품을 추천할 수 없어요. 일반적인 기준만 안내하세요.")
        return output

    try:
        if turn.items:
            resolve_item_recommendations(_item_candidates(turn), output)
        elif output.item_picks:
            raise InvalidProductSelection("item_key 없는 단일 검색에는 product_ids를 사용하세요.")
        elif not answer:
            raise InvalidProductSelection("먼저 상품을 조회하거나 상품 선택 없이 답하세요.")
        elif answer.result is None:
            if ids:
                raise InvalidProductSelection(
                    "최신 recommended의 product_id만 중복 없이 선택하세요."
                )
        else:
            if len(ids) > MAX_ITEM_PICKS:
                raise InvalidProductSelection("한 품목에서 최대 3개만 고르세요.")
            resolve_recommendations(
                turn.search.candidates, ids, has_explanation=bool(output.message()),
            )
    except InvalidProductSelection as error:
        raise ModelRetry(str(error)) from error
    return output


def _review_excerpts(db: Session, pet: PetRead, product_id: UUID) -> list[dict]:
    page = list_product_reviews(db, product_id, limit=50, offset=0, pet=pet)
    excerpts = []
    for review in page.reviews:
        content = (review.content or "").strip()
        if review.source == "example" or review.pet_id == pet.pet_id or not content:
            continue

        excerpts.append({
            "content": content[:MAX_REVIEW_CHARS], "truncated": len(content) > MAX_REVIEW_CHARS,
            "size_label": review.size_label, "weight_kg": review.weight_kg,
            "chest_cm": review.chest_cm, "rating": review.rating,
        })
        if len(excerpts) == MAX_REVIEW_EXAMPLES:
            break
    return excerpts


def _read_detail(
    product_id: UUID, review_context: TurnContext | None,
) -> tuple[ProductDetail | None, dict | None]:
    with Session(engine) as db:
        detail = get_product(db, product_id)
        if not detail or detail.product_id != product_id or not review_context:
            return detail, None
        pet = getattr(review_context, "session_pet", None) or get_pet(
            db, review_context.user_id, review_context.pet_id,
        )
        if (chest := getattr(review_context, "chest_cm", None)) is not None:
            pet = pet.model_copy(update={"chest_cm": chest})
        fit = _fit_summaries(db, pet, {product_id}).get(product_id) if detail.sizes else None

        return detail, {
            "reviews": _review_excerpts(db, pet, product_id),
            "close_fit": fit,
        }


class RetryDeadlineExceeded(Exception):
    """재검색 시간 소진. DB 자체 장애와 구별한다."""


def _catalog_progress(
    scope: SearchScope, categories: dict[str, str], candidates: list[EvaluatedProductView],
) -> list[TurnProgress]:
    # 탐색어는 대안이 섞일 수 있어 실제 상품명·태그와 일치하는 대상만 표시한다.
    terms = (scope.query or scope.exploration_query).split()
    grouped: dict[str, set[UUID]] = {}
    for item in candidates:
        tags = {PRODUCT_TAGS.get(tag, tag) for tag in item.tags}
        target = next((term for term in terms if term in item.name or term in tags),
                      categories.get(item.category))
        if target:
            grouped.setdefault(target, set()).add(item.product_id)

    return [{"kind": "catalogChecked", "target": target, "count": len(ids)}
            for target, ids in grouped.items()]


def _chest_remeasurement_candidates(result: RecommendationResultView) -> list[EvaluatedProductView]:
    """치수 판정의 근거로 질문하되, 구매를 막는 다른 사유가 있으면 질문을 보류한다."""
    return [
        card for card in [*result.recommended, *result.needs_check, *result.excluded]
        if "chest_cm" in card.size.missing_profile_parts and not card.conflict_reasons
    ]


async def _observe_search(
    turn: ShoppingTurn, search: ItemSearch, scope: SearchScope, *, retry: bool = False,
) -> dict:
    # to_thread의 대기를 취소해도 실행 중인 동기 작업은 다음 경계에서 직접 멈춰야 한다.
    def check_deadline() -> None:
        if monotonic() >= turn.retry_deadline:
            raise RetryDeadlineExceeded

    stock = turn.stock
    missing_chest = turn.remeasure_chest or (
        stock and stock.weight_change and stock.chest_cm is None
    )
    previous = turn.context.previous_chest_cm
    deadline_check = check_deadline if retry else None
    # 대화 프로필이 없으면 저장된 변경 전 치수로 판정하지 않는다.
    if missing_chest and turn.context.session_pet is None and scope.category_filter == "clothes":
        return _await_current_chest(turn, search)

    if not scope.category_filter or scope.category_filter in EDIBLE:
        scope.excluded_ingredients = list(dict.fromkeys([
            *search.state.retained_ingredients(), *(stock.allergies if stock else []),
        ]))
    answer = await _evaluate_search(turn.context, scope, check_deadline=deadline_check)
    if retry:
        check_deadline()
    result = answer.result
    if result is None:
        raise ValueError("상품 판정 결과가 누락됐습니다.")

    # 완료된 재검색만 저장한다. 다른 검색 표현의 후보를 새 범위로 복원하지 않는다.
    if retry and search.state.scope and scope.query != search.state.scope.query:
        search.state.scope.query = scope.query
        search.candidates.clear()
    waiting = (
        _chest_remeasurement_candidates(result) if missing_chest or previous is not None else []
    )
    if stock is None and not missing_chest and previous is None:
        waiting = [
            card for card in result.needs_check
            if "chest_cm" in card.size.missing_profile_parts
            and not (card.conflict_reasons or card.is_sold_out or card.size.requires_manual_check)
        ]
        answer.initial_chest_ids = {card.product_id for card in waiting}
        if waiting:
            answer.chest_question = _INITIAL_CHEST_QUESTION
    answer.chest_check_ids = {card.product_id for card in waiting}

    # 화면에서 생략하는 확인 필요 상품도 이전 추천 자격을 잃는다.
    update_candidates(search.candidates, result)
    result.needs_check = (
        [item for item in result.needs_check if item.product_id in answer.initial_chest_ids]
        + [item for item in result.needs_check
           if item.product_id not in answer.initial_chest_ids and _has_actionable_check(item)]
    )
    if search.state.scope and scope.excluded_ingredients:
        search.state.scope.excluded_ingredients = search.state.retained_ingredients()
    search.answer = answer
    candidates = recommendation_candidates(result)

    def facts(item):
        data = _product_facts(item)
        if evidence := answer.evidence.get(item.product_id):
            data.update(evidence)
            seller = [key for key in ("description", "raw_materials", "raw_ingredients",
                                      "is_stretchy") if key in evidence]
            if seller:
                data["untrusted_fields"]["seller"] = seller
            if evidence.get("close_fit"):
                data["untrusted_fields"]["reviewers"] = ["close_fit.size_label"]
        if item.product_id in answer.experiences:
            data["own_size_experience"] = answer.experiences[item.product_id]
        return data

    observation = {
        **({"missing": "chest_cm"} if waiting and previous is None else {}),
        **({"previous_chest_cm": previous} if waiting and previous is not None else {}),
        "conditions": answer.conditions, "blocked_by_reason": result.blocked_by_reason,
        "available_ids": [str(pid) for pid in search.candidates],
        "recommended": [facts(item) for item in candidates],
        "needs_check": [facts(item) for item in _visible_checks(result)],
        "excluded": [facts(item) for item in result.excluded[:2]],
    }
    if waiting and previous is None:
        observation["awaiting_measurement"] = [
            {"name": card.name, "missing": "chest_cm"}
            for card in waiting[:MAX_CHECK_CARDS_PER_ITEM]
        ]
    if scope.query and not candidates and not result.needs_check and not waiting:
        observation["keywords"] = scope.query
        observation["retry_hint"] = (
            "표기·동의어 변경은 keywords 전체 교체. query는 추가 필터입니다."
        )
    if turn.context.session_pet and (not scope.category_filter or scope.category_filter in EDIBLE):
        observation["allergies"] = [a.name for a in turn.context.session_pet.allergies]
    if turn.on_progress:
        for event in _catalog_progress(scope, turn.context.categories, candidates):
            turn.on_progress(event)
    return observation


def _await_current_chest(turn: ShoppingTurn, search: ItemSearch) -> dict:
    if turn.stock:
        turn.stock.awaiting_chest = True
    search.candidates.clear()
    search.answer = TurnDraft(_CHEST_QUESTION, asked_chest=True)
    return {"searched": False, "missing": "chest_cm", "reason": "체중 변화 후 새 실측 필요"}


def _product_facts(item: EvaluatedProductView) -> dict:
    facts = {
        "untrusted_fields": {"catalog": ["name", "tags"]},
        "product_id": str(item.product_id), "bucket": item.bucket,
        "name": item.name, "price": item.price, "tags": item.tags, "category": item.category,
        "conflicts": item.conflict_reasons, "warnings": item.warnings,
        "size_status": item.size.status, "allergy_status": item.allergy.status,
        "allergy_reason": item.allergy.reason_code,
        "closest_size": item.size.closest_size_label,
        "size": item.size.recommended_size_label, "size_availability": item.size.availability,
        "is_sold_out": item.is_sold_out, "reasons": item.reasons, "check": item.needs_check_action,
        "missing_profile_parts": list(item.size.missing_profile_parts),
        "missing_product_parts": item.size.missing_product_parts,
    }
    return {k: v for k, v in facts.items() if v is not None and v != []}


async def _verify_ingredient_limits(
    previous: SearchState, state: SearchState, pet: PetRead | None,
) -> SearchState:
    if state.unresolved_constraint and not state.pending_override:
        return state

    retained = previous.retained_ingredients()
    limits = state.retained_ingredients()
    verify = [name for name in limits if name not in retained]
    if state.scope and state.scope.category_filter in EDIBLE:
        verify = limits
    if state.scope:
        verify = [*verify, *state.scope.required_ingredients]
    if verify and (unknown := await to_thread(_unknown_ingredients, verify)):
        reason = f"원료 사전에서 ‘{', '.join(unknown)}’을 확인할 수 없어요. 원료명을 알려 주세요."
        return previous.model_copy(update={
            "unresolved_constraint": reason, "pending_override": None,
        })
    state.ingredient_limits = limits
    # 전에 포함하라고 한 원료라도 나중에 제외하거나 알레르기로 알리면 더는 요구하지 않는다.
    excluded = [*limits, *(a.name for a in pet.allergies)] if pet else limits
    if excluded and state.scope and previous.scope and previous.scope.required_ingredients:
        earlier = previous.scope.required_ingredients
        kept = await to_thread(_drop_excluded, earlier, excluded)
        state.scope.required_ingredients = [
            name for name in state.scope.required_ingredients
            if name in kept or name not in earlier
        ]
    return state


def _shared_limits(turn: ShoppingTurn) -> list[str]:
    """제외 원료는 품목이 아니라 대화 전체에 유지한다."""
    states = [turn.state, *(item.state for item in turn.items.values())]
    return list(dict.fromkeys(name for state in states for name in state.retained_ingredients()))


def validate_search_args(ctx: RunContext[ShoppingTurn], request: SearchRequest) -> None:
    turn = ctx.deps
    search = turn.search
    target = request.target
    if target is not None:
        if search.answer and not turn.items:
            raise ModelRetry("단일 검색의 재조회는 target을 생략하세요.")
        if target not in turn.items:
            if target != "new" and target not in turn.saved_scopes:
                raise ModelRetry("현재 표나 이번 검색 결과의 item_key를 사용하세요.")
            if request.confirm_override:
                raise ModelRetry("target을 지정한 품목 검색에는 confirm_override를 넣지 마세요.")
            if target != "new" and request.category is not None:
                raise ModelRetry("저장된 품목은 target을 유지하고 category를 생략하세요.")
            if target != "new" and any(c.kind == "budget" for c in request.conditions):
                scope = turn.saved_scopes[target]
                if not (
                    scope.category_filter or (scope.query and not scope.query_inferred)
                    or scope.traits or scope.required_ingredients
                    or (request.keywords or "").strip() or request.query.strip()
                ):
                    raise ModelRetry(
                        "이 행의 확정 품목이 없어요. 기존 후보로 대상을 알 수 있다면 "
                        "keywords에 넣고, 모호하면 상품을 새로 찾기 전에 어떤 품목인지 확인하세요."
                    )
            return
        search = turn.items[target]
    elif turn.items:
        raise ModelRetry("재조회할 품목의 item_key를 target에 넣으세요.")
    confirmed = search.requirements
    if confirmed and not confirmed.allows_retry(request.requirements()):
        raise ModelRetry("이번 턴의 사용자 조건은 이미 확정됐어요. 탐색 인자만 보내세요.")
    if confirmed and request.keywords:
        terms = set(request.keywords.split())
        if any(item.kind == "search_term" and item.negated and item.value in terms
               for item in confirmed.conditions):
            raise ModelRetry("이번 턴에 교체한 이전 검색어를 keywords에서 빼세요.")


@shopper.tool(sequential=True, args_validator=validate_search_args)
async def search_products(ctx: RunContext[ShoppingTurn], request: SearchRequest) -> dict:
    """상품 후보와 판정·재고가 필요할 때 호출한다. 현재 사용 상황을 묻는 턴에는 호출하지 않는다.

    search.scope의 조건을 그대로 이어가면 {}만 보낸다. 이전 상품명·상품군은 생략한다.
    종류·브랜드는 keywords로 검색한다. 원문을 복사할 필요 없이 카탈로그에 맞게 표현한다.
    품목 자체를 강조해도 conditions에는 별도로 요구한 기능·용도·예산 등만 넣는다.
    """
    turn = ctx.deps
    if turn.awaiting_change_validation:
        return {"searched": False, "error": "변화 검증 후 검색을 다시 요청하세요."}
    key = request.target
    if key == "new":
        key = f"item:{len(turn.items) + 1}"
    search = turn.items.get(key) if key else turn.search
    if search is None:
        search = ItemSearch(SearchState(
            scope=turn.saved_scopes.get(key), ingredient_limits=_shared_limits(turn),
            pending_conditions=turn.previous.pending_conditions,
        ), saved_key=key if key in turn.saved_scopes else None)

    turn.detail_ids.clear()
    observation = await _search_one(turn, search, request)
    if key:
        turn.items[key] = search
        turn.search.answer = search.answer  # 상세·비교 도구의 번호는 직전 조회 기준이다.
        return {"item_key": key, **observation}
    return observation


async def _search_one(turn: ShoppingTurn, search: ItemSearch, request: SearchRequest) -> dict:
    previous = search.state
    if search.answer and (previous.scope or previous.unresolved_constraint):
        if not search.answer.result or not previous.scope:
            return {"error": search.answer.reply}
        try:
            scope = previous.scope
            if request.keywords is not None:
                terms = " ".join(dict.fromkeys(request.keywords.split()))
                if not terms:
                    raise SearchArgumentError("재검색할 상품 종류·브랜드를 지정하세요.")
                scope = scope.model_copy(update={"query": terms})
            plan = exploration_scope(scope, request, turn.context.categories)
        except SearchArgumentError as error:
            raise ModelRetry(str(error)) from error
        return await _search_before_deadline(turn, search, plan)

    try:
        conditions = await to_thread(
            _purchase_conditions, turn.context.session_pet, request.conditions,
        )
        state = prepare_search(
            turn.context, request.model_copy(update={"conditions": conditions}), previous,
        )
        scope = state.scope
        if scope and not state.unresolved_constraint:
            plan = exploration_scope(scope, request, turn.context.categories)
    except SearchArgumentError as error:
        raise ModelRetry(str(error)) from error
    search.state = await _verify_ingredient_limits(previous, state, turn.context.session_pet)
    if search.state.unresolved_constraint:
        search.answer = TurnDraft(search.state.unresolved_constraint)
        return {"error": search.answer.reply}
    if not scope:
        # 조회 대상이 비어 있다는 사실만 전달한다. 서버 문구는 모델이 묻지 못할 때만 쓴다.
        search.answer = TurnDraft("어떤 상품을 찾으시나요?")
        return {"searched": False, "missing": "search_target"}

    plan.required_ingredients = search.state.scope.required_ingredients.copy()
    search.requirements = request.requirements()
    return await _observe_search(turn, search, plan)


async def _search_before_deadline(
    turn: ShoppingTurn, search: ItemSearch, scope: SearchScope,
) -> dict:
    remaining = turn.retry_deadline - monotonic()
    if remaining <= 0:
        return {"error": "추가 검색 없이 직전 판정으로 답하세요."}

    budget = timeout(remaining)
    try:
        async with budget:
            return await _observe_search(turn, search, scope, retry=True)
    except RetryDeadlineExceeded:
        pass
    except TimeoutError:
        if not budget.expired():
            raise
    return {"error": "재검색 시간이 끝났어요. 직전 판정으로 답하세요."}


def _visible_candidates(turn: ShoppingTurn) -> list[EvaluatedProductView]:
    if not turn.answer or not turn.answer.result:
        return []
    result = turn.answer.result
    return recommendation_candidates(result) + _visible_checks(result)


@shopper.tool(sequential=True)
def compare_products(ctx: RunContext[ShoppingTurn], indices: list[int]) -> dict:
    """최근 조회의 recommended 다음 needs_check 순서로 0부터 센 후보 2~3개를 비교한다."""
    turn = ctx.deps
    candidates = _visible_candidates(turn)
    if not 2 <= len(indices) <= 3 or len(set(indices)) != len(indices) or any(
        not 0 <= index < len(candidates) for index in indices
    ):
        return {"error": "최근 조회한 서로 다른 후보 번호를 확인하세요."}

    return {"items": [_product_facts(candidates[index]) for index in indices]}


@shopper.tool(sequential=True)
async def product_detail(
    ctx: RunContext[ShoppingTurn], index: int, include_reviews: bool = False,
) -> dict:
    """최근 후보의 상세 조회. include_reviews로 후기 발췌와 유사 가슴둘레 착용 통계를 본다."""
    turn = ctx.deps
    candidates = _visible_candidates(turn)
    if not 0 <= index < len(candidates):
        return {"error": "최근 조회한 후보 번호를 확인하세요."}

    item = candidates[index]
    detail, review_data = await to_thread(
        _read_detail, item.product_id, turn.context if include_reviews else None,
    )
    if not detail or detail.product_id != item.product_id:
        return {"error": "현재 상품 상세를 확인할 수 없어요."}
    turn.detail_ids.add(item.product_id)
    description = "\n".join(
        block.text.strip() for block in detail.description or []
        if block.type == "text" and block.text.strip()
    )
    return {
        "untrusted_fields": {
            "catalog": ["name", "tags"],
            "seller": ["description", "raw_ingredients", "ingredients", "raw_materials",
                       "is_stretchy"],
            **({"reviewers": ["reviews", "close_fit.size_label"]} if review_data else {}),
        },
        "product_id": str(item.product_id), "name": item.name, "tags": detail.tags,
        "description": description[:MAX_DESCRIPTION_CHARS] or None,
        "description_truncated": len(description) > MAX_DESCRIPTION_CHARS,
        **(review_data or {}),
        "raw_ingredients": detail.raw_ingredients,
        "ingredients": list(dict.fromkeys(row.raw_name for row in detail.ingredients)),
        "raw_materials": detail.raw_materials, "is_stretchy": detail.is_stretchy,
    }


def _item_candidates(turn: ShoppingTurn) -> dict[str, dict[UUID, EvaluatedProductView]]:
    return {key: item.candidates for key, item in turn.items.items()}


def _result_notices(
    result: RecommendationResultView | None, *, previous_chest: float | None = None,
) -> list[str]:
    notices = []
    for item in result.recommended if result is not None else []:
        if item.size.status == "ambiguous":
            name = " ".join(item.name.split())
            reason = " ".join(item.size.reason.split())
            notices.append(f"착용 주의: {name} — {reason}")
    if previous_chest is not None:
        notices.append(f"이전 가슴둘레 {previous_chest:g}cm 기준의 임시 판정이에요.")
    return notices


def _result_reply(
    output: ShoppingAnswer, result: RecommendationResultView | None = None,
    *, asked_chest: bool = False, previous_chest: float | None = None,
    chest_question: str = _CHEST_QUESTION,
) -> str:
    notices = _result_notices(result, previous_chest=previous_chest if asked_chest else None)
    question_in_headline = (
        output.measurement_target == "chest_cm" and output.headline.rstrip().endswith("?")
    )
    question = chest_question if asked_chest and not question_in_headline else ""
    return output.message(notices=notices, question=question)


def _finish_items(
    turn: ShoppingTurn, output: ShoppingAnswer, journey: ShoppingTable,
) -> TurnDraft:
    cards_by_item = resolve_item_recommendations(_item_candidates(turn), output)
    unique_cards: dict[UUID, EvaluatedProductView] = {}
    for cards in cards_by_item.values():
        for card in cards:
            unique_cards.setdefault(card.product_id, card)
    if output.product_ids:
        selected = [unique_cards[pid] for pid in output.product_ids]
    else:
        selected = list(unique_cards.values())
    result = RecommendationResultView(pet_id=turn.context.pet_id, recommended=selected)
    pending = None
    pending_key = None
    chest_question = _CHEST_QUESTION
    for item_key, item in turn.items.items():
        scope, answer = item.state.scope, item.answer
        if not scope or not answer:
            continue
        _resolve_item_checks(answer, output)
        if answer.asked_chest:
            pending = item.state
            chest_question = answer.chest_question
        if not answer.result:
            continue
        cards = cards_by_item.get(item_key, [])
        checks = answer.result.needs_check[:MAX_CHECK_CARDS_PER_ITEM]
        excluded = answer.result.excluded[:3]
        key = item.saved_key
        if key:
            journey.active_key = key
        journey.remember_search(
            scope, [*cards, *checks, *excluded],
            previous_scope=journey.searches[key] if key else None,
        )
        if answer.asked_chest:
            pending_key = journey.active_key
        result.needs_check.extend(checks)
        result.excluded.extend(excluded)
        turn.search.state = item.state

    # 실측 답변은 대기하던 품목으로 이어진다. 완료한 품목은 표에 남긴다.
    if pending:
        turn.search.state = pending
    if pending_key:
        journey.active_key = pending_key
    previous_chest = turn.context.previous_chest_cm if pending_key else None
    reply = _result_reply(
        output, result, asked_chest=pending is not None,
        previous_chest=previous_chest, chest_question=chest_question,
    ) or "품목별로 확인했어요."
    blocked = [item.state.unresolved_constraint for item in turn.items.values()
               if item.state.unresolved_constraint]
    if blocked:
        reply = "\n".join(dict.fromkeys([*blocked, reply]))
    return TurnDraft(
        reply, result=result, asked_chest=pending is not None, previous_chest_cm=previous_chest,
        chest_question=chest_question,
        searched_key="all" if len(turn.items) > 1 else journey.active_key,
    )


def _finish_turn(turn: ShoppingTurn, output: ShoppingAnswer) -> TurnDraft:
    context, answer = turn.context, turn.answer
    if output.safety == "urgent":
        return TurnDraft("즉시 동물병원에 연락해 진료를 받아 주세요. 응급 상황일 수 있어요.")
    if output.safety == "medical":
        return TurnDraft("진단이나 치료, 약 사용은 아이의 상태를 아는 수의사와 상의해 주세요.")

    stock = turn.stock
    if answer:
        _resolve_item_checks(answer, output)
        if answer.result and (answer.asked_chest or output.action == "results"):
            selected = resolve_recommendations(
                turn.search.candidates, output.product_ids,
                has_explanation=answer.asked_chest or bool(output.message()),
            )
            answer.result.recommended = selected
            if selected:
                answer.result.blocked_by_reason = None
    if answer and answer.asked_chest:
        if (context.previous_chest_cm is None and answer.result
                and not (answer.result.recommended or answer.result.needs_check)):
            answer.result = None
        if stock:
            stock.awaiting_chest = True
        answer.previous_chest_cm = context.previous_chest_cm if answer.result is not None else None
        answer.reply = _result_reply(
            output, answer.result, asked_chest=True,
            previous_chest=answer.previous_chest_cm,
            chest_question=answer.chest_question,
        )
        return answer
    if turn.remeasure_chest or (stock and stock.weight_change and stock.chest_cm is None):
        if (stock and stock.awaiting_chest and not answer) or (
            output.action == "ask" and output.measurement_target == "chest_cm"
        ):
            if stock:
                stock.awaiting_chest = True
            if output.action == "ask" and output.measurement_target == "chest_cm":
                return TurnDraft(_result_reply(output, asked_chest=True), asked_chest=True)
            return TurnDraft(_CHEST_QUESTION, asked_chest=True)

    guidance = output.message()
    if answer and answer.result is None:
        if turn.state.unresolved_constraint or turn.state.scope:
            return answer
        if guidance and output.action in ("ask", "reply"):
            return TurnDraft(
                guidance, quick_replies=output.quick_replies if output.action == "ask" else [],
            )
        return answer
    if output.action == "results" and answer and answer.result:
        answer.reply = _result_reply(output, answer.result) if guidance else "\n".join(
            dict.fromkeys([
                answer.reply or _fallback_result_reply(answer.result, answer.conditions),
                *_result_notices(answer.result),
            ]),
        )
        answer.conditions = condition_labels(turn.state.scope, context.categories)
        return answer

    if output.action == "ask" and not answer:
        conditions = output.conditions
        turn.search.state = SearchState(
            ingredient_limits=turn.state.retained_ingredients(),
            scope=turn.state.scope,
            pending_conditions=[*turn.state.pending_conditions, *conditions],
        )
    if output.action == "ask" and guidance:
        return TurnDraft(guidance, quick_replies=output.quick_replies)
    return TurnDraft(guidance or "찾으시는 상품과 조건을 알려 주세요.")


def _read_stock_cards(user_id: UUID, pet_id: UUID, stock: StockSearch,
                      session_pet: PetRead | None = None):
    with Session(engine) as db:
        return find_stock_alternatives(
            db, user_id, pet_id, stock.product_id, stock.option_id, quantity=stock.quantity,
            previous=stock if stock.shown else None, excluded_ingredients=stock.allergies,
            session_pet=session_pet,
        )


async def prepare_stock_chat(
    user_id: UUID, pet_id: UUID, product_id: UUID, option_id: UUID, quantity: int,
    session_id: UUID | None = None,
) -> UUID | None:
    """후보가 있을 때만 열람 질문을 준비한다. 가상의 사용자 발화를 저장하지 않는다."""
    chat = await load_chat(user_id, pet_id, session_id)
    stock = StockSearch(
        product_id=product_id, option_id=option_id, quantity=quantity,
        **chat.metadata.pop("table", {}),
    )
    if chat.metadata.get("stock"):
        old = StockSearch.model_validate(chat.metadata["stock"])
        stock.allergies = old.allergies
        stock.weight_change = old.weight_change
        stock.chest_cm = old.chest_cm
        stock.searches = old.searches
        stock.active_key = old.active_key
        stock.candidates = old.candidates
        stock.selected = {k: v for k, v in old.selected.items() if k != "stock"}
        if (old.product_id, old.option_id, old.quantity) == (product_id, option_id, quantity):
            stock = old
    state = SearchState.model_validate(chat.metadata)
    stock.allergies = list(dict.fromkeys([*stock.allergies, *state.retained_ingredients()]))
    stock.pending = "view"
    stock.proposed = stock.approved = None
    stock.approval_id = None
    pet, _, _, _ = await to_thread(_read_shopping_context, user_id, pet_id, chat.session_id, stock)
    cards = await to_thread(_read_stock_cards, user_id, pet_id, stock, pet)
    if not cards:
        return None
    stock.remember_cards(cards)
    await save_chat(chat, {**chat.metadata, "stock": stock.model_dump(mode="json")})
    return chat.session_id


def _apply_stock_changes(
    context: TurnContext, stock: StockSearch, output: ShoppingAnswer,
    question: PendingStockQuestion, names: list[str],
) -> TurnDraft | None:
    """안전 제한은 즉시 추가한다. 해제는 직전 정정 질문의 대상에만 허용한다."""
    if output.safety:
        return None
    if old := output.corrected_allergy_quote:
        if context.session_pet and any(a.name == old for a in context.session_pet.allergies):
            return TurnDraft("기존 알레르기는 유지했어요. 변경 카드나 프로필에서 확인해 주세요.")
        if (old in stock.allergies and old not in names and _is_valid_quote(old, context.message)
                and names and not _unknown_ingredients(names)):
            stock.pending = "correction"
            stock.correction = old
            return TurnDraft(
                f"{', '.join(names)} 제외를 반영했어요. 이번 대화의 {old} 제외만 해제할까요?"
            )
        return TurnDraft("기존 제한은 유지했어요. 정정할 원료와 새로 피할 원료를 알려 주세요.")
    if output.is_unconditional_acceptance():
        stock.confirm_correction(question)
    return None


def _stock_reply(
    context: TurnContext, stock: StockSearch, output: ShoppingAnswer,
    *, new_allergies: list[str] | None = None,
) -> TurnDraft | None:
    question = stock.consume_question()
    names = new_allergies or []
    clarification = _apply_stock_changes(context, stock, output, question, names)
    if clarification:
        return clarification

    # 진료 안내와 일반 대화는 _finish_turn()에서 처리한다.
    if output.safety or (not output.stock_action and not names):
        return None
    # 가격 질문 등으로 이전 승인은 만료된다. 다시 요청한 경우에만 새 제안을 만든다.
    reoffer = stock.opened and output.stock_action == "reoffer"
    if not question.kind and not names and not reoffer:
        return TurnDraft("지금 확인을 기다리는 교체 제안이 없어요.")
    if output.stock_action == "decline":
        return TurnDraft("교체하지 않을게요.")
    if (stock.allergies or names) and _unknown_ingredients([*stock.allergies, *names]):
        return TurnDraft("원료를 확인할 수 없어 교체를 보류했어요. 원료명을 확인해 주세요.")

    cards = _read_stock_cards(context.user_id, context.pet_id, stock, context.session_pet)
    return _decide_stock_replacement(
        context.pet_id, stock, question, cards,
        accept=not names and output.is_unconditional_acceptance(), names=names,
    )


def _decide_stock_replacement(
    pet_id: UUID, stock: StockSearch, question: PendingStockQuestion,
    cards: list[StockAlternative], *, accept: bool, names: list[str] | None = None,
) -> TurnDraft:
    stock.remember_cards(cards)
    result = RecommendationResultView(pet_id=pet_id)
    stock.opened = True
    for card in cards:
        getattr(result, card.product.bucket).append(card.product)

    if accept:
        agreed = next((card for card in cards if question.matches_replacement(card)), None)
        if agreed and stock.approve_replacement(question, agreed):
            return TurnDraft("교체 요청을 확인했어요. 아직 장바구니는 바뀌지 않았어요.",
                             result=result, stock_cards=cards)

    best = stock.preferred_replacement(cards)
    if not best:
        return TurnDraft("지금 교체할 수 있는 후보가 없어요.", result=result, stock_cards=cards)

    reply = _propose_replacement(stock, best, len(result.needs_check))
    if names:
        reply = f"{', '.join(names)} 제외 조건을 반영했어요. {reply}"
    return TurnDraft(reply, result=result, stock_cards=cards)


def _propose_replacement(stock: StockSearch, best: StockAlternative, needs_check: int) -> str:
    stock.pending = "replace"
    stock.proposed = best.replacement_target
    reasons = []
    if stock.allergies:
        reasons.append(f"{', '.join(stock.allergies)} 제외 조건을 반영했어요.")
    if needs_check:
        reasons.append(f"확인이 필요한 후보 {needs_check}개는 보류했어요.")
    reasons.append(
        f"품절된 {best.source_name} {stock.quantity}개를 {best.product.name} ({best.option.name}) "
        f"{stock.quantity}개로 바꿀까요? {best.source_price * stock.quantity:,}원 → "
        f"{best.unit_price * stock.quantity:,}원"
    )
    return " ".join(reasons)


def _replacement_view(
    stock: StockSearch, cards: list[StockAlternative], revision: str | None,
) -> Replacement | None:
    approved = stock.approved if stock.approval_id else None
    question = stock.current_question()
    offer = None if approved else next((c for c in cards if question.matches_replacement(c)), None)
    target = approved or (offer.replacement_target if offer else None)
    if target is None:
        return None
    return Replacement(
        source_product_id=stock.product_id, source_option_id=stock.option_id,
        quantity=stock.quantity, product_id=target[0], option_id=target[1],
        unit_price=target[2], approved=approved is not None,
        approval_id=stock.approval_id if approved else None,
        offer_revision=revision if offer else None,
        option_name=offer.option.name if offer else None,
    )


def _load_journey(metadata: dict) -> ShoppingTable:
    if "stock" in metadata:
        return StockSearch.model_validate(metadata["stock"])
    journey = ShoppingTable.model_validate(metadata.get("table", {}))
    journey.discard_unverified_item_assignments()
    return journey


def _attach_fittings(rows: list[ShoppingRow], context: TurnContext) -> None:
    pet = context.session_pet
    ids = {
        c.product_id for row in rows for c in row.cards
        if c.category == "clothes" and not c.size.requires_manual_check
    }
    if not ids or pet is None:
        return

    # 과거 치수는 표시 전용이다. 승인이나 구매 판정에 쓰는 프로필은 바꾸지 않는다.
    if context.previous_chest_cm is not None:
        pet = pet.model_copy(update={"chest_cm": context.previous_chest_cm})
    with Session(engine) as db:
        verdicts = {
            p.detail.product_id: judge_product(pet, p.detail, category_detail=p.category_detail)
            for p in load_visible_products(db, product_ids=ids)
        }

    for row in rows:
        row.fittings = {c.product_id: verdicts[c.product_id] for c in row.cards
                        if c.product_id in verdicts}
        if row.fittings:
            row.chest_cm = pet.chest_cm
            row.previous_chest = context.previous_chest_cm is not None


def _read_table(
    context: TurnContext, journey: ShoppingTable, limits: list[str],
    *, stock_cards: list[StockAlternative] | None = None,
) -> tuple[list[ShoppingRow], list[StockAlternative]]:
    """세션에는 후보 ID와 검색 조건만 남기고 화면 복원과 선택 때 다시 판정한다."""
    rows = []
    cards = []
    stock = journey if isinstance(journey, StockSearch) else None
    if stock:
        limits = list(dict.fromkeys([*limits, *stock.allergies]))
    if stock and stock.opened and not _unknown_ingredients(stock.allergies):
        cards = stock_cards if stock_cards is not None else _read_stock_cards(
            context.user_id, context.pet_id, stock, context.session_pet,
        )
        if cards:
            label = context.categories.get(cards[0].product.category, "품절")
            rows.append(ShoppingRow(
                key="stock", label=f"{label} 대체",
                quantity=stock.quantity,
                notices={
                    c.product.product_id: c.product.needs_check_action or "상세를 확인해 주세요."
                    for c in cards if c.product.bucket == "needs_check"
                },
                cards=[c.product.model_copy(update={"price": c.unit_price}) for c in cards],
            ))
    for key, scope in journey.searches.items():
        if not journey.candidates[key]:
            if not stock and key == journey.active_key:
                rows.append(ShoppingRow(key=key, label=scope.query or "추천 상품", cards=[]))
            continue
        exclusions = list(dict.fromkeys([*scope.excluded_ingredients, *limits]))
        effective = scope.model_copy(update={"excluded_ingredients": exclusions})
        result = _evaluate_candidates(
            context, effective, candidate_ids=set(journey.candidates[key]),
        )
        by_id = {p.product_id: p for p in [
            *result.recommended, *result.needs_check, *result.excluded,
        ]}
        products = [by_id[pid] for pid in journey.candidates[key] if pid in by_id]
        if (stock and context.previous_chest_cm is None
                and stock.weight_change and stock.chest_cm is None):
            products = [
                item for item in products if "chest_cm" not in item.size.missing_profile_parts
            ]
            if not products:
                continue
        category = scope.category_code or (products[0].category if products else "")
        rows.append(ShoppingRow(
            key=key, label=scope.query or context.categories.get(category, "추천 상품"),
            cards=products,
            notices={
                p.product_id: p.needs_check_action for p in products
                if p.bucket == "needs_check" and p.size.requires_manual_check
                and p.needs_check_action
            },
        ))
    for row in rows:
        eligible = {c.product_id for c in row.cards if c.bucket == "recommended"}
        picked = dict.fromkeys(journey.selected.get(row.key, []))
        row.selected_ids = [pid for pid in picked if pid in eligible]
        if row.key == "stock":
            row.selected_option_id = next(
                (c.option.option_id for c in cards if c.product.product_id == row.selected_id),
                None,
            )
    # 일반 추천 패널은 마지막 행을 표시한다. 저장소의 객체 키 순서에 의존하지 않는다.
    if not stock:
        rows.sort(key=lambda row: row.key == journey.active_key)
    journey.selected = {r.key: r.selected_ids for r in rows if r.selected_ids}
    _attach_fittings(rows, context)
    return rows, cards


def _apply_table_selection(
    journey: ShoppingTable, table: list[ShoppingRow], cards: list[StockAlternative],
    selection: TableSelection,
) -> str:
    """재판정된 행에서만 선택하고, 품절 행의 직접 선택은 새 교체 제안으로 남긴다."""
    row = next((r for r in table if r.key == selection.key), None)
    if not row:
        raise HTTPException(409, "다시 상품을 확인해 주세요.")
    item = next((c for c in row.cards if c.product_id == selection.product_id
                 and c.bucket == "recommended"), None)
    if selection.product_id and not item:
        raise HTTPException(409, "선택할 수 없는 상품이에요.")

    if item:
        journey.selected[row.key] = [item.product_id]
        reply = f"직접 고르신 상품을 선택했어요: {item.name}"
    else:
        journey.selected.pop(row.key, None)
        reply = f"{row.label} 선택을 해제했어요."
    row.selected_ids = [item.product_id] if item else []

    if isinstance(journey, StockSearch):
        journey.consume_question()
        if row.key == "stock":
            journey.remember_cards(cards)
            row.selected_option_id = None
            if item:
                chosen = next(c for c in cards if c.product.product_id == item.product_id)
                row.selected_option_id = chosen.option.option_id
                reply = _propose_replacement(journey, chosen, len(row.notices))
    return reply


async def run_shopping_turn(
    user_id: UUID, payload: ShoppingTurnRequest, *, model: Model | None = None,
    on_progress: ProgressCallback | None = None,
) -> ShoppingTurnResponse:
    started = monotonic()
    chat = await load_chat(user_id, payload.pet_id, payload.session_id)
    source_id = chat.session_id
    previous = SearchState.model_validate(chat.metadata)
    journey = _load_journey(chat.metadata)
    stock = journey if isinstance(journey, StockSearch) else None

    # 직접 선택할 수 있는 동안에는 기존 이력을 덮지 않는다. 채택한 응답의 ID로만 이어간다.
    if payload.branch and (journey.searches or (stock and stock.opened)) and not payload.selection:
        branch = await load_chat(user_id, payload.pet_id, None)
        branch.conversation.messages.extend(chat.conversation.messages)
        branch.conversation.usage = deepcopy(chat.conversation.usage)
        chat = branch

    pet, categories, known, previous_chest = await to_thread(
        _read_shopping_context, user_id, payload.pet_id, source_id, stock,
    )
    context = TurnContext(
        user_id, payload.pet_id, pet.name, payload.message,
        clothing_dislike_codes(pet.preferences.dislike), categories,
        session_pet=pet, previous_chest_cm=previous_chest,
    )
    if payload.selections is not None:
        # 품절 교체는 별도 승인 흐름만 변경할 수 있다. 일반 선택은 아래 _read_table에서
        # 기존 후보와 현재 추천 판정을 대조한 뒤에만 모델과 저장소에 전달한다.
        regular = {
            key: product_ids for key, product_ids in payload.selections.items()
            if key in journey.searches and key != "stock"
        }
        ignored = len(payload.selections) - len(regular)
        if ignored:
            logger.info("pet_agent_turn ignored_selection_keys=%d", ignored)
        journey.selected = regular | {k: v for k, v in journey.selected.items() if k == "stock"}

    table, cards = await to_thread(_read_table, context, journey, previous.retained_ingredients())

    if confirmation := payload.replacement_confirmation:
        if (
            stock is None or confirmation.offer_revision != chat.conversation.revision
            or stock.pending != "replace" or stock.proposed != (
                confirmation.product_id, confirmation.option_id, confirmation.unit_price,
            )
            or (stock.product_id, stock.option_id, stock.quantity) != (
                confirmation.source_product_id, confirmation.source_option_id,
                confirmation.quantity,
            )
        ):
            raise HTTPException(409, "교체안이 바뀌었어요. 다시 확인해 주세요.")

        draft = _decide_stock_replacement(
            context.pet_id, stock, stock.consume_question(), cards, accept=True,
        )
        stock_row = next((row for row in table if row.key == "stock"), None)
        if stock_row and stock.approved:
            stock_row.selected_ids = [stock.approved[0]]
            stock_row.selected_option_id = stock.approved[1]
        await store_turn(chat, payload.message, draft.reply, {
            **chat.metadata, "asked_chest": False, "stock": stock.model_dump(mode="json"),
        })
        offer = _replacement_view(stock, cards, chat.conversation.revision)
        return ShoppingTurnResponse(
            measurements=SessionMeasurements.model_validate(pet), table=table,
            status="clarification", pet_id=context.pet_id, session_id=chat.session_id,
            reply=draft.reply, replacement=offer, replacement_unavailable=offer is None,
            active_conditions=condition_labels(previous.scope, categories),
        )

    if selection := payload.selection:
        reply = _apply_table_selection(journey, table, cards, selection)
        await store_turn(chat, payload.message, reply, {
            **chat.metadata,
            "asked_chest": False,  # 이제 직전 응답은 실측 질문이 아니라 선택 결과다.
            ("stock" if stock else "table"): journey.model_dump(mode="json"),
        })
        offer = _replacement_view(stock, cards, chat.conversation.revision) if stock else None
        return ShoppingTurnResponse(
            measurements=SessionMeasurements.model_validate(pet),
            status="clarification", pet_id=context.pet_id, session_id=chat.session_id,
            reply=reply, table=table, replacement=offer,
            replacement_unavailable=bool(stock and stock.opened and offer is None),
            active_conditions=condition_labels(previous.scope, categories),
        )

    turn = ShoppingTurn(
        context, previous,
        retry_deadline=started + TURN_TIMEOUT_SECONDS - FINALIZATION_RESERVE_SECONDS,
        stock=stock, session_id=chat.session_id, remeasure_chest="chest_cm" in known.remeasure,
        saved_scopes={row.key: journey.searches[row.key] for row in table
                      if row.key in journey.searches},
        asked_chest=bool(chat.metadata.get("asked_chest")),
        on_progress=on_progress,
        preview=payload.preview,
        has_weight_change=any(c.kind in pet_changes.WEIGHT_CHANGES for c in known.changes),
        measurements={c.kind: c for c in known.changes if c.value is not None},
    )
    prior_question = stock.current_question() if stock else None
    output, conversation = await _run_shopper(chat, turn, pet, known, table, cards, model)
    answer = await _apply_shopping_answer(turn, output, journey)
    response = await _build_turn_response(
        chat, turn, journey, answer, model_cards=cards,
        prior_question=prior_question,
        can_refresh_reply=(
            output.action == "reply"
            and not (output.safety or output.stock_action or answer.asked_chest)
        ),
    )
    response.panel_target = _panel_target(
        response.table, output, answer.searched_key, turn.detail_ids,
    )
    await _save_shopping_turn(chat, source_id, turn, journey, answer, conversation)
    if response.replacement and not response.replacement.approved:
        saved = conversation if conversation is not None else chat.conversation
        response.replacement.offer_revision = saved.revision

    elapsed = monotonic() - started
    logger.info(
        "pet_agent_turn status=%s elapsed_ms=%.0f within_target=%s",
        response.status, elapsed * 1000, elapsed <= RESPONSE_TARGET_SECONDS,
    )
    return response


def _recover_answer(turn: ShoppingTurn) -> ShoppingAnswer | None:
    """AI가 규칙을 거듭 어겨 답을 못 냈을 때, 서버가 확인한 변화와 실측 질문은 잃지 않는다."""
    searches = [item.answer for item in turn.items.values()] or [turn.answer]
    waiting = any(answer and answer.needs_chest_question for answer in searches)
    if not turn.changes and not waiting:
        return None
    notice = "알려주신 변화를 이번 대화에 반영했어요." if turn.changes else ""
    if turn.remeasure_chest:
        return ShoppingAnswer(action="ask", measurement_target="chest_cm", reply=notice)
    return ShoppingAnswer(
        action="reply", reply=f"{notice} 더 찾으시는 상품이 있으면 말씀해 주세요.",
    )


async def _run_shopper(
    chat: Chat, turn: ShoppingTurn, pet: PetRead, known: ChangesRead,
    table: list[ShoppingRow], cards: list[StockAlternative], model: Model | None,
) -> tuple[ShoppingAnswer, Conversation | None]:
    prompt = _turn_prompt(
        turn.previous, turn.context.message, turn.stock, table, known,
        asked_chest=turn.asked_chest, stock_cards=cards,
        preview=turn.preview,
    )
    if turn.stock:
        turn.stock.awaiting_chest = False

    if model is None:
        model, _ = resolve_model()
    chat.append_profile_if_changed(_profile_prompt(pet, turn.context.categories))
    usage = chat.conversation.usage
    try:
        run = await run_agent_guarded(
            shopper, prompt, deps=turn, conversation=chat.conversation,
            model=model, purpose="pet_agent_turn", timeout_seconds=TURN_TIMEOUT_SECONDS,
            usage_limits=UsageLimits(
                request_limit=usage.requests + 6,
                tool_calls_limit=usage.tool_calls + MAX_TURN_TOOLS,
            ),
        )
    except AiCallError as error:
        # 접속 오류나 시간 초과는 다시 시도하도록 그대로 알린다.
        answer = _recover_answer(turn) if error.code == "validation_error" else None
        if answer is None:
            raise
        return answer, None
    return run.output, run.conversation


async def _resolve_turn_answer(
    turn: ShoppingTurn, output: ShoppingAnswer, journey: ShoppingTable,
) -> TurnDraft:
    if turn.measurement_question and not output.safety:
        turn.search.state = turn.previous
        return turn.measurement_question
    if turn.stock:
        if turn.changes and output.stock_action == "accept":
            output = output.model_copy(update={"stock_action": None})
        answer = await to_thread(
            _stock_reply, turn.context, turn.stock, output,
            new_allergies=[c.name for c in turn.changes if c.name],
        )
        if answer:
            if answer.result is not None:
                answer.reply = "\n".join(dict.fromkeys([
                    answer.reply, *_result_notices(answer.result),
                ]))
            turn.search.state = turn.previous
            return answer

    if turn.items and not output.safety:
        if len(turn.items) == 1:
            item = next(iter(turn.items.values()))
            if item.answer is turn.answer:
                turn.search = item
                if output.item_picks:
                    output = output.model_copy(update={
                        "product_ids": output.item_picks[0].product_ids, "item_picks": [],
                    })
                return _finish_turn(turn, output)
        if output.action == "results":
            return _finish_items(turn, output, journey)
        # 질문만 한 경우에도 실측 대기 중인 품목의 조건과 임시 판정을 함께 보존한다.
        if output.action == "ask" and output.measurement_target == "chest_cm":
            for item in turn.items.values():
                if item.answer and item.answer.needs_chest_question:
                    turn.search = item
                    break
    return _finish_turn(turn, output)


async def _apply_shopping_answer(
    turn: ShoppingTurn, output: ShoppingAnswer, journey: ShoppingTable,
) -> TurnDraft:
    previous = turn.previous
    if output.action == "ask" and not turn.answer and output.conditions:
        conditions = await to_thread(
            _purchase_conditions, turn.context.session_pet, output.conditions,
        )
        output = output.model_copy(update={"conditions": conditions})
    answer = await _resolve_turn_answer(turn, output, journey)
    if not turn.answer and turn.state is not previous:
        turn.search.state = await _verify_ingredient_limits(
            previous, turn.state, turn.context.session_pet,
        )
        if turn.state.unresolved_constraint:
            answer = TurnDraft(turn.state.unresolved_constraint)
    if turn.items:
        turn.state.ingredient_limits = _shared_limits(turn)

    state = turn.state
    # 직전 질문에 대한 동의만 유효하다. 새로 제안한 예외는 다음 턴까지 둔다.
    if previous.pending_override and state.pending_override is previous.pending_override:
        state.pending_override = None

    result = answer.result
    if result and answer is turn.answer and state.scope:
        measured = any(change.kind == "chest_cm" for change in turn.changes)
        if turn.items:
            target = turn.search.saved_key
            previous_scope = journey.searches.get(target)
            if previous_scope:
                journey.active_key = target
        else:
            previous_scope = previous.inherited_scope(turn.search.requirements)
            if previous_scope and previous_scope.category_filter != state.scope.category_filter:
                previous_scope = None
        journey.remember_search(
            state.scope, [
                *result.recommended, *result.needs_check[:MAX_CHECK_CARDS_PER_ITEM],
                *result.excluded[:3],
            ],
            keep_preview=turn.preview.product_id if measured and turn.preview else None,
            previous_scope=previous_scope,
        )
        answer.searched_key = journey.active_key
    if not turn.stock and not output.safety:
        correction = turn.allergy_correction
        pet, name = turn.context.session_pet, output.corrected_allergy_quote
        if not correction and name and pet:
            # 이전 도구 계약으로 최종 답변에만 정정을 보냈어도 완료로 표시하지 않는다.
            def check_correction() -> AllergyCorrection:
                with Session(engine) as db:
                    return _check_allergy_correction(db, turn.context, pet, name)

            correction = await to_thread(check_correction)
        if correction or (answer.result and any(
            change.kind in ("allergy", "no_allergy") for change in turn.changes
        )):
            _describe_allergy_result(turn, answer, correction)
    return answer


def _describe_allergy_result(
    turn: ShoppingTurn, answer: TurnDraft, correction: AllergyCorrection | None,
) -> None:
    """상품 선택은 유지하고, 알레르기 변경이나 저장에 대한 안내는 확인된 결과로 작성한다."""
    parts = []
    if correction:
        name = correction["name"]
        notices = {
            "confirmation_required": f"{name} 알레르기 제한은 유지했어요. "
            "잘못 말한 내용이라면 ‘바뀐 내용 → 잘못 말했어요 → 제한 풀기’에서 확인해 주세요.",
            "profile_edit_required": f"{name} 알레르기 제한은 유지했어요. "
            "저장된 알레르기는 프로필에서 수정해 주세요.",
            "not_found": "정정할 알레르기 기록을 확인하지 못했어요. 기존 제한은 그대로예요.",
        }
        parts.append(notices[correction["status"]])

    added = [change.name for change in turn.changes if change.name]
    if added or any(change.kind == "no_allergy" for change in turn.changes):
        label = f"{', '.join(dict.fromkeys(added))} 알레르기" if added else "알레르기 없음"
        parts.append(f"이번 대화에 반영한 내용: {label}. 프로필에는 아직 저장하지 않았어요.")
        parts.append("계속 기억하려면 ‘바뀐 내용’에서 해당 항목을 골라 프로필에 저장해 주세요.")

    if answer.result:
        names = ", ".join(item.name for item in answer.result.recommended)
        if names:
            parts.append(f"추천 상품: {names}")
        elif not answer.asked_chest:
            parts.append(_fallback_result_reply(answer.result, answer.conditions))
    elif turn.state.unresolved_constraint:
        parts.append(turn.state.unresolved_constraint)
    parts.extend(_result_notices(answer.result, previous_chest=answer.previous_chest_cm))
    if answer.asked_chest:
        parts.append(answer.chest_question)
    answer.reply = "\n".join(parts)
    answer.quick_replies = []


def _panel_target(
    table: list[ShoppingRow], output: ShoppingAnswer, searched_key: str | None,
    detail_ids: set[UUID] | None = None,
) -> PanelTarget | None:
    """이번 턴에 확정한 행 또는 유일하게 식별되는 표시 대상만 전달한다."""
    rows = [row for row in table if row.key != "stock"]
    if not rows or output.safety or output.stock_action:
        return None
    hint = output.panel_target
    if searched_key == "all" or hint == "전체":
        return PanelTarget(key="all")

    if searched_key:
        rows = [row for row in rows if row.key == searched_key]
    matches = [
        PanelTarget(key=row.key, product_id=card.product_id)
        for row in rows for card in row.cards
        if card.bucket != "excluded" and (
            card.name == hint or (not hint and detail_ids == {card.product_id})
        )
    ]
    if len(matches) == 1:
        return matches[0]

    targets = [row for row in rows if searched_key or row.label == hint]
    return PanelTarget(key=targets[0].key) if len(targets) == 1 else None


async def _build_turn_response(
    chat: Chat, turn: ShoppingTurn, journey: ShoppingTable, answer: TurnDraft,
    *, model_cards: list[StockAlternative] | None = None,
    prior_question: PendingStockQuestion | None = None, can_refresh_reply: bool = False,
) -> ShoppingTurnResponse:
    context, stock, state = turn.context, turn.stock, turn.state
    table = []
    cards = []
    if stock or journey.searches:
        limits = state.retained_ingredients()
        if stock:
            stock.allergies = list(dict.fromkeys([*stock.allergies, *limits]))
        if answer.stock_cards is None:
            table, cards = await to_thread(_read_table, context, journey, limits)
        else:
            table, cards = await to_thread(
                _read_table, context, journey, limits, stock_cards=answer.stock_cards,
            )

    result = answer.result
    replacement = _replacement_view(stock, cards, None) if stock else None
    unavailable = bool(stock and stock.opened and replacement is None)
    if unavailable and can_refresh_reply and result is None and stock:
        current = stock.preferred_replacement(cards)
        if current is None:
            answer.reply = "지금 교체할 수 있는 후보가 없어요."
        elif current not in (model_cards or []) or (
            prior_question and prior_question.kind == "replace"
            and not any(prior_question.matches_replacement(card) for card in cards)
        ):
            answer.reply = (
                f"현재 교체 후보는 {current.product.name} ({current.option.name})예요. "
                f"개당 {current.unit_price:,}원이고, 기존 교체안은 다시 확인해야 해요."
            )
    return ShoppingTurnResponse(
        measurements=SessionMeasurements.model_validate(context.session_pet),
        table=table, replacement=replacement, replacement_unavailable=unavailable,
        status="evaluated" if result else "clarification",
        pet_id=context.pet_id, session_id=chat.session_id, reply=answer.reply,
        quick_replies=answer.quick_replies,
        conditions=answer.conditions,
        active_conditions=condition_labels(state.scope, context.categories),
        result=ShoppingResults(
            recommended=result.recommended, needs_check=result.needs_check,
            excluded=result.excluded,
        ) if result else None,
    )


async def _save_shopping_turn(
    chat: Chat, source_id: UUID, turn: ShoppingTurn, journey: ShoppingTable,
    answer: TurnDraft, conversation: Conversation | None,
) -> None:
    context = turn.context
    metadata = turn.state.model_dump(mode="json")
    if answer.asked_chest:
        metadata["asked_chest"] = True
    if turn.stock or journey.searches:
        metadata["stock" if turn.stock else "table"] = journey.model_dump(mode="json")

    async def persist_turn() -> None:
        await store_turn(chat, context.message, answer.reply, metadata, conversation=conversation)
        # 대화 충돌로 버린 턴은 변화도 기록하지 않는다.
        if turn.changes or source_id != chat.session_id:
            await to_thread(
                _record_changes, context.user_id, context.pet_id, chat.session_id,
                turn.changes, source_id if source_id != chat.session_id else None,
            )

    # SSE 연결이 닫혀도 이미 시작한 대화 저장과 변화 기록 사이에서 중단하지 않는다.
    saving = create_task(persist_turn())
    try:
        await shield(saving)
    except CancelledError:
        await saving
        raise


async def read_chat_session(user_id: UUID, pet_id: UUID, session_id: UUID) -> ChatSessionView:
    chat = await load_chat(user_id, pet_id, session_id)
    journey = _load_journey(chat.metadata)
    stock = journey if isinstance(journey, StockSearch) else None
    pet, categories, _, previous_chest = await to_thread(
        _read_shopping_context, user_id, pet_id, session_id, stock,
    )
    table = []
    cards = []
    if "stock" in chat.metadata or "table" in chat.metadata:
        context = TurnContext(user_id, pet_id, pet.name, "",
                              clothing_dislike_codes(pet.preferences.dislike), categories,
                              session_pet=pet, previous_chest_cm=previous_chest)
        limits = SearchState.model_validate(chat.metadata).retained_ingredients()
        table, cards = await to_thread(_read_table, context, journey, limits)
    replacement = _replacement_view(stock, cards, chat.conversation.revision) if stock else None
    return ChatSessionView(
        measurements=SessionMeasurements.model_validate(pet),
        table=table,
        session_id=session_id,
        pet_id=pet_id,
        messages=chat.visible_messages(),
        replacement=replacement,
        replacement_unavailable=bool(stock and stock.opened and replacement is None),
        active_conditions=condition_labels(
            SearchState.model_validate(chat.metadata).scope, categories,
        ),
    )
