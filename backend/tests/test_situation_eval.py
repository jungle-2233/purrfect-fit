import asyncio
from uuid import uuid4

from scripts.situation_eval import cases, replay


def test_shopper_keeps_judgment_instructions_when_presentation_is_disabled():
    from pydantic_ai.models.test import TestModel

    from app.recommendations import agent
    from app.recommendations.policies.stock_replacement.candidates import StockSearch

    def instructions(shopper, stock=None):
        model = TestModel(call_tools=[], custom_output_args={"action": "reply", "headline": "안내"})
        context = agent.TurnContext(uuid4(), uuid4(), "콩이", "기준만 알려줘", set(), {})
        turn = agent.ShoppingConversation(context, agent.SearchState(), 0, stock=stock)
        shopper.run_sync(context.message, deps=turn, model=model)
        parts = model.last_model_request_parameters.instruction_parts
        return [(str(part.id), part.content) for part in parts]

    service = instructions(agent.shopper)
    no_presentation = agent.build_shopper(presentation=())
    judgments = instructions(no_presentation)
    assert judgments == [(key, text) for key, text in service if key != "capability:presentation"]
    for subject, owner in (
        ("준비물", "product_search"),
        ("보온성", "product_suitability"),
        ("own_size_experience", "wear_experience"),
        ("purchase_history", "purchase_history"),
        ("table_summary", "shopping_table"),
        ("available_ids", "recommendation_selection"),
    ):
        assert [key for key, text in service if subject in text] == [f"capability:{owner}"]

    stock = StockSearch(product_id=uuid4(), option_id=uuid4(), quantity=1)
    with_stock = instructions(no_presentation, stock)
    assert not any("replacement_costs" in text for _, text in judgments)
    assert sum("replacement_costs" in text for _, text in with_stock) == 1


def test_purchase_and_pick_arguments_are_explained_on_the_model_tools():
    from pydantic_ai.models.test import TestModel

    from app.recommendations import agent

    model = TestModel(call_tools=[], custom_output_args={"action": "reply", "headline": "안내"})
    context = agent.TurnContext(uuid4(), uuid4(), "콩이", "기준만 알려줘", set(), {})
    turn = agent.ShoppingConversation(context, agent.SearchState(), 0)
    agent.shopper.run_sync(context.message, deps=turn, model=model)

    params = model.last_model_request_parameters
    search = next(t for t in params.function_tools if t.name == "search_products")
    purchase = search.parameters_json_schema["properties"]["purchase"]["description"]
    assert all(value in purchase for value in ("replace", "reuse", "history", "target", "keywords"))

    output = params.output_tools[0].parameters_json_schema
    picks = output["$defs"]["ItemPicks"]["properties"]
    for field in (output["properties"]["product_ids"], output["properties"]["item_picks"],
                  picks["product_ids"]):
        assert "available_ids" in field["description"]

    for part in params.instruction_parts:
        if str(part.id) == "capability:purchase_history":
            assert "purchase=" not in part.content
        if str(part.id) == "capability:recommendation_selection":
            assert "item_picks" not in part.content and "product_ids" not in part.content


def test_variants_keep_the_service_contract_when_wording_changes():
    from pydantic_ai import ModelResponse, ToolCallPart
    from pydantic_ai.models.function import FunctionModel

    from app.recommendations import agent
    from app.recommendations.io.model_input import CARD_GUIDANCE, REPLY_STYLE, SHOPPING_POLICY
    from app.recommendations.io.structured_response import (
        MAX_QUICK_REPLIES,
        MAX_QUICK_REPLY_LENGTH,
        MAX_TURN_TOOLS,
    )
    from app.recommendations.policies.pet_changes.instructions import (
        ALLERGY_ACTIONS,
        MEASUREMENT_ACTIONS,
    )
    from app.recommendations.policies.search_conditions.instructions import (
        BUDGET_ACTIONS,
        SEARCH_ACTIONS,
    )
    from scripts.shopper_prompt_eval import variants

    def capture(messages, info):
        prompts.append(info.instructions)
        # 조회가 필요 없는 첫 응답에서도 모델이 실제 최종 출력 도구를 찾을 수 있어야 한다.
        assert info.output_tools[0].name in info.instructions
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
        turn = agent.ShoppingConversation(context, agent.SearchState(), 0)
        shoppers[key].run_sync(context.message, deps=turn, model=FunctionModel(capture))

    service, without_cards, without_style = prompts
    assert service.startswith(SHOPPING_POLICY.strip())
    for guidance in (ALLERGY_ACTIONS, BUDGET_ACTIONS, MEASUREMENT_ACTIONS, SEARCH_ACTIONS):
        assert service.count(guidance.strip()) == 1
    assert f"전체 도구 합계 {MAX_TURN_TOOLS}회" in service
    assert f"최대 {MAX_TURN_TOOLS}개 품목" in SEARCH_ACTIONS
    assert f"선택지만 최대 {MAX_QUICK_REPLIES}개" in service
    assert f"각 {MAX_QUICK_REPLY_LENGTH}자" in service
    assert service.count(REPLY_STYLE.strip()) == service.count(CARD_GUIDANCE.strip()) == 1
    assert service.replace(CARD_GUIDANCE.strip(), "").strip() == without_cards.strip()
    assert service.replace(REPLY_STYLE.strip(), "").split() == without_style.split()


def test_requirement_evaluation_is_an_isolated_search_and_output_contract():
    from pydantic_ai.models.test import TestModel

    from app.recommendations import agent

    def contract(shopper):
        model = TestModel(call_tools=[], custom_output_args={"action": "reply"})
        context = agent.TurnContext(uuid4(), uuid4(), "콩이", "안내", set(), {})
        turn = agent.ShoppingConversation(context, agent.SearchState(), 0)
        shopper.run_sync(context.message, deps=turn, model=model)
        params = model.last_model_request_parameters
        output, = params.output_tools
        assert output.name == "final_result"
        tools = {t.name: t.parameters_json_schema for t in params.function_tools}
        return tools, output.parameters_json_schema, {
            str(p.id): p.content for p in params.instruction_parts
        }

    baseline = contract(agent.shopper)
    tools, output, instructions = contract(agent.build_shopper(evaluate_conditions=True))
    assert baseline[0].keys() == {"search_products", "product_detail", "record_pet_changes"}
    assert tools.keys() == baseline[0].keys() | {"check_product_tags", "check_ingredients"}
    assert "criteria" not in baseline[0]["search_products"]["properties"]
    assert "proposals" not in baseline[1]["properties"]
    assert {"target", "criteria", "check_links"} <= tools["search_products"]["properties"].keys()
    assert "proposals" in output["properties"]
    assert "capability:requirement_evaluation" in instructions
    del instructions["capability:presentation"]
    assert contract(agent.build_shopper(evaluate_conditions=True, presentation=())) == (
        tools, output, instructions,
    )
    assert contract(agent.shopper) == baseline


def test_evaluation_search_and_final_result_cannot_run_together():
    from pydantic_ai import ModelResponse, ToolCallPart
    from pydantic_ai.models.function import FunctionModel

    from app.recommendations import agent

    context = agent.TurnContext(uuid4(), uuid4(), "콩이", "안내", set(), {})
    turn = agent.ShoppingConversation(context, agent.SearchState(), 0)
    calls = []

    def respond(messages, info):
        calls.append(messages[-1].parts)
        if len(calls) == 1:
            return ModelResponse(parts=[
                ToolCallPart("search_products", {"target": "new"}),
                ToolCallPart("final_result", {"action": "reply", "headline": "폐기"}),
            ])
        return ModelResponse(parts=[ToolCallPart("final_result", {"action": "reply"})])

    result = agent.build_shopper(evaluate_conditions=True).run_sync(
        context.message, deps=turn, model=FunctionModel(respond),
    )
    assert len(calls) == 2 and not turn.items and not result.output.headline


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
