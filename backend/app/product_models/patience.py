"""AI가 막혔을 때 얼마나 기다렸다가 다시 부를지, 답이 이상할 때 다시 읽을지 정한다."""

import asyncio
import logging
from collections.abc import Awaitable, Callable

from pydantic import ValidationError
from pydantic_ai.exceptions import (
    ModelAPIError,
    ModelAuthenticationError,
    ModelHTTPError,
    ModelQuotaExceededError,
    ModelRequestRejectedError,
    ModelRetry,
)

from app.core.ai import AiCallError
from app.product_models.maker import CannotMakeError

TRIES = 4
WAIT_SECONDS = 20  # AI 회사가 기다릴 시간을 알려 주지 않았을 때. 부를 때마다 이만큼씩 늘린다
LONGEST_SECONDS = 90  # 이보다 오래 기다리라고 하면 그만둔다. 나중에 상품을 통째로 다시 만든다
BUSY = ("timeout", "rate_limited", "provider_error")

logger = logging.getLogger(__name__)


async def patiently[TAnswer](ask: Callable[[], Awaitable[TAnswer]], purpose: str) -> TAnswer:
    """AI를 부른다. 잠깐 막혔으면 기다렸다가 다시 부르고, 그래도 안 되면 AiCallError를 낸다."""
    for attempt in range(1, TRIES + 1):
        try:
            return await ask()
        except AiCallError as error:
            wait = _wait_seconds(error, attempt) if attempt < TRIES else None
            after = "그만둠" if wait is None else f"{wait:g}초 뒤에 다시 부름"
            logger.warning("AI 호출 실패 (%s %d번째, %s): %s", purpose, attempt, after, why(error))
            if wait is None:
                raise
            await asyncio.sleep(wait)
    raise AssertionError("여기까지 오지 않는다")


def is_rejected(error: AiCallError) -> bool:
    """보낸 내용이 잘못되어 거절당했는지. 다시 불러도 같다. 키가 틀린 것은 설정을 고치면 된다."""
    cause = error.__cause__
    return isinstance(cause, ModelRequestRejectedError) and not isinstance(
        cause, ModelAuthenticationError
    )


def is_misread(error: Exception) -> bool:
    """AI가 필요한 점을 빠뜨렸거나 엉뚱한 자리를 짚었는지. 같은 사진도 다시 읽으면 될 때가 많다."""
    if isinstance(error, AiCallError):
        return error.code == "validation_error"
    return isinstance(error, CannotMakeError) and str(error).startswith("cannot_make")


def why(error: AiCallError) -> str:
    """로그에 남길 이유. 키의 일부가 섞일 수 있는 인증 에러의 글과 AI의 답은 남기지 않는다."""
    cause = error.__cause__
    if isinstance(cause, ModelHTTPError) and not isinstance(cause, ModelAuthenticationError):
        spent = " (오늘 한도를 다 씀)" if isinstance(cause, ModelQuotaExceededError) else ""
        return f"{error.detail}{spent} {_message(cause.body)}"[:600].strip()
    wrong = cause.__cause__ if cause is not None else None
    if isinstance(wrong, ValidationError):
        places = [f"{'.'.join(map(str, e['loc']))} {e['type']}" for e in wrong.errors()[:5]]
        return f"{error.detail} ({', '.join(places)})"
    if isinstance(wrong, ModelRetry):
        return f"{error.detail} ({wrong})"
    return error.detail


def _wait_seconds(error: AiCallError, attempt: int) -> float | None:
    """다시 부르기 전에 기다릴 시간. 기다려도 소용없으면 None"""
    cause = error.__cause__
    if error.code not in BUSY or isinstance(
        cause, ModelRequestRejectedError | ModelQuotaExceededError
    ):
        return None  # 잘못된 요청이거나, 오늘 쓸 수 있는 만큼을 다 썼다
    told = cause.retry_after if isinstance(cause, ModelAPIError) else None
    if told is None:
        return WAIT_SECONDS * attempt
    # 알려 준 시간이 지나자마자 부르면 또 막힐 때가 있어 조금 더 기다린다
    return told + attempt if told <= LONGEST_SECONDS else None


def _message(body: object) -> str:
    """에러 글. Google은 error 안에, OpenAI는 바로 message에 넣는다."""
    if isinstance(body, dict):
        inner = body.get("error")
        message = (inner if isinstance(inner, dict) else body).get("message")
        if isinstance(message, str):
            return " ".join(message.split())
    return ""
