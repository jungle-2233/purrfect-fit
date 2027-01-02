"""공통 대화 실행: 제품이 답을 결정해도 저장 성공 전에는 확정하지 않는다."""

import asyncio
from contextlib import nullcontext
from uuid import uuid4

import pytest
from fastapi import HTTPException
from pydantic_ai import Agent, ModelResponse, TextPart
from pydantic_ai.conversation_store import ConversationConflict, InMemoryConversationStore
from pydantic_ai.models.function import FunctionModel

from app.core.ai import AiCallError
from app.pet_agent.runtime import conversation, execution


@pytest.fixture
def store(monkeypatch):
    memory = InMemoryConversationStore()
    monkeypatch.setattr(conversation, "_open_store", lambda **_: nullcontext(memory))
    return memory


def test_guide_has_no_business_dependencies_and_late_reply_cannot_commit(store):
    async def check():
        owner, pet = uuid4(), uuid4()
        original = await conversation.load_chat(owner, pet, None)
        await conversation.save_chat(original, {"other": {"v": 1}})
        calls = []

        def respond(messages, info):
            assert not info.function_tools
            calls.append("model")
            return ModelResponse([TextPart("안내")])

        async def prepare(chat):
            return execution.PreparedTurn("사용법", None, None, FunctionModel(respond))

        async def record():
            calls.append("record")

        async def decide(chat, prepared, outcome):
            if isinstance(outcome, AiCallError):
                raise outcome
            if len(calls) == 1:
                latest = await conversation.load_chat(owner, pet, original.session_id)
                await conversation.save_chat(latest, {"other": {"v": 2}})
            return execution.TurnDecision(
                "사용법", outcome.output, chat.metadata, outcome.conversation, "완료", record,
            )

        async def run(user=owner, subject=pet):
            return await execution.run_agent_turn(
                lambda: conversation.load_chat(user, subject, original.session_id),
                Agent(output_type=str), prepare, decide, limits=execution.TurnLimits(1, 0, 5),
            )

        for user, subject in [(uuid4(), pet), (owner, uuid4())]:
            with pytest.raises(HTTPException) as exc:
                await run(user, subject)
            assert exc.value.status_code == 404
        assert not calls

        with pytest.raises(ConversationConflict):
            await run()
        assert calls == ["model"]
        saved = await conversation.load_chat(owner, pet, original.session_id)
        assert saved.metadata["other"] == {"v": 2}
        assert not saved.visible_messages()

        draft, revision = await run()
        saved = await conversation.load_chat(owner, pet, original.session_id)
        assert draft == "완료" and revision == saved.conversation.revision
        assert [msg.text for msg in saved.visible_messages()] == ["사용법", "안내"]
        assert calls == ["model", "model", "record"]

    asyncio.run(check())


def test_recovered_reply_is_saved_once_even_if_cancelled_during_follow_up(store):
    async def check():
        chat = await conversation.load_chat(uuid4(), uuid4(), None)
        started, release = asyncio.Event(), asyncio.Event()
        writes = []

        async def open_chat():
            return chat

        async def prepare(chat):
            return execution.PreparedTurn(
                "질문", None, None, FunctionModel(lambda *_: ModelResponse([TextPart("오류")])),
            )

        async def record():
            started.set()
            await release.wait()
            writes.append("recorded")

        async def decide(chat, prepared, outcome):
            assert isinstance(outcome, AiCallError) and outcome.code == "validation_error"
            return execution.TurnDecision("질문", "확인한 사실", {}, None, None, record)

        task = asyncio.create_task(execution.run_agent_turn(
            open_chat, Agent(output_type=int, retries=0), prepare, decide,
            limits=execution.TurnLimits(1, 1, 5),
        ))
        await asyncio.wait_for(started.wait(), 5)
        task.cancel()
        release.set()
        with pytest.raises(asyncio.CancelledError):
            await task
        assert writes == ["recorded"]
        restored = await store.load(str(chat.session_id), scope=chat.scope)
        assert [m.text for m in conversation.Chat(restored, chat.scope, {}).visible_messages()] == [
            "질문", "확인한 사실",
        ]

    asyncio.run(check())


def test_post_save_failure_keeps_dialogue_and_is_not_retried(store):
    async def check():
        chat = await conversation.load_chat(uuid4(), uuid4(), None)
        attempts = []

        async def open_chat():
            return chat

        async def prepare(chat):
            return execution.PreparedTurn(
                "질문", None, None, FunctionModel(lambda *_: ModelResponse([TextPart("안내")])),
            )

        async def fail():
            attempts.append(1)
            raise RuntimeError("후속 기록 실패")

        async def decide(chat, prepared, outcome):
            return execution.TurnDecision("질문", "안내", {}, outcome.conversation, None, fail)

        with pytest.raises(RuntimeError, match="후속 기록 실패"):
            await execution.run_agent_turn(
                open_chat, Agent(output_type=str), prepare, decide,
                limits=execution.TurnLimits(1, 0, 5),
            )
        saved = await store.load(str(chat.session_id), scope=chat.scope)
        assert attempts == [1]
        assert [m.text for m in conversation.Chat(saved, chat.scope, {}).visible_messages()] == [
            "질문", "안내",
        ]

    asyncio.run(check())
