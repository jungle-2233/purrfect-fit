from typing import Annotated, Literal
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Query
from fastapi.responses import JSONResponse
from psycopg import Error as PostgresError
from pydantic_ai.conversation_store import ConversationConflict
from sqlalchemy.exc import SQLAlchemyError

from app.auth.dependencies import ensure_allowed_origin
from app.core.ai import AiCallError
from app.core.db import DbSession
from app.recommendations import service
from app.recommendations.agent import prepare_stock_chat, read_chat_session, run_shopping_turn
from app.recommendations.first_screen import get_first_screen
from app.recommendations.schemas import (
    ChatSessionView,
    EvaluateRequest,
    FirstScreenView,
    RecommendationResultView,
    ShoppingTurnRequest,
    ShoppingTurnResponse,
    StockRequest,
)
from app.users.service import CurrentUserId

router = APIRouter(
    prefix="/recommendations",
    tags=["추천"],
    dependencies=[Depends(ensure_allowed_origin)],
)
agent_router = APIRouter(
    prefix="/pet-agent", tags=["펫 에이전트"], dependencies=[Depends(ensure_allowed_origin)]
)


@agent_router.post("/stock")
async def open_stock(payload: StockRequest, user_id: CurrentUserId) -> dict[str, UUID | None]:
    session = await prepare_stock_chat(
        user_id, payload.pet_id, payload.product_id, payload.option_id, payload.quantity,
        session_id=payload.session_id,
    )
    return {"sessionId": session}


@agent_router.post("/turns", response_model=ShoppingTurnResponse)
async def send_shopping_turn(
    payload: ShoppingTurnRequest, user_id: CurrentUserId
) -> ShoppingTurnResponse | JSONResponse:
    try:
        return await run_shopping_turn(user_id, payload)
    except ConversationConflict as error:
        raise HTTPException(409, "다른 요청으로 대화가 바뀌었어요. 다시 확인해 주세요.") from error
    except (AiCallError, PostgresError, SQLAlchemyError) as error:
        return JSONResponse(
            status_code=503,
            content={
                "detail": "지금은 추천을 확인하지 못했어요. 잠시 후 다시 시도해 주세요.",
                "code": error.code if isinstance(error, AiCallError) else "database_error",
            },
        )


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
    """콩이 화면을 처음 열었을 때의 추천 상품. 탭마다 12개, 옷은 48개까지 (LLM 호출 없음)."""
    return get_first_screen(db, user_id, pet_id, dressable_ids=dressable_ids or [])


@router.post("/evaluate", response_model=RecommendationResultView)
def evaluate_recommendations(
    payload: EvaluateRequest,
    db: DbSession,
    user_id: CurrentUserId,
) -> RecommendationResultView:
    """조건·예산·선호/비선호·A/B 토글 변경을 반영해 다시 추천한다 (LLM 호출 없음)."""
    return service.evaluate_recommendations_for_user(db, user_id, payload)
