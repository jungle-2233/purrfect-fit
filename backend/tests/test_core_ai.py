import asyncio
import logging

import pytest
from pydantic import BaseModel, SecretStr, ValidationError
from pydantic_ai import Agent, models
from pydantic_ai.exceptions import ModelHTTPError, UnexpectedModelBehavior
from pydantic_ai.messages import (
    BinaryImage,
    ModelRequest,
    ModelResponse,
    TextPart,
    UserPromptPart,
)
from pydantic_ai.models.bedrock import BedrockConverseModel
from pydantic_ai.models.function import AgentInfo, FunctionModel
from pydantic_ai.models.google import GoogleModel
from pydantic_ai.models.openai import OpenAIChatModel, OpenAIResponsesModel
from pydantic_ai.models.test import TestModel

from app.core import ai as ai_module
from app.core.ai import (
    AiCallError,
    AiCompatEndpoint,
    close_shared_models,
    resolve_model,
    resolve_photo_model,
    run_agent_guarded,
)
from app.core.config import Settings

models.ALLOW_MODEL_REQUESTS = False


class _SampleOutput(BaseModel):
    label: str
    score: int


def _make_settings(**overrides: object) -> Settings:
    defaults: dict[str, object] = {
        "database_url": SecretStr("postgresql+psycopg://u:p@localhost:5433/db"),
        "cookie_secure": False,
        "llm_provider": "openai",
        "llm_model": "gpt-6-luna",
        "llm_api_mode": "responses",
        "openai_api_key": SecretStr("test-openai-key"),
        "gemini_api_key": SecretStr("test-gemini-key"),
    }
    defaults.update(overrides)
    return Settings(**defaults)


def test_settings_has_no_shared_llm_base_url() -> None:
    cfg = _make_settings()
    assert not hasattr(cfg, "llm_base_url")


@pytest.mark.parametrize("empty_value", ["", "   "])
def test_settings_treats_empty_provider_and_api_mode_as_none(empty_value: str) -> None:
    cfg = _make_settings(llm_provider=empty_value, llm_api_mode=empty_value)

    assert cfg.llm_provider is None
    assert cfg.llm_api_mode is None


@pytest.mark.parametrize(
    "overrides",
    [
        {"llm_provider": "opeani"},
        {"llm_api_mode": "invalid"},
    ],
)
def test_settings_still_rejects_invalid_provider_or_api_mode(
    overrides: dict[str, object],
) -> None:
    with pytest.raises(ValidationError):
        _make_settings(**overrides)


def test_resolve_model_requires_provider_when_env_is_unset() -> None:
    with pytest.raises(AiCallError) as exc_info:
        resolve_model(cfg=_make_settings(llm_provider=None))

    assert exc_info.value.code == "unconfigured"
    assert "LLM_PROVIDER" in exc_info.value.detail


def test_photos_use_their_own_model() -> None:
    cfg = _make_settings(photo_llm_provider="google", photo_llm_model="gemini-3.5-flash-lite")
    assert resolve_photo_model(cfg)[1] == "google:gemini-3.5-flash-lite"
    assert resolve_model(cfg=cfg)[1] == "openai_responses:gpt-6-luna"  # 채팅은 그대로


def test_photos_use_the_shared_model_when_unset() -> None:
    cfg = _make_settings(photo_llm_provider="", photo_llm_model=" ")
    assert resolve_photo_model(cfg)[1] == "openai_responses:gpt-6-luna"


@pytest.mark.parametrize(
    "half", [{"photo_llm_provider": "google"}, {"photo_llm_model": "gemini-3.5-flash-lite"}]
)
def test_photo_model_needs_both_values(half: dict[str, str]) -> None:
    with pytest.raises(AiCallError) as error:
        resolve_photo_model(_make_settings(**half))
    assert error.value.code == "unconfigured"


def test_resolve_model_uses_responses_when_api_mode_env_is_none() -> None:
    model, label = resolve_model(
        provider="openai",
        cfg=_make_settings(llm_provider=None, llm_api_mode=None),
    )

    assert isinstance(model, OpenAIResponsesModel)
    assert label == "openai_responses:gpt-6-luna"


def test_resolve_model_uses_openai_responses_with_zero_retries_by_default() -> None:
    model, label = resolve_model(cfg=_make_settings())

    assert isinstance(model, OpenAIResponsesModel)
    assert label == "openai_responses:gpt-6-luna"
    assert model.client.max_retries == 0
    assert "api.openai.com" in str(model.client.base_url)


def test_resolve_model_supports_openai_chat_and_retry_override() -> None:
    model, label = resolve_model(
        "gpt-4o-mini",
        api_mode="chat",
        max_retries=2,
        cfg=_make_settings(),
    )

    assert isinstance(model, OpenAIChatModel)
    assert label == "openai_chat:gpt-4o-mini"
    assert model.model_name == "gpt-4o-mini"
    assert model.client.max_retries == 2


def test_resolve_model_supports_native_google_provider_and_retry_mapping() -> None:
    default_model, label = resolve_model(
        "gemini-2.5-flash",
        provider="google",
        cfg=_make_settings(openai_api_key=None),
    )
    retry_model, _ = resolve_model(
        "gemini-2.5-flash",
        provider="google",
        max_retries=2,
        cfg=_make_settings(openai_api_key=None),
    )

    assert isinstance(default_model, GoogleModel)
    assert isinstance(retry_model, GoogleModel)
    assert label == "google:gemini-2.5-flash"
    # google-genai 내부 속성에 의존하므로 SDK 업그레이드 시 경로가 바뀌면 이 확인을 갱신한다.
    assert default_model.client._api_client._http_options.retry_options.attempts == 1
    assert retry_model.client._api_client._http_options.retry_options.attempts == 3


def test_resolve_model_uses_bedrock_without_api_keys() -> None:
    name = "global.anthropic.claude-haiku-5-5"
    cfg = _make_settings(
        llm_provider="bedrock", llm_model=name, openai_api_key=None, gemini_api_key=None
    )
    model, label = resolve_model(cfg=cfg)
    retry_model, _ = resolve_model(max_retries=2, cfg=cfg)

    assert isinstance(model, BedrockConverseModel)
    assert isinstance(retry_model, BedrockConverseModel)
    assert label == f"bedrock:{name}"
    assert model.client.meta.region_name == "ap-northeast-2"
    assert model.settings == {"max_tokens": 16_000}
    assert model.client.meta.config.retries["total_max_attempts"] == 1
    assert retry_model.client.meta.config.retries["total_max_attempts"] == 3


def test_chat_uses_bedrock_while_photos_stay_on_google() -> None:
    cfg = _make_settings(
        llm_provider="bedrock",
        llm_model="global.anthropic.claude-haiku-5-5",
        photo_llm_provider="google",
        photo_llm_model="gemini-3.5-flash-lite",
    )
    assert resolve_model(cfg=cfg)[1] == "bedrock:global.anthropic.claude-haiku-5-5"
    assert resolve_photo_model(cfg)[1] == "google:gemini-3.5-flash-lite"


def test_bedrock_model_is_shared_and_closed(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(ai_module.settings, "llm_provider", "bedrock")
    monkeypatch.setattr(ai_module.settings, "llm_model", "global.anthropic.claude-haiku-5-5")
    closed: list[bool] = []

    async def exercise() -> None:
        first, _ = resolve_model()
        assert resolve_model()[0] is first
        monkeypatch.setattr(first.client, "close", lambda: closed.append(True))
        await close_shared_models()

    asyncio.run(exercise())
    assert closed == [True]


def test_resolve_model_rejects_negative_max_retries() -> None:
    with pytest.raises(ValueError, match="0 이상"):
        resolve_model(max_retries=-1, cfg=_make_settings())


def test_resolve_model_does_not_fall_back_to_openai_key_for_google() -> None:
    with pytest.raises(AiCallError) as exc_info:
        resolve_model(
            "gemini-2.5-flash",
            provider="google",
            cfg=_make_settings(gemini_api_key=None),
        )

    assert exc_info.value.code == "unconfigured"
    assert "GEMINI_API_KEY" in exc_info.value.detail


def test_compat_endpoint_hides_api_key_in_repr() -> None:
    endpoint = AiCompatEndpoint(
        base_url="https://compat.example.invalid/v1",
        api_key=SecretStr("gsk-must-not-appear-in-repr"),
        api_mode="chat",
    )

    assert "gsk-must-not-appear-in-repr" not in repr(endpoint)


def test_resolve_model_supports_compat_endpoint_bundle() -> None:
    model, label = resolve_model(
        "llama-3.3-70b",
        compat_endpoint=AiCompatEndpoint(
            base_url="https://compat.example.invalid/v1",
            api_key=SecretStr("compat-key"),
            api_mode="chat",
        ),
        max_retries=1,
        cfg=_make_settings(openai_api_key=None),
    )

    assert isinstance(model, OpenAIChatModel)
    assert label == "compat_chat:llama-3.3-70b"
    assert model.client.max_retries == 1
    assert "compat.example.invalid" in str(model.client.base_url)


@pytest.mark.parametrize(
    ("model_name", "provider", "endpoint"),
    [
        (None, None, AiCompatEndpoint(base_url="https://x.invalid/v1", api_key=SecretStr("k"))),
        ("m", "google", AiCompatEndpoint(base_url="https://x.invalid/v1", api_key=SecretStr("k"))),
        ("m", None, AiCompatEndpoint(base_url="   ", api_key=SecretStr("k"))),
        ("m", None, AiCompatEndpoint(base_url="https://x.invalid/v1", api_key=SecretStr("   "))),
    ],
)
def test_resolve_model_rejects_invalid_compat_endpoint(
    model_name: str | None,
    provider: str | None,
    endpoint: AiCompatEndpoint,
) -> None:
    with pytest.raises(AiCallError) as exc_info:
        resolve_model(
            model_name,
            provider=provider,  # type: ignore[arg-type]
            compat_endpoint=endpoint,
            cfg=_make_settings(),
        )

    assert exc_info.value.code == "unconfigured"


@pytest.mark.parametrize(
    "overrides",
    [
        {"llm_model": None},
        {"llm_model": "   "},
        {"openai_api_key": None},
        {"openai_api_key": SecretStr("   ")},
    ],
)
def test_resolve_model_raises_unconfigured_when_openai_env_missing(
    overrides: dict[str, object],
) -> None:
    with pytest.raises(AiCallError) as exc_info:
        resolve_model(cfg=_make_settings(**overrides))

    assert exc_info.value.code == "unconfigured"


def test_run_agent_guarded_returns_structured_output_and_logs_requests(
    caplog: pytest.LogCaptureFixture,
) -> None:
    agent = Agent(
        model=TestModel(custom_output_args={"label": "fit", "score": 9}),
        output_type=_SampleOutput,
        instructions="테스트용",
        defer_model_check=True,
    )
    caplog.set_level(logging.INFO)
    user_message = "SENSITIVE_USER_MESSAGE_12345"

    run_result = asyncio.run(
        run_agent_guarded(agent, user_message, purpose="unit_test_structured")
    )

    assert run_result.output == _SampleOutput(label="fit", score=9)
    assert run_result.model_name == "test"
    assert run_result.elapsed_ms >= 0
    assert run_result.usage is not None
    assert run_result.usage.requests == 1
    assert "ai_call_succeeded" in caplog.text
    assert "'requests': 1" in caplog.text
    assert user_message not in caplog.text


def test_run_agent_guarded_accepts_multimodal_user_content() -> None:
    seen_has_image = False

    def inspect_prompt(messages: list[object], info: AgentInfo) -> ModelResponse:
        nonlocal seen_has_image
        del info
        for message in messages:
            if isinstance(message, ModelRequest):
                for part in message.parts:
                    if isinstance(part, UserPromptPart) and isinstance(part.content, list):
                        seen_has_image = any(isinstance(item, BinaryImage) for item in part.content)
        return ModelResponse(parts=[TextPart(content="다리까지 덮음")])

    agent = Agent(model=FunctionModel(inspect_prompt), defer_model_check=True)
    prompt = [
        "다리까지 덮는지 알려줘",
        BinaryImage(data=b"\x89PNG\r\n\x1a\n", media_type="image/png"),
    ]

    run_result = asyncio.run(run_agent_guarded(agent, prompt, purpose="unit_test_vlm"))

    assert seen_has_image is True
    assert run_result.output == "다리까지 덮음"


def test_run_agent_guarded_forwards_message_history() -> None:
    seen_contents: list[str] = []

    def inspect_messages(messages: list[object], info: AgentInfo) -> ModelResponse:
        del info
        for message in messages:
            if isinstance(message, (ModelRequest, ModelResponse)):
                for part in message.parts:
                    if isinstance(part, (UserPromptPart, TextPart)) and isinstance(
                        part.content, str
                    ):
                        seen_contents.append(part.content)
        return ModelResponse(parts=[TextPart(content="이어서 답변")])

    history = [
        ModelRequest(parts=[UserPromptPart(content="수술했는데")]),
        ModelResponse(parts=[TextPart(content="어떤 부위인가요?")]),
    ]
    agent = Agent(model=FunctionModel(inspect_messages), defer_model_check=True)

    run_result = asyncio.run(
        run_agent_guarded(
            agent,
            "허벅지를 못 긁게 하래",
            message_history=history,
            purpose="unit_test_history",
        )
    )

    assert run_result.output == "이어서 답변"
    assert seen_contents == ["수술했는데", "어떤 부위인가요?", "허벅지를 못 긁게 하래"]


@pytest.mark.parametrize("bad_timeout", [0, -1.0])
def test_run_agent_guarded_rejects_non_positive_timeout(bad_timeout: float) -> None:
    agent = Agent(model=TestModel(), defer_model_check=True)

    with pytest.raises(ValueError, match="0보다 커야"):
        asyncio.run(run_agent_guarded(agent, "안녕", timeout_seconds=bad_timeout))


def test_run_agent_guarded_maps_timeout_error() -> None:
    async def slow_model(messages: list[object], info: AgentInfo) -> ModelResponse:
        del messages, info
        await asyncio.sleep(0.2)
        return ModelResponse(parts=[TextPart(content="late")])

    agent = Agent(model=FunctionModel(slow_model), defer_model_check=True)

    with pytest.raises(AiCallError) as exc_info:
        asyncio.run(
            run_agent_guarded(
                agent,
                "안녕",
                timeout_seconds=0.01,
                purpose="unit_test_timeout",
            )
        )

    assert exc_info.value.code == "timeout"


def test_run_agent_guarded_maps_429_to_rate_limited() -> None:
    def rate_limited_model(messages: list[object], info: AgentInfo) -> ModelResponse:
        del messages, info
        raise ModelHTTPError(status_code=429, model_name="gpt-6-luna", body={"msg": "secret"})

    agent = Agent(model=FunctionModel(rate_limited_model), defer_model_check=True)

    with pytest.raises(AiCallError) as exc_info:
        asyncio.run(run_agent_guarded(agent, "안녕", purpose="unit_test_429"))

    assert exc_info.value.code == "rate_limited"
    assert exc_info.value.detail == "HTTP 429"
    assert "secret" not in str(exc_info.value)


def test_run_agent_guarded_maps_503_to_provider_error(
    caplog: pytest.LogCaptureFixture,
) -> None:
    def unavailable_model(messages: list[object], info: AgentInfo) -> ModelResponse:
        del messages, info
        raise ModelHTTPError(status_code=503, model_name="gpt-6-luna", body="down")

    agent = Agent(model=FunctionModel(unavailable_model), defer_model_check=True)
    caplog.set_level(logging.WARNING)

    with pytest.raises(AiCallError) as exc_info:
        asyncio.run(run_agent_guarded(agent, "안녕", purpose="unit_test_503"))

    assert exc_info.value.code == "provider_error"
    assert exc_info.value.detail == "HTTP 503"
    assert "'error_detail': 'HTTP 503'" in caplog.text


def test_run_agent_guarded_maps_validation_error() -> None:
    def failing_validation(messages: list[object], info: AgentInfo) -> ModelResponse:
        del messages, info
        raise UnexpectedModelBehavior("invalid schema output")

    agent = Agent(model=FunctionModel(failing_validation), defer_model_check=True)

    with pytest.raises(AiCallError) as exc_info:
        asyncio.run(run_agent_guarded(agent, "안녕", purpose="unit_test_validation"))

    assert exc_info.value.code == "validation_error"


def test_run_agent_guarded_maps_provider_error_without_leaking_secret(
    caplog: pytest.LogCaptureFixture,
) -> None:
    def failing_provider(messages: list[object], info: AgentInfo) -> ModelResponse:
        del messages, info
        raise RuntimeError("Bearer sk-secret-must-not-leak")

    agent = Agent(model=FunctionModel(failing_provider), defer_model_check=True)
    caplog.set_level(logging.WARNING)

    with pytest.raises(AiCallError) as exc_info:
        asyncio.run(run_agent_guarded(agent, "안녕", purpose="unit_test_provider_error"))

    assert exc_info.value.code == "provider_error"
    assert exc_info.value.detail == "RuntimeError"
    assert "sk-secret-must-not-leak" not in str(exc_info.value)
    assert "sk-secret-must-not-leak" not in caplog.text
    assert "'error_detail': 'RuntimeError'" in caplog.text


def test_resolve_model_shares_openai_and_google_instances_within_loop(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    openai_key_val = "shared-openai-val-xyz"
    gemini_key_val = "shared-gemini-val-xyz"
    monkeypatch.setattr(ai_module.settings, "llm_provider", "openai")
    monkeypatch.setattr(ai_module.settings, "llm_model", "gpt-6-luna")
    monkeypatch.setattr(ai_module.settings, "llm_api_mode", "responses")
    monkeypatch.setattr(ai_module.settings, "openai_api_key", SecretStr(openai_key_val))
    monkeypatch.setattr(ai_module.settings, "gemini_api_key", SecretStr(gemini_key_val))

    async def exercise() -> tuple[object, object, object, object, object]:
        try:
            o1, _ = resolve_model()
            o2, _ = resolve_model()
            o_retry, _ = resolve_model(max_retries=1)
            g1, _ = resolve_model("gemini-2.5-flash", provider="google")
            g2, _ = resolve_model("gemini-2.5-flash", provider="google")

            loop = asyncio.get_running_loop()
            registry_keys = repr(list(ai_module._shared_models_by_loop[loop].keys()))
            assert openai_key_val not in registry_keys
            assert gemini_key_val not in registry_keys

            return o1, o2, o_retry, g1, g2
        finally:
            await close_shared_models()

    o1, o2, o_retry, g1, g2 = asyncio.run(exercise())

    assert o1 is o2
    assert o1 is not o_retry
    assert g1 is g2


def test_resolve_model_does_not_share_across_loops_or_compat_endpoints(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.setattr(ai_module.settings, "llm_provider", "openai")
    monkeypatch.setattr(ai_module.settings, "llm_model", "gpt-6-luna")
    monkeypatch.setattr(ai_module.settings, "llm_api_mode", "responses")
    monkeypatch.setattr(ai_module.settings, "openai_api_key", SecretStr("loop-test-key"))

    async def resolve_once() -> tuple[object, object, object]:
        try:
            default_model, _ = resolve_model()
            endpoint = AiCompatEndpoint(
                base_url="https://compat.example.invalid/v1",
                api_key=SecretStr("compat-key"),
            )
            compat1, _ = resolve_model("llama-3.3-70b", compat_endpoint=endpoint)
            compat2, _ = resolve_model("llama-3.3-70b", compat_endpoint=endpoint)
            return default_model, compat1, compat2
        finally:
            await close_shared_models()

    first_default, compat1, compat2 = asyncio.run(resolve_once())
    second_default, _, _ = asyncio.run(resolve_once())

    assert first_default is not second_default
    assert compat1 is not compat2


def test_close_shared_models_clears_current_loop_registry(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.setattr(ai_module.settings, "llm_provider", "openai")
    monkeypatch.setattr(ai_module.settings, "llm_model", "gpt-6-luna")
    monkeypatch.setattr(ai_module.settings, "llm_api_mode", "responses")
    monkeypatch.setattr(ai_module.settings, "openai_api_key", SecretStr("close-test-key"))

    async def exercise() -> tuple[object, object]:
        m1, _ = resolve_model()
        await close_shared_models()
        m2, _ = resolve_model()
        await close_shared_models()
        return m1, m2

    m1, m2 = asyncio.run(exercise())
    assert m1 is not m2
