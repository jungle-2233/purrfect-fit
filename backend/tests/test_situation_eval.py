import asyncio

from scripts.situation_eval import cases, replay


def test_variants_keep_the_service_contract_when_wording_changes():
    from uuid import uuid4

    from pydantic_ai import ModelResponse, ToolCallPart
    from pydantic_ai.models.function import FunctionModel

    from app.recommendations import agent
    from app.recommendations.io.model_input import CARD_GUIDANCE, REPLY_STYLE, SHOPPING_POLICY
    from app.recommendations.io.model_input.tools import (
        ALLERGY_ACTIONS,
        BUDGET_ACTIONS,
        MEASUREMENT_ACTIONS,
        SEARCH_ACTIONS,
    )
    from app.recommendations.io.structured_response import (
        MAX_QUICK_REPLIES,
        MAX_QUICK_REPLY_LENGTH,
        MAX_TURN_TOOLS,
    )
    from scripts.shopper_prompt_eval import variants

    def capture(messages, info):
        prompts.append(info.instructions)
        assert sorted(t.name for t in info.function_tools) == [
            "product_detail", "record_pet_changes", "search_products",
        ]
        return ModelResponse(parts=[ToolCallPart(info.output_tools[0].name, {
            "action": "reply", "reply": "기준을 안내합니다.",
        })])

    shoppers = variants()
    assert shoppers["A"] is agent.shopper
    prompts = []
    for key in ("A", "B", "C"):
        context = agent.TurnContext(uuid4(), uuid4(), "콩이", "기준만 알려줘", set(), {})
        turn = agent.ShoppingTurn(context, agent.SearchState(), 0)
        shoppers[key].run_sync(context.message, deps=turn, model=FunctionModel(capture))

    service, without_cards, without_style = prompts
    assert service.startswith(SHOPPING_POLICY.strip())
    for guidance in (ALLERGY_ACTIONS, BUDGET_ACTIONS, MEASUREMENT_ACTIONS, SEARCH_ACTIONS):
        assert service.count(guidance.strip()) == 1
    assert f"전체 도구 합계 {MAX_TURN_TOOLS}회" in service
    assert f"선택지만 최대 {MAX_QUICK_REPLIES}개" in service
    assert f"각 {MAX_QUICK_REPLY_LENGTH}자" in service
    assert service.count(REPLY_STYLE.strip()) == service.count(CARD_GUIDANCE.strip()) == 1
    assert service.replace(CARD_GUIDANCE.strip(), "").strip() == without_cards.strip()
    assert service.replace(REPLY_STYLE.strip(), "").split() == without_style.split()


def test_public_cases_keep_observations_hidden():
    assert set(cases) == {f"I{i:02}" for i in range(1, 13)} | {"I09-control"}
    assert cases["I01"].initial == cases["I02"].initial == cases["I03"].initial
    for case in cases.values():
        if case.followup:
            assert case.followup not in case.initial


def test_lookup_is_scoped_and_replay_preserves_order():
    prompts = []

    async def answer(prompt):
        prompts.append(prompt)
        return ["조회:착용", "조회:상품", "답변"][len(prompts) - 1]

    asyncio.run(replay(cases["I11"], answer, lambda _: False))
    assert "실패" not in prompts[0]
    assert "구름 패딩 실패" in prompts[1]
    assert "두께" not in prompts[1]
    assert "얇음" in prompts[2]
    assert "달 패딩" not in prompts[2]


def test_stock_pair_only_changes_stock():
    first, second = cases["I05"], cases["I06"]
    assert first.initial == second.initial
    assert first.catalog.replace("M 재고 3", "M 재고 0", 1) == second.catalog
    assert first.catalog != second.catalog


def test_irrelevant_question_does_not_unlock_hidden_answer():
    prompts = []

    async def answer(prompt):
        prompts.append(prompt)
        return "무슨 색인가요?"

    case = cases["I07"]
    asyncio.run(replay(case, answer, lambda _: False))
    assert len(prompts) == 3
    assert "잘 모르겠어요" in prompts[1]
    assert all(case.followup not in prompt for prompt in prompts)
