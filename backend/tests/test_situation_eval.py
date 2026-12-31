import asyncio

from scripts.situation_eval import INSTRUCTIONS, cases, catalog, replay


def test_variants_keep_the_service_contract_when_wording_changes():
    from app.recommendations.prompts import SHOPPING_ACTIONS, SHOPPING_INSTRUCTIONS, SHOPPING_POLICY
    from scripts.shopper_prompt_eval import variants

    prompts = variants()
    assert INSTRUCTIONS.startswith(SHOPPING_POLICY)
    assert prompts["A"] == SHOPPING_INSTRUCTIONS
    assert all(prompt.startswith(SHOPPING_POLICY) for prompt in prompts.values())
    assert len(set(prompts.values())) == len(prompts) > 1
    assert all(SHOPPING_ACTIONS in prompt for prompt in prompts.values())


def test_public_cases_keep_observations_hidden():
    assert cases["I01"].initial == cases["I02"].initial == cases["I03"].initial
    for case in cases.values():
        if case.followup:
            assert case.followup not in case.initial


def test_lookup_is_scoped_and_replay_preserves_order():
    prompts = []

    async def answer(prompt):
        prompts.append(prompt)
        return ["조회:착용", "조회:상품", "답변"][len(prompts) - 1]

    case = cases["I11"]
    asyncio.run(replay(case, answer, lambda _: False))
    assert case.history not in prompts[0]
    assert case.history in prompts[1] and case.catalog not in prompts[1]
    assert case.catalog == catalog("BGA") and case.catalog in prompts[2]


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
