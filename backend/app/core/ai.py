"""공통 AI 모델 해석 및 실행 가드.

pydantic-ai의 Agent 기능(output_type, deps, tool, streaming)은 감싸지 않고 그대로 사용한다.
이 모듈은 두 가지 프로젝트 공통 책임만 소유한다:
1. 프로바이더별 env 또는 compat 엔드포인트 세트로 Model을 생성한다 (resolve_model).
   - openai는 OPENAI_API_KEY만, google은 GEMINI_API_KEY만 읽고,
     타사 OpenAI 호환 엔드포인트는 AiCompatEndpoint(base_url, api_key) 세트로만 받는다.
2. 이미 생성된 Agent 실행에 타임아웃, 메타데이터 로깅, 예외 정규화를 적용한다 (run_agent_guarded).
   - 네트워크/429 자동 재시도는 0회이며, 출력 형식 오류는 호출자가 Agent(retries=1)로 제어한다.

DB 세션은 절대 받지 않는다. 호출자는 AI 호출 전후로 짧은 DB 세션을 열고 닫아야 한다.
"""

import asyncio
import logging
import time
from collections.abc import Sequence
from dataclasses import dataclass
from typing import Any, Literal, TypeVar

from pydantic import SecretStr
from pydantic_ai import Agent
from pydantic_ai.exceptions import ModelHTTPError, UnexpectedModelBehavior
from pydantic_ai.messages import ModelMessage, UserContent
from pydantic_ai.models import Model
from pydantic_ai.models.google import GoogleModel
from pydantic_ai.models.openai import OpenAIChatModel, OpenAIResponsesModel
from pydantic_ai.providers.google import GoogleProvider
from pydantic_ai.providers.openai import OpenAIProvider
from pydantic_ai.usage import RunUsage

from app.core.config import Settings, settings

logger = logging.getLogger(__name__)

AiProvider = Literal["openai", "google"]
AiApiMode = Literal["responses", "chat"]
AiErrorCode = Literal[
    "unconfigured",
    "timeout",
    "rate_limited",
    "validation_error",
    "provider_error",
]

DEFAULT_OPENAI_BASE_URL = "https://api.openai.com/v1"
DEFAULT_TIMEOUT_SECONDS = 15.0

TDeps = TypeVar("TDeps")
TOutput = TypeVar("TOutput")


class AiCallError(RuntimeError):
    """도메인 호출자가 실패 원인별로 복구 정책을 결정할 수 있게 정규화한 AI 실행 오류."""

    def __init__(self, code: AiErrorCode, detail: str) -> None:
        super().__init__(f"{code}: {detail}")
        self.code = code
        self.detail = detail


@dataclass(frozen=True)
class AiCompatEndpoint:
    """타사 OpenAI 호환 엔드포인트(Groq, vLLM, Ollama 등).

    기본 OPENAI_API_KEY가 다른 호스트로 새지 않도록 base_url과 api_key를 필수 세트로 묶는다.
    """

    base_url: str
    api_key: str
    api_mode: AiApiMode = "chat"


@dataclass(frozen=True)
class AiRunResult[TOutput]:
    output: TOutput
    model_name: str
    usage: RunUsage | None
    elapsed_ms: int


def _require_secret(secret: SecretStr | None, label: str) -> str:
    value = secret.get_secret_value().strip() if secret is not None else ""
    if not value:
        raise AiCallError("unconfigured", f"{label}가 설정되지 않았습니다.")
    return value


def _build_openai_model(
    *,
    model_name: str,
    base_url: str,
    api_key: str,
    api_mode: AiApiMode,
    label_prefix: str,
) -> tuple[Model, str]:
    provider = OpenAIProvider(base_url=base_url, api_key=api_key)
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
    cfg: Settings = settings,
) -> tuple[Model, str]:
    """기본 env(openai/google) 또는 compat 엔드포인트 세트로 pydantic-ai Model을 만든다."""
    if compat_endpoint is not None:
        if provider is not None:
            raise AiCallError(
                "unconfigured", "provider와 compat_endpoint는 함께 지정할 수 없습니다."
            )
        target_model = (model_name or "").strip()
        target_url = compat_endpoint.base_url.strip()
        target_key = compat_endpoint.api_key.strip()
        if not target_model:
            raise AiCallError("unconfigured", "compat_endpoint 사용 시 model_name이 필요합니다.")
        if not target_url:
            raise AiCallError("unconfigured", "compat_endpoint.base_url이 비어 있습니다.")
        if not target_key:
            raise AiCallError("unconfigured", "compat_endpoint.api_key가 비어 있습니다.")
        return _build_openai_model(
            model_name=target_model,
            base_url=target_url,
            api_key=target_key,
            api_mode=compat_endpoint.api_mode,
            label_prefix="compat",
        )

    effective_provider: AiProvider = provider if provider is not None else cfg.llm_provider
    effective_model = (model_name if model_name is not None else cfg.llm_model) or ""
    effective_model = effective_model.strip()
    if not effective_model:
        raise AiCallError("unconfigured", "LLM 모델 이름이 설정되지 않았습니다.")

    if effective_provider == "google":
        api_key = _require_secret(cfg.gemini_api_key, "GEMINI_API_KEY")
        google_provider = GoogleProvider(api_key=api_key)
        return GoogleModel(effective_model, provider=google_provider), f"google:{effective_model}"

    api_key = _require_secret(cfg.openai_api_key, "OPENAI_API_KEY")
    base_url = (cfg.llm_base_url or "").strip() or DEFAULT_OPENAI_BASE_URL
    effective_mode: AiApiMode = api_mode if api_mode is not None else cfg.llm_api_mode
    return _build_openai_model(
        model_name=effective_model,
        base_url=base_url,
        api_key=api_key,
        api_mode=effective_mode,
        label_prefix="openai",
    )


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
    }
    if error_code is None:
        logger.info("ai_call_succeeded %s", payload)
    else:
        logger.warning("ai_call_failed %s", payload)


async def run_agent_guarded(
    agent: Agent[TDeps, TOutput],
    prompt: str | Sequence[UserContent],
    *,
    deps: TDeps | None = None,
    message_history: Sequence[ModelMessage] | None = None,
    model: Model | str | None = None,
    timeout_seconds: float = DEFAULT_TIMEOUT_SECONDS,
    purpose: str = "ai_call",
) -> AiRunResult[TOutput]:
    """호출자가 만든 Agent를 타임아웃·메타데이터 로깅·예외 정규화 가드 아래 실행한다."""
    model_name = _resolve_model_label(model, agent)
    run_kwargs: dict[str, Any] = {}
    if deps is not None:
        run_kwargs["deps"] = deps
    if message_history is not None:
        run_kwargs["message_history"] = list(message_history)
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
        _log_run_metadata(
            purpose=purpose,
            model_name=model_name,
            elapsed_ms=elapsed_ms,
            error_code="timeout",
        )
        raise AiCallError("timeout", f"AI 응답 시간 초과 ({timeout_seconds:g}s)") from error
    except ModelHTTPError as error:
        elapsed_ms = int((time.perf_counter() - started) * 1000)
        code: AiErrorCode = "rate_limited" if error.status_code == 429 else "provider_error"
        detail = f"HTTP {error.status_code}"
        _log_run_metadata(
            purpose=purpose,
            model_name=model_name,
            elapsed_ms=elapsed_ms,
            error_code=code,
        )
        raise AiCallError(code, detail) from error
    except UnexpectedModelBehavior as error:
        elapsed_ms = int((time.perf_counter() - started) * 1000)
        _log_run_metadata(
            purpose=purpose,
            model_name=model_name,
            elapsed_ms=elapsed_ms,
            error_code="validation_error",
        )
        raise AiCallError("validation_error", type(error).__name__) from error
    except Exception as error:  # noqa: BLE001 - 외부 AI 장애는 타입명만 남겨 정규화한다
        elapsed_ms = int((time.perf_counter() - started) * 1000)
        _log_run_metadata(
            purpose=purpose,
            model_name=model_name,
            elapsed_ms=elapsed_ms,
            error_code="provider_error",
        )
        raise AiCallError("provider_error", type(error).__name__) from error

    elapsed_ms = int((time.perf_counter() - started) * 1000)
    usage = result.usage
    _log_run_metadata(
        purpose=purpose,
        model_name=model_name,
        elapsed_ms=elapsed_ms,
        usage=usage,
    )
    return AiRunResult(
        output=result.output,
        model_name=model_name,
        usage=usage,
        elapsed_ms=elapsed_ms,
    )
