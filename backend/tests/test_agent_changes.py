"""쇼핑을 연결하거나 빼도 직전 질문과 검증한 변화의 의미가 같다."""

import asyncio
from contextlib import nullcontext
from types import SimpleNamespace
from uuid import uuid4

import pytest
from fastapi import HTTPException
from pydantic import ValidationError
from pydantic_ai import ModelRequest, ModelResponse, ToolCallPart, ToolReturnPart, UserPromptPart
from pydantic_ai.conversation_store import ConversationConflict, InMemoryConversationStore
from pydantic_ai.models.function import FunctionModel

from app.pet_agent import application
from app.pet_agent.registry import shopping_change_tools
from app.pet_agent.runtime import conversation
from app.pet_changes import service
from app.pet_changes.agent.reported import ReportedChange
from app.pets.models import Pet
from app.recommendations import agent
from app.recommendations.schemas import ReplacementConfirmation
from app.recommendations.turn_state import ShoppingTurn
from app.users.models import User


@pytest.fixture
def pet(db, monkeypatch):
    owner = User(email=f"{uuid4()}@example.com", display_name="보호자")
    db.add(owner)
    db.flush()
    pet = Pet(user_id=owner.id, name="콩이")
    db.add(pet)
    db.flush()
    memory = InMemoryConversationStore()
    monkeypatch.setattr(conversation, "_open_store", lambda **_: nullcontext(memory))
    monkeypatch.setattr(application, "Session", lambda _: nullcontext(db))
    monkeypatch.setattr(agent, "Session", lambda _: nullcontext(db))
    return pet


@pytest.mark.parametrize("urgent", [False, True])
def test_only_the_delivered_question_qualifies_a_short_answer(db, pet, urgent):
    async def check():
        actions = iter([
            ("final_result", {"measurement_target": "chest_cm", "reply": "확인할게요.",
                              "safety": "urgent" if urgent else None}),
            ("record_pet_changes", {"changes": [
                {"kind": "chest_cm", "value": 38, "answers_current_measurement": True},
            ]}),
            ("final_result", {"reply": "확인했어요."}),
        ])

        def reply(messages, info):
            assert [t.name for t in info.function_tools] == ["record_pet_changes"]
            assert "search_products" not in info.instructions
            assert "product_ids" not in str(info.output_tools)
            return ModelResponse([ToolCallPart(*next(actions))])

        model = FunctionModel(reply)
        sid, first = await application.run_change_turn(pet.user_id, pet.id, None, "상담", model)
        assert ("동물병원" in first) == urgent
        assert ("가슴둘레" in first) != urgent
        _, second = await application.run_change_turn(pet.user_id, pet.id, sid, "38", model)
        chat = await conversation.load_chat(pet.user_id, pet.id, sid)
        assert [m.text for m in chat.visible_messages()] == ["상담", first, "38", second]
        assert service.effective_pet(db, pet.user_id, pet.id, sid).chest_cm == (
            None if urgent else 38
        )
        assert chat.metadata.get("asked_measurement") == ("chest_cm" if urgent else None)
        assert pet.chest_cm is None

    asyncio.run(check())


def test_shopping_alone_can_validate_a_search_without_change_state():
    context = agent.TurnContext(uuid4(), uuid4(), "콩이", "찾아줘", set(), {})
    turn = ShoppingTurn(context, agent.SearchState(), float("inf"))
    ctx = SimpleNamespace(deps=turn)
    result = asyncio.run(agent.tools.search_products(ctx, agent.SearchRequest()))
    assert result["missing"] == "search_target"


def test_shopping_alone_does_not_instruct_the_model_to_record_measurements():
    from pydantic_ai import Agent
    from pydantic_ai.models.test import TestModel

    from app.recommendations.io.model_input import shopping_capabilities
    from app.recommendations.policies.pet_changes.instructions import (
        ALLERGY_ACTIONS,
        MEASUREMENT_ACTIONS,
    )

    context = agent.TurnContext(uuid4(), uuid4(), "콩이", "상품 안내", set(), {})
    turn = ShoppingTurn(context, agent.SearchState(), 0)
    model = TestModel(call_tools=[])
    shopping = Agent(deps_type=ShoppingTurn, capabilities=shopping_capabilities(agent.tools))
    shopping.run_sync(context.message, deps=turn, model=model)

    request = model.last_model_request_parameters
    assert {tool.name for tool in request.function_tools} == {"search_products", "product_detail"}
    instructions = "\n".join(part.content for part in request.instruction_parts)
    assert MEASUREMENT_ACTIONS.strip() not in instructions
    assert ALLERGY_ACTIONS.strip() not in instructions


@pytest.mark.parametrize("correct_with_detail", [True, False])
def test_repeated_product_detail_does_not_exhaust_retries_during_change_validation(
    pet, correct_with_detail,
):
    product_id = str(uuid4())
    invalid = ToolCallPart("record_pet_changes", {"changes": [{"kind": "chest", "value": 38}]})
    corrected = ToolCallPart("record_pet_changes", {"changes": [
        {"kind": "chest_cm", "value": 38, "measured_today": True},
    ]})
    batches = [
        [invalid, ToolCallPart("product_detail", {"product_id": product_id})],
        [ToolCallPart("product_detail", {"product_id": product_id})],
    ]
    if correct_with_detail:
        batches[1].insert(0, corrected)
    else:
        batches.append([corrected])
    detail_results = []

    def respond(messages, info):
        detail_results.extend(
            part.content for part in messages[-1].parts
            if isinstance(part, ToolReturnPart) and part.tool_name == "product_detail"
        )
        if batches:
            return ModelResponse(batches.pop(0))
        return ModelResponse([ToolCallPart("final_result", {
            "action": "reply", "headline": "가슴둘레를 확인했어요.",
        })])

    async def check():
        payload = agent.ShoppingTurnRequest(
            pet_id=pet.id, message="오늘 가슴둘레 38cm야. 상세 보여줘",
        )
        answer = await agent.run_shopping_turn(pet.user_id, payload, model=FunctionModel(respond))
        restored = await agent.read_chat_session(pet.user_id, pet.id, answer.session_id)
        assert restored.measurements.chest_cm == 38

    asyncio.run(check())
    blocked = {"error": "변화 검증 후 상세 조회를 다시 요청하세요."}
    no_candidate = {"error": "최근 조회한 후보 ID를 확인하세요."}
    assert detail_results == [blocked, no_candidate if correct_with_detail else blocked]


def test_only_verified_change_invalidates_search_and_refreshes_preview(db, pet):
    profile = agent.get_pet(db, pet.user_id, pet.id)
    context = agent.TurnContext(pet.user_id, pet.id, pet.name, "38", set(), {}, session_pet=profile)
    previews = []
    turn = agent.ShoppingConversation(
        context, agent.SearchState(), 0, session_id=uuid4(), has_table_preview=True,
        publish_table=lambda t: previews.append((t.context.session_pet.chest_cm, set(t.items))),
    )
    turn.items["coat"] = turn.search
    turn.search.answer = agent.TurnDraft("예전 판정")
    turn.detail_ids.add(uuid4())
    call = SimpleNamespace(deps=turn)
    tools = shopping_change_tools(session_factory=lambda: agent.Session)
    invalid = ReportedChange(kind="chest_cm", value=38, answers_current_measurement=True)
    result = asyncio.run(tools.record_pet_changes(call, [invalid]))
    assert not result["applied"] and turn.answer and turn.items and turn.detail_ids
    assert previews == [(None, {"coat"})]

    verified = ReportedChange(kind="chest_cm", value=38, measured_today=True)
    asyncio.run(tools.record_pet_changes(call, [verified]))
    assert previews[-1] == (38, set())
    assert not turn.answer and not turn.items and not turn.detail_ids
    assert turn.applied_change_kinds == ("chest_cm",)
    assert [c.value for c in turn.change.changes] == [38]


def test_shopping_cannot_mutate_the_profile_used_to_validate_changes(db, pet):
    profile = agent.get_pet(db, pet.user_id, pet.id)
    context = agent.TurnContext(pet.user_id, pet.id, pet.name, "38", set(), {}, session_pet=profile)
    turn = agent.ShoppingConversation(context, agent.SearchState(), 0, session_id=uuid4())

    turn.context.session_pet.preferences.like.append("산책")
    assert not turn.change.session_pet.preferences.like

    tools = shopping_change_tools(session_factory=lambda: agent.Session)
    verified = ReportedChange(kind="chest_cm", value=38, measured_today=True)
    asyncio.run(tools.record_pet_changes(SimpleNamespace(deps=turn), [verified]))
    turn.context.session_pet.chest_cm = 42
    assert turn.change.session_pet.chest_cm == 38


def test_stock_entry_keeps_unknown_table_fields_out_of_the_new_offer(pet, monkeypatch):
    async def check():
        chat = await conversation.load_chat(pet.user_id, pet.id, None)
        unknown = {"future": {"note": "보존"}, "opened": True}
        await conversation.save_chat(chat, {"table": {**unknown, "selected": {}}})
        card = SimpleNamespace(
            product=SimpleNamespace(product_id=uuid4()), option=SimpleNamespace(option_id=uuid4()),
            checked_for=(),
        )
        monkeypatch.setattr(agent, "_read_stock_cards", lambda *_: [card])
        await agent.prepare_stock_chat(pet.user_id, pet.id, uuid4(), uuid4(), 1, chat.session_id)
        saved = await conversation.load_chat(pet.user_id, pet.id, chat.session_id)
        assert saved.metadata["table"] == unknown
        assert not saved.metadata["stock"]["opened"]

        payload = agent.ShoppingTurnRequest(
            pet_id=pet.id, session_id=chat.session_id, message="안녕",
        )
        model = FunctionModel(lambda *_: ModelResponse([
            ToolCallPart("final_result", {"action": "reply", "headline": "안녕하세요."}),
        ]))
        await agent.run_shopping_turn(pet.user_id, payload, model=model)
        saved = await conversation.load_chat(pet.user_id, pet.id, chat.session_id)
        assert saved.metadata["table"] == unknown

    asyncio.run(check())


@pytest.mark.parametrize("approved", [False, True])
def test_disable_shopping_then_reconnect_preserves_records_not_permissions(pet, approved):
    async def check():
        chat = await conversation.load_chat(pet.user_id, pet.id, None)
        target = (uuid4(), uuid4(), 4900)
        stock = agent.StockSearch(
            product_id=uuid4(), option_id=uuid4(), quantity=1, pending="replace",
            proposed=target, approved=target if approved else None,
            approval_id=uuid4() if approved else None, selected={"stock": [target[0]]},
        )
        evidence = "이전 조회의 판매자 문구"
        chat.conversation.messages.extend([
            ModelRequest([UserPromptPart("예전 쇼핑 요청")]),
            ModelResponse([ToolCallPart("product_detail", {"id": "old"}, tool_call_id="x")]),
            ModelRequest([ToolReturnPart("product_detail", evidence, tool_call_id="x")]),
        ])
        other = {"selections": ["유지"], "unknown": {"v": 7}}
        await conversation.save_chat(chat, {
            "stock": {**stock.model_dump(mode="json"), "future": "알 수 없는 이력"},
            "other": other, "asked_chest": True,
        })
        calls = []

        def record(messages, info):
            assert evidence not in str(messages) and "예전 쇼핑 요청" not in str(messages)
            assert "product_detail" not in str(info.function_tools)
            calls.append(1)
            if len(calls) == 1:
                assert "chest_cm" in str(messages)
                return ModelResponse([ToolCallPart("record_pet_changes", {"changes": [
                    {"kind": "chest_cm", "value": 38, "answers_current_measurement": True},
                ]})])
            assert any(isinstance(p, ToolReturnPart) for m in messages for p in m.parts)
            return ModelResponse([ToolCallPart("final_result", {"reply": "반영했어요."})])

        await application.run_change_turn(
            pet.user_id, pet.id, chat.session_id, "38", FunctionModel(record),
        )
        saved = await conversation.load_chat(pet.user_id, pet.id, chat.session_id)
        assert evidence in str(saved.conversation.messages)
        assert saved.metadata["stock"]["future"] == "알 수 없는 이력"
        assert saved.metadata["other"] == other
        assert not saved.metadata.get("asked_chest")
        restored = agent._load_journey(saved.metadata)
        assert restored.selected == stock.selected
        assert not restored.pending and not restored.proposed
        assert not restored.approved and not restored.approval_id
        revision = saved.conversation.revision
        confirmation = ReplacementConfirmation(
            source_product_id=stock.product_id, source_option_id=stock.option_id,
            product_id=target[0], option_id=target[1], quantity=1, unit_price=target[2],
            offer_revision=revision,
        )
        with pytest.raises(HTTPException) as error:
            agent.confirm_replacement(pet.id, restored, confirmation, revision, [], [])
        assert error.value.status_code == 409
        assert len(calls) == 2

        await agent.save_selections(pet.user_id, pet.id, chat.session_id, {})
        reopened = await conversation.load_chat(pet.user_id, pet.id, chat.session_id)
        assert reopened.metadata["stock"]["future"] == "알 수 없는 이력"
        assert reopened.metadata["other"] == other
        assert not reopened.metadata["stock"]["approval_id"]
        assert evidence in str(reopened.conversation.messages)

    asyncio.run(check())


def test_autosave_keeps_question_and_natural_reply_replaces_owned_state(pet, monkeypatch):
    async def check():
        chat = await conversation.load_chat(pet.user_id, pet.id, None)
        other = {"selection": ["남겨둘 선택"]}
        await conversation.save_chat(chat, {
            "other": other, "asked_chest": True, "table": {"future": "보존"},
        })
        monkeypatch.setattr(agent, "resolve_model", lambda: pytest.fail("직접 행동의 모델 호출"))
        await agent.save_selections(pet.user_id, pet.id, chat.session_id, {})
        saved = await conversation.load_chat(pet.user_id, pet.id, chat.session_id)
        assert not saved.visible_messages()
        assert saved.metadata["other"] == other and saved.metadata["asked_chest"]

        def reply(*_):
            return ModelResponse([ToolCallPart("final_result", {
                "action": "reply", "headline": "알겠어요.",
            })])

        await agent.run_shopping_turn(pet.user_id, agent.ShoppingTurnRequest(
            pet_id=pet.id, session_id=chat.session_id, message="나중에 잴게요",
        ), model=FunctionModel(reply))
        saved = await conversation.load_chat(pet.user_id, pet.id, chat.session_id)
        assert saved.metadata["other"] == other
        assert not set(saved.metadata) & {"asked_chest", "asked_measurement", "stock"}
        assert saved.metadata["table"] == {"future": "보존"}

    asyncio.run(check())


def test_unreadable_safety_limit_survives_other_work_and_blocks_shopping(pet):
    async def check():
        chat = await conversation.load_chat(pet.user_id, pet.id, None)
        unknown = {"future_restriction": "현재 해석 불가"}
        await conversation.save_chat(chat, {"ingredient_limits": unknown})

        def reply(*_):
            return ModelResponse([ToolCallPart("final_result", {"reply": "안내"})])

        await application.run_change_turn(
            pet.user_id, pet.id, chat.session_id, "안내", FunctionModel(reply),
        )
        with pytest.raises(ValidationError):
            await agent.save_selections(pet.user_id, pet.id, chat.session_id, {})
        saved = await conversation.load_chat(pet.user_id, pet.id, chat.session_id)
        assert saved.metadata["ingredient_limits"] == unknown

    asyncio.run(check())


def test_unrecognized_measurement_does_not_authorize_old_chest_answer():
    metadata = {"asked_chest": True, "asked_measurement": "future_measurement"}
    assert application.previous_measurement(metadata) is None


def test_change_question_survives_product_switch_but_a_stale_writer_cannot_restore_it(pet):
    async def check():
        def ask(*_):
            return ModelResponse([ToolCallPart("final_result", {"measurement_target": "neck_cm"})])

        sid, question = await application.run_change_turn(
            pet.user_id, pet.id, None, "목둘레를 재고 싶어요", FunctionModel(ask),
        )
        stale = await conversation.load_chat(pet.user_id, pet.id, sid)
        assert stale.metadata["asked_measurement"] == "neck_cm"
        calls = iter([
            ("record_pet_changes", {"changes": [
                {"kind": "neck_cm", "value": 25, "answers_current_measurement": True},
            ]}),
            ("final_result", {"action": "reply", "headline": "확인했어요."}),
        ])

        def respond(*_):
            return ModelResponse([ToolCallPart(*next(calls))])

        payload = agent.ShoppingTurnRequest(pet_id=pet.id, session_id=sid, message="25")
        answer = await agent.run_shopping_turn(pet.user_id, payload, model=FunctionModel(respond))
        with pytest.raises(ConversationConflict):
            await conversation.save_chat(stale, stale.metadata)

        restored = await agent.read_chat_session(pet.user_id, pet.id, sid)
        assert restored.measurements.neck_cm == 25
        assert [m.text for m in restored.messages] == [
            "목둘레를 재고 싶어요", question, "25", answer.reply,
        ]
        saved = await conversation.load_chat(pet.user_id, pet.id, sid)
        assert application.previous_measurement(saved.metadata) is None

    asyncio.run(check())
