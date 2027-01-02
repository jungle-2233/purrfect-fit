"""자연어 한 턴의 수명. 제품은 답변을 결정하고 실행부는 저장 순서를 보장한다."""

from asyncio import CancelledError, create_task, shield
from collections.abc import Awaitable, Callable
from dataclasses import dataclass

from pydantic_ai import Agent, Conversation
from pydantic_ai.models import Model
from pydantic_ai.usage import UsageLimits

from app.core.ai import AiCallError, AiRunResult, run_agent_guarded

from .conversation import Chat, store_turn


@dataclass(frozen=True)
class TurnLimits:
    requests: int
    tools: int
    timeout_seconds: float


@dataclass(frozen=True)
class PreparedTurn[D, S]:
    prompt: str
    deps: D
    state: S
    model: Model


@dataclass(frozen=True)
class TurnDecision[V]:
    message: str
    reply: str
    metadata: dict[str, object]
    conversation: Conversation | None
    draft: V
    after_save: Callable[[], Awaitable[None]] | None = None


async def run_agent_turn[D, S, O, V](
    open_chat: Callable[[], Awaitable[Chat]],
    agent: Agent[D, O],
    prepare: Callable[[Chat], Awaitable[PreparedTurn[D, S]]],
    decide: Callable[[Chat, PreparedTurn[D, S], AiRunResult[O] | AiCallError],
                     Awaitable[TurnDecision[V]]],
    *, limits: TurnLimits,
) -> tuple[V, str | None]:
    chat = await open_chat()
    prepared = await prepare(chat)
    usage = chat.conversation.usage
    try:
        outcome = await run_agent_guarded(
            agent, prepared.prompt, deps=prepared.deps, conversation=chat.conversation,
            model=prepared.model, purpose="pet_agent_turn", timeout_seconds=limits.timeout_seconds,
            usage_limits=UsageLimits(
                request_limit=usage.requests + limits.requests,
                tool_calls_limit=usage.tool_calls + limits.tools,
            ),
        )
    except AiCallError as error:
        outcome = error

    decision = await decide(chat, prepared, outcome)
    revision = await _commit_turn(chat, decision)
    return decision.draft, revision


async def _commit_turn(chat: Chat, decision: TurnDecision) -> str | None:
    async def persist() -> str | None:
        await store_turn(
            chat, decision.message, decision.reply, decision.metadata,
            conversation=decision.conversation,
        )
        # 충돌 시 후속 기록을 실행하지 않는다. 두 저장이 하나의 트랜잭션은 아니다.
        if decision.after_save:
            await decision.after_save()
        saved = decision.conversation if decision.conversation is not None else chat.conversation
        return saved.revision

    # 스트림 종료로 이미 시작한 저장과 후속 기록 사이가 끊기지 않도록 한다.
    saving = create_task(persist())
    try:
        return await shield(saving)
    except CancelledError:
        await saving
        raise
