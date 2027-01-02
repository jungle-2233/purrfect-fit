import asyncio
import json
import logging
from typing import Annotated, Literal
from uuid import UUID

from fastapi import APIRouter, Depends, Header, HTTPException, Query
from fastapi.responses import JSONResponse, StreamingResponse
from psycopg import Error as PostgresError
from pydantic_ai.conversation_store import ConversationConflict
from sqlalchemy.exc import SQLAlchemyError

from app.auth.dependencies import ensure_allowed_origin
from app.core.ai import AiCallError
from app.core.db import DbSession
from app.recommendations import service
from app.recommendations.agent import (
    ProgressCallback,
    TurnProgress,
    prepare_stock_chat,
    preview_budget_adjustment,
    preview_budget_alternatives,
    read_chat_session,
    run_shopping_turn,
    save_selections,
)
from app.recommendations.first_screen import get_first_screen
from app.recommendations.schemas import (
    BudgetAdjustmentPreview,
    BudgetAdjustmentPreviewRequest,
    BudgetAlternativesRequest,
    BudgetAlternativesView,
    ChatSessionView,
    EvaluateRequest,
    FirstScreenView,
    RecommendationResultView,
    SaveSelectionsRequest,
    SelectionView,
    ShoppingTurnRequest,
    ShoppingTurnResponse,
    StockEntry,
    StockSession,
)
from app.users.service import CurrentUserId

logger = logging.getLogger(__name__)

router = APIRouter(
    prefix="/recommendations",
    tags=["추천"],
    dependencies=[Depends(ensure_allowed_origin)],
)
agent_router = APIRouter(
    prefix="/pet-agent", tags=["펫 에이전트"], dependencies=[Depends(ensure_allowed_origin)]
)


@agent_router.post("/stock")
async def open_stock_chat(payload: StockEntry, user_id: CurrentUserId) -> StockSession:
    try:
        session_id = await prepare_stock_chat(
            user_id, payload.pet_id, payload.product_id, payload.option_id, payload.quantity,
        )
    except (PostgresError, SQLAlchemyError) as error:
        raise HTTPException(503, "품절 상품을 확인하지 못했어요.") from error
    if not session_id:
        raise HTTPException(409, "현재 비교할 품절 대체 후보가 없어요.")
    return StockSession(session_id=session_id)


@agent_router.post("/turns", response_model=ShoppingTurnResponse)
async def send_shopping_turn(
    payload: ShoppingTurnRequest, user_id: CurrentUserId, accept: Annotated[str, Header()] = "",
) -> ShoppingTurnResponse | JSONResponse | StreamingResponse:
    if accept.split(",", 1)[0].strip().lower() == "text/event-stream":
        return StreamingResponse(
            _stream_turn(user_id, payload), media_type="text/event-stream",
            headers={"Cache-Control": "no-store, no-transform", "X-Accel-Buffering": "no"},
        )
    return await _run_turn(user_id, payload)


async def _run_turn(
    user_id: UUID, payload: ShoppingTurnRequest, on_progress: ProgressCallback | None = None,
) -> ShoppingTurnResponse | JSONResponse:
    try:
        if on_progress is None:
            return await run_shopping_turn(user_id, payload)
        return await run_shopping_turn(user_id, payload, on_progress=on_progress)
    except ConversationConflict as error:
        raise HTTPException(409, "다른 요청으로 대화가 바뀌었어요. 다시 확인해 주세요.") from error
    except (AiCallError, PostgresError, SQLAlchemyError) as error:
        code = error.code if isinstance(error, AiCallError) else "database_error"
        # 둘째 줄부터는 SQL과 보낸 값이라 남기지 않는다
        reason = str(error).partition("\n")[0]
        logger.error("pet_agent_turn 실패 code=%s %s: %s", code, type(error).__name__, reason)
        # detail은 화면에 보여 줄 말, code는 개발자가 볼 실제 원인이다
        return JSONResponse(
            {
                "detail": "지금은 추천을 확인하지 못했어요. 잠시 후 다시 시도해 주세요.",
                "code": code,
            },
            status_code=503,
        )


async def _stream_turn(user_id: UUID, payload: ShoppingTurnRequest):
    loop = asyncio.get_running_loop()
    events = asyncio.Queue[dict]()
    latest = {}

    def progress(update: TurnProgress | str) -> None:
        # 동기 도구는 작업 스레드에서 실행되므로 큐 변경은 이벤트 루프에 맡긴다.
        event = {"kind": update} if isinstance(update, str) else update
        loop.call_soon_threadsafe(events.put_nowait, event)

    async def produce() -> None:
        try:
            answer = await _run_turn(user_id, payload, progress)
            if isinstance(answer, JSONResponse):
                event = {"kind": "error", "status": answer.status_code, **json.loads(answer.body)}
            else:
                event = {"kind": "final", "answer": answer.model_dump(mode="json", by_alias=True)}
        except HTTPException as error:
            event = {"kind": "error", "status": error.status_code, "detail": error.detail}
        except Exception:
            logger.exception("펫 에이전트 스트림 처리 실패")
            event = {"kind": "error", "status": 500, "detail": "답변을 확인하지 못했어요."}
        loop.call_soon(events.put_nowait, event)

    task = asyncio.create_task(produce())
    try:
        while True:
            event = await events.get()
            kind = event["kind"]
            key = (kind, event.get("target"))
            if latest.get(key) == event:
                continue
            latest[key] = event
            yield f"data: {json.dumps(event, ensure_ascii=False)}\n\n"
            if kind in ("final", "error"):
                break
    finally:
        task.cancel()
        await asyncio.gather(task, return_exceptions=True)


@agent_router.put("/sessions/{session_id}/selections")
async def update_selections(
    session_id: UUID, payload: SaveSelectionsRequest, user_id: CurrentUserId,
) -> SelectionView:
    try:
        return await save_selections(
            user_id, payload.pet_id, session_id, payload.selections,
            budget_selection=payload.budget_selection,
        )
    except ConversationConflict as error:
        raise HTTPException(409, "다른 요청으로 대화가 바뀌었어요. 다시 확인해 주세요.") from error
    except (PostgresError, SQLAlchemyError) as error:
        raise HTTPException(503, "선택을 저장하지 못했어요.") from error


@agent_router.get("/sessions/{session_id}")
async def get_chat_session(
    session_id: UUID, user_id: CurrentUserId, pet_id: Annotated[UUID, Query(alias="petId")]
) -> ChatSessionView:
    try:
        return await read_chat_session(user_id, pet_id, session_id)
    except ConversationConflict as error:
        raise HTTPException(409, "다른 요청으로 대화가 바뀌었어요. 다시 확인해 주세요.") from error
    except (PostgresError, SQLAlchemyError) as error:
        raise HTTPException(503, "대화를 불러오지 못했어요. 잠시 후 다시 확인해 주세요.") from error


@agent_router.post("/sessions/{session_id}/budget-adjustment/preview")
async def get_budget_adjustment_preview(
    session_id: UUID, payload: BudgetAdjustmentPreviewRequest, user_id: CurrentUserId,
) -> BudgetAdjustmentPreview:
    try:
        return await preview_budget_adjustment(
            user_id, payload.pet_id, session_id, payload.fixed_lines,
        )
    except ConversationConflict as error:
        raise HTTPException(409, "다른 요청으로 대화가 바뀌었어요. 다시 확인해 주세요.") from error
    except (PostgresError, SQLAlchemyError) as error:
        raise HTTPException(503, "잔여 예산을 확인하지 못했어요.") from error


@agent_router.post("/sessions/{session_id}/budget-adjustment/alternatives")
async def get_budget_alternatives(
    session_id: UUID, payload: BudgetAlternativesRequest, user_id: CurrentUserId,
) -> BudgetAlternativesView:
    try:
        return await preview_budget_alternatives(user_id, session_id, payload)
    except ConversationConflict as error:
        raise HTTPException(409, "다른 요청으로 대화가 바뀌었어요. 다시 확인해 주세요.") from error
    except (PostgresError, SQLAlchemyError) as error:
        raise HTTPException(503, "예산 대안을 확인하지 못했어요.") from error


@router.get("/feed", response_model=RecommendationResultView)
def get_recommendation_feed(
    db: DbSession,
    user_id: CurrentUserId,
    pet_id: Annotated[UUID | None, Query(alias="petId")] = None,
    category: Annotated[str | None, Query(max_length=50)] = None,
    include_ambiguous: Annotated[bool, Query(alias="includeAmbiguous")] = False,
    surface: Annotated[Literal["home"] | None, Query()] = None,
) -> RecommendationResultView:
    """메인(/) · 목록용 결정론적 맞춤 추천을 반환한다 (LLM 호출 없음)."""
    if surface == "home":
        return service.get_home_recommendation_feed(db, user_id, pet_id)
    return service.get_recommendation_feed(
        db,
        user_id,
        pet_id=pet_id,
        category=category,
        include_ambiguous=include_ambiguous,
    )


@agent_router.get("/products")
def get_first_products(
    db: DbSession,
    user_id: CurrentUserId,
    pet_id: Annotated[UUID, Query(alias="petId")],
    dressable_ids: Annotated[
        list[UUID] | None, Query(alias="dressableId", max_length=100)
    ] = None,
) -> FirstScreenView:
    """콩이 화면을 처음 열었을 때의 추천 상품. 옷은 3D가 있고 맞는 것만 (LLM 호출 없음)."""
    return get_first_screen(db, user_id, pet_id, dressable_ids=dressable_ids or [])


@router.post("/evaluate", response_model=RecommendationResultView)
def evaluate_recommendations(
    payload: EvaluateRequest,
    db: DbSession,
    user_id: CurrentUserId,
) -> RecommendationResultView:
    """조건·예산·선호/비선호·A/B 토글 변경을 반영해 다시 추천한다 (LLM 호출 없음)."""
    return service.evaluate_recommendations_for_user(db, user_id, payload)
