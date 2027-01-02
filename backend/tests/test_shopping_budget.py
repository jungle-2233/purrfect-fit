import asyncio
from collections import Counter
from concurrent.futures import ThreadPoolExecutor
from contextlib import nullcontext
from contextvars import ContextVar
from threading import Event
from uuid import UUID

import pytest
from pydantic_ai.messages import ModelResponse, ToolCallPart
from pydantic_ai.models.function import FunctionModel
from sqlalchemy import func, select

from app.orders.models import Order
from app.pets.models import Pet
from app.products.models import Product, ProductOption, ProductSize
from app.recommendations import agent
from app.recommendations import ports as shopping_ports
from app.recommendations.io.chat_store import load_chat, store_turn
from app.recommendations.policies.search_conditions.scope import SearchScope
from app.recommendations.policies.shopping_table import budget_alternatives
from app.recommendations.policies.shopping_table.rows import ShoppingTable


@pytest.fixture
def budget_chat(client, db, monkeypatch):
    pet_id = UUID(client.post("/api/pets", json={"name": "콩이"}).json()["petId"])
    pet = db.get(Pet, pet_id)
    options = {}
    table = ShoppingTable(item_assignments_verified=True)
    for key, name, price, extra in (
        ("request:1", "예산용 담요", 18_000, 2_000),
        ("request:2", "예산용 식기", 15_000, 0),
    ):
        product = Product(
            name=name, brand="테스트", price=price, category="living", s3_key="test.png",
        )
        db.add(product)
        db.flush()
        option = ProductOption(
            product_id=product.id, name="선택 옵션", extra_price=extra, stock=5, sort_order=0,
        )
        db.add(option)
        options[key] = option
        table.searches[key] = SearchScope(
            category_code="living", query=name, budget=price,
        )
        table.candidates[key] = [product.id]
    db.flush()

    async def open_shopping_session():
        chat = await load_chat(pet.user_id, pet.id, None)
        await store_turn(
            chat, "담요랑 식기 찾아줘", "상품을 찾았어요.",
            {"table": table.model_dump(mode="json")},
        )
        return chat.session_id

    session_id = asyncio.run(open_shopping_session())
    monkeypatch.setattr(agent, "Session", lambda _: nullcontext(db))
    monkeypatch.setattr(
        agent, "resolve_model", lambda: pytest.fail("합계 확인은 모델을 부르지 않는다"),
    )
    payload = {
        "petId": str(pet_id),
        "selections": {key: [str(option.product_id)] for key, option in options.items()},
        "budgetSelection": {
            "targetAmount": 50_000,
            "lines": [
                {"key": key, "productId": str(option.product_id), "optionId": str(option.id),
                 "quantity": quantity}
                for (key, option), quantity in zip(options.items(), (2, 1), strict=True)
            ],
        },
    }
    return f"/api/pet-agent/sessions/{session_id}", payload, options


def test_shopping_budget_uses_latest_selected_option_prices(client, db, budget_chat):
    path, payload, options = budget_chat
    before = client.get(path, params={"petId": payload["petId"]}).json()
    saved = client.put(f"{path}/selections", json=payload)
    assert saved.is_success, saved.text
    assert saved.json().get("budgetSummary") == {
        **payload["budgetSelection"], "subtotal": 55_000, "overBy": 5_000,
    }

    options["request:1"].extra_price = 2_500
    db.flush()
    restored = client.get(path, params={"petId": payload["petId"]})
    assert restored.is_success, restored.text
    assert restored.json()["budgetSummary"] == {
        **payload["budgetSelection"], "subtotal": 56_000, "overBy": 6_000,
    }
    assert restored.json()["messages"] == before["messages"]
    assert db.scalar(select(func.count()).select_from(Order)) == 0


def test_legacy_selection_keeps_details_only_for_remaining_products(client, budget_chat):
    path, payload, _ = budget_chat
    assert client.put(f"{path}/selections", json=payload).is_success
    pet_id = payload["petId"]
    blanket = payload["selections"]["request:1"]
    existing_only = client.put(f"{path}/selections", json={
        "petId": pet_id, "selections": {"request:1": blanket},
    })
    assert existing_only.is_success, existing_only.text
    assert existing_only.json().get("budgetSummary") == {
        "targetAmount": 50_000, "lines": payload["budgetSelection"]["lines"][:1],
        "subtotal": 40_000, "overBy": 0,
    }

    restored_picks = client.put(f"{path}/selections", json={
        "petId": pet_id, "selections": payload["selections"],
    })
    assert restored_picks.is_success, restored_picks.text
    assert restored_picks.json()["budgetSummary"]["subtotal"] is None
    assert restored_picks.json()["budgetSummary"]["overBy"] is None
    assert {row["key"]: row["selectedIds"] for row in restored_picks.json()["table"]} == (
        payload["selections"]
    )


def test_wrong_product_option_does_not_replace_saved_budget(client, budget_chat):
    path, payload, options = budget_chat
    assert client.put(f"{path}/selections", json=payload).is_success
    payload["budgetSelection"]["targetAmount"] = 10_000
    payload["budgetSelection"]["lines"][0]["optionId"] = str(options["request:2"].id)
    rejected = client.put(f"{path}/selections", json=payload)
    assert rejected.status_code == 409, rejected.text
    restored = client.get(path, params={"petId": payload["petId"]}).json()
    assert restored["budgetSummary"]["targetAmount"] == 50_000
    assert restored["budgetSummary"]["subtotal"] == 55_000


def test_budget_keeps_selection_when_only_the_selected_option_runs_short(client, db, budget_chat):
    path, payload, options = budget_chat
    assert client.put(f"{path}/selections", json=payload).is_success
    options["request:1"].stock = 1
    db.flush()

    restored = client.get(path, params={"petId": payload["petId"]})
    assert restored.is_success, restored.text
    assert restored.json()["budgetSummary"] == {
        **payload["budgetSelection"], "subtotal": None, "overBy": None,
    }
    assert {row["key"]: row["selectedIds"] for row in restored.json()["table"]} == (
        payload["selections"]
    )


@pytest.mark.parametrize("unavailable", ["sold_out", "over_item_limit"])
def test_budget_restore_does_not_confirm_partial_total_when_a_selection_is_unavailable(
    client, db, budget_chat, unavailable,
):
    path, payload, options = budget_chat
    saved = client.put(f"{path}/selections", json=payload)
    assert saved.is_success, saved.text
    assert saved.json()["budgetSummary"]["subtotal"] == 55_000

    option = options["request:1"]
    product = db.get(Product, option.product_id)
    if unavailable == "sold_out":
        option.stock = 0
    else:
        product.price += 1_000
    db.flush()

    pet = {"petId": payload["petId"]}
    restored = client.get(path, params=pet)
    assert restored.is_success, restored.text
    assert restored.json()["budgetSummary"] == {
        **payload["budgetSelection"], "subtotal": None, "overBy": None,
    }

    deselected = client.put(f"{path}/selections", json={
        **pet, "selections": {"request:2": payload["selections"]["request:2"]},
    })
    assert deselected.is_success, deselected.text
    expected = {
        "targetAmount": 50_000, "lines": payload["budgetSelection"]["lines"][1:],
        "subtotal": 15_000, "overBy": 0,
    }
    assert deselected.json()["budgetSummary"] == expected
    assert client.get(path, params=pet).json()["budgetSummary"] == expected


@pytest.mark.parametrize("unavailable", ["sold_out", "over_item_limit"])
def test_id_only_save_preserves_requested_budget_scope_for_unavailable_selection(
    client, db, budget_chat, unavailable,
):
    path, payload, options = budget_chat
    saved = client.put(f"{path}/selections", json=payload)
    assert saved.is_success, saved.text

    option = options["request:1"]
    product = db.get(Product, option.product_id)
    if unavailable == "sold_out":
        option.stock = 0
    else:
        product.price += 1_000
    db.flush()

    pet = {"petId": payload["petId"]}
    unchanged = client.put(f"{path}/selections", json={**pet, "selections": payload["selections"]})
    assert unchanged.is_success, unchanged.text
    expected = {**payload["budgetSelection"], "subtotal": None, "overBy": None}
    assert unchanged.json()["budgetSummary"] == expected
    assert {row["key"]: row["selectedIds"] for row in unchanged.json()["table"]}["request:1"] == []
    assert client.get(path, params=pet).json()["budgetSummary"] == expected

    deselected = client.put(f"{path}/selections", json={
        **pet, "selections": {"request:2": payload["selections"]["request:2"]},
    })
    assert deselected.is_success, deselected.text
    remaining = {
        "targetAmount": 50_000, "lines": payload["budgetSelection"]["lines"][1:],
        "subtotal": 15_000, "overBy": 0,
    }
    assert deselected.json()["budgetSummary"] == remaining
    assert client.get(path, params=pet).json()["budgetSummary"] == remaining


def test_turn_selection_drops_only_the_changed_line_from_saved_budget(client, budget_chat):
    path, payload, _ = budget_chat
    assert client.put(f"{path}/selections", json=payload).is_success
    turn = client.post("/api/pet-agent/turns", json={
        "petId": payload["petId"], "sessionId": path.split("/")[-1], "message": "담요 선택 해제",
        "selection": {"key": "request:1", "productId": None},
    })
    assert turn.is_success, turn.text

    restored = client.get(path, params={"petId": payload["petId"]})
    assert restored.is_success, restored.text
    assert restored.json()["budgetSummary"] == {
        "targetAmount": 50_000, "lines": payload["budgetSelection"]["lines"][1:],
        "subtotal": 15_000, "overBy": 0,
    }


@pytest.mark.parametrize("turn_kind", ["reply", "select_other", "deselect_unavailable", "clear"])
def test_turn_save_only_drops_budget_lines_on_explicit_deselection(
    client, db, budget_chat, monkeypatch, turn_kind,
):
    path, payload, options = budget_chat
    saved = client.put(f"{path}/selections", json=payload)
    assert saved.is_success, saved.text
    options["request:1"].stock = 0
    db.flush()

    def reply_only(messages, info):
        return ModelResponse(parts=[ToolCallPart(info.output_tools[0].name, {
            "action": "reply", "reply": "확인했어요.",
        })])

    monkeypatch.setattr(agent, "resolve_model", lambda: (FunctionModel(reply_only), "test"))
    pet = {"petId": payload["petId"]}
    body = {**pet, "sessionId": path.split("/")[-1], "message": "확인해 줘"}
    if turn_kind == "select_other":
        body["selection"] = {"key": "request:2", "productId": payload["selections"]["request:2"][0]}
    elif turn_kind == "deselect_unavailable":
        body["selection"] = {"key": "request:1", "productId": None}
    elif turn_kind == "clear":
        body["selections"] = {}
    turn = client.post("/api/pet-agent/turns", json=body)
    assert turn.is_success, turn.text
    assert {row["key"]: row["selectedIds"] for row in turn.json()["table"]}["request:1"] == []

    restored = client.get(path, params=pet)
    assert restored.is_success, restored.text
    lines = payload["budgetSelection"]["lines"]
    if turn_kind == "deselect_unavailable":
        expected = {"lines": lines[1:], "subtotal": 15_000, "overBy": 0}
    elif turn_kind == "clear":
        expected = {"lines": [], "subtotal": 0, "overBy": 0}
    else:
        expected = {"lines": lines, "subtotal": None, "overBy": None}
    assert restored.json()["budgetSummary"] == {"targetAmount": 50_000, **expected}


def test_budget_survives_reply_before_any_shopping_search(client, db, monkeypatch):
    pet_id = client.post("/api/pets", json={"name": "콩이"}).json()["petId"]

    def reply_without_search(messages, info):
        return ModelResponse(parts=[ToolCallPart(info.output_tools[0].name, {
            "action": "reply", "reply": "필요하실 때 말씀해 주세요.",
        })])

    monkeypatch.setattr(agent, "Session", lambda _: nullcontext(db))
    monkeypatch.setattr(
        agent, "resolve_model", lambda: (FunctionModel(reply_without_search), "test"),
    )
    first = client.post("/api/pet-agent/turns", json={"petId": pet_id, "message": "안녕"})
    assert first.is_success, first.text
    session_id = first.json()["sessionId"]
    path = f"/api/pet-agent/sessions/{session_id}"
    saved = client.put(f"{path}/selections", json={
        "petId": pet_id, "selections": {}, "budgetSelection": {"targetAmount": 50_000, "lines": []},
    })
    assert saved.is_success, saved.text
    follow_up = client.post("/api/pet-agent/turns", json={
        "petId": pet_id, "sessionId": session_id, "message": "고마워",
    })
    assert follow_up.is_success, follow_up.text

    restored = client.get(path, params={"petId": pet_id})
    assert restored.is_success, restored.text
    assert restored.json()["budgetSummary"] == {
        "targetAmount": 50_000, "lines": [], "subtotal": 0, "overBy": 0,
    }


def test_remaining_budget_prices_only_fixed_lines_without_changing_selections(
    client, db, budget_chat,
):
    path, payload, options = budget_chat
    fixed = payload["budgetSelection"]["lines"][:1]
    payload["budgetSelection"]["lines"] = fixed
    saved = client.put(f"{path}/selections", json=payload)
    assert saved.is_success, saved.text
    assert saved.json()["budgetSummary"]["subtotal"] is None

    pet = {"petId": payload["petId"]}
    before = client.get(path, params=pet).json()
    preview = client.post(f"{path}/budget-adjustment/preview", json={**pet, "fixedLines": fixed})
    assert preview.is_success, preview.text
    assert preview.json() == {
        "targetAmount": 50_000, "fixedSubtotal": 40_000,
        "remainingAmount": 10_000, "fixedOverBy": 0,
    }
    assert client.get(path, params=pet).json() == before
    assert db.scalar(select(func.count()).select_from(Order)) == 0

    options["request:1"].extra_price = 2_500
    db.flush()
    refreshed = client.post(f"{path}/budget-adjustment/preview", json={**pet, "fixedLines": fixed})
    assert refreshed.is_success, refreshed.text
    assert refreshed.json()["remainingAmount"] == 9_000


def test_fixed_choices_over_budget_return_shortfall(client, budget_chat):
    path, payload, _ = budget_chat
    payload["budgetSelection"]["targetAmount"] = 35_000
    saved = client.put(f"{path}/selections", json=payload)
    assert saved.is_success, saved.text
    preview = client.post(f"{path}/budget-adjustment/preview", json={
        "petId": payload["petId"], "fixedLines": payload["budgetSelection"]["lines"][:1],
    })
    assert preview.is_success, preview.text
    assert preview.json() == {
        "targetAmount": 35_000, "fixedSubtotal": 40_000,
        "remainingAmount": 0, "fixedOverBy": 5_000,
    }


@pytest.mark.parametrize("change", ["quantity", "stock", "deselected"])
def test_unconfirmed_fixed_line_leaves_remaining_budget_unknown(client, db, budget_chat, change):
    path, payload, options = budget_chat
    saved = client.put(f"{path}/selections", json=payload)
    assert saved.is_success, saved.text
    [fixed] = payload["budgetSelection"]["lines"][:1]
    if change == "quantity":
        fixed["quantity"] = 1
    elif change == "stock":
        options["request:1"].stock = 1
        db.flush()
    else:
        saved = client.put(f"{path}/selections", json={
            "petId": payload["petId"],
            "selections": {"request:2": payload["selections"]["request:2"]},
        })
        assert saved.is_success, saved.text

    preview = client.post(f"{path}/budget-adjustment/preview", json={
        "petId": payload["petId"], "fixedLines": [fixed],
    })
    assert preview.is_success, preview.text
    assert preview.json() == {
        "targetAmount": 50_000, "fixedSubtotal": None,
        "remainingAmount": None, "fixedOverBy": None,
    }


def test_missing_target_and_empty_fixed_scope_have_different_meanings(client, budget_chat):
    path, payload, _ = budget_chat
    [fixed] = payload["budgetSelection"]["lines"][:1]
    pet = {"petId": payload["petId"]}
    without_target = {
        **payload, "budgetSelection": {**payload["budgetSelection"], "targetAmount": None},
    }
    assert client.put(f"{path}/selections", json=without_target).is_success
    preview = client.post(f"{path}/budget-adjustment/preview", json={**pet, "fixedLines": [fixed]})
    assert preview.is_success, preview.text
    assert preview.json() == {
        "targetAmount": None, "fixedSubtotal": 40_000,
        "remainingAmount": None, "fixedOverBy": None,
    }

    assert client.put(f"{path}/selections", json=payload).is_success
    preview = client.post(f"{path}/budget-adjustment/preview", json={**pet, "fixedLines": []})
    assert preview.is_success, preview.text
    assert preview.json() == {
        "targetAmount": 50_000, "fixedSubtotal": 0,
        "remainingAmount": 50_000, "fixedOverBy": 0,
    }


def test_budget_preview_rejects_duplicate_fixed_lines_and_an_unrelated_pet(client, budget_chat):
    path, payload, _ = budget_chat
    assert client.put(f"{path}/selections", json=payload).is_success
    [fixed] = payload["budgetSelection"]["lines"][:1]
    duplicate = client.post(f"{path}/budget-adjustment/preview", json={
        "petId": payload["petId"], "fixedLines": [fixed, fixed],
    })
    assert duplicate.status_code == 422, duplicate.text
    other_pet = client.post("/api/pets", json={"name": "밤이"}).json()["petId"]
    forbidden = client.post(f"{path}/budget-adjustment/preview", json={
        "petId": other_pet, "fixedLines": [fixed],
    })
    assert forbidden.status_code == 404, forbidden.text


@pytest.fixture
def alternatives_chat(client, db, monkeypatch):
    pet = db.get(Pet, UUID(client.post("/api/pets", json={"name": "콩이"}).json()["petId"]))
    pet.neck_cm, pet.chest_cm, pet.back_cm = 25, 40, 27

    def add_product(name, price, *, fitted=False):
        product = Product(
            name=name, price=price, category="clothes" if fitted else "living",
            brand="테스트", s3_key="test.png", size_measure_type="garment" if fitted else None,
        )
        db.add(product)
        db.flush()
        size = None
        if fitted:
            size = ProductSize(product_id=product.id, size_label="M", neck_cm=28,
                               chest_cm=42, back_cm=29, sort_order=0)
            db.add(size)
            db.flush()
        option = ProductOption(product_id=product.id, size_id=size.id if size else None,
                               name="기본", stock=5, sort_order=0)
        db.add(option)
        db.flush()
        return option

    fixed = add_product("예산 패딩", 35_000)
    original = add_product("예산 조끼 원안", 4_500, fitted=True)
    original.extra_price = 7_500
    same_product = ProductOption(product_id=original.product_id, size_id=original.size_id,
                                 name="다른 색상", extra_price=500, stock=5, sort_order=1)
    wrong_size = ProductSize(product_id=original.product_id, size_label="XS", neck_cm=20,
                             chest_cm=30, back_cm=20, sort_order=1)
    db.add_all([same_product, wrong_size])
    db.flush()
    db.add(ProductOption(product_id=original.product_id, size_id=wrong_size.id,
                         name="XS", stock=5, sort_order=2))
    other_product = add_product("예산 조끼 대안", 3_000, fitted=True)
    other_product.stock = 2  # 두 행에서는 살 수 있지만 1개와 2개를 함께 쓰면 부족하다.
    add_product("예산 조끼 표에 없는 상품", 100, fitted=True)
    last = add_product("예산 조끼 여벌 원안", 5_000, fitted=True)
    last_alternative = add_product("예산 조끼 여벌 대안", 3_000, fitted=True)

    originals = [fixed, original, last]
    keys = ["padding", "vest", "spare"]
    table = ShoppingTable(
        item_assignments_verified=True,
        searches={
            "padding": SearchScope(category_code="living", query="예산 패딩"),
            "vest": SearchScope(category_code="clothes", query="예산 조끼", budget=5_000),
            "spare": SearchScope(category_code="clothes", query="예산 조끼"),
        },
        candidates={"padding": [fixed.product_id],
                    "vest": [original.product_id, other_product.product_id],
                    "spare": [last.product_id, other_product.product_id,
                              last_alternative.product_id]},
    )

    async def open_session():
        chat = await load_chat(pet.user_id, pet.id, None)
        await store_turn(chat, "준비물 찾아줘", "상품을 찾았어요.", {
            "table": table.model_dump(mode="json"),
        })
        return chat.session_id

    session_id = asyncio.run(open_session())
    monkeypatch.setattr(agent, "Session", lambda _: nullcontext(db))
    monkeypatch.setattr(
        agent, "resolve_model", lambda: pytest.fail("대안 검증은 모델 없이 실행한다"),
    )
    payload = {
        "petId": str(pet.id),
        "selections": {key: [str(option.product_id)]
                       for key, option in zip(keys, originals, strict=True)},
        "budgetSelection": {"targetAmount": 50_000, "lines": [
            {"key": key, "productId": str(option.product_id),
             "optionId": str(option.id), "quantity": quantity}
            for key, option, quantity in zip(keys, originals, (1, 1, 2), strict=True)
        ]},
    }
    path = f"/api/pet-agent/sessions/{session_id}"
    return path, payload, same_product, other_product, last_alternative


@pytest.mark.parametrize(("target", "stage", "total"), [
    (50_000, "same_product_option", 50_000),
    (48_000, "one_item", 48_000),
    (44_000, "multiple_items", 44_000),
])
def test_budget_alternatives_prioritize_minimal_change(
    client, db, alternatives_chat, target, stage, total,
):
    path, payload, same_product, other_product, spare_alternative = alternatives_chat
    payload["budgetSelection"]["targetAmount"] = target
    saved = client.put(f"{path}/selections", json=payload)
    assert saved.is_success, saved.text
    pet = {"petId": payload["petId"]}
    [fixed, _, spare] = payload["budgetSelection"]["lines"]
    before = client.get(path, params=pet).json()

    response = client.post(f"{path}/budget-adjustment/alternatives", json={
        **pet, "fixedLines": [fixed], "adjustableItemKeys": ["vest", "spare"],
    })
    assert response.is_success, response.text
    result = response.json()
    assert result["status"] == "proposed"
    assert result["fixedSubtotal"] == 35_000
    assert result["currentSubtotal"] == 57_000
    proposal = result["proposal"]
    assert (proposal["stage"], proposal["subtotal"]) == (stage, total)
    assert proposal["lines"][0] == fixed
    assert proposal["lines"][1]["optionId"] == str(
        same_product.id if stage == "same_product_option" else other_product.id
    )
    assert proposal["lines"][2]["optionId"] == (
        str(spare_alternative.id) if stage == "multiple_items" else spare["optionId"]
    )
    assert proposal["lines"][2]["quantity"] == 2
    assert client.get(path, params=pet).json() == before
    assert db.scalar(select(func.count()).select_from(Order)) == 0


@pytest.mark.parametrize(("target", "allowed", "status", "shortfall"), [
    (43_000, ["vest", "spare"], "not_found", 1_000),
    (43_000, ["spare"], "not_found", 10_000),
    (57_000, ["vest", "spare"], "within_budget", None),
    (50_000, ["unknown"], "unconfirmed", None),
])
def test_budget_alternatives_distinguish_no_solution_from_unknown(
    client, alternatives_chat, target, allowed, status, shortfall,
):
    path, payload, *_ = alternatives_chat
    payload["budgetSelection"]["targetAmount"] = target
    assert client.put(f"{path}/selections", json=payload).is_success
    response = client.post(f"{path}/budget-adjustment/alternatives", json={
        "petId": payload["petId"], "fixedLines": [], "adjustableItemKeys": allowed,
    })
    assert response.is_success, response.text
    assert response.json()["status"] == status
    assert response.json()["minimumShortfall"] == shortfall
    assert response.json()["proposal"] is None


def test_explicit_fixed_option_is_preserved_even_in_an_adjustable_item(client, alternatives_chat):
    path, payload, *_ = alternatives_chat
    saved = client.put(f"{path}/selections", json=payload)
    assert saved.is_success, saved.text
    fixed_vest = payload["budgetSelection"]["lines"][1]
    response = client.post(f"{path}/budget-adjustment/alternatives", json={
        "petId": payload["petId"], "fixedLines": [fixed_vest],
        "adjustableItemKeys": ["vest", "spare"],
    })
    assert response.is_success, response.text
    assert response.json()["fixedSubtotal"] == 47_000
    assert response.json()["status"] == "not_found"
    assert response.json()["minimumShortfall"] == 3_000


def test_legacy_id_only_choice_cannot_be_used_to_propose_a_combination(client, alternatives_chat):
    path, payload, *_ = alternatives_chat
    payload["budgetSelection"]["lines"].pop()
    saved = client.put(f"{path}/selections", json=payload)
    assert saved.is_success, saved.text
    response = client.post(f"{path}/budget-adjustment/alternatives", json={
        "petId": payload["petId"], "fixedLines": [], "adjustableItemKeys": ["vest"],
    })
    assert response.is_success, response.text
    assert response.json()["status"] == "unconfirmed"
    assert response.json()["proposal"] is None


@pytest.mark.parametrize("edit", ["replace", "explicitly_fixed", "legacy", "stock_changed"])
def test_budget_alternatives_continue_with_latest_saved_choice(
    client, db, alternatives_chat, monkeypatch, edit,
):
    path, payload, _, other_product, spare_alternative = alternatives_chat
    payload["budgetSelection"]["targetAmount"] = 46_000
    assert client.put(f"{path}/selections", json=payload).is_success
    old_vest = payload["budgetSelection"]["lines"][1]
    spare = payload["budgetSelection"]["lines"][2]
    request = {
        "petId": payload["petId"],
        "fixedLines": [old_vest] if edit == "explicitly_fixed" else [],
        "adjustableItemKeys": ["vest", "spare"],
    }

    computed, resume = Event(), Event()
    evaluating = ContextVar("evaluating_budget_alternatives", default=False)
    size_calls = Counter()
    read_alternatives = budget_alternatives.read_budget_alternatives
    judge_size = shopping_ports.judge_size_via_service

    def pause_after_first_calculation(*args, **kwargs):
        token = evaluating.set(True)
        try:
            result = read_alternatives(*args, **kwargs)
        finally:
            evaluating.reset(token)
        if not computed.is_set():
            computed.set()
            assert resume.wait(10)
        return result

    def count_alternative_size_checks(record, *args, **kwargs):
        if evaluating.get():
            size_calls[record.detail.product_id] += 1
        return judge_size(record, *args, **kwargs)

    monkeypatch.setattr(
        budget_alternatives, "read_budget_alternatives", pause_after_first_calculation,
    )
    monkeypatch.setattr(shopping_ports, "judge_size_via_service", count_alternative_size_checks)
    with ThreadPoolExecutor(max_workers=1) as executor:
        pending = executor.submit(
            client.post, f"{path}/budget-adjustment/alternatives", json=request,
        )
        try:
            assert computed.wait(10)
            latest_vest = {**old_vest, "productId": str(other_product.product_id),
                           "optionId": str(other_product.id)}
            payload["selections"]["vest"] = [latest_vest["productId"]]
            payload["budgetSelection"]["lines"][1] = latest_vest
            if edit == "stock_changed":
                spare_alternative.stock = 0
                db.flush()
            if edit == "legacy":
                del payload["budgetSelection"]
            saved = client.put(f"{path}/selections", json=payload)
            assert saved.is_success, saved.text
        finally:
            resume.set()
        response = pending.result(timeout=10)

    if edit in ("explicitly_fixed", "legacy"):
        assert response.status_code == 409, response.text
    else:
        assert response.is_success, response.text
        result = response.json()
        assert result["fixedSubtotal"] == 38_000
        assert result["currentSubtotal"] == 48_000
        assert size_calls[UUID(spare["productId"])] == 1
        if edit == "stock_changed":
            assert result["status"] == "not_found"
            assert result["proposal"] is None
            assert result["minimumShortfall"] == 2_000
            assert size_calls[spare_alternative.product_id] == 2
        else:
            assert result["proposal"]["stage"] == "one_item"
            assert result["proposal"]["lines"][1] == latest_vest
            assert result["proposal"]["lines"][2]["optionId"] == str(spare_alternative.id)
            assert size_calls[spare_alternative.product_id] == 1

    restored = client.get(path, params={"petId": payload["petId"]}).json()
    assert {row["key"]: row["selectedIds"] for row in restored["table"]} == payload["selections"]
    if edit == "legacy":
        assert restored["budgetSummary"]["subtotal"] is None
    else:
        assert restored["budgetSummary"]["lines"] == payload["budgetSelection"]["lines"]
