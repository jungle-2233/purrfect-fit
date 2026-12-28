"""AI를 부르지도 실제로 기다리지도 않는다. 무엇을 얼마나 기다렸다가 다시 부르는지만 본다."""

import asyncio
from typing import Annotated

import pytest
from pydantic import BaseModel, Field
from pydantic_ai import Agent
from pydantic_ai.exceptions import (
    ModelAuthenticationError,
    ModelHTTPError,
    ModelQuotaExceededError,
    ModelRateLimitError,
    ModelRequestRejectedError,
)
from pydantic_ai.messages import ModelResponse, ToolCallPart
from pydantic_ai.models.function import FunctionModel

from app.core.ai import AiCallError, run_agent_guarded
from app.product_models import patience


def refusal(code, status, category, *, message="이유", retry_after=None):
    """AI 회사가 거절했을 때 core/ai.py가 내는 에러"""
    error = AiCallError(code, f"HTTP {status}")
    error.__cause__ = ModelHTTPError.for_category(
        category,
        status_code=status,
        model_name="gemini",
        body={"error": {"code": status, "message": message}},
        retry_after=retry_after,
    )
    return error


MINUTE = refusal("rate_limited", 429, ModelRateLimitError, retry_after=34)
UNTOLD = refusal("rate_limited", 429, ModelRateLimitError)
TOO_LONG = refusal("rate_limited", 429, ModelRateLimitError, retry_after=3600)
TODAY = refusal("rate_limited", 429, ModelQuotaExceededError, retry_after=1)
REJECTED = refusal("provider_error", 400, ModelRequestRejectedError, message="too many\n states")
WRONG_KEY = refusal("provider_error", 401, ModelAuthenticationError, message="key: sk-ab***yz")


@pytest.fixture
def waits(monkeypatch):
    seconds = []

    async def no_wait(wait):
        seconds.append(wait)

    monkeypatch.setattr(patience.asyncio, "sleep", no_wait)
    return seconds


def ask(errors):
    """errors를 차례로 내고 나서 답한다."""
    left = list(errors)

    async def answer():
        if left:
            raise left.pop(0)
        return "답"

    return asyncio.run(patience.patiently(answer, "clothes_back"))


@pytest.mark.parametrize(
    ("errors", "expected"),
    [
        ([], []),
        ([MINUTE, MINUTE], [35, 36]),  # 알려 준 시간보다 조금 더 기다린다
        ([UNTOLD, AiCallError("timeout", "시간 초과")], [20, 40]),
    ],
)
def test_passing_trouble_is_waited_out(waits, errors, expected):
    assert ask(errors) == "답"
    assert waits == expected


@pytest.mark.parametrize(
    "error", [TODAY, TOO_LONG, REJECTED, WRONG_KEY, AiCallError("validation_error", "모양")]
)
def test_waiting_is_useless(waits, error):
    with pytest.raises(AiCallError):
        ask([error])
    assert waits == []


def test_gives_up_after_a_few_tries(waits):
    with pytest.raises(AiCallError):
        ask([UNTOLD] * patience.TRIES)
    assert waits == [20, 40, 60]


def test_reason_is_logged_without_the_key(waits, caplog):
    for error in (REJECTED, TODAY, WRONG_KEY):
        with pytest.raises(AiCallError):
            ask([error])
    rejected, today, wrong_key = caplog.messages
    assert "clothes_back 1번째" in rejected
    assert "HTTP 400 too many states" in rejected
    assert "HTTP 429 (오늘 한도를 다 씀)" in today
    assert "HTTP 401" in wrong_key
    assert "sk-" not in caplog.text


def test_wrong_answer_is_explained_without_the_answer():
    class Answer(BaseModel):
        line: Annotated[list[str], Field(min_length=3)]

    def reply(_messages, info):
        return ModelResponse(parts=[ToolCallPart(info.output_tools[0].name, {"line": ["비밀"]})])

    agent = Agent(FunctionModel(reply), output_type=Answer, retries=1)
    with pytest.raises(AiCallError) as caught:
        asyncio.run(run_agent_guarded(agent, "질문"))
    assert "line too_short" in patience.why(caught.value)
    assert "비밀" not in patience.why(caught.value)


@pytest.mark.parametrize(
    ("error", "rejected"), [(REJECTED, True), (WRONG_KEY, False), (MINUTE, False), (TODAY, False)]
)
def test_only_a_bad_request_is_rejected(error, rejected):
    assert patience.is_rejected(error) == rejected
