"""공통 AI 모델 해석 및 실행 가드.

pydantic-ai의 Agent 기능(output_type, deps, tool, streaming)은 감싸지 않고 그대로 사용한다.
이 모듈은 두 가지 프로젝트 공통 책임만 소유한다:
1. 프로바이더별 env 또는 compat 엔드포인트 세트로 Model을 생성한다 (resolve_model).
   - openai는 공식 OpenAI 엔드포인트와 OPENAI_API_KEY만 사용하고,
     google은 GEMINI_API_KEY만 읽으며,
     bedrock은 키 없이 boto3가 찾은 AWS 로그인(서버의 IAM 역할)을 쓰고,
     타사 OpenAI 호환 엔드포인트는 AiCompatEndpoint(base_url, api_key) 세트로만 받는다.
   - SDK 기본 재시도(OpenAI 2회, Google과 boto3 총 5회)를 감추지 않고
     max_retries(기본 0)로 통일한다.
2. 이미 생성된 Agent 실행에 타임아웃, 메타데이터 로깅, 예외 정규화를 적용한다 (run_agent_guarded).

DB 세션은 절대 받지 않는다. 호출자는 AI 호출 전후로 짧은 DB 세션을 열고 닫아야 한다.
"""

import asyncio
import hashlib
import logging
import time
from collections.abc import Sequence
from dataclasses import dataclass
from typing import Any, Literal
from weakref import WeakKeyDictionary

import boto3
from botocore.config import Config
from google.genai.types import HttpRetryOptions
from openai import AsyncOpenAI
from pydantic import SecretStr
from pydantic_ai import Agent, Conversation
from pydantic_ai.exceptions import ModelHTTPError, UnexpectedModelBehavior
from pydantic_ai.messages import ModelMessage, UserContent
from pydantic_ai.models import Model
from pydantic_ai.models.bedrock import BedrockConverseModel
from pydantic_ai.models.google import GoogleModel
from pydantic_ai.models.openai import OpenAIChatModel, OpenAIResponsesModel
from pydantic_ai.providers.bedrock import BedrockProvider
from pydantic_ai.providers.google import GoogleProvider
from pydantic_ai.providers.openai import OpenAIProvider
from pydantic_ai.usage import RunUsage, UsageLimits

from app.core.config import Settings, settings

logger = logging.getLogger(__name__)

AiProvider = Literal["openai", "google", "bedrock"]
BEDROCK_REGION = "ap-northeast-2"
AiApiMode = Literal["responses", "chat"]
AiErrorCode = Literal[
    "unconfigured",
    "timeout",
    "rate_limited",
    "validation_error",
    "provider_error",
]

# reasoning 활성 모델이나 이미지 입력은 15초를 넘길 수 있으므로
# 실시간 파싱 외 배치(후기 요약·VLM) 호출자는 timeout_seconds를 넉넉히 지정한다.
DEFAULT_TIMEOUT_SECONDS = 15.0

# 고정 env(openai/google/bedrock) 모델 인스턴스를 이벤트 루프별로 공유해 HTTP 커넥션을 재사용한다.
# WeakKeyDictionary로 종료된 루프(예: 테스트의 asyncio.run)는 자동 수거된다.
_ModelKey = tuple[AiProvider, str, AiApiMode | None, int, str]
_shared_models_by_loop: WeakKeyDictionary[
    asyncio.AbstractEventLoop, dict[_ModelKey, tuple[Model, str]]
] = WeakKeyDictionary()


class AiCallError(RuntimeError):
    """도메인 호출자가 실패 원인별로 복구 정책을 결정할 수 있게 정규화한 AI 실행 오류."""

    def __init__(self, code: AiErrorCode, detail: str) -> None:
        super().__init__(f"{code}: {detail}")
        self.code = code
        self.detail = detail


@dataclass(frozen=True)
class AiCompatEndpoint:
    """타사 OpenAI 호환 엔드포인트(Groq, vLLM, Ollama 등).

    기본 OPENAI_API_KEY가 다른 호스트로 새지 않도록 base_url과 api_key(SecretStr)를
    필수 세트로 묶는다.
    """

    base_url: str
    api_key: SecretStr
    api_mode: AiApiMode = "chat"


@dataclass(frozen=True)
class AiRunResult[TOutput]:
    output: TOutput
    model_name: str
    usage: RunUsage | None
    elapsed_ms: int
    conversation: Conversation


def _hash_secret(secret: str) -> str:
    """메모리 내 레지스트리 키에 평문 API 키가 남지 않도록 SHA-256 해시만 쓴다."""
    return hashlib.sha256(secret.encode("utf-8")).hexdigest()


def _get_current_loop_registry() -> dict[_ModelKey, tuple[Model, str]] | None:
    try:
        loop = asyncio.get_running_loop()
    except RuntimeError:
        return None
    return _shared_models_by_loop.setdefault(loop, {})


async def _close_model_client(model: Model) -> None:
    try:
        if isinstance(model, (OpenAIResponsesModel, OpenAIChatModel)):
            await model.client.close()
        elif isinstance(model, GoogleModel):
            await model.client.aio.aclose()
        elif isinstance(model, BedrockConverseModel):
            model.client.close()
    except Exception as error:  # noqa: BLE001 - 종료 시 다른 클라이언트 정리 계속 진행
        logger.warning("ai_client_close_failed error_type=%s", type(error).__name__)


async def close_shared_models() -> None:
    """현재 이벤트 루프에서 공유 중인 AI 클라이언트 커넥션 풀을 닫고 비운다."""
    try:
        loop = asyncio.get_running_loop()
    except RuntimeError:
        return

    registry = _shared_models_by_loop.pop(loop, None)
    if not registry:
        return

    for model, _label in registry.values():
        await _close_model_client(model)


def _require_secret(secret: SecretStr | None, label: str) -> str:
    value = secret.get_secret_value().strip() if secret is not None else ""
    if not value:
        raise AiCallError("unconfigured", f"{label}가 설정되지 않았습니다.")
    return value


def _build_openai_model(
    *,
    model_name: str,
    base_url: str | None,
    api_key: str,
    api_mode: AiApiMode,
    max_retries: int,
    label_prefix: str,
) -> tuple[Model, str]:
    # OpenAIProvider가 내부에서 만든 AsyncOpenAI는 기본 max_retries=2이므로,
    # 직접 클라이언트를 생성해 프로젝트 정책(기본 0회)을 정확히 반영한다.
    client = AsyncOpenAI(base_url=base_url, api_key=api_key, max_retries=max_retries)
    provider = OpenAIProvider(openai_client=client)
    # reasoning 활성 OpenAI 모델은 Chat Completions 도구 호출을 거부할 수 있어
    # openai 기본값은 responses로 두고, 호환 모델은 chat을 선택할 수 있게 한다.
    if api_mode == "chat":
        return OpenAIChatModel(model_name, provider=provider), f"{label_prefix}_chat:{model_name}"
    return (
        OpenAIResponsesModel(model_name, provider=provider),
        f"{label_prefix}_responses:{model_name}",
    )


def resolve_model(
    model_name: str | None = None,
    *,
    provider: AiProvider | None = None,
    api_mode: AiApiMode | None = None,
    compat_endpoint: AiCompatEndpoint | None = None,
    max_retries: int = 0,
    cfg: Settings = settings,
) -> tuple[Model, str]:
    """기본 env(openai/google/bedrock) 또는 compat 엔드포인트 세트로 pydantic-ai Model을 만든다.

    max_retries는 네트워크/429 자동 재시도 횟수(기본 0회). OpenAI는 max_retries=N,
    Google과 Bedrock은 총 시도 횟수 N+1로 변환해 SDK의 동작을 일치시킨다.
    """
    if max_retries < 0:
        raise ValueError("max_retries는 0 이상이어야 합니다.")

    if compat_endpoint is not None:
        if provider is not None:
            raise AiCallError(
                "unconfigured", "provider와 compat_endpoint는 함께 지정할 수 없습니다."
            )
        target_model = (model_name or "").strip()
        target_url = compat_endpoint.base_url.strip()
        target_key = _require_secret(compat_endpoint.api_key, "compat_endpoint.api_key")
        if not target_model:
            raise AiCallError("unconfigured", "compat_endpoint 사용 시 model_name이 필요합니다.")
        if not target_url:
            raise AiCallError("unconfigured", "compat_endpoint.base_url이 비어 있습니다.")
        return _build_openai_model(
            model_name=target_model,
            base_url=target_url,
            api_key=target_key,
            api_mode=compat_endpoint.api_mode,
            max_retries=max_retries,
            label_prefix="compat",
        )

    effective_provider = provider if provider is not None else cfg.llm_provider
    if effective_provider is None:
        raise AiCallError("unconfigured", "LLM_PROVIDER가 설정되지 않았습니다.")

    effective_model = (model_name if model_name is not None else cfg.llm_model) or ""
    effective_model = effective_model.strip()
    if not effective_model:
        raise AiCallError("unconfigured", "LLM 모델 이름이 설정되지 않았습니다.")

    if effective_provider == "google":
        api_key = _require_secret(cfg.gemini_api_key, "GEMINI_API_KEY")
        registry = _get_current_loop_registry() if cfg is settings else None
        cache_key: _ModelKey = (
            "google",
            effective_model,
            None,
            max_retries,
            _hash_secret(api_key),
        )
        if registry is not None and cache_key in registry:
            return registry[cache_key]

        # google-genai 기본 HttpRetryOptions.attempts는 5이므로 명시적으로 덮어쓴다.
        google_provider = GoogleProvider(
            api_key=api_key,
            retry_options=HttpRetryOptions(attempts=max_retries + 1),
        )
        entry = (
            GoogleModel(effective_model, provider=google_provider),
            f"google:{effective_model}",
        )
        if registry is not None:
            registry[cache_key] = entry
        return entry

    if effective_provider == "bedrock":
        registry = _get_current_loop_registry() if cfg is settings else None
        cache_key = ("bedrock", effective_model, None, max_retries, "")
        if registry is not None and cache_key in registry:
            return registry[cache_key]

        client = boto3.client(
            "bedrock-runtime",
            region_name=BEDROCK_REGION,
            config=Config(
                connect_timeout=5,
                read_timeout=120,  # 가장 오래 기다리는 호출자(사진 읽기)의 제한 시간
                retries={"total_max_attempts": max_retries + 1},
            ),
        )
        entry = (
            BedrockConverseModel(
                effective_model,
                provider=BedrockProvider(bedrock_client=client),
                # Bedrock은 이 값만큼 분당 한도를 미리 잡는다. 비워 두면 12만 8천이라 금방 막힌다
                settings={"max_tokens": 16_000},
            ),
            f"bedrock:{effective_model}",
        )
        if registry is not None:
            registry[cache_key] = entry
        return entry

    api_key = _require_secret(cfg.openai_api_key, "OPENAI_API_KEY")
    effective_mode: AiApiMode = api_mode or cfg.llm_api_mode or "responses"
    registry = _get_current_loop_registry() if cfg is settings else None
    cache_key = (
        "openai",
        effective_model,
        effective_mode,
        max_retries,
        _hash_secret(api_key),
    )
    if registry is not None and cache_key in registry:
        return registry[cache_key]

    # openai 경로는 공식 OpenAI 엔드포인트만 사용해 키가 타사 호스트로 전송되지 않게 한다.
    entry = _build_openai_model(
        model_name=effective_model,
        base_url=None,
        api_key=api_key,
        api_mode=effective_mode,
        max_retries=max_retries,
        label_prefix="openai",
    )
    if registry is not None:
        registry[cache_key] = entry
    return entry


def resolve_photo_model(cfg: Settings = settings) -> tuple[Model, str]:
    """사진을 읽을 Model을 만든다. 채팅과 다른 AI를 쓸 수 있게 설정을 나눈다.

    PHOTO_LLM_PROVIDER와 PHOTO_LLM_MODEL이 모두 비어 있으면 공통 설정(LLM_*)을 쓴다.
    """
    model_name = (cfg.photo_llm_model or "").strip()
    if cfg.photo_llm_provider is None and not model_name:
        return resolve_model(cfg=cfg)
    if cfg.photo_llm_provider is None or not model_name:
        # 하나만 적힌 채 채팅의 설정과 섞이면 그 회사에 없는 모델을 부르게 된다
        raise AiCallError(
            "unconfigured", "PHOTO_LLM_PROVIDER와 PHOTO_LLM_MODEL은 함께 적어야 합니다."
        )
    return resolve_model(model_name, provider=cfg.photo_llm_provider, cfg=cfg)


def _resolve_model_label(model: Model | str | None, agent: Agent[Any, Any]) -> str:
    target = model if model is not None else agent.model
    if isinstance(target, str):
        return target
    if target is not None:
        return getattr(target, "model_name", type(target).__name__)
    return "unknown"


def _log_run_metadata(
    *,
    purpose: str,
    model_name: str,
    elapsed_ms: int,
    usage: RunUsage | None = None,
    error_code: AiErrorCode | None = None,
    error_detail: str | None = None,
) -> None:
    """프롬프트·응답 본문·시크릿은 남기지 않고 운영/비용 집계용 메타데이터만 기록한다."""
    payload = {
        "purpose": purpose,
        "model": model_name,
        "elapsed_ms": elapsed_ms,
        "input_tokens": getattr(usage, "input_tokens", None) if usage is not None else None,
        "output_tokens": getattr(usage, "output_tokens", None) if usage is not None else None,
        "requests": getattr(usage, "requests", None) if usage is not None else None,
        "error_code": error_code,
        "error_detail": error_detail,
    }
    if error_code is None:
        logger.info("ai_call_succeeded %s", payload)
    else:
        logger.warning("ai_call_failed %s", payload)


async def run_agent_guarded[TDeps, TOutput](
    agent: Agent[TDeps, TOutput],
    prompt: str | Sequence[UserContent],
    *,
    deps: TDeps | None = None,
    message_history: Sequence[ModelMessage] | None = None,
    conversation: Conversation | None = None,
    model: Model | str | None = None,
    timeout_seconds: float = DEFAULT_TIMEOUT_SECONDS,
    purpose: str = "ai_call",
    usage_limits: UsageLimits | None = None,
) -> AiRunResult[TOutput]:
    """호출자가 만든 Agent를 타임아웃·메타데이터 로깅·예외 정규화 가드 아래 실행한다."""
    if timeout_seconds <= 0:
        raise ValueError("timeout_seconds는 0보다 커야 합니다.")

    model_name = _resolve_model_label(model, agent)
    run_kwargs: dict[str, Any] = {}
    if usage_limits is not None:
        run_kwargs["usage_limits"] = usage_limits
    if deps is not None:
        run_kwargs["deps"] = deps
    if message_history is not None:
        run_kwargs["message_history"] = list(message_history)
    if conversation is not None:
        run_kwargs["conversation"] = conversation
    if model is not None:
        run_kwargs["model"] = model

    started = time.perf_counter()
    try:
        result = await asyncio.wait_for(
            agent.run(prompt, **run_kwargs),
            timeout=timeout_seconds,
        )
    except TimeoutError as error:
        elapsed_ms = int((time.perf_counter() - started) * 1000)
        detail = f"AI 응답 시간 초과 ({timeout_seconds:g}s)"
        _log_run_metadata(
            purpose=purpose,
            model_name=model_name,
            elapsed_ms=elapsed_ms,
            error_code="timeout",
            error_detail=detail,
        )
        raise AiCallError("timeout", detail) from error
    except ModelHTTPError as error:
        elapsed_ms = int((time.perf_counter() - started) * 1000)
        code: AiErrorCode = "rate_limited" if error.status_code == 429 else "provider_error"
        detail = f"HTTP {error.status_code}"
        _log_run_metadata(
            purpose=purpose,
            model_name=model_name,
            elapsed_ms=elapsed_ms,
            error_code=code,
            error_detail=detail,
        )
        raise AiCallError(code, detail) from error
    except UnexpectedModelBehavior as error:
        elapsed_ms = int((time.perf_counter() - started) * 1000)
        detail = type(error).__name__
        _log_run_metadata(
            purpose=purpose,
            model_name=model_name,
            elapsed_ms=elapsed_ms,
            error_code="validation_error",
            error_detail=detail,
        )
        raise AiCallError("validation_error", detail) from error
    except Exception as error:  # noqa: BLE001 - 외부 AI 장애는 타입명만 남겨 정규화한다
        elapsed_ms = int((time.perf_counter() - started) * 1000)
        detail = type(error).__name__
        _log_run_metadata(
            purpose=purpose,
            model_name=model_name,
            elapsed_ms=elapsed_ms,
            error_code="provider_error",
            error_detail=detail,
        )
        raise AiCallError("provider_error", detail) from error

    elapsed_ms = int((time.perf_counter() - started) * 1000)
    usage = result.usage - conversation.usage if conversation is not None else result.usage
    _log_run_metadata(
        purpose=purpose,
        model_name=model_name,
        elapsed_ms=elapsed_ms,
        usage=usage,
    )
    return AiRunResult(
        output=result.output,
        conversation=result.conversation,
        model_name=model_name,
        usage=usage,
        elapsed_ms=elapsed_ms,
    )
