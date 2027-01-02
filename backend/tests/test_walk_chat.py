"""산책 모임 준비 대화. 약속은 docs/data-format/walk.md에 있다."""

import asyncio
import json
from contextlib import nullcontext
from unittest.mock import AsyncMock

import pytest
from fastapi import HTTPException
from pydantic import ValidationError
from pydantic_ai import ModelResponse, ToolCallPart
from pydantic_ai.conversation_store import InMemoryConversationStore
from pydantic_ai.messages import StatePart
from pydantic_ai.models.function import FunctionModel
from test_walk_api import Walker

from app.pet_agent.runtime import conversation
from app.recommendations import agent
from app.walks import context
from app.walks.agent.capability import NO_FORECAST, WALK_ACTIONS
from app.walks.weather import Weather

SNOW = Weather(sky="snow", strength=1, temperature_c=-3, is_day=True)


@pytest.fixture(autouse=True)
def forecast(db, monkeypatch):
    memory = InMemoryConversationStore()
    monkeypatch.setattr(conversation, "_open_store", lambda **_: nullcontext(memory))
    for module in (agent, context):
        monkeypatch.setattr(module, "Session", lambda _engine: nullcontext(db))
    fake = AsyncMock(return_value=SNOW)
    monkeypatch.setattr(context, "get_forecast", fake)
    return fake


@pytest.fixture
def host(db, client):
    return Walker(db, "보리")


@pytest.fixture
def guest(db, client):
    return Walker(db, "콩이")


class Shopper:
    """모델이 마지막에 본 지침과 모임 정보를 남긴다."""

    def __init__(self, walker):
        self.walker = walker

    async def ask(self, message="뭐 챙겨야 해?", **values):
        def reply(messages, info):
            self.has_instructions = WALK_ACTIONS.strip() in info.instructions
            self.warns_no_forecast = NO_FORECAST.strip() in info.instructions
            self.sent = str(messages) + info.instructions
            return ModelResponse([ToolCallPart("final_result", {
                "action": "reply", "headline": "물을 챙겨 주세요.",
            })])

        payload = agent.ShoppingTurnRequest(pet_id=self.walker.pet_id, message=message, **values)
        answer = await agent.run_shopping_turn(
            self.walker.user_id, payload, model=FunctionModel(reply),
        )
        chat = await conversation.load_chat(
            self.walker.user_id, self.walker.pet_id, answer.session_id,
        )
        self.walks = [
            part for message in chat.conversation.messages for part in message.parts
            if isinstance(part, StatePart) and part.key == "walk"
        ]
        return answer.session_id


def test_walk_is_sent_once_and_remembered(host, guest, forecast):
    walk_id = host.opened(minutes=90)
    guest.join(walk_id)
    host.send(walk_id, "정문에서 봐요")
    shopper = Shopper(guest)

    async def check():
        chat = await shopper.ask(walk_id=walk_id)
        walk = json.loads(shopper.walks[0].text)
        assert walk.pop("starts_at").endswith("+09:00")
        assert walk == {
            "minutes": "1시간 넘게", "pace": "slow", "meeting_spot": "서울숲 방문자센터 앞",
            "place_features": [], "weather": SNOW.model_dump(mode="json"),
        }
        assert shopper.has_instructions and not shopper.warns_no_forecast
        secrets = ("보리", "정문", str(host.pet_id), str(host.user_id), walk_id)
        assert "방문자센터" in shopper.sent
        assert not [text for text in secrets if text in shopper.sent]

        forecast.return_value = None  # 예보가 사라지면 다음 질문에서 바로 알 수 있다
        await shopper.ask("날씨는?", session_id=chat)
        assert shopper.warns_no_forecast and len(shopper.walks) == 2
        assert json.loads(shopper.walks[-1].text)["weather"] is None

        forecast.reset_mock()
        restored = await agent.read_chat_session(guest.user_id, guest.pet_id, chat)
        assert len(restored.messages) == 4
        await agent.save_selections(guest.user_id, guest.pet_id, chat, {})
        forecast.assert_not_awaited()  # 다시 열 때는 날씨 서버를 기다리지 않는다
        await shopper.ask(session_id=chat)  # 선택을 저장해도 모임이 남는다
        assert shopper.has_instructions

    asyncio.run(check())


def test_leaving_turns_the_walk_chat_into_a_usual_chat(host, guest):
    walk_id = host.opened()
    guest.join(walk_id)
    shopper = Shopper(guest)
    ids = guest.user_id, guest.pet_id

    async def check():
        await shopper.ask()
        assert not shopper.has_instructions and not shopper.walks
        chat = await shopper.ask(walk_id=walk_id)
        guest.leave(walk_id)
        restored = await agent.read_chat_session(*ids, chat)
        assert len(restored.messages) == 2
        await agent.save_selections(*ids, chat, {})
        assert await shopper.ask(session_id=chat) == chat
        assert not shopper.has_instructions
        assert shopper.walks[-1].withdrawn  # 앞서 준 모임 정보를 거둔다

    asyncio.run(check())


def test_stranger_cannot_start_a_walk_chat(host, guest):
    shopper = Shopper(guest)
    with pytest.raises(HTTPException) as error:
        asyncio.run(shopper.ask(walk_id=host.opened()))
    assert error.value.status_code == 404
    assert not hasattr(shopper, "sent")  # 모델을 부르기 전에 막는다


def test_walk_cannot_be_added_to_an_existing_chat(host):
    ids = {"walk_id": host.opened(), "session_id": host.pet_id}
    with pytest.raises(ValidationError, match="새 대화를 시작할 때만"):
        agent.ShoppingTurnRequest(pet_id=host.pet_id, message="준비물", **ids)
