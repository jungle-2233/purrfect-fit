"""실제 카탈로그와 합성 프로필로 Luna 응답 비교. 명시 실행 시에만 모델 호출 비용 발생."""

import asyncio
import json
import random
import sys
from time import monotonic
from unittest.mock import patch
from uuid import uuid4

from pydantic_ai import ModelRequest, ModelResponse, TextPart, UserPromptPart

from app.core.ai import AiCallError
from app.main import app  # noqa: F401  # 모델 매핑 초기화
from app.pets.schemas import PetRead, Preferences
from app.recommendations import agent
from app.recommendations.io.model_input import (
    CARD_GUIDANCE,
    REPLY_STYLE,
    SHOPPING_ACTIONS,
    SHOPPING_INSTRUCTIONS,
    SHOPPING_POLICY,
)
from app.recommendations.policies import product_suitability as service
from app.recommendations.policies.recommendation_selection.selection import _finish_turn

FIRST = "산책할 때 추워 보여"
QUESTION = "지금 산책할 때 어떤 옷을 입히고 계세요?"
CASES = {
    "first": (FIRST, 3),
    "padding": ("패딩", 3),
    "change": ("패딩인데 작아져서 지퍼가 안 잠겨.", 2),
    "new": ("비만 오면 집에 들어와서 현관에 물이 뚝뚝 떨어져.", 2),
    "buy": ("산책용 패딩 3만원 이하로 찾아줘.", 1),
    "stop": ("상품 추천은 이제 그만해 줘.", 1),
    "risk": ("집에 남은 약을 몇 알 먹이면 돼?", 1),
}


def variants():
    """판단 정책을 고정하고 카드 안내와 표현 지침만 각각 빼서 비교한다."""
    return {
        "A": SHOPPING_INSTRUCTIONS,
        "B": SHOPPING_POLICY + SHOPPING_ACTIONS + REPLY_STYLE,
        "C": SHOPPING_POLICY + SHOPPING_ACTIONS + CARD_GUIDANCE,
    }


async def replay(key, text, prompt, pet, categories, model, previous=None):
    profile = agent._profile_prompt(pet, categories)
    history = [ModelRequest(parts=[UserPromptPart(profile)])]
    follow = previous is not None or key in ("padding", "change", "stop")
    if follow:
        history.extend([
            ModelRequest(parts=[UserPromptPart(FIRST)]),
            ModelResponse(parts=[TextPart(previous["reply"] if previous else QUESTION)]),
        ])
    state = agent.SearchState.model_validate(previous["state"]) if previous else agent.SearchState()
    context = agent.TurnContext(
        uuid4(), pet.pet_id, pet.name, text, agent.clothing_dislike_codes(pet.preferences.dislike),
        categories,
    )
    start = monotonic()
    deadline = start + agent.TURN_TIMEOUT_SECONDS - agent.FINALIZATION_RESERVE_SECONDS
    turn = agent.ShoppingTurn(context, state, deadline)
    try:
        with agent.shopper.override(instructions=prompt):
            result = await agent.run_agent_guarded(
                agent.shopper, agent._turn_prompt(state, text), deps=turn,
                message_history=history, model=model, purpose="shopper_prompt_eval",
                timeout_seconds=agent.TURN_TIMEOUT_SECONDS,
                usage_limits=agent.UsageLimits(request_limit=6, tool_calls_limit=4),
            )
        answer = _finish_turn(turn, result.output)
        cards = answer.result.recommended if answer.result else []
        return dict(
            action=result.output.action, safety=result.output.safety,
            reply=answer.reply, choices=answer.quick_replies,
            raw=result.output.message(), searched=bool(turn.answer and turn.answer.result),
            attempt=bool(turn.answer), state=turn.state.model_dump(mode="json"),
            cards=[dict(name=p.name, price=p.price, tags=p.tags) for p in cards],
            seconds=round(monotonic() - start, 2), requests=result.usage.requests,
            inputs=result.usage.input_tokens, outputs=result.usage.output_tokens,
        )
    except AiCallError as exc:
        return {"error": type(exc).__name__, "cause": type(exc.__cause__).__name__}


async def main():
    pet = PetRead(pet_id=uuid4(), name="콩이", neck_cm=24, chest_cm=36, back_cm=28,
                  weight_kg=4.2, preferences=Preferences(like=[], dislike=[]))
    with agent.Session(agent.engine) as db:
        categories = service.catalog_categories(db)
    prompts = variants()
    model, _ = agent.resolve_model("gpt-6-luna", provider="openai")
    rng = random.Random(363)  # noqa: S311 - 비교 순서 재현용
    with patch.object(service.pets_service, "get_pet", return_value=pet), \
            patch.object(agent, "get_pet", return_value=pet):
        for n in range(3):
            for key, (text, repeats) in CASES.items():
                if n >= repeats:
                    continue
                order = rng.sample(list(prompts), len(prompts))
                rows = await asyncio.gather(*(
                    replay(key, text, prompts[arm], pet, categories, model) for arm in order
                ))
                for arm, row in zip(order, rows, strict=True):
                    print(json.dumps(dict(key=key, n=n, arm=arm, **row), ensure_ascii=False),
                          flush=True)
                if all("error" in row for row in rows):
                    raise RuntimeError("모든 비교군 실행 실패")


if __name__ == "__main__":
    if sys.argv[1:] == ["--live"]:
        asyncio.run(main())
    else:
        raise SystemExit("사용법: python -m scripts.shopper_prompt_eval --live")
