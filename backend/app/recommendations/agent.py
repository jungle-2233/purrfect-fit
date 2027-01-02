"""쇼핑 요청을 직접 행동과 자연어로 나누고, 검증된 결과로 응답과 저장 내용을 만든다."""

import logging
from asyncio import timeout, to_thread
from collections.abc import AsyncIterator, Callable
from contextlib import asynccontextmanager, nullcontext
from dataclasses import dataclass
from functools import partial
from time import monotonic
from uuid import UUID

from fastapi import HTTPException
from pydantic_ai import Agent, ModelRetry
from pydantic_ai.models import Model
from pydantic_ai.usage import UsageLimits as UsageLimits
from sqlalchemy.exc import SQLAlchemyError
from sqlalchemy.orm import Session

from app.core.ai import AiCallError, AiRunResult, resolve_model
from app.core.ai import run_agent_guarded as run_agent_guarded
from app.core.db import engine
from app.pet_agent.registry import build_shopping_agent, confirm_final_reply
from app.pet_agent.runtime.execution import PreparedTurn, TurnDecision, TurnLimits, run_agent_turn
from app.pet_agent.shopping import ShoppingConversation
from app.pet_agent.shopping import validate_product_ids as validate_product_ids
from app.pet_changes import service as pet_changes
from app.pet_changes.agent.application import read_change_context
from app.pet_changes.schemas import ChangeInput, ChangesRead
from app.pets.schemas import PetRead
from app.pets.service import get_pet
from app.products.ingredients import normalize_name
from app.products.schemas import ProductDetail
from app.products.service import get_product
from app.recommendations.basket import (
    WearEvidence,
    candidate_sizes,
    wear_evidence_for_sizes,
)
from app.recommendations.io.chat_store import (
    Chat,
    journey_metadata,
    load_chat,
    previous_measurement,
    save_chat,
    store_turn,
    turn_metadata,
)
from app.recommendations.io.model_input import (
    CARD_GUIDANCE,
    REPLY_STYLE,
)
from app.recommendations.io.model_input import turn_prompt as _turn_prompt
from app.recommendations.io.model_input.instructions import visible_table_cards
from app.recommendations.io.presentation import (
    _describe_allergy_result,
    _result_notices,
    present_reviewed_reply,
    present_turn,
)
from app.recommendations.io.product_evidence import (
    _fit_summaries,
    _review_excerpts,
    attach_search_evidence,
)
from app.recommendations.io.search_result import publish_search, publish_table_preview
from app.recommendations.io.structured_response import MAX_TURN_TOOLS, ShoppingAnswer
from app.recommendations.io.tool_definitions import EvaluationTools, ShoppingTools
from app.recommendations.policies.pet_changes.application import (
    _purchase_conditions,
    _verify_ingredient_limits,
)
from app.recommendations.policies.product_suitability import (
    catalog_categories,
    clothing_dislike_codes,
    evaluate_shopping_turn,
)
from app.recommendations.policies.purchases import purchase_guidance, should_ask_reuse
from app.recommendations.policies.recommendation_selection.peer_reviews import (
    read_peer_review_ranking,
)
from app.recommendations.policies.recommendation_selection.results import (
    apply_search_result,
    budget_comparison_scope,
    confirmed_table_result,
    minimum_clothing_price_over_budget,
    prepare_search_result,
    prepare_table_picks,
)
from app.recommendations.policies.recommendation_selection.selection import (
    _recover_answer,
    finish_shopping_reply,
)
from app.recommendations.policies.requirement_evaluation import CheckedProduct, VerifiedMeasurement
from app.recommendations.policies.search_conditions.items import (
    apply_verified_scope,
    finalize_search_conditions,
    history_scope,
    prepare_evaluation,
    prepare_item_scope,
    retry_scope,
)
from app.recommendations.policies.search_conditions.scope import (
    SearchArgumentError,
    SearchRequest,
    SearchScope,
    SearchState,
    TurnContext,
    condition_labels,
)
from app.recommendations.policies.search_conditions.scope import (
    exploration_scope as exploration_scope,
)
from app.recommendations.policies.search_conditions.scope import prepare_search as prepare_search
from app.recommendations.policies.shopping_table.restoration import (
    _apply_table_selection,
    _load_journey,
    _panel_target,
    apply_regular_selections,
    restore_table,
)
from app.recommendations.policies.shopping_table.rows import ShoppingTable
from app.recommendations.policies.stock_replacement.approval import (
    _replacement_view,
    confirm_replacement,
    prepare_stock_view,
    resolve_replacement_status,
    resolve_stock_reply,
    stock_response_for_turn,
)
from app.recommendations.policies.stock_replacement.candidates import (
    PendingStockQuestion,
    StockAlternative,
    StockSearch,
    find_stock_alternatives,
)
from app.recommendations.ports import ShoppingJudgmentCache, load_alias_map
from app.recommendations.schemas import (
    BudgetAdjustmentPreview,
    BudgetAlternativesRequest,
    BudgetAlternativesView,
    BudgetSelectionLine,
    ChatSessionView,
    RecommendationResultView,
    SelectionView,
    SessionMeasurements,
    ShoppingBudgetSelection,
    ShoppingBudgetSummary,
    ShoppingRow,
    ShoppingTurnRequest,
    ShoppingTurnResponse,
)
from app.recommendations.turn_state import (
    ItemSearch,
    ProgressCallback,
    ShoppingTurn,
    TurnDraft,
)
from app.recommendations.turn_state import TurnProgress as TurnProgress
from app.walks.agent.chat import attach_walk, restore_walk
from app.walks.context import WalkContext

logger = logging.getLogger(__name__)
RESPONSE_TARGET_SECONDS = 5.0
TURN_TIMEOUT_SECONDS = 30.0
FINALIZATION_RESERVE_SECONDS = 5.0
MAX_TURN_REQUESTS = 6


def _read_shopping_context(
    user_id: UUID, pet_id: UUID, session_id: UUID,
) -> tuple[PetRead, dict[str, str], ChangesRead, float | None]:
    with Session(engine) as db:
        pet, known, previous_chest = read_change_context(db, user_id, pet_id, session_id)
        return pet, catalog_categories(db), known, previous_chest


def _record_changes(
    user_id: UUID, pet_id: UUID, session_id: UUID, changes: list[ChangeInput],
) -> None:
    with Session(engine) as db:
        pet_changes.record_chat_changes(db, user_id, pet_id, session_id, changes)


def _read_ingredient_aliases(*, db: Session | None = None) -> dict[str, str]:
    with nullcontext(db) if db is not None else Session(engine) as session:
        return load_alias_map(session)


def _unknown_ingredients(names: list[str], *, db: Session | None = None) -> list[str]:
    aliases = _read_ingredient_aliases(db=db)
    return [name for name in names if normalize_name(name) not in aliases]


def _read_shopping_result(
    db: Session, context: TurnContext, scope: SearchScope, *,
    candidate_ids: set[UUID] | None = None, check_deadline: Callable[[], None] | None = None,
    check_related_orders: bool = False,
    checked_products: dict[UUID, CheckedProduct] | None = None,
) -> RecommendationResultView:
    return evaluate_shopping_turn(
        db, context.user_id, context.pet_id, scope, check_deadline=check_deadline,
        chest_cm=context.chest_cm, previous_chest_cm=context.previous_chest_cm,
        session_pet=context.session_pet, candidate_ids=candidate_ids,
        order_lookup=context.orders, selected_ids=context.selected_ids,
        check_related_orders=check_related_orders,
        checked_products=checked_products,
    )


def _read_table_experiences(context: TurnContext, table: list[ShoppingRow]) -> WearEvidence:
    sizes = candidate_sizes(card for row in table for card in visible_table_cards(row))
    if not sizes:
        return {}
    with Session(engine) as db:
        return wear_evidence_for_sizes(db, context.user_id, context.pet_id, sizes)


async def _evaluate_search(
    context: TurnContext, scope: SearchScope, *, check_deadline: Callable[[], None] | None,
    collect_checks: bool = False,
) -> TurnDraft:
    def evaluate_and_load() -> TurnDraft:
        with Session(engine) as db:
            # 마감 뒤 도착한 결과가 현재 품목을 바꾸지 않도록 조회 안에서만 수집한다.
            checked: dict[UUID, CheckedProduct] = {}
            result = _read_shopping_result(
                db, context, scope, check_deadline=check_deadline,
                **({"checked_products": checked} if collect_checks else {}),
            )
            if check_deadline:
                check_deadline()
            peer_review_ranking = read_peer_review_ranking(db, context, scope, result.recommended)
            answer, visible = prepare_search_result(
                context, scope, result, peer_review_ranking=peer_review_ranking,
            )
            attach_search_evidence(db, context, answer, visible, check_deadline=check_deadline)
            if checked:
                answer.checked_products = {
                    c.product_id: checked[c.product_id] for c in answer.visible_recommendations
                    if c.product_id in checked
                }
            return answer

    return await to_thread(evaluate_and_load)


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


@asynccontextmanager
async def _within_retry_deadline(deadline: float) -> AsyncIterator[Callable[[], None]]:
    # to_thread의 대기를 취소해도 실행 중인 동기 작업은 다음 경계에서 직접 멈춰야 한다.
    def check_deadline() -> None:
        if monotonic() >= deadline:
            raise RetryDeadlineExceeded

    remaining = deadline - monotonic()
    if remaining <= 0:
        raise RetryDeadlineExceeded
    limit = timeout(remaining)
    try:
        async with limit:
            yield check_deadline
            check_deadline()
    except TimeoutError as error:
        if not limit.expired():
            raise
        raise RetryDeadlineExceeded from error


async def _compare_budget(
    context: TurnContext, scope: SearchScope, budget: int, deadline: float,
) -> int | None:
    def read_comparison(check_deadline: Callable[[], None]) -> int | None:
        with Session(engine) as db:
            result = _read_shopping_result(db, context, scope, check_deadline=check_deadline)
            return minimum_clothing_price_over_budget(budget, result)

    try:
        async with _within_retry_deadline(deadline) as check_deadline:
            return await to_thread(read_comparison, check_deadline)
    except RetryDeadlineExceeded:
        return None
    except SQLAlchemyError as error:
        logger.warning("budget_comparison unavailable: %s", type(error).__name__)
        return None


async def _observe_search(
    turn: ShoppingTurn, search: ItemSearch, scope: SearchScope, *, retry: bool = False,
) -> dict:
    search.confirmed_from_table = False
    if retry and monotonic() >= turn.retry_deadline:
        return {"error": "추가 검색 없이 직전 판정으로 답하세요."}
    if blocked := prepare_evaluation(turn, search, scope):
        return blocked

    # 표시용 조건을 정리하기 전의 제외 원료까지 동일하게 비교한다.
    original_scope = scope.model_copy() if scope.budget is not None else scope
    limit = _within_retry_deadline(turn.retry_deadline) if retry else nullcontext()
    try:
        async with limit as check_deadline:
            answer = await _evaluate_search(
                turn.context, scope, check_deadline=check_deadline,
                collect_checks=search.evaluation is not None,
            )
    except RetryDeadlineExceeded:
        return {"error": "재검색 시간이 끝났어요. 직전 판정으로 답하세요."}

    comparison = budget_comparison_scope(turn, search, original_scope, answer.result)
    waiting = apply_search_result(turn, search, scope, answer, retry=retry)
    # 기본 판정을 확정한 뒤 남은 시간에만 비교한다. 늦은 조회는 검색 상태를 바꿀 수 없다.
    if comparison is not None and scope.budget is not None:
        answer.minimum_base_price = await _compare_budget(
            turn.context, comparison, scope.budget, turn.retry_deadline,
        )
    return publish_search(turn, search, scope, answer, waiting)


async def _search_one(turn: ShoppingTurn, search: ItemSearch, request: SearchRequest) -> dict:
    if request.purchase == "history":
        try:
            history = history_scope(turn, search.state, request)
        except SearchArgumentError as error:
            raise ModelRetry(str(error)) from error
        if isinstance(history, dict):
            return history
        return await to_thread(_read_previous_orders, turn.context, history)

    try:
        retry = retry_scope(turn, search, request)
    except SearchArgumentError as error:
        raise ModelRetry(str(error)) from error
    if isinstance(retry, dict):
        return retry
    if retry is not None:
        return await _observe_search(turn, search, retry, retry=True)

    try:
        conditions = await to_thread(
            _purchase_conditions, turn.context.session_pet, request.conditions, Session,
        )
        state, plan = prepare_item_scope(turn, search, request, conditions)
    except SearchArgumentError as error:
        raise ModelRetry(str(error)) from error

    verified = await _verify_ingredient_limits(
        search.state, state, turn.context.session_pet, _unknown_ingredients, Session,
    )
    plan = apply_verified_scope(turn, search, request, verified, plan)
    if isinstance(plan, dict):
        return plan

    if result := confirmed_table_result(turn, request):
        search.confirmed_from_table = True
        answer, _ = prepare_search_result(turn.context, plan, result, peer_review_ranking=None)
        waiting = apply_search_result(turn, search, plan, answer, retry=False)
        return publish_search(turn, search, plan, answer, waiting)

    return await _observe_search(turn, search, plan)


def _read_previous_orders(context: TurnContext, scope: SearchScope) -> dict:
    with Session(engine) as db:
        orders = context.orders.related(db, context.user_id, scope, frozenset())
        pet = context.session_pet or get_pet(db, context.user_id, context.pet_id)
        return {"purchase_history": purchase_guidance(db, orders, scope, [], pet)}


tools = ShoppingTools(
    search_one=_search_one,
    read_detail=lambda product_id, context: _read_detail(product_id, context),
)


def build_shopper(
    *, presentation: tuple[str, ...] = (REPLY_STYLE, CARD_GUIDANCE),
    evaluate_conditions: bool = False,
    verified_measurements: tuple[VerifiedMeasurement, ...] = (),
) -> Agent[ShoppingConversation, ShoppingAnswer]:
    """검증용 검색과 출력은 생성 시 함께 선택한다. 기본 Agent는 변경하지 않는다."""
    selected = (
        EvaluationTools(
            tools.search_one, tools.read_detail, verified_measurements,
            read_aliases=_read_ingredient_aliases,
        )
        if evaluate_conditions else tools
    )
    return build_shopping_agent(
        selected, session_factory=lambda: Session, presentation=presentation,
    )


shopper = build_shopper()


def _read_stock_cards(
    user_id: UUID, pet_id: UUID, stock: StockSearch,
    session_pet: PetRead | None = None, *, db: Session | None = None,
):
    with nullcontext(db) if db is not None else Session(engine) as session:
        return find_stock_alternatives(
            session, user_id, pet_id, stock.product_id, stock.option_id, quantity=stock.quantity,
            previous=stock if stock.shown else None, excluded_ingredients=stock.allergies,
            session_pet=session_pet,
        )


async def prepare_stock_chat(
    user_id: UUID, pet_id: UUID, product_id: UUID, option_id: UUID, quantity: int,
    session_id: UUID | None = None,
) -> UUID | None:
    """후보가 있을 때만 열람 질문을 준비한다. 가상의 사용자 발화를 저장하지 않는다."""
    chat = await load_chat(user_id, pet_id, session_id)
    stock = prepare_stock_view(chat.metadata, product_id, option_id, quantity)
    pet, _, _, _ = await to_thread(_read_shopping_context, user_id, pet_id, chat.session_id)
    cards = await to_thread(_read_stock_cards, user_id, pet_id, stock, pet)
    if not cards:
        return None
    stock.remember_cards(cards)
    state = SearchState.model_validate(chat.metadata)
    # 일반 표의 유효한 행은 stock으로 옮기고, 모르는 필드만 원래 위치에 남긴다.
    metadata = {k: v for k, v in chat.metadata.items() if k != "table"}
    metadata.update(journey_metadata(stock, state, stored=chat.metadata))
    await save_chat(chat, {
        **metadata, "asked_measurement": None, "asked_chest": False,
    })
    return chat.session_id


def _stock_reply(
    context: TurnContext, stock: StockSearch, output: ShoppingAnswer,
    *, new_allergies: list[str] | None = None,
) -> TurnDraft | None:
    return resolve_stock_reply(
        context, stock, output, new_allergies=new_allergies,
        read_cards=_read_stock_cards, unknown_ingredients=_unknown_ingredients,
    )


def _read_table(
    context: TurnContext, journey: ShoppingTable, limits: list[str],
    current_results: dict[str, RecommendationResultView] | None = None,
    *, stock_cards: list[StockAlternative] | None = None,
) -> tuple[list[ShoppingRow], list[StockAlternative]]:
    with Session(engine) as db:
        return restore_table(
            context, journey, limits, stock_cards=stock_cards,
            evaluate=partial(
                _read_shopping_result, db, check_related_orders=current_results is not None,
            ),
            current_results=current_results,
            read_cards=partial(_read_stock_cards, db=db),
            unknown_ingredients=partial(_unknown_ingredients, db=db),
            db=db,
        )


@dataclass(frozen=True)
class _ShoppingSession:
    context: TurnContext
    previous: SearchState
    known: ChangesRead
    journey: ShoppingTable
    table: list[ShoppingRow]
    cards: list[StockAlternative]
    current_results: dict[str, RecommendationResultView]
    walk: WalkContext | None


@dataclass(frozen=True)
class _ReplyContext:
    journey: ShoppingTable
    cards: list[StockAlternative]
    prior_question: PendingStockQuestion | None


async def run_shopping_turn(
    user_id: UUID, payload: ShoppingTurnRequest, *, model: Model | None = None,
    on_progress: ProgressCallback | None = None,
    shopper_agent: Agent[ShoppingConversation, ShoppingAnswer] | None = None,
) -> ShoppingTurnResponse:
    started = monotonic()

    async def open_chat() -> Chat:
        chat = await load_chat(user_id, payload.pet_id, payload.session_id)
        return attach_walk(chat, payload.walk_id)

    if payload.selection or payload.replacement_confirmation:
        chat = await open_chat()
        session = await _restore_shopping(chat, user_id, payload)
        return await _run_direct_action(chat, session, payload)

    response, revision = await run_agent_turn(
        open_chat, shopper_agent if shopper_agent is not None else shopper,
        partial(_prepare_shopping, user_id=user_id, payload=payload, started=started,
                model=model, on_progress=on_progress),
        _decide_shopping,
        limits=TurnLimits(MAX_TURN_REQUESTS, MAX_TURN_TOOLS, TURN_TIMEOUT_SECONDS),
    )
    if response.replacement and not response.replacement.approved:
        response.replacement.offer_revision = revision

    elapsed = monotonic() - started
    logger.info(
        "pet_agent_turn status=%s elapsed_ms=%.0f within_target=%s",
        response.status, elapsed * 1000, elapsed <= RESPONSE_TARGET_SECONDS,
    )
    return response


async def _restore_shopping(
    chat: Chat, user_id: UUID, payload: ShoppingTurnRequest,
) -> _ShoppingSession:
    # 버튼 선택은 모델을 부르지 않아 모임 정보가 필요 없다
    is_direct = payload.selection or payload.replacement_confirmation
    walk = None if is_direct else await restore_walk(chat, user_id, payload.pet_id)
    previous = SearchState.model_validate(chat.metadata)
    journey = _load_journey(chat.metadata)
    stock = journey if isinstance(journey, StockSearch) else None

    pet, categories, known, previous_chest = await to_thread(
        _read_shopping_context, user_id, payload.pet_id, chat.session_id,
    )
    context = TurnContext(
        user_id, payload.pet_id, pet.name, payload.message,
        clothing_dislike_codes(pet.preferences.dislike), categories,
        session_pet=pet, previous_chest_cm=previous_chest, remeasure=tuple(known.remeasure),
    )
    ignored = apply_regular_selections(journey, payload.selections)
    if ignored:
        logger.info("pet_agent_turn ignored_selection_keys=%d", ignored)

    current_results = {}
    table, cards = await to_thread(
        _read_table, context, journey, previous.retained_ingredients(),
        None if stock else current_results,
    )

    return _ShoppingSession(
        context, previous, known, journey, table, cards, current_results, walk,
    )


async def _run_direct_action(
    chat: Chat, session: _ShoppingSession, payload: ShoppingTurnRequest,
) -> ShoppingTurnResponse:
    context, previous, journey = session.context, session.previous, session.journey
    stock = journey if isinstance(journey, StockSearch) else None
    table, cards = session.table, session.cards
    if confirmation := payload.replacement_confirmation:
        draft = confirm_replacement(
            context.pet_id, stock, confirmation, chat.conversation.revision, table, cards,
        )
        reply = draft.reply
    elif payload.selection:
        reply = _apply_table_selection(journey, table, cards, payload.selection)
    else:
        raise ValueError("직접 선택 또는 교체 확인이 필요합니다.")

    await store_turn(chat, payload.message, reply, {
        **chat.metadata, "asked_chest": False, "asked_measurement": None,
        **journey_metadata(journey, previous, stored=chat.metadata),
    })
    offer = _replacement_view(stock, cards, chat.conversation.revision) if stock else None
    return ShoppingTurnResponse(
        measurements=SessionMeasurements.model_validate(context.session_pet),
        status="clarification", pet_id=context.pet_id, session_id=chat.session_id,
        reply=reply, table=table, replacement=offer,
        replacement_unavailable=bool(stock and (confirmation or stock.opened) and offer is None),
        active_conditions=condition_labels(previous.scope, context.categories),
    )


async def _prepare_shopping(
    chat: Chat, *, user_id: UUID, payload: ShoppingTurnRequest, started: float,
    model: Model | None, on_progress: ProgressCallback | None,
) -> PreparedTurn[ShoppingConversation, _ReplyContext]:
    session = await _restore_shopping(chat, user_id, payload)
    journey, table = session.journey, session.table
    stock = journey if isinstance(journey, StockSearch) else None
    turn = ShoppingConversation(
        session.context, session.previous,
        retry_deadline=started + TURN_TIMEOUT_SECONDS - FINALIZATION_RESERVE_SECONDS,
        stock=stock, session_id=chat.session_id,
        saved_scopes={row.key: journey.searches[row.key] for row in table
                      if row.key in journey.searches},
        saved_categories={row.key: {card.category for card in row.cards} for row in table
                          if row.key in journey.searches},
        table_results=session.current_results,
        asked_measurement=previous_measurement(chat.metadata),
        on_progress=on_progress,
        publish_table=(lambda current: publish_table_preview(current, journey, table))
        if on_progress and not stock else None,
        preview=payload.preview,
        known_changes=session.known.changes,
        walk=session.walk,
    )
    turn.search.saved_key = journey.active_key
    if payload.place_search_location is not None:
        from app.reservations.agent.tools import PlaceSearchContext

        location = payload.place_search_location
        turn.place_search_context = PlaceSearchContext(
            user_id, turn.context.pet_id, location.latitude, location.longitude, location.label,
        )
    prior_question = stock.current_question() if stock else None
    prompt = await _shopping_prompt(turn, table, session.cards)
    if model is None:
        model, _ = resolve_model()
    return PreparedTurn(prompt, turn, _ReplyContext(journey, session.cards, prior_question), model)


async def _shopping_prompt(
    turn: ShoppingConversation, table: list[ShoppingRow], cards: list[StockAlternative],
) -> str:
    experiences = await to_thread(_read_table_experiences, turn.context, table) if table else {}
    prepare_table_picks(turn, {
        row.key: {c.product_id for c in visible_table_cards(row)} for row in table
    })
    return _turn_prompt(
        turn.previous, turn.context.message, turn.stock, table, turn.change.known_changes,
        asked_measurement=turn.asked_measurement, stock_cards=cards,
        preview=turn.preview, saved_scopes=turn.saved_scopes, categories=turn.context.categories,
        experiences=experiences,
        table_picks={key: set(cards) for key, cards in turn.table_picks.items()},
        reuse_questions={key for key, result in turn.table_results.items()
                         if should_ask_reuse(result._purchase_history)},
    )


async def _decide_shopping(
    chat: Chat, prepared: PreparedTurn[ShoppingConversation, _ReplyContext],
    outcome: AiRunResult[ShoppingAnswer] | AiCallError,
) -> TurnDecision[ShoppingTurnResponse]:
    turn, state = prepared.deps, prepared.state
    journey = state.journey
    if turn.place_pet_confirmation and (
        isinstance(outcome, AiCallError) or not outcome.output.safety
    ):
        answer = TurnDraft(turn.place_pet_confirmation)
        turn.search.state = turn.previous
        response = await _build_turn_response(chat, turn, journey, answer)
        conversation = None if isinstance(outcome, AiCallError) else outcome.conversation
        confirm_final_reply(conversation, answer.reply)
        return TurnDecision(
            turn.context.message, answer.reply, chat.metadata, conversation, response,
        )

    if isinstance(outcome, AiCallError):
        output = _recover_answer(turn) if outcome.code == "validation_error" else None
        if output is None:
            raise outcome
        conversation = None
    else:
        output, conversation = outcome.output, outcome.conversation

    answer = await _apply_shopping_answer(turn, output, journey)
    if turn.place_search_results and not output.safety:
        from app.pet_agent.place_search import render_place_results

        location = turn.place_search_context
        places = render_place_results(
            turn.place_search_results, location.label if location else None,
        )
        answer.reply = "\n\n".join(part for part in (answer.reply, places) if part)
    if (turn.guidance and not output.safety
            and not turn.recovering_answer and not turn.requires_review):
        answer.reply = f"{turn.guidance}\n{answer.reply}"
    response = await _build_turn_response(
        chat, turn, journey, answer, model_cards=state.cards,
        prior_question=state.prior_question,
        output=output,
    )
    response.panel_target = _panel_target(
        response.table, output, answer.searched_key, turn.detail_ids,
    )

    confirm_final_reply(conversation, answer.reply)
    context = turn.context
    changes = turn.change.changes
    record = partial(
        to_thread, _record_changes, context.user_id, context.pet_id, chat.session_id, changes,
    ) if changes else None
    return TurnDecision(
        context.message, answer.reply, turn_metadata(turn, journey, answer, previous=chat.metadata),
        conversation, response, record,
    )


async def _resolve_turn_answer(
    turn: ShoppingConversation, output: ShoppingAnswer, journey: ShoppingTable,
) -> TurnDraft:
    if (question := turn.change.measurement_question) and not output.safety:
        turn.search.state = turn.previous
        return TurnDraft(question.reply, asked_measurement=question.asked_measurement)
    stock_output = stock_response_for_turn(turn, output)
    if turn.stock and stock_output and not turn.requires_review:
        answer = await to_thread(
            _stock_reply, turn.context, turn.stock, stock_output,
            new_allergies=list(turn.added_allergies),
        )
        if answer:
            if answer.result is not None:
                answer.reply = "\n".join(dict.fromkeys([
                    answer.reply, *_result_notices(answer.result),
                ]))
            turn.search.state = turn.previous
            return answer

    return finish_shopping_reply(turn, output, journey)


async def _apply_shopping_answer(
    turn: ShoppingConversation, output: ShoppingAnswer, journey: ShoppingTable,
) -> TurnDraft:
    previous = turn.previous
    if output.action == "ask" and not turn.answer and output.conditions:
        conditions = await to_thread(
            _purchase_conditions, turn.context.session_pet, output.conditions, Session,
        )
        output = output.model_copy(update={"conditions": conditions})
    answer = await _resolve_turn_answer(turn, output, journey)
    if turn.requires_review and not output.safety and not turn.change.measurement_question:
        present_reviewed_reply(turn, answer)
    if not turn.answer and turn.state is not previous:
        turn.search.state = await _verify_ingredient_limits(
            previous, turn.state, turn.context.session_pet, _unknown_ingredients, Session,
        )
        if turn.state.unresolved_constraint:
            answer = TurnDraft(turn.state.unresolved_constraint)
    finalize_search_conditions(turn)
    if not output.safety and (turn.allergy_correction or (
        not turn.stock and answer.result and any(
            kind in ("allergy", "no_allergy") for kind in turn.applied_change_kinds
        )
    )):
        _describe_allergy_result(turn, answer, turn.allergy_correction)
    return answer


async def _build_turn_response(
    chat: Chat, turn: ShoppingTurn, journey: ShoppingTable, answer: TurnDraft,
    *, model_cards: list[StockAlternative] | None = None,
    prior_question: PendingStockQuestion | None = None, output: ShoppingAnswer | None = None,
) -> ShoppingTurnResponse:
    context, stock, state = turn.context, turn.stock, turn.state
    table = []
    cards = []
    if stock or journey.searches:
        limits = state.retained_ingredients()
        if answer.stock_cards is None:
            table, cards = await to_thread(_read_table, context, journey, limits)
        else:
            table, cards = await to_thread(
                _read_table, context, journey, limits, stock_cards=answer.stock_cards,
            )

    replacement, unavailable = resolve_replacement_status(
        stock, answer, cards, model_cards, prior_question, output,
    )
    return present_turn(chat.session_id, turn, answer, table, replacement, unavailable)


async def read_chat_session(user_id: UUID, pet_id: UUID, session_id: UUID) -> ChatSessionView:
    chat = await load_chat(user_id, pet_id, session_id)
    journey = _load_journey(chat.metadata)
    state = SearchState.model_validate(chat.metadata)
    # 표 복원은 추천 가능 여부에 따라 선택을 거르지만, 저장된 합산 대상까지 빠지면 안 된다.
    saved_budget_table = journey.model_copy() if journey.budget_selection is not None else None
    view, categories = await _restore_session_table(chat, user_id, pet_id, journey, state)
    if saved_budget_table is not None:
        view.budget_summary = await to_thread(
            _read_budget_summary, saved_budget_table, verified_selections=journey.selected,
        )
    return ChatSessionView(
        **vars(view), messages=chat.visible_messages(),
        active_conditions=condition_labels(state.scope, categories),
    )


async def preview_budget_adjustment(
    user_id: UUID, pet_id: UUID, session_id: UUID, fixed_lines: list[BudgetSelectionLine],
) -> BudgetAdjustmentPreview:
    chat = await load_chat(user_id, pet_id, session_id)
    journey = _load_journey(chat.metadata)
    state = SearchState.model_validate(chat.metadata)
    await _restore_session_table(chat, user_id, pet_id, journey, state)
    return await to_thread(_read_fixed_budget_preview, journey, fixed_lines)


def _read_fixed_budget_preview(
    journey: ShoppingTable, fixed_lines: list[BudgetSelectionLine],
) -> BudgetAdjustmentPreview:
    from app.recommendations.policies.shopping_table.budget import read_fixed_budget_preview

    with Session(engine) as db:
        return read_fixed_budget_preview(db, journey, fixed_lines)


async def preview_budget_alternatives(
    user_id: UUID, session_id: UUID, request: BudgetAlternativesRequest,
) -> BudgetAlternativesView:
    from app.recommendations.policies.shopping_table.budget_alternatives import (
        continue_budget_alternatives_request,
        read_budget_alternatives,
    )

    pet_id = request.pet_id
    judgments = ShoppingJudgmentCache()

    def read_for_snapshot(
        snapshot: Chat, table: ShoppingTable, inputs: BudgetAlternativesRequest,
    ) -> BudgetAlternativesView:
        state = SearchState.model_validate(snapshot.metadata)
        if isinstance(table, StockSearch):
            state.ingredient_limits = [*state.ingredient_limits, *table.allergies]
        with Session(engine) as db:
            pet, _, _ = read_change_context(db, user_id, pet_id, session_id)
            return read_budget_alternatives(
                db, table, state, inputs, user_id=user_id, pet=pet, judgments=judgments,
            )

    chat = await load_chat(user_id, pet_id, session_id)
    journey = _load_journey(chat.metadata)
    result = await to_thread(read_for_snapshot, chat, journey, request)
    latest = await load_chat(user_id, pet_id, session_id)
    if latest.conversation.revision == chat.conversation.revision:
        return result

    current = _load_journey(latest.metadata)
    if type(current) is not type(journey) or latest.visible_messages() != chat.visible_messages():
        raise HTTPException(409, "대화가 바뀌었어요. 최신 선택을 다시 확인해 주세요.")

    updated_request = continue_budget_alternatives_request(journey, current, request)
    result = await to_thread(read_for_snapshot, latest, current, updated_request)
    verified = await load_chat(user_id, pet_id, session_id)
    if verified.conversation.revision != latest.conversation.revision:
        raise HTTPException(409, "선택이 다시 바뀌었어요. 최신 선택을 확인해 주세요.")
    return result


async def save_selections(
    user_id: UUID, pet_id: UUID, session_id: UUID, selections: dict[str, list[UUID]],
    *, budget_selection: ShoppingBudgetSelection | None = None,
) -> SelectionView:
    chat = await load_chat(user_id, pet_id, session_id)
    journey = _load_journey(chat.metadata)
    if apply_regular_selections(journey, selections):
        raise HTTPException(409, "선택할 품목이 바뀌었어요. 다시 확인해 주세요.")

    retained_budget_table = (
        journey.model_copy() if budget_selection is None and journey.budget_selection is not None
        else None
    )
    state = SearchState.model_validate(chat.metadata)
    view, _ = await _restore_session_table(chat, user_id, pet_id, journey, state)
    if budget_selection is not None:
        journey.budget_selection = budget_selection
        view.budget_summary = await to_thread(
            _read_budget_summary, journey, validate_new_lines=True,
        )
    elif retained_budget_table is not None:
        view.budget_summary = await to_thread(
            _read_budget_summary, retained_budget_table, verified_selections=journey.selected,
        )

    # 새 선택은 검증된 것만, 기존 예산 줄은 계속 요청된 것만 대화 메시지 없이 저장한다.
    metadata = journey_metadata(journey, state, stored=chat.metadata)
    await save_chat(chat, {**chat.metadata, **metadata})
    if view.replacement and view.replacement.offer_revision:
        view.replacement.offer_revision = chat.conversation.revision
    return view


def _read_budget_summary(
    journey: ShoppingTable, *, validate_new_lines: bool = False,
    verified_selections: dict[str, list[UUID]] | None = None,
) -> ShoppingBudgetSummary | None:
    from app.recommendations.policies.shopping_table.budget import read_budget_summary

    with Session(engine) as db:
        return read_budget_summary(
            db, journey, validate_new_lines=validate_new_lines,
            verified_selections=verified_selections,
        )


async def _restore_session_table(
    chat: Chat, user_id: UUID, pet_id: UUID, journey: ShoppingTable, state: SearchState,
) -> tuple[SelectionView, dict[str, str]]:
    session_id = chat.session_id
    stock = journey if isinstance(journey, StockSearch) else None
    pet, categories, known, previous_chest = await to_thread(
        _read_shopping_context, user_id, pet_id, session_id,
    )
    table = []
    cards = []
    if "stock" in chat.metadata or "table" in chat.metadata:
        context = TurnContext(user_id, pet_id, pet.name, "",
                              clothing_dislike_codes(pet.preferences.dislike), categories,
                              session_pet=pet, previous_chest_cm=previous_chest,
                              remeasure=tuple(known.remeasure))
        limits = state.retained_ingredients()
        table, cards = await to_thread(_read_table, context, journey, limits)
    replacement = _replacement_view(stock, cards, chat.conversation.revision) if stock else None
    return SelectionView(
        measurements=SessionMeasurements.model_validate(pet),
        table=table,
        session_id=session_id,
        pet_id=pet_id,
        replacement=replacement,
        replacement_unavailable=bool(stock and stock.opened and replacement is None),
    ), categories
