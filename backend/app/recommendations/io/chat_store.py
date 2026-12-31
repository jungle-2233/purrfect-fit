"""Harness 실행 이력과 사용자에게 확정해 보낸 대화를 함께 저장한다."""

from collections.abc import AsyncIterator
from contextlib import asynccontextmanager
from dataclasses import dataclass, replace
from time import time
from typing import get_args
from uuid import UUID, uuid4

from fastapi import HTTPException
from psycopg import AsyncConnection, AsyncRawCursor
from pydantic_ai import Conversation, ModelRequest, ModelResponse, TextPart, UserPromptPart
from pydantic_ai.conversation_store import ConversationConflict
from pydantic_ai.messages import ToolReturnPart
from pydantic_ai_harness.conversation_store import PostgresConversationStore

from app.core.config import settings
from app.pet_changes.schemas import Measurement
from app.recommendations.policies.search_conditions.scope import SearchState
from app.recommendations.policies.shopping_table.rows import ShoppingTable
from app.recommendations.policies.stock_replacement.candidates import StockSearch
from app.recommendations.schemas import ChatMessageView
from app.recommendations.turn_state import ShoppingTurn, TurnDraft

SESSION_IDLE_SECONDS = 30 * 60


def previous_measurement(metadata: dict) -> Measurement | None:
    target = metadata.get("asked_measurement")
    if target in get_args(Measurement):
        return target
    return "chest_cm" if metadata.get("asked_chest") is True else None


def journey_metadata(journey: ShoppingTable, state: SearchState) -> dict:
    if not isinstance(journey, StockSearch):
        return {"table": journey.model_dump(mode="json")}

    # 구매 제외는 검색 상태에만 저장한다. 출처를 모르는 구버전 제한은 보존한다.
    stock = journey.model_dump(mode="json", exclude={"allergies"})
    limits = state.retained_ingredients()
    legacy = [name for name in journey.allergies if name not in limits]
    if legacy:
        stock["allergies"] = legacy
    return {"stock": stock}


def turn_metadata(turn: ShoppingTurn, journey: ShoppingTable, answer: TurnDraft) -> dict:
    metadata = turn.state.model_dump(mode="json")
    if answer.asked_measurement:
        metadata["asked_measurement"] = answer.asked_measurement
    if turn.stock or journey.searches:
        metadata.update(journey_metadata(journey, turn.state))
    return metadata


class _HarnessConnection:
    """Adapt the store's positional SQL and row reads to the existing psycopg driver."""

    def __init__(self, connection: AsyncConnection) -> None:
        self._connection = connection

    def transaction(self):
        return self._connection.transaction()

    async def execute(self, query: str, *args: object) -> object:
        async with self._connection.cursor() as cursor:
            await cursor.execute(query, args or None)
            return cursor.statusmessage

    async def fetchrow(self, query: str, *args: object) -> tuple | None:
        async with self._connection.cursor() as cursor:
            await cursor.execute(query, args or None)
            return await cursor.fetchone()

    async def fetchval(self, query: str, *args: object) -> object:
        row = await self.fetchrow(query, *args)
        return row[0] if row else None

    async def fetch(self, query: str, *args: object) -> list[tuple]:
        async with self._connection.cursor() as cursor:
            await cursor.execute(query, args or None)
            return await cursor.fetchall()


@asynccontextmanager
async def _open_store(*, write: bool = False) -> AsyncIterator[PostgresConversationStore]:
    dsn = settings.database_url.get_secret_value().replace(
        "postgresql+psycopg://", "postgresql://", 1
    )
    async with await AsyncConnection.connect(
        dsn, autocommit=True, cursor_factory=AsyncRawCursor,
        options="-c search_path=pet_agent_harness", connect_timeout=5,
    ) as connection:
        store = PostgresConversationStore(
            connection=_HarnessConnection(connection), table="pet_agent", media_store=None
        )
        if write:
            async with connection.transaction():
                yield store
        else:
            yield store


@dataclass(frozen=True)
class Chat:
    conversation: Conversation
    scope: str
    metadata: dict[str, object]

    @property
    def session_id(self) -> UUID:
        return UUID(self.conversation.conversation_id)

    def append_profile_if_changed(self, profile: str) -> None:
        for message in reversed(self.conversation.messages):
            if (message.metadata or {}).get("pet_profile"):
                if message.parts[0].content == profile:
                    return
                break

        self.conversation.messages.append(
            ModelRequest(parts=[UserPromptPart(profile)], metadata={"pet_profile": True})
        )

    def visible_messages(self) -> list[ChatMessageView]:
        visible = []
        for message in self.conversation.messages:
            metadata = message.metadata or {}
            if "visible_turn" in metadata:
                user, reply = metadata["visible_turn"]
                visible.append(ChatMessageView(role="user", text=user))
                visible.append(ChatMessageView(role="assistant", text=reply))
            elif message.run_id is None and not metadata.get("pet_profile"):
                # 기존 세션과 모델을 거치지 않은 직접 선택은 일반 텍스트 쌍이다.
                for part in message.parts:
                    if isinstance(part, UserPromptPart):
                        visible.append(ChatMessageView(role="user", text=part.content))
                    elif isinstance(part, TextPart):
                        visible.append(ChatMessageView(role="assistant", text=part.content))
        return visible


async def load_chat(user_id: UUID, pet_id: UUID, session_id: UUID | None) -> Chat:
    scope = f"{user_id}:{pet_id}"
    if session_id is None:
        return Chat(Conversation(conversation_id=str(uuid4())), scope, {})

    async with _open_store() as store:
        record = await store.read_record(str(session_id))
        if record is None or record.scope != scope:
            raise HTTPException(404, "이어서 볼 대화를 찾을 수 없어요.")
        metadata = record.metadata or {}
        expires_at = metadata.get("expires_at", 0)
        if not isinstance(expires_at, (float, int)) or expires_at <= time():
            raise HTTPException(404, "이어서 볼 대화가 만료됐어요.")
        conversation = await store.load(str(session_id), scope=scope)
        if conversation is None or record.revision != conversation.revision:
            raise ConversationConflict(str(session_id))
    return Chat(conversation, scope, metadata)


async def store_turn(
    chat: Chat, message: str, reply: str, metadata: dict[str, object],
    *, conversation: Conversation | None = None,
) -> None:
    if conversation is None:
        # 모델을 호출하지 않은 턴만 직접 기록한다.
        chat.conversation.messages.extend([
            ModelRequest(parts=[UserPromptPart(message)]),
            ModelResponse(parts=[TextPart(reply)]),
        ])
    else:
        chat = replace(chat, conversation=conversation)
        last = conversation.messages[-1]
        last.metadata = {**(last.metadata or {}), "visible_turn": [message, reply]}
        # 모델이 제안한 문구와 실제 안내가 다를 수 있다. 최종 도구에 서버의 결정을 돌려준다.
        for part in last.parts:
            if isinstance(part, ToolReturnPart) and part.tool_name == "final_result":
                part.content = reply

    await save_chat(chat, metadata)


async def save_chat(chat: Chat, metadata: dict[str, object]) -> None:
    async with _open_store(write=True) as store:
        # save checks the revision read before inference. A conflict skips the metadata update.
        await store.save(chat.conversation, scope=chat.scope)
        await store.update(
            str(chat.session_id),
            scope=chat.scope,
            metadata={**metadata, "expires_at": time() + SESSION_IDLE_SECONDS},
        )
