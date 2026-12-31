import asyncio
import json
from contextlib import nullcontext
from datetime import UTC, datetime, timedelta
from uuid import uuid4

from pydantic_ai.messages import (
    ModelRequest,
    ModelResponse,
    ToolCallPart,
    ToolReturnPart,
    UserPromptPart,
)
from pydantic_ai.models.function import FunctionModel
from pydantic_ai.usage import RequestUsage

from app.core.ai import AiCallError
from app.pets.models import Pet
from app.recommendations import agent
from app.recommendations.io import chat_store
from app.users.models import User


def test_trace_separates_model_round_trips_from_tool_time():
    from scripts.pet_playground import trace_messages

    start = datetime.now(UTC)
    trace = trace_messages([
        ModelResponse(parts=[], usage=RequestUsage(output_reasoning_tokens=999)),
        ModelRequest(parts=[UserPromptPart("사료")], timestamp=start),
        ModelResponse(parts=[ToolCallPart("search_products", {})],
                      timestamp=start + timedelta(milliseconds=100),
                      usage=RequestUsage(output_reasoning_tokens=12)),
        ModelRequest(parts=[ToolReturnPart("search_products", {})],
                     timestamp=start + timedelta(milliseconds=600)),
        ModelResponse(parts=[ToolCallPart("final_result", {})],
                      timestamp=start + timedelta(milliseconds=800),
                      usage=RequestUsage(output_reasoning_tokens=20)),
    ])
    assert [c["elapsed_ms"] for c in trace["model_calls"]] == [100, 200]
    assert trace["reasoning_tokens"] == 32


def test_playground_collects_only_current_turn_and_recovers(db, monkeypatch, tmp_path):
    from scripts.pet_playground import Playground

    owner = User(email=f"{uuid4()}@example.com", display_name="테스트")
    db.add(owner)
    db.flush()
    pet = Pet(user_id=owner.id, name="콩이")
    db.add(pet)
    db.flush()
    monkeypatch.setattr(agent, "Session", lambda _: nullcontext(db))

    def respond(messages, info):
        return ModelResponse(parts=[ToolCallPart(info.output_tools[0].name, {
            "action": "reply", "reply": "반가워요.",
        })])

    def unavailable():
        raise AiCallError("timeout", "private diagnostic")

    game = Playground(owner.id, pet.id, tmp_path / "turns.jsonl")

    async def replay():
        try:
            monkeypatch.setattr(agent, "resolve_model", lambda: (FunctionModel(respond), "test"))
            await game.send("안녕")
            session = game.session_id
            monkeypatch.setattr(agent, "resolve_model", unavailable)
            await game.send("질문")
            monkeypatch.setattr(agent, "resolve_model", lambda: (FunctionModel(respond), "test"))
            await game.send("다시 질문")
            assert game.session_id == session
        finally:
            if game.session_id:
                async with chat_store._open_store(write=True) as store:
                    await store.delete(str(game.session_id), scope=f"{owner.id}:{pet.id}")

    asyncio.run(replay())
    text = game.path.read_text()
    first, failed, last = map(json.loads, text.splitlines())
    assert first["response"]["reply"] == "반가워요."
    assert first["state"] == last["state"]
    assert failed["error"] == "timeout" and "private diagnostic" not in text
    assert last["requests"] == 1 and last["input_tokens"] > 0
    assert last["cache_read_tokens"] == 0
    assert failed["model_calls"] == []
    call, = last["model_calls"]
    assert call["tools"] == ["final_result"]
    assert 0 <= call["elapsed_ms"] <= last["elapsed_ms"]
    assert call["reasoning_tokens"] == last["reasoning_tokens"]
    calls = [e for e in last["events"] if e["kind"] == "tool-call"]
    assert [e["name"] for e in calls] == ["final_result"]
    assert game.path.stat().st_mode & 0o077 == 0
