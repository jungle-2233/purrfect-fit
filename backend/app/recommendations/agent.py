"""한 턴의 실행 순서, 도구 등록, DB 세션과 모델 호출의 수명을 관리한다."""

import logging
from asyncio import CancelledError, create_task, shield, timeout, to_thread
from collections.abc import AsyncIterator, Callable
from contextlib import asynccontextmanager, nullcontext
from dataclasses import replace
from functools import partial
from time import monotonic
from uuid import UUID

from fastapi import HTTPException
from pydantic_ai import Agent, Conversation, ModelResponse, ModelRetry, RunContext, ToolCallPart
from pydantic_ai.capabilities import AbstractCapability, Capability
from pydantic_ai.models import Model, ModelRequestContext
from pydantic_ai.usage import UsageLimits
from pydantic_ai_harness import WrapUpAtLimits
from sqlalchemy.exc import SQLAlchemyError
from sqlalchemy.orm import Session

from app.core.ai import AiCallError, resolve_model, run_agent_guarded
from app.core.db import engine
from app.pet_changes import service as pet_changes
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
    SHOPPING_POLICY,
    TURN_ACTIONS,
    shopping_capabilities,
)
from app.recommendations.io.model_input import turn_prompt as _turn_prompt
from app.recommendations.io.model_input.instructions import visible_table_cards
from app.recommendations.io.presentation import (
    _describe_allergy_result,
    _result_notices,
    present_turn,
)
from app.recommendations.io.product_evidence import (
    _fit_summaries,
    _review_excerpts,
    attach_search_evidence,
)
from app.recommendations.io.search_result import publish_search, publish_table_preview
from app.recommendations.io.structured_response import MAX_TURN_TOOLS, ShoppingAnswer
from app.recommendations.io.tool_definitions import ShoppingTools
from app.recommendations.policies.pet_changes.application import (
    _purchase_conditions,
    _verify_ingredient_limits,
    apply_known_changes,
    apply_reported_changes,
)
from app.recommendations.policies.product_suitability import (
    catalog_categories,
    clothing_dislike_codes,
    evaluate_shopping_turn,
)
from app.recommendations.policies.purchases import purchase_guidance
from app.recommendations.policies.recommendation_selection.checks import validate_selection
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
from app.recommendations.policies.search_conditions.items import (
    finalize_search_conditions,
    prepare_evaluation,
    retry_scope,
)
from app.recommendations.policies.search_conditions.scope import (
    NEW_ITEM_TARGET,
    SearchArgumentError,
    SearchRequest,
    SearchScope,
    SearchState,
    TurnContext,
    condition_labels,
    exploration_scope,
    prepare_search,
)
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
from app.recommendations.ports import load_alias_map
from app.recommendations.schemas import (
    ChatSessionView,
    RecommendationResultView,
    SelectionView,
    SessionMeasurements,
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

logger = logging.getLogger(__name__)
RESPONSE_TARGET_SECONDS = 5.0
TURN_TIMEOUT_SECONDS = 30.0
FINALIZATION_RESERVE_SECONDS = 5.0
MAX_TURN_REQUESTS = 6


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
            raise ModelRetry(
                f"품목마다 target에 {NEW_ITEM_TARGET} 또는 기존 item_key를 지정하세요."
            )
        # 순차 실행 중 첫 품목에서도 함께 요청된 다른 품목이 있는지 알아야 한다.
        if len(searches) > 1:
            ctx.deps.multiple_items_requested = True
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


def _read_shopping_context(
    user_id: UUID, pet_id: UUID, session_id: UUID,
) -> tuple[PetRead, dict[str, str], ChangesRead, float | None]:
    with Session(engine) as db:
        pet = pet_changes.effective_pet(db, user_id, pet_id, session_id)
        known = pet_changes.read_changes(db, user_id, pet_id, session_id)
        pet, previous_chest = apply_known_changes(pet, known.remeasure)
        return pet, catalog_categories(db), known, previous_chest


def _record_changes(
    user_id: UUID, pet_id: UUID, session_id: UUID, changes: list[ChangeInput],
) -> None:
    with Session(engine) as db:
        pet_changes.record_chat_changes(db, user_id, pet_id, session_id, changes)


def _unknown_ingredients(names: list[str], *, db: Session | None = None) -> list[str]:
    with nullcontext(db) if db is not None else Session(engine) as session:
        aliases = load_alias_map(session)
        return [name for name in names if normalize_name(name) not in aliases]


def _read_shopping_result(
    db: Session, context: TurnContext, scope: SearchScope, *,
    candidate_ids: set[UUID] | None = None, check_deadline: Callable[[], None] | None = None,
    check_related_orders: bool = False,
) -> RecommendationResultView:
    return evaluate_shopping_turn(
        db, context.user_id, context.pet_id, scope, check_deadline=check_deadline,
        chest_cm=context.chest_cm, previous_chest_cm=context.previous_chest_cm,
        session_pet=context.session_pet, candidate_ids=candidate_ids,
        order_lookup=context.orders, selected_ids=context.selected_ids,
        check_related_orders=check_related_orders,
    )


def _read_table_experiences(context: TurnContext, table: list[ShoppingRow]) -> WearEvidence:
    sizes = candidate_sizes(card for row in table for card in visible_table_cards(row))
    if not sizes:
        return {}
    with Session(engine) as db:
        return wear_evidence_for_sizes(db, context.user_id, context.pet_id, sizes)


async def _evaluate_search(
    context: TurnContext, scope: SearchScope, *, check_deadline: Callable[[], None] | None,
) -> TurnDraft:
    def evaluate_and_load() -> TurnDraft:
        with Session(engine) as db:
            result = _read_shopping_result(db, context, scope, check_deadline=check_deadline)
            answer, visible = prepare_search_result(context, scope, result)
            attach_search_evidence(db, context, answer, visible, check_deadline=check_deadline)
            return answer

    return await to_thread(evaluate_and_load)


def validate_product_ids(ctx: RunContext[ShoppingTurn], output: ShoppingAnswer) -> ShoppingAnswer:
    return validate_selection(ctx.deps, output)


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
            answer = await _evaluate_search(turn.context, scope, check_deadline=check_deadline)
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
    previous = search.state
    if request.purchase == "history":
        # 명시한 과거 품목에는 직전 쇼핑의 검색어·예산을 합치지 않는다.
        if request.keywords or request.query or request.category:
            previous = SearchState()
        try:
            state = prepare_search(turn.context, request, previous)
            if state.unresolved_constraint or not state.scope:
                return {"error": state.unresolved_constraint or "주문한 품목을 알려 주세요."}
            history = exploration_scope(state.scope, request, turn.context.categories)
        except SearchArgumentError as error:
            raise ModelRetry(str(error)) from error
        return await to_thread(_read_previous_orders, turn.context, history)

    if search.answer and (previous.scope or previous.unresolved_constraint):
        if not search.answer.result or not previous.scope:
            return {"error": search.answer.reply}
        try:
            plan = retry_scope(turn, previous.scope, request)
        except SearchArgumentError as error:
            raise ModelRetry(str(error)) from error
        return await _observe_search(turn, search, plan, retry=True)

    try:
        conditions = await to_thread(
            _purchase_conditions, turn.context.session_pet, request.conditions, Session,
        )
        state = prepare_search(
            turn.context, request.model_copy(update={"conditions": conditions}), previous,
            candidate_categories=turn.saved_categories.get(search.saved_key),
        )
        scope = state.scope
        if scope and not state.unresolved_constraint:
            plan = exploration_scope(scope, request, turn.context.categories)
    except SearchArgumentError as error:
        raise ModelRetry(str(error)) from error
    search.state = await _verify_ingredient_limits(
        previous, state, turn.context.session_pet, _unknown_ingredients, Session,
    )
    if search.state.unresolved_constraint:
        search.answer = TurnDraft(search.state.unresolved_constraint)
        return {"error": search.answer.reply}
    if not scope:
        # 조회 대상이 비어 있다는 사실만 전달한다. 서버 문구는 모델이 묻지 못할 때만 쓴다.
        search.answer = TurnDraft("어떤 상품을 찾으시나요?")
        return {"searched": False, "missing": "search_target"}

    plan.required_ingredients = search.state.scope.required_ingredients.copy()
    search.requirements = request.requirements()

    # target을 생략해도 별도로 시작한 품목은 0건일 때 복원할 이름이 필요하다.
    starts_independent_item = search is not turn.search and search.saved_key is None
    if not turn.stock and starts_independent_item:
        search.state.scope.item_label = scope.query or plan.exploration_query or None

    if result := confirmed_table_result(turn, request):
        search.confirmed_from_table = True
        answer, _ = prepare_search_result(turn.context, plan, result)
        waiting = apply_search_result(turn, search, plan, answer, retry=False)
        return publish_search(turn, search, plan, answer, waiting)

    return await _observe_search(turn, search, plan)


def _read_previous_orders(context: TurnContext, scope: SearchScope) -> dict:
    with Session(engine) as db:
        orders = context.orders.related(db, context.user_id, scope, frozenset())
        pet = context.session_pet or get_pet(db, context.user_id, context.pet_id)
        return {"purchase_history": purchase_guidance(db, orders, scope, [], pet)}


tools = ShoppingTools(
    apply_changes=lambda turn, changes, correction: apply_reported_changes(
        turn, changes, correction, Session,
    ),
    search_one=_search_one,
    read_detail=lambda product_id, context: _read_detail(product_id, context),
)


def build_shopper(
    *, presentation: tuple[str, ...] = (REPLY_STYLE, CARD_GUIDANCE),
) -> Agent[ShoppingTurn, ShoppingAnswer]:
    """평가에서도 표현 지침만 바꾸고 도구·상태·검증은 서비스와 공유한다."""
    agent = Agent(
        deps_type=ShoppingTurn, output_type=ShoppingAnswer,
        instructions=SHOPPING_POLICY + TURN_ACTIONS, retries=1,
        model_settings={"parallel_tool_calls": True},
        capabilities=[
            *shopping_capabilities(tools),
            Capability(id="presentation", instructions=presentation),
            ShoppingToolOrder(),
            WrapUpAtLimits(prompt="추가 조회 없이 지금까지 확인한 근거로 최종 답변을 주세요."),
        ],
    )
    agent.output_validator(validate_product_ids)
    return agent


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
    await save_chat(chat, {**chat.metadata, **journey_metadata(stock, state),
                           "asked_measurement": None, "asked_chest": False})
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


async def run_shopping_turn(
    user_id: UUID, payload: ShoppingTurnRequest, *, model: Model | None = None,
    on_progress: ProgressCallback | None = None,
) -> ShoppingTurnResponse:
    started = monotonic()
    chat = await load_chat(user_id, payload.pet_id, payload.session_id)
    asked_measurement = previous_measurement(chat.metadata)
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

    if confirmation := payload.replacement_confirmation:
        draft = confirm_replacement(
            context.pet_id, stock, confirmation, chat.conversation.revision, table, cards,
        )
        await store_turn(chat, payload.message, draft.reply, {
            **chat.metadata, "asked_chest": False, "asked_measurement": None,
            **journey_metadata(stock, previous),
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
            "asked_chest": False, "asked_measurement": None,
            **journey_metadata(journey, previous),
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
        stock=stock, session_id=chat.session_id,
        saved_scopes={row.key: journey.searches[row.key] for row in table
                      if row.key in journey.searches},
        saved_categories={row.key: {card.category for card in row.cards} for row in table
                          if row.key in journey.searches},
        table_results=current_results,
        asked_measurement=asked_measurement,
        on_progress=on_progress,
        publish_table=(lambda current: publish_table_preview(current, journey, table))
        if on_progress and not stock else None,
        preview=payload.preview,
        known_changes=known.changes,
    )
    turn.search.saved_key = journey.active_key
    prior_question = stock.current_question() if stock else None
    output, conversation = await _run_shopper(chat, turn, table, cards, model)
    answer = await _apply_shopping_answer(turn, output, journey)
    if turn.guidance and not output.safety and not turn.recovering_answer:
        answer.reply = f"{turn.guidance}\n{answer.reply}"
    response = await _build_turn_response(
        chat, turn, journey, answer, model_cards=cards,
        prior_question=prior_question,
        output=output,
    )
    response.panel_target = _panel_target(
        response.table, output, answer.searched_key, turn.detail_ids,
    )
    await _save_shopping_turn(chat, turn, journey, answer, conversation)
    if response.replacement and not response.replacement.approved:
        saved = conversation if conversation is not None else chat.conversation
        response.replacement.offer_revision = saved.revision

    elapsed = monotonic() - started
    logger.info(
        "pet_agent_turn status=%s elapsed_ms=%.0f within_target=%s",
        response.status, elapsed * 1000, elapsed <= RESPONSE_TARGET_SECONDS,
    )
    return response


async def _run_shopper(
    chat: Chat, turn: ShoppingTurn,
    table: list[ShoppingRow], cards: list[StockAlternative], model: Model | None,
) -> tuple[ShoppingAnswer, Conversation | None]:
    experiences = await to_thread(_read_table_experiences, turn.context, table) if table else {}
    prepare_table_picks(turn, {
        row.key: {c.product_id for c in visible_table_cards(row)} for row in table
    })
    prompt = _turn_prompt(
        turn.previous, turn.context.message, turn.stock, table, turn.known_changes,
        asked_measurement=turn.asked_measurement, stock_cards=cards,
        preview=turn.preview, saved_scopes=turn.saved_scopes, categories=turn.context.categories,
        experiences=experiences,
        table_picks={key: set(cards) for key, cards in turn.table_picks.items()},
        reuse_questions={key for key, result in turn.table_results.items()
                         if result._purchase_history.get("ask_reuse")},
    )

    if model is None:
        model, _ = resolve_model()
    usage = chat.conversation.usage
    try:
        run = await run_agent_guarded(
            shopper, prompt, deps=turn, conversation=chat.conversation,
            model=model, purpose="pet_agent_turn", timeout_seconds=TURN_TIMEOUT_SECONDS,
            usage_limits=UsageLimits(
                request_limit=usage.requests + MAX_TURN_REQUESTS,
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
    stock_output = stock_response_for_turn(turn, output)
    if turn.stock and stock_output:
        answer = await to_thread(
            _stock_reply, turn.context, turn.stock, stock_output,
            new_allergies=[c.name for c in turn.changes if c.name],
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
    turn: ShoppingTurn, output: ShoppingAnswer, journey: ShoppingTable,
) -> TurnDraft:
    previous = turn.previous
    if output.action == "ask" and not turn.answer and output.conditions:
        conditions = await to_thread(
            _purchase_conditions, turn.context.session_pet, output.conditions, Session,
        )
        output = output.model_copy(update={"conditions": conditions})
    answer = await _resolve_turn_answer(turn, output, journey)
    if not turn.answer and turn.state is not previous:
        turn.search.state = await _verify_ingredient_limits(
            previous, turn.state, turn.context.session_pet, _unknown_ingredients, Session,
        )
        if turn.state.unresolved_constraint:
            answer = TurnDraft(turn.state.unresolved_constraint)
    finalize_search_conditions(turn)
    if not output.safety and (turn.allergy_correction or (
        not turn.stock and answer.result and any(
            change.kind in ("allergy", "no_allergy") for change in turn.changes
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


async def _save_shopping_turn(
    chat: Chat, turn: ShoppingTurn, journey: ShoppingTable,
    answer: TurnDraft, conversation: Conversation | None,
) -> None:
    context = turn.context
    metadata = turn_metadata(turn, journey, answer)

    async def persist_turn() -> None:
        await store_turn(chat, context.message, answer.reply, metadata, conversation=conversation)
        # 대화 충돌로 버린 턴은 변화도 기록하지 않는다.
        if turn.changes:
            await to_thread(
                _record_changes, context.user_id, context.pet_id, chat.session_id, turn.changes,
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
    state = SearchState.model_validate(chat.metadata)
    view, categories = await _restore_session_table(chat, user_id, pet_id, journey, state)
    return ChatSessionView(
        **vars(view), messages=chat.visible_messages(),
        active_conditions=condition_labels(state.scope, categories),
    )


async def save_selections(
    user_id: UUID, pet_id: UUID, session_id: UUID, selections: dict[str, list[UUID]],
) -> SelectionView:
    chat = await load_chat(user_id, pet_id, session_id)
    journey = _load_journey(chat.metadata)
    if apply_regular_selections(journey, selections):
        raise HTTPException(409, "선택할 품목이 바뀌었어요. 다시 확인해 주세요.")

    state = SearchState.model_validate(chat.metadata)
    view, _ = await _restore_session_table(chat, user_id, pet_id, journey, state)
    # 현재 추천 가능한 선택만 남긴 뒤 대화 메시지 없이 저장한다.
    await save_chat(chat, {**chat.metadata, **journey_metadata(journey, state)})
    if view.replacement and view.replacement.offer_revision:
        view.replacement.offer_revision = chat.conversation.revision
    return view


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
