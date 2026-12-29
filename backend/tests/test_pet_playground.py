import asyncio
import json
from contextlib import nullcontext
from uuid import uuid4

from pydantic_ai.messages import ModelResponse, ToolCallPart
from pydantic_ai.models.function import FunctionModel

from app.core.ai import AiCallError
from app.pets.models import Pet
from app.recommendations import agent, chat_store
from app.users.models import User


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
    calls = [e for e in last["events"] if e["kind"] == "tool-call"]
    assert [e["name"] for e in calls] == ["final_result"]
    assert game.path.stat().st_mode & 0o077 == 0
