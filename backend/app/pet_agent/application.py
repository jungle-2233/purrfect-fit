"""상품을 조회하지 않는 변화 상담 구성. 별도 HTTP 경로를 열지 않는다."""

import json
from asyncio import to_thread
from functools import partial
from uuid import UUID

from pydantic_ai.models import Model
from sqlalchemy.orm import Session

from app.core.ai import AiCallError, AiRunResult
from app.core.db import engine
from app.pet_changes import service
from app.pet_changes.agent.application import (
    ChangeTurn,
    measurement_question,
    previous_measurement,
    read_change_context,
)

from .legacy import without_shopping_permissions
from .registry import ChangeAnswer, build_change_agent, confirm_final_reply
from .runtime.conversation import Chat, load_chat
from .runtime.execution import PreparedTurn, TurnDecision, TurnLimits, run_agent_turn
from .safety import safety_notice

change_agent = build_change_agent(session_factory=lambda: Session)


def _read_change_turn(chat: Chat, user_id: UUID, pet_id: UUID, message: str) -> ChangeTurn:
    with Session(engine) as db:
        pet, known, previous = read_change_context(db, user_id, pet_id, chat.session_id)

    return ChangeTurn(
        user_id, pet_id, chat.session_id, message, pet, known.changes,
        previous_measurement(chat.metadata), tuple(known.remeasure), previous,
    )


def _record_changes(turn: ChangeTurn) -> None:
    with Session(engine) as db:
        service.record_chat_changes(db, turn.user_id, turn.pet_id, turn.session_id, turn.changes)


async def _decide_change(
    chat: Chat, prepared: PreparedTurn[ChangeTurn, None],
    outcome: AiRunResult[ChangeAnswer] | AiCallError,
) -> TurnDecision[tuple[UUID, str]]:
    if isinstance(outcome, AiCallError):
        raise outcome

    turn, answer = prepared.deps, outcome.output
    question = None
    if answer.safety:
        reply = safety_notice(answer.safety)
    else:
        question = turn.measurement_question
        if not question and answer.measurement_target:
            question = measurement_question(answer.measurement_target)
        reply = question.reply if question else answer.reply

    # 제품 전환 시 이전 쇼핑 질문은 끝낸다. 비교 대상과 선택은 다시 열 때 재판정한다.
    metadata = without_shopping_permissions(chat.metadata)
    metadata.pop("asked_chest", None)
    metadata.pop("asked_measurement", None)
    if question:
        metadata["asked_measurement"] = question.asked_measurement
    confirm_final_reply(outcome.conversation, reply)
    return TurnDecision(
        turn.message, reply, metadata, outcome.conversation, (chat.session_id, reply),
        partial(to_thread, _record_changes, turn) if turn.changes else None,
    )


async def run_change_turn(
    user_id: UUID, pet_id: UUID, session_id: UUID | None, message: str, model: Model,
) -> tuple[UUID, str]:
    async def prepare(chat: Chat) -> PreparedTurn[ChangeTurn, None]:
        turn = await to_thread(_read_change_turn, chat, user_id, pet_id, message)
        prompt = {"message": message, "measurement_target": turn.asked_measurement}
        return PreparedTurn(json.dumps(prompt, ensure_ascii=False), turn, None, model)

    draft, _ = await run_agent_turn(
        partial(load_chat, user_id, pet_id, session_id), change_agent, prepare, _decide_change,
        limits=TurnLimits(requests=4, tools=2, timeout_seconds=30),
    )
    return draft
