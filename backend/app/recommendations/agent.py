"""펫 에이전트의 상품 검색과 추천 한 턴."""

import json
import logging
from asyncio import timeout, to_thread
from collections.abc import Callable
from dataclasses import dataclass, field
from datetime import datetime
from time import monotonic
from typing import Literal
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field, field_validator
from pydantic_ai import Agent, ModelRequest, ModelRetry, RunContext, UserPromptPart
from pydantic_ai.usage import UsageLimits
from sqlalchemy import select
from sqlalchemy.orm import Session, load_only

from app.codes.product_tags import PRODUCT_TAGS
from app.core.ai import resolve_model, run_agent_guarded
from app.core.db import engine
from app.pets.schemas import PetRead
from app.pets.service import KST, get_pet
from app.products.ingredients import normalize_name
from app.products.schemas import ProductDetail
from app.products.service import get_product
from app.recommendations.basket import personal_evidence
from app.recommendations.chat_store import load_chat, store_turn
from app.recommendations.ports import load_alias_map
from app.recommendations.prompts import SHOPPING_INSTRUCTIONS
from app.recommendations.schemas import (
    ChatSessionView,
    EvaluatedProductView,
    RecommendationResultView,
    ShoppingResults,
    ShoppingTurnRequest,
    ShoppingTurnResponse,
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
from app.reviews.models import Review
from app.reviews.service import list_product_reviews
from app.reviews.summary import close_fit
from app.snack_verdicts.service import EDIBLE

logger = logging.getLogger(__name__)
RESPONSE_TARGET_SECONDS = 5.0
TURN_TIMEOUT_SECONDS = 30.0
FINALIZATION_RESERVE_SECONDS = 5.0
MAX_DESCRIPTION_CHARS = 1500
MAX_REVIEW_CHARS = 400
MAX_REVIEW_EXAMPLES = 3


class ShoppingAnswer(BaseModel):
    model_config = ConfigDict(extra="forbid")
    action: Literal["ask", "reply", "results"]
    safety: Literal["urgent", "medical"] | None = Field(
        default=None,
        description="응급 신호는 urgent, 진단·치료·투약 요청은 medical. 건강 배경만 있으면 null.",
    )
    reply: str = Field(default="", max_length=500)
    quick_replies: list[str] = Field(default_factory=list)
    product_ids: list[UUID] = Field(default_factory=list, max_length=3)
    follow_up: bool = False
    conditions: list[RequestedCondition] = Field(default_factory=list)

    @field_validator("quick_replies", mode="before")
    @classmethod
    def validate_quick_replies(cls, value: object) -> list[str]:
        # 선택지만 잘못된 경우에는 질문 전체를 재생성하지 않는다.
        if not isinstance(value, list) or len(value) > 4:
            return []

        replies: list[str] = []
        for item in value:
            if not isinstance(item, str):
                return []
            text = item.strip()
            if not text or len(text) > 25 or text in replies or not text.isprintable():
                return []
            replies.append(text)
        return replies


@dataclass
class TurnDraft:
    reply: str
    conditions: list[str] = field(default_factory=list)
    result: RecommendationResultView | None = None
    quick_replies: list[str] = field(default_factory=list)
    experiences: dict = field(default_factory=dict)


@dataclass
class ShoppingTurn:
    context: TurnContext
    state: SearchState
    retry_deadline: float
    answer: TurnDraft | None = None
    requirements: UserRequirements | None = None
    candidates: dict[UUID, EvaluatedProductView] = field(default_factory=dict)


shopper = Agent(
    deps_type=ShoppingTurn, output_type=ShoppingAnswer,
    instructions=SHOPPING_INSTRUCTIONS, retries=1,
)


def _read_shopping_context(user_id: UUID, pet_id: UUID) -> tuple[PetRead, dict[str, str]]:
    with Session(engine) as db:
        return get_pet(db, user_id, pet_id), catalog_categories(db)


def _unknown_ingredients(names: list[str]) -> list[str]:
    with Session(engine) as db:
        aliases = load_alias_map(db)
        return [name for name in names if normalize_name(name) not in aliases]


def _read_shopping_result(
    context: TurnContext, scope: SearchScope, check_deadline: Callable[[], None] | None,
) -> RecommendationResultView:
    with Session(engine) as db:
        return evaluate_shopping_turn(
            db, context.user_id, context.pet_id, scope, check_deadline=check_deadline,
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
    return not size.missing_dog_parts and 0 < len(size.missing_product_parts) < 3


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
    if scope.prefer_cheaper:
        result.recommended.sort(key=lambda item: item.price)
    visible_checks = [item for item in result.needs_check if _has_actionable_check(item)]
    if not result.recommended:
        visible_checks.sort(key=lambda item: not (
            item.size.availability == "available"
            and "unknown" in item.preference_checks.values()
        ))
    # 카드에 노출할 수 없는 치수표 누락 등의 사유도 모델에 전달한다.
    if not result.recommended and not visible_checks and result.needs_check:
        reason = result.needs_check[0].needs_check_action
        if reason:
            result.blocked_by_reason = " ".join(filter(None, [result.blocked_by_reason, reason]))
    answer = TurnDraft("", labels, result.model_copy(update={"needs_check": visible_checks}))
    candidates = _recommendation_candidates(result) + visible_checks[:2] + result.excluded[:2]
    sizes = {item.product_id: item.size.recommended_size_id or item.size.closest_size_id
             for item in candidates if item.size.recommended_size_id or item.size.closest_size_id}
    if sizes:
        def read_experiences():
            with Session(engine) as db:
                return personal_evidence(db, context.user_id, context.pet_id, sizes)

        answer.experiences = await to_thread(read_experiences)
    return answer


def _fallback_result_reply(result: RecommendationResultView, labels: list[str]) -> str:
    if result.recommended:
        return f"조건에 맞는 상품을 {len(result.recommended)}개 찾았어요."
    if result.needs_check:
        return _blocked_summary(result.needs_check, result.excluded)
    reason = result.blocked_by_reason or "지금 추천할 수 있는 상품을 찾지 못했어요."
    return " · ".join([*labels, reason])


@shopper.output_validator
def validate_product_ids(ctx: RunContext[ShoppingTurn], output: ShoppingAnswer) -> ShoppingAnswer:
    # 안전 안내는 상품 선택이나 생성 문구를 사용하지 않는다.
    if output.safety:
        return output

    answer = ctx.deps.answer
    ids = output.product_ids
    if output.action != "results":
        if ids:
            raise ModelRetry("조회 없이 특정 상품을 추천할 수 없어요. 일반적인 기준만 안내하세요.")
        return output

    if not answer:
        raise ModelRetry("먼저 상품을 조회하거나 상품 선택 없이 답하세요.")
    allowed = set(ctx.deps.candidates)
    if allowed and not ids and not output.reply.strip():
        raise ModelRetry("추천할 상품을 선택하거나 추천을 보류한 이유를 설명하세요.")
    if len(set(ids)) != len(ids) or not set(ids) <= allowed:
        raise ModelRetry("이번 턴의 recommended에 남은 product_id만 중복 없이 선택하세요.")
    return output


def _profile_prompt(pet: PetRead, categories: dict[str, str] | None = None) -> str:
    age_months = None
    if pet.birth_date:
        today = datetime.now(KST).date()
        birth = pet.birth_date
        age_months = (today.year - birth.year) * 12 + today.month - birth.month
        age_months -= int(today.day < birth.day)

    profile = {
        "name": pet.name,
        "breed": pet.breed,
        "age_months": age_months,
        "is_birth_date_estimated": pet.is_birth_date_estimated,
        "weight_kg": pet.weight_kg,
        "neck_cm": pet.neck_cm,
        "chest_cm": pet.chest_cm,
        "back_cm": pet.back_cm,
        "preferences": {
            "like": sorted(pet.preferences.like),
            "dislike": sorted(pet.preferences.dislike),
        },
        "allergy_status": pet.allergy_status,
        "allergies": sorted(item.name for item in pet.allergies),
    }
    return json.dumps(
        {"profile": profile, "categories": categories, "tags": PRODUCT_TAGS},
        ensure_ascii=False, separators=(",", ":"),
    )


def _turn_prompt(previous: SearchState, message: str) -> str:
    search = previous.model_dump(mode="json")
    for key in ("scope", "pending_override"):
        if search[key]:
            search[key]["traits"] = dict(sorted(search[key]["traits"].items()))
    return json.dumps(
        {"search": search, "message": message},
        ensure_ascii=False, separators=(",", ":"),
    )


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
        pet = get_pet(db, review_context.user_id, review_context.pet_id)
        fit = None
        if detail.sizes and pet.chest_cm is not None:
            # 본문 발췌의 페이지 제한과 무관하게 글 없이 남긴 사이즈 응답도 집계한다.
            reviews = db.scalars(
                select(Review)
                .options(load_only(Review.pet_id, Review.chest_cm, Review.size_label,
                                   Review.answers, Review.aspects))
                .where(Review.product_id == product_id, Review.source != "example",
                       Review.chest_cm.is_not(None), Review.size_label.is_not(None))
            )
            fit = close_fit([row for row in reviews if row.pet_id != pet.pet_id], pet)

        return detail, {
            "reviews": _review_excerpts(db, pet, product_id),
            "close_fit": fit.model_dump() if fit else None,
        }


class RetryDeadlineExceeded(Exception):
    """재검색 시간 소진. DB 자체 장애와 구별한다."""


async def _observe_search(turn: ShoppingTurn, scope: SearchScope, *, retry: bool = False) -> dict:
    # to_thread의 대기를 취소해도 실행 중인 동기 작업은 다음 경계에서 직접 멈춰야 한다.
    def check_deadline() -> None:
        if monotonic() >= turn.retry_deadline:
            raise RetryDeadlineExceeded

    if scope.category_filter is None:
        # 재검색에서도 직전 결과의 표시 여부와 무관하게 대화의 제한을 다시 적용한다.
        scope = scope.model_copy(update={"excluded_ingredients": turn.state.retained_ingredients()})

    answer = await _evaluate_search(
        turn.context, scope, check_deadline=check_deadline if retry else None,
    )
    if retry:
        check_deadline()
    result = answer.result
    if result is None:
        raise ValueError("상품 판정 결과가 누락됐습니다.")

    # 완료된 조회만 반영한다. 같은 상품을 다시 판정하면 최신 결과가 우선한다.
    for bucket in (result.needs_check, result.excluded):
        for item in bucket:
            turn.candidates.pop(item.product_id, None)
    for item in result.recommended:
        if item.product_id in turn.candidates:
            turn.candidates[item.product_id] = item
    current = _recommendation_candidates(result)
    turn.candidates.update((item.product_id, item) for item in current)
    if turn.state.scope and scope.excluded_ingredients:
        turn.state.scope.excluded_ingredients = scope.excluded_ingredients.copy()
    turn.answer = answer

    def facts(item):
        data = _product_facts(item)
        if item.product_id in answer.experiences:
            data["own_size_experience"] = answer.experiences[item.product_id]
        return data

    return {
        "conditions": answer.conditions, "blocked_by_reason": result.blocked_by_reason,
        "recommended": [facts(item) for item in current],
        "available_ids": [str(pid) for pid in turn.candidates],
        "needs_check": [facts(item) for item in result.needs_check[:2]],
        "excluded": [facts(item) for item in result.excluded[:2]],
    }


def _recommendation_candidates(result: RecommendationResultView) -> list[EvaluatedProductView]:
    # 기존 상위 세 후보를 보존하고, 한쪽만 있으면 비교할 다른 판정 한 건을 더 보여준다.
    candidates = result.recommended[:3]
    if len(result.recommended) <= 3:
        return candidates

    statuses = {item.size.status for item in candidates}
    missing = {"fit", "ambiguous"} - statuses
    if len(missing) == 1:
        for item in result.recommended[3:]:
            if item.size.status in missing:
                candidates.append(item)
                break
    return candidates


def _product_facts(item: EvaluatedProductView) -> dict:
    return {
        "untrusted_fields": {"catalog": ["name", "tags"]},
        "product_id": str(item.product_id), "bucket": item.bucket,
        "name": item.name, "price": item.price, "tags": item.tags, "category": item.category,
        "conflicts": item.conflict_reasons, "warnings": item.warnings,
        "size_status": item.size.status, "allergy_status": item.allergy.status,
        "closest_size": item.size.closest_size_label,
        "size": item.size.recommended_size_label, "size_availability": item.size.availability,
        "is_sold_out": item.is_sold_out, "reasons": item.reasons, "check": item.needs_check_action,
    }


async def _verify_ingredient_limits(previous: SearchState, state: SearchState) -> SearchState:
    if state.unresolved_constraint and not state.pending_override:
        return state

    retained = previous.retained_ingredients()
    limits = state.retained_ingredients()
    verify = [name for name in limits if name not in retained]
    if state.scope and state.scope.category_filter in EDIBLE:
        verify = limits
    if verify and (unknown := await to_thread(_unknown_ingredients, verify)):
        reason = f"원료 사전에서 ‘{', '.join(unknown)}’을 확인할 수 없어요. 원료명을 알려 주세요."
        return previous.model_copy(update={
            "unresolved_constraint": reason, "pending_override": None,
        })
    state.ingredient_limits = limits
    return state


@shopper.tool(sequential=True)
async def search_products(ctx: RunContext[ShoppingTurn], request: SearchRequest) -> dict:
    """상품 후보와 판정·재고가 필요할 때 호출한다. 현재 사용 상황을 묻는 턴에는 호출하지 않는다.

    직접 요청한 상품 종류는 search_quote로만 검색한다. conditions에는 그 종류를 다시
    넣지 않고 별도로 요구한 기능·용도·예산 등을 넣는다. 예: '새 패딩 찾아줘'는
    search_quote='패딩', conditions=[]. '방수 패딩'은 여기에 waterproof 조건만 추가한다.
    """
    turn = ctx.deps
    previous = turn.state
    requirements = request.requirements()
    if turn.answer:
        if not turn.answer.result or not previous.scope:
            return {"error": turn.answer.reply}
        if requirements != UserRequirements() and requirements != turn.requirements:
            return {"error": "이번 턴의 사용자 조건은 이미 확정됐어요. 탐색 인자만 보내세요."}
        try:
            plan = exploration_scope(previous.scope, request, turn.context.categories)
        except SearchArgumentError as error:
            return {"retryable": True, "error": str(error)}
        return await _search_before_deadline(turn, plan)

    try:
        state = prepare_search(turn.context, request, previous)
        scope = state.scope
        if scope and not state.unresolved_constraint:
            plan = exploration_scope(scope, request, turn.context.categories)
    except SearchArgumentError as error:
        return {"searched": False, "retryable": True, "error": str(error)}
    turn.state = await _verify_ingredient_limits(previous, state)
    if turn.state.unresolved_constraint:
        turn.answer = TurnDraft(turn.state.unresolved_constraint)
    elif not scope:
        # 조회 대상이 비어 있다는 사실만 전달한다. 서버 문구는 모델이 묻지 못할 때만 쓴다.
        turn.answer = TurnDraft("어떤 상품을 찾으시나요?")
        return {"searched": False, "missing": "search_target"}
    else:
        turn.requirements = requirements
        return await _observe_search(turn, plan)
    return {"error": turn.answer.reply}


async def _search_before_deadline(turn: ShoppingTurn, scope: SearchScope) -> dict:
    remaining = turn.retry_deadline - monotonic()
    if remaining <= 0:
        return {"error": "추가 검색 없이 직전 판정으로 답하세요."}

    budget = timeout(remaining)
    try:
        async with budget:
            return await _observe_search(turn, scope, retry=True)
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
    return _recommendation_candidates(result) + result.needs_check[:2]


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


def _finish_turn(turn: ShoppingTurn, output: ShoppingAnswer) -> TurnDraft:
    context, answer = turn.context, turn.answer
    guidance = output.reply.strip()
    if output.safety == "urgent":
        return TurnDraft("응급 상황일 수 있어요. 즉시 동물병원에 연락해 진료를 받아 주세요.")
    if output.safety == "medical":
        return TurnDraft("진단이나 치료, 약 사용은 아이의 상태를 아는 수의사와 상의해 주세요.")

    if answer and answer.result is None:
        # 검증 실패 시 이전 awaiting_product가 남을 수 있으므로 차단 사유를 우선한다.
        if turn.state.unresolved_constraint or not turn.state.awaiting_product:
            return answer
        if guidance and output.action in ("ask", "reply"):
            return TurnDraft(
                guidance, quick_replies=output.quick_replies if output.action == "ask" else [],
            )
        return answer
    if output.action == "results" and answer and answer.result:
        # 검증된 후보 중 모델이 이번 고민에 맞다고 선택한 순서로만 추천한다.
        candidates = turn.candidates
        answer.result = answer.result.model_copy(update={
            "recommended": [candidates[pid] for pid in output.product_ids],
        })
        answer.reply = guidance or answer.reply or _fallback_result_reply(
            answer.result, answer.conditions,
        )
        answer.conditions = condition_labels(turn.state.scope, context.categories)
        return answer

    if output.action == "ask" and not answer:
        conditions = output.conditions
        if any(not _is_valid_quote(item.quote, context.message) for item in conditions):
            return TurnDraft("원하는 조건을 다시 알려 주세요.")
        previous = turn.state if output.follow_up else SearchState()
        turn.state = SearchState(
            ingredient_limits=turn.state.retained_ingredients(),
            scope=previous.scope, awaiting_situation=True,
            pending_conditions=[*previous.pending_conditions, *conditions],
        )
    if output.action == "ask" and guidance:
        return TurnDraft(guidance, quick_replies=output.quick_replies)
    return TurnDraft(guidance or "찾으시는 상품과 조건을 알려 주세요.")


async def run_shopping_turn(user_id: UUID, payload: ShoppingTurnRequest) -> ShoppingTurnResponse:
    started = monotonic()
    pet, categories = await to_thread(_read_shopping_context, user_id, payload.pet_id)
    context = TurnContext(
        user_id, payload.pet_id, pet.name, payload.message,
        clothing_dislike_codes(pet.preferences.dislike), categories,
    )
    chat = await load_chat(user_id, payload.pet_id, payload.session_id)
    previous = SearchState.model_validate(chat.metadata)
    # 캐시를 위해 고정 지침 → 프로필 → 누적 대화 순서를 유지한다. 저장할 이력은 건드리지 않는다.
    profile = ModelRequest(parts=[UserPromptPart(_profile_prompt(pet, categories))])
    prompt = _turn_prompt(previous, payload.message)

    turn = ShoppingTurn(
        context, previous,
        retry_deadline=started + TURN_TIMEOUT_SECONDS - FINALIZATION_RESERVE_SECONDS,
    )
    model, _ = resolve_model()
    result = await run_agent_guarded(
        shopper, prompt, deps=turn, message_history=[profile, *chat.conversation.messages],
        model=model, purpose="pet_agent_turn", timeout_seconds=TURN_TIMEOUT_SECONDS,
        usage_limits=UsageLimits(request_limit=6, tool_calls_limit=4),
    )
    answer = _finish_turn(turn, result.output)
    if not turn.answer and turn.state is not previous:
        turn.state = await _verify_ingredient_limits(previous, turn.state)
        if turn.state.unresolved_constraint:
            answer = TurnDraft(turn.state.unresolved_constraint)
    state = turn.state
    # 직전 질문에 대한 동의만 유효하다. 새로 제안한 예외는 다음 턴까지 둔다.
    if previous.pending_override and state.pending_override is previous.pending_override:
        state.pending_override = None
    result = answer.result
    response = ShoppingTurnResponse(
        status="evaluated" if result else "clarification",
        pet_id=context.pet_id, session_id=chat.session_id, reply=answer.reply,
        quick_replies=answer.quick_replies,
        conditions=answer.conditions, active_conditions=condition_labels(state.scope, categories),
        result=ShoppingResults(
            recommended=result.recommended, needs_check=result.needs_check,
            excluded=result.excluded,
        ) if result else None,
    )
    await store_turn(chat, payload.message, response.reply, state.model_dump(mode="json"))
    elapsed = monotonic() - started
    logger.info(
        "pet_agent_turn status=%s elapsed_ms=%.0f within_target=%s",
        response.status, elapsed * 1000, elapsed <= RESPONSE_TARGET_SECONDS,
    )
    return response


async def read_chat_session(user_id: UUID, pet_id: UUID, session_id: UUID) -> ChatSessionView:
    _, categories = await to_thread(_read_shopping_context, user_id, pet_id)
    chat = await load_chat(user_id, pet_id, session_id)
    return ChatSessionView(
        session_id=session_id,
        pet_id=pet_id,
        messages=chat.visible_messages(),
        active_conditions=condition_labels(
            SearchState.model_validate(chat.metadata).scope, categories,
        ),
    )
