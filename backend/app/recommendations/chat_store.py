"""Harness persistence for visible pet-agent messages and their search state."""

from collections.abc import AsyncIterator
from contextlib import asynccontextmanager
from dataclasses import dataclass
from time import time
from uuid import UUID, uuid4

from fastapi import HTTPException
from psycopg import AsyncConnection, AsyncRawCursor
from pydantic_ai import Conversation, ModelRequest, ModelResponse, TextPart, UserPromptPart
from pydantic_ai.conversation_store import ConversationConflict
from pydantic_ai_harness.conversation_store import PostgresConversationStore

from app.core.config import settings
from app.recommendations.schemas import ChatMessageView

SESSION_IDLE_SECONDS = 30 * 60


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

    def visible_messages(self) -> list[ChatMessageView]:
        return [
            ChatMessageView(role="user", text=part.content)
            if isinstance(part, UserPromptPart)
            else ChatMessageView(role="assistant", text=part.content)
            for message in self.conversation.messages
            for part in message.parts
            if isinstance(part, (UserPromptPart, TextPart)) and isinstance(part.content, str)
        ]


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


async def store_turn(chat: Chat, message: str, reply: str, metadata: dict[str, object]) -> None:
    # Store exactly what the user saw. The interpreter's structured output is not a chat message.
    chat.conversation.messages.extend([
        ModelRequest(parts=[UserPromptPart(message)]),
        ModelResponse(parts=[TextPart(reply)]),
    ])
    async with _open_store(write=True) as store:
        # save checks the revision read before inference. A conflict skips the metadata update.
        await store.save(chat.conversation, scope=chat.scope)
        await store.update(
            str(chat.session_id),
            scope=chat.scope,
            metadata={**metadata, "expires_at": time() + SESSION_IDLE_SECONDS},
        )
