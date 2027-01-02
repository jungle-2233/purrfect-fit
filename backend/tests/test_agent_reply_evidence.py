import asyncio
from dataclasses import replace
from uuid import uuid4

import pytest
from pydantic_ai import ModelResponse, TextPart

from app.pet_agent.runtime import conversation as chat_store
from app.pet_agent.runtime import execution
from app.pet_changes.schemas import ChangesRead
from app.pets.schemas import PetRead
from app.recommendations import agent
from app.recommendations.io.presentation import _result_reply
from app.recommendations.io.structured_response import ShoppingAnswer
from app.recommendations.policies.recommendation_selection.checks import validate_selection
from app.recommendations.schemas import (
    AllergyJudgmentView,
    EvaluatedProductView,
    PurchaseStatusView,
    ReviewSummaryView,
    SizeJudgmentView,
)
from app.recommendations.turn_state import _CHEST_QUESTION, _INITIAL_CHEST_QUESTION


def test_shopping_output_schema_does_not_require_choosing_between_question_and_recommendation():
    fields = ShoppingAnswer.model_json_schema()["properties"]
    assert "action" not in fields
    assert "follow_up_question" in fields
    assert "item_picks" in fields


def test_follow_up_cannot_be_used_as_unconditional_replacement_acceptance():
    answer = ShoppingAnswer(
        action="reply", stock_action="accept", follow_up_question="교체 가격도 알려 주세요.",
    )
    assert not answer.is_unconditional_acceptance()


def test_reply_keeps_complete_and_partial_rows_when_structured_items_are_missing():
    answer = ShoppingAnswer(
        action="reply",
        reply=(
            "제외 | 치킨 과자 | 닭고기 함유.\n비교 | 다른 상품\n"
            "제외 | 치킨 과자 | 교차접촉도 확인해 주세요."
        ),
        items=[{"kind": "other", "name": "치킨 과자", "note": "닭고기 함유."}],
    )

    assert answer.message().splitlines() == [
        "제외: 치킨 과자 — 닭고기 함유.",
        "비교 | 다른 상품",
        "제외: 치킨 과자 — 교차접촉도 확인해 주세요.",
    ]


def test_reply_deduplicates_complete_rows_without_erasing_distinct_reasons():
    answer = ShoppingAnswer(
        action="results",
        headline="두 간식을 비교했어요.",
        reply="제외|닭 간식|닭 함유.\n제외 | 닭 간식 | 확인되지 않은 원료도 있어요.",
        items=[
            {"kind": "passed", "name": "닭 간식", "note": "닭 함유."},
            {"kind": "passed", "name": " 닭 간식 ", "note": "닭  함유."},
            {"kind": "passed", "name": "닭 간식", "note": "가격이 예산을 넘어요."},
            {"kind": "passed", "name": "닭 간식", "note": "가격이 예산을 넘어요."},
        ],
    )

    assert answer.message().splitlines() == [
        "두 간식을 비교했어요.",
        "제외: 닭 간식 — 닭 함유.",
        "제외: 닭 간식 — 확인되지 않은 원료도 있어요.",
        "제외 | 닭 간식 | 가격이 예산을 넘어요.",
    ]


def test_reply_deduplicates_only_the_complete_headline():
    answer = ShoppingAnswer(
        action="reply",
        headline="재확인이 필요해요.",
        reply=(
            "재확인이 필요해요.\n"
            "재확인이 필요해요. 원료표의 ‘재확인이 필요해요.’ 문구도 참고하세요."
        ),
    )

    assert answer.message() == (
        "재확인이 필요해요.\n"
        "재확인이 필요해요. 원료표의 ‘재확인이 필요해요.’ 문구도 참고하세요."
    )


def test_lone_comparison_preserves_name_even_when_note_does_not_repeat_it():
    answer = ShoppingAnswer(
        action="reply",
        headline="가벼운 쪽을 골랐어요.",
        items=[
            {"kind": "compare", "name": "산책 조끼", "note": "버클로 쉽게 채울 수 있어요."},
            {"kind": "compare", "name": "산책 조끼", "note": "버클로 쉽게 채울 수 있어요."},
        ],
    )

    assert answer.message() == "가벼운 쪽을 골랐어요.\n산책 조끼: 버클로 쉽게 채울 수 있어요."


@pytest.mark.parametrize("action", ["ask", "reply"])
def test_other_item_answer_keeps_its_scope_while_clothing_is_waiting(action):
    context = agent.TurnContext(uuid4(), uuid4(), "콩이", "사료는 어떤 용량이 좋아?", set(), {})
    food_state = agent.SearchState(scope=agent.SearchScope(category_code="food", query="사료"))
    turn = agent.ShoppingConversation(replace(context, remeasure=("chest_cm",)), food_state, 0)
    food_answer = agent.TurnDraft("사료는 어떤 용량으로 찾을까요?")
    turn.search.answer = food_answer
    turn.items["패딩"] = agent.ItemSearch(
        agent.SearchState(scope=agent.SearchScope(category_code="clothes", query="패딩")),
        answer=agent.TurnDraft(_CHEST_QUESTION, asked_measurement="chest_cm"),
    )
    output = ShoppingAnswer(action=action, reply=food_answer.reply)

    answer = asyncio.run(agent._resolve_turn_answer(turn, output, agent.ShoppingTable()))

    assert turn.state is food_state and turn.answer is food_answer
    assert answer.reply == food_answer.reply
    assert not answer.asked_measurement


def _food_result(name, bucket, status, reason, *, warnings=()):
    return EvaluatedProductView(
        product_id=uuid4(), name=name, brand="테스트", category="food", price=1000,
        image_url="", bucket=bucket,
        size=SizeJudgmentView(status="not_applicable", reason="치수 판정 대상 아님"),
        allergy=AllergyJudgmentView(status=status, reason=reason),
        review=ReviewSummaryView(sample_count=0, good_count=0, is_insufficient=True),
        purchase=PurchaseStatusView(is_purchased=False, is_consumable=True),
        warnings=list(warnings),
    )


def _first_and_restored_replies(
    monkeypatch, *, previous_chest=None, safety=None, mixed=True, allergy_correction=False,
    initial_measurement_output=None,
):
    user_id, pet_id = uuid4(), uuid4()
    pet = PetRead(pet_id=pet_id, name="콩이")
    known = ChangesRead(changes=[], remeasure=[] if initial_measurement_output else ["chest_cm"])
    saved = {}

    async def save(chat, metadata):
        saved[chat.session_id] = replace(chat, metadata=metadata)

    async def load(user, pet, session):
        if session is None:
            return await chat_store.load_chat(user, pet, session)
        return saved[session]

    async def shopper(*args, deps: agent.ShoppingConversation, conversation, **kwargs):
        turn = deps
        food = _food_result("연어 사료", "recommended", "safe", "알레르기 원료 없음",
                            warnings=["구매 전 소분 단위를 확인해 주세요."])
        blocked = _food_result("치킨 사료", "excluded", "has", "알레르기 원료 포함: 닭")
        unknown = _food_result("원료 미확인 사료", "needs_check", "unknown", "원료 미확인")
        preview = _food_result("패딩", "needs_check", "not_applicable", "").model_copy(
            update={"category": "clothes"},
        )
        clothes = agent.ItemSearch(
            agent.SearchState(scope=agent.SearchScope(category_code="clothes", query="패딩")),
            answer=agent.TurnDraft(
                "", asked_measurement="chest_cm",
                result=agent.RecommendationResultView(needs_check=[preview])
                if previous_chest is not None else None,
            ),
        )
        if mixed:
            food_search = agent.ItemSearch(
                agent.SearchState(scope=agent.SearchScope(category_code="food", query="사료")),
                candidates={food.product_id: food},
                answer=agent.TurnDraft("", result=agent.RecommendationResultView(
                    recommended=[food], needs_check=[unknown], excluded=[blocked],
                )),
            )
            turn.items = {"옷": clothes, "사료": food_search}
        else:
            turn.search = clothes
        selected = [food.product_id] if mixed else []
        if allergy_correction:
            turn.allergy_correction = {"name": "닭", "status": "confirmation_required"}
            if previous_chest is None:
                coat = preview.model_copy(update={
                    "bucket": "recommended",
                    "size": SizeJudgmentView(status="ambiguous", reason="M이 넉넉할 수 있어요."),
                })
                clothes.answer = agent.TurnDraft(
                    "", result=agent.RecommendationResultView(recommended=[coat]),
                )
                clothes.candidates[coat.product_id] = coat
                selected.append(coat.product_id)
        output = ShoppingAnswer(
            action="results" if mixed else "ask", safety=safety,
            headline="상품을 확인했어요.", product_ids=selected,
            reply=("닭 알레르기를 해제했어요." if allergy_correction
                   else "제외|치킨 사료|알레르기 원료 포함: 닭"),
            measurement_target="chest_cm",
            items=[
                {"kind": "passed", "name": "치킨 사료", "note": "알레르기 원료 포함: 닭"},
                {"kind": "passed", "name": "다른 패딩", "note": "가슴둘레가 몇 cm인가요?"},
            ],
        )
        if initial_measurement_output is not None:
            preview.size.missing_profile_parts = ("chest_cm",)
            clothes.answer.asked_measurement = None
            clothes.answer.initial_measurement_ids.add(preview.product_id)
            clothes.answer.result = agent.RecommendationResultView(needs_check=[preview])
            output = validate_selection(turn, initial_measurement_output)
        conversation.messages.append(ModelResponse(parts=[TextPart("모델 내부 문구")]))
        return execution.AiRunResult(output, "test", None, 0, conversation)

    monkeypatch.setattr(agent, "load_chat", load)
    monkeypatch.setattr(chat_store, "save_chat", save)
    monkeypatch.setattr(
        agent, "_read_shopping_context", lambda *_: (pet, {}, known, previous_chest),
    )
    monkeypatch.setattr(agent, "_read_table", lambda *_: ([], []))
    monkeypatch.setattr(agent, "resolve_model", lambda: (object(), "test"))
    monkeypatch.setattr(execution, "run_agent_guarded", shopper)

    async def run():
        response = await agent.run_shopping_turn(
            user_id, agent.ShoppingTurnRequest(pet_id=pet_id, message="패딩과 사료를 확인해 줘"),
        )
        restored = await agent.read_chat_session(user_id, pet_id, response.session_id)
        return response, restored.messages[-1].text, saved[response.session_id].metadata

    return asyncio.run(run())


@pytest.mark.parametrize("previous_chest", [None, 36])
def test_mixed_results_keep_specific_evidence_and_question_visible_after_restore(
    monkeypatch, previous_chest,
):
    first, restored, metadata = _first_and_restored_replies(
        monkeypatch, previous_chest=previous_chest,
    )

    assert restored == first.reply
    assert metadata["asked_measurement"] == "chest_cm"
    assert first.result.recommended[0].name == "연어 사료"
    assert first.result.excluded[0].name == "치킨 사료"
    assert [item.name for item in first.result.needs_check][-1] == "원료 미확인 사료"
    assert ("이전 가슴둘레 36cm 기준의 임시 판정" in first.reply) == (previous_chest is not None)
    body = "\n".join(line for line in first.reply.splitlines() if not line.startswith("제외 |"))
    assert "구매 전 소분 단위를 확인해 주세요." not in body
    assert "제외: 치킨 사료 — 알레르기 원료 포함: 닭" in body
    assert "제외 | 치킨 사료 | 알레르기 원료 포함: 닭" not in first.reply
    assert "알레르기 또는 제외 원료가 포함된 상품은 피해 주세요." not in body
    assert "알레르기 판정이 확인되지 않은 상품은 급여 전에 원료를 확인해 주세요." not in body
    assert body.endswith("지금 가슴둘레를 재면 몇 cm인가요?")
    assert "제외 | 다른 패딩 | 가슴둘레가 몇 cm인가요?" in first.reply


@pytest.mark.parametrize(("previous_chest", "notice"), [
    (None, "착용 주의: 패딩 — M이 넉넉할 수 있어요."),
    (36, "이전 가슴둘레 36cm 기준의 임시 판정이에요."),
])
def test_mixed_allergy_correction_preserves_server_clothing_notices(
    monkeypatch, previous_chest, notice,
):
    first, restored, _ = _first_and_restored_replies(
        monkeypatch, previous_chest=previous_chest, allergy_correction=True,
    )

    assert restored == first.reply
    assert "닭 알레르기 제한은 유지했어요." in first.reply
    assert "닭 알레르기를 해제했어요." not in first.reply
    assert "연어 사료" in first.reply
    assert notice in first.reply
    assert (_CHEST_QUESTION in first.reply) == (previous_chest is not None)


@pytest.mark.parametrize("previous_chest", [None, 36])
def test_single_waiting_item_guarantees_the_question_even_with_only_a_folded_model_question(
    monkeypatch, previous_chest,
):
    first, restored, metadata = _first_and_restored_replies(
        monkeypatch, previous_chest=previous_chest, mixed=False,
    )

    assert restored == first.reply
    assert metadata["asked_measurement"] == "chest_cm"
    assert _CHEST_QUESTION in first.reply
    assert "상품을 확인했어요." in first.reply


def test_urgent_guidance_takes_precedence_over_waiting_measurements_and_model_items(monkeypatch):
    first, restored, metadata = _first_and_restored_replies(
        monkeypatch, previous_chest=36, safety="urgent",
    )

    assert first.reply == restored
    assert first.reply == "즉시 동물병원에 연락해 진료를 받아 주세요. 응급 상황일 수 있어요."
    assert first.result is None and "asked_chest" not in metadata


def test_server_renders_initial_measurement_request_instead_of_ask_headline():
    output = ShoppingAnswer(
        action="ask",
        measurement_target="chest_cm",
        headline="패딩을 다시 비교할까요?",
        reply="후리스 후보를 찾았어요.",
    )

    reply = _result_reply(
        output, include_question=True,
        measurement_question_text=_INITIAL_CHEST_QUESTION, initial_measurement=True,
    )

    assert reply == f"후리스 후보를 찾았어요.\n{_INITIAL_CHEST_QUESTION}"


@pytest.mark.parametrize("follow_up_question", ["", "산책은 주로 언제 하나요?"])
def test_initial_measurement_keeps_conclusion_after_restore(monkeypatch, follow_up_question):
    output = ShoppingAnswer(
        headline="비 오는 날엔 배까지 덮는 우비가 좋아요.",
        measurement_target="chest_cm",
        follow_up_question=follow_up_question,
    )
    first, restored, _ = _first_and_restored_replies(
        monkeypatch, mixed=False, initial_measurement_output=output,
    )

    assert first.reply == restored
    assert "비 오는 날엔 배까지 덮는 우비가 좋아요." in first.reply
    assert first.reply.count(_INITIAL_CHEST_QUESTION) == 1
    if follow_up_question:
        assert follow_up_question in first.reply


def test_only_ambiguous_size_warning_is_added_for_recommended_items():
    loose = _food_result(
        "산책 조끼", "recommended", "not_applicable", "",
        warnings=["비선호 특징 포함: leg_insertion", "사이즈 애매: M이 넉넉할 수 있어요."],
    )
    loose = loose.model_copy(update={
        "category": "clothes",
        "size": SizeJudgmentView(status="ambiguous", reason="M이 넉넉할 수 있어요."),
    })
    result = agent.RecommendationResultView(recommended=[loose])

    notices = agent._result_notices(result)

    assert notices == ["착용 주의: 산책 조끼 — M이 넉넉할 수 있어요."]
