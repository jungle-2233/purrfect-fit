import asyncio
from contextlib import nullcontext
from dataclasses import replace
from uuid import UUID, uuid4

import pytest
from fastapi.testclient import TestClient
from pydantic_ai.conversation_store import ConversationConflict
from pydantic_ai.models.test import TestModel
from sqlalchemy import event, select, update

from app.auth.security import create_access_token
from app.codes.seed import sync_codes
from app.main import app
from app.orders.models import Order, OrderItem
from app.pets.models import Pet, PetAllergy
from app.pets.schemas import Allergy, PetRead, Preferences
from app.pets.service import get_pet
from app.product_models.models import ProductModel
from app.products.aliases import sync_aliases
from app.products.models import (
    Product,
    ProductIngredient,
    ProductOption,
    ProductSize,
)
from app.products.schemas import Ingredient, Option, ProductDetail, Size
from app.recommendations import agent, chat_store
from app.recommendations.ports import (
    AllergyResult,
    DomainPorts,
    ProductRecord,
    PurchaseResult,
    ReviewResult,
    SizeResult,
    compute_bayesian_score,
    judge_recommendation_allergy,
    judge_size_via_service,
)
from app.recommendations.schemas import EvaluateRequest, RecommendationResultView
from app.recommendations.service import evaluate_clothing_turn, evaluate_products
from app.reviews.models import Review, ReviewSummary
from app.users.models import User


def _make_pet(**overrides: object) -> PetRead:
    defaults: dict[str, object] = {
        "pet_id": uuid4(),
        "name": "콩이",
        "weight_kg": 4.2,
        "neck_cm": 24.0,
        "chest_cm": 36.0,
        "back_cm": 28.0,
        "allergy_status": "has",
        "allergies": [Allergy(code="chicken", name="닭")],
        "preferences": Preferences(like=[], dislike=[]),
    }
    defaults.update(overrides)
    return PetRead(**defaults)


def _make_record(
    *,
    name: str = "테스트 상품",
    category: str = "clothes",
    category_detail: str | None = None,
    price: int = 20000,
    is_sold_out: bool = False,
    tags: list[str] | None = None,
    sizes: list[Size] | None = None,
    options: list[Option] | None = None,
    ingredients: list[Ingredient] | None = None,
    raw_ingredients: str | None = None,
    is_stretchy: bool | None = False,
    size_measure_type: str | None = "garment",
) -> ProductRecord:
    detail = ProductDetail(
        product_id=uuid4(),
        name=name,
        brand="브랜드",
        category=category,
        price=price,
        image_url="/media/test.png",
        is_sold_out=is_sold_out,
        sizes=sizes or [],
        options=options or [],
        ingredients=ingredients or [],
        raw_ingredients=raw_ingredients,
        raw_materials=None,
        tags=tags or [],
        description=None,
        is_stretchy=is_stretchy,
        size_measure_type=size_measure_type,  # type: ignore[arg-type]
    )
    return ProductRecord(detail=detail, category_detail=category_detail)


def _make_size(
    *,
    label: str = "M",
    neck_cm: float = 26.0,
    chest_cm: float = 40.0,
    back_cm: float = 30.0,
) -> Size:
    return Size(
        size_id=uuid4(),
        size_label=label,
        neck_min_cm=None,
        neck_cm=neck_cm,
        chest_min_cm=None,
        chest_cm=chest_cm,
        back_min_cm=None,
        back_cm=back_cm,
        sleeve_cm=None,
        width_cm=None,
    )


def _stub_ports(
    *,
    size_map: dict[UUID, SizeResult] | None = None,
    allergy_map: dict[UUID, AllergyResult] | None = None,
    review_map: dict[UUID, ReviewResult] | None = None,
    purchase_map: dict[UUID, PurchaseResult] | None = None,
) -> DomainPorts:
    return DomainPorts(
        judge_size=lambda rec, pet: (size_map or {}).get(
            rec.detail.product_id, SizeResult(status="not_applicable")
        ),
        judge_allergy=lambda rec, pet, extra: (allergy_map or {}).get(
            rec.detail.product_id, AllergyResult(status="not_applicable")
        ),
        read_reviews=lambda rec, pet: (review_map or {}).get(
            rec.detail.product_id,
            ReviewResult(
                sample_count=0,
                good_count=0,
                satisfaction_rate=None,
                ranking_score=None,
                is_insufficient=True,
            ),
        ),
        read_purchase=lambda rec: (purchase_map or {}).get(
            rec.detail.product_id,
            PurchaseResult(is_purchased=False, is_consumable=False),
        ),
    )


def test_bayesian_score_prevents_small_sample_3_of_3_beating_27_of_30() -> None:
    score_small = compute_bayesian_score(3, 3)
    score_large = compute_bayesian_score(27, 30)

    assert score_small is not None and score_large is not None
    assert score_large > score_small
    assert compute_bayesian_score(2, 2) is None


def test_size_and_allergy_applicability_rules() -> None:
    pet = _make_pet()
    shoe = _make_record(name="눈길 미끄럼 방지 강아지 신발", category="clothes")
    toy = _make_record(name="노즈워크 인형", category="toy")
    vest = _make_record(name="패딩 조끼", category="clothes", sizes=[_make_size()])
    health = _make_record(name="관절 영양제", category="health")

    assert judge_size_via_service(shoe, pet).status == "not_applicable"
    assert judge_size_via_service(toy, pet).status == "not_applicable"
    assert judge_size_via_service(vest, pet).status == "fit"
    assert judge_recommendation_allergy(toy, pet, [], {}).status == "not_applicable"
    assert judge_recommendation_allergy(health, pet, [], {}).status == "unknown"


@pytest.mark.parametrize(
    ("large_stock", "link_small", "bucket", "label"),
    [(5, True, "recommended", "L"), (0, True, "needs_check", "M"),
     (0, False, "needs_check", "M")],
)
def test_clothing_turn_uses_fit_sizes_and_linked_stock(large_stock, link_small, bucket, label):
    small = _make_size(label="M")
    large = _make_size(label="L", chest_cm=42)
    unfit = _make_size(label="S", chest_cm=33)
    options = [
        Option(option_id=uuid4(), size_id=unfit.size_id, name="S", extra_price=0, stock=5),
        Option(
            option_id=uuid4(), size_id=large.size_id, name="L", extra_price=0, stock=large_stock
        ),
    ]
    if link_small:
        options.append(
            Option(option_id=uuid4(), size_id=small.size_id, name="M", extra_price=0, stock=0)
        )
    record = _make_record(sizes=[unfit, small, large], options=options, tags=["walking"])
    unrelated = _make_record(sizes=[large], options=options)
    result = evaluate_products(
        products=[record, unrelated],
        pet=_make_pet(),
        ports=replace(
            _stub_ports(),
            judge_size=lambda rec, pet: judge_size_via_service(
                rec, pet, check_purchase_option=True
            ),
        ),
        clothing_purpose="walking",
    )
    [item] = getattr(result, bucket)
    assert item.size.recommended_size_label == label
    assert item.product_id == record.detail.product_id
    assert not result.excluded
    if bucket == "needs_check":
        assert result.blocked_by_reason and item.needs_check_action
        assert ("연결" if not link_small else "품절") in item.reasons[0]


def test_chat_turn_requires_authentication() -> None:
    response = TestClient(app).post(
        "/api/pet-agent/turns", json={"petId": str(uuid4()), "message": "산책 옷 찾아줘"}
    )
    assert response.status_code == 401


def test_walking_turn_does_not_return_general_clothes_if_no_walking_tag() -> None:
    size = _make_size()
    option = Option(option_id=uuid4(), size_id=size.size_id, name="M", extra_price=0, stock=5)
    result = evaluate_products(
        products=[_make_record(sizes=[size], options=[option])],
        pet=_make_pet(),
        ports=replace(
            _stub_ports(),
            judge_size=lambda rec, pet: judge_size_via_service(
                rec, pet, check_purchase_option=True
            ),
        ),
        clothing_purpose="walking",
    )

    assert not (result.recommended or result.needs_check or result.excluded)
    assert result.blocked_by_reason == "산책 용도가 확인된 옷을 찾지 못했어요."


def test_chat_turn_evaluates_only_supported_interpretation(client, db, monkeypatch):
    pet = client.post(
        "/api/pets",
        json={
            "name": "콩이", "neckCm": 24, "chestCm": 36, "backCm": 28, "allergyStatus": "none",
        },
    ).json()
    pet_id = pet["petId"]
    product = Product(
        name="산책 판정검증전용 옷", brand="A", category="clothes", price=29000,
        s3_key="products/test.png", tags=["walking"], is_stretchy=False,
        size_measure_type="garment", is_active=True,
    )
    db.add(product)
    db.flush()
    medium = ProductSize(
        product_id=product.id, size_label="M", sort_order=0, neck_cm=26, chest_cm=40, back_cm=30
    )
    large = ProductSize(
        product_id=product.id, size_label="L", sort_order=1, neck_cm=27, chest_cm=42, back_cm=31
    )
    db.add_all([medium, large])
    db.flush()
    db.add_all([
        ProductOption(
            product_id=product.id, size_id=size.id, name=size.size_label, stock=stock, sort_order=0
        )
        for size, stock in [(medium, 0), (large, 5)]
    ])
    db.flush()

    evaluations = []

    def evaluate(context, purpose, *, query):
        evaluations.append((context.pet_id, purpose))
        return evaluate_clothing_turn(db, context.user_id, context.pet_id, purpose, query=query)

    # 같은 롤백용 세션의 테스트 데이터를 읽고, 외부 모델 호출만 SDK의 테스트 모델로 대신한다.
    monkeypatch.setattr(
        agent, "_read_owned_pet_name", lambda user, pet: get_pet(db, user, pet).name
    )
    monkeypatch.setattr(agent, "_read_clothing_result", evaluate)
    output = {
        "intent": "recommendation",
        "category": {"code": "clothes", "quote": "옷"},
        "pet_name_quote": "콩이",
        "conditions": [
            {"kind": "product_tag", "value": "walking", "priority": "required",
             "negated": False, "quote": "산책"},
        ],
    }
    model = TestModel(custom_output_args=output)
    monkeypatch.setattr(agent, "resolve_model", lambda: (model, "test"))

    denied = client.post(
        "/api/pet-agent/turns", json={"petId": str(uuid4()), "message": "콩이 산책 옷 찾아줘"}
    )
    assert denied.status_code == 404
    response = client.post(
        "/api/pet-agent/turns", json={"petId": pet_id, "message": "콩이 산책 옷 찾아줘"}
    )
    assert response.status_code == 200, response.text
    answer = response.json()
    assert answer["petId"] == pet_id
    assert answer["conditions"] == ["의류", "산책"]
    item = next(
        item for item in answer["result"]["recommended"] if item["productId"] == str(product.id)
    )
    assert item["size"]["recommendedSizeId"] == str(large.id)
    assert item["size"]["availability"] == "available"

    params = model.last_model_request_parameters
    assert params is not None
    assert not params.function_tools
    [structured_output] = params.output_tools
    fields = structured_output.parameters_json_schema["properties"]
    assert set(fields) == {"intent", "category", "pet_name_quote", "conditions", "search_quote"}
    assert all(field.get("description") for field in fields.values())

    output["pet_name_quote"] = "보리"
    need_confirmation = client.post(
        "/api/pet-agent/turns", json={"petId": pet_id, "message": "보리 산책 옷 찾아줘"}
    )
    assert need_confirmation.status_code == 200, need_confirmation.text
    assert need_confirmation.json()["status"] == "clarification"
    assert need_confirmation.json()["result"] is None
    output["pet_name_quote"] = "콩이"
    output["conditions"].append({
        "kind": "product_tag", "value": "waterproof", "priority": "required",
        "negated": False, "quote": "방수",
    })
    unsupported = client.post(
        "/api/pet-agent/turns", json={"petId": pet_id, "message": "콩이 방수 산책 옷만 찾아줘"}
    )
    assert unsupported.status_code == 200, unsupported.text
    assert unsupported.json()["result"] is None
    assert "방수" in unsupported.json()["reply"]

    output["category"] = {"code": "snack", "quote": "간식"}
    output["conditions"] = [{
        "kind": "ingredient", "value": "chicken", "priority": "required",
        "negated": True, "quote": "닭 없는",
    }]
    snack = client.post(
        "/api/pet-agent/turns", json={"petId": pet_id, "message": "콩이 닭 없는 간식 찾아줘"}
    )
    assert snack.status_code == 200, snack.text
    assert snack.json()["status"] == "clarification"
    assert snack.json()["result"] is None
    assert "닭 없는" in snack.json()["reply"]

    output["category"] = {"code": "clothes", "quote": "옷"}
    output["conditions"] = []
    omitted = client.post(
        "/api/pet-agent/turns", json={"petId": pet_id, "message": "콩이 산책 옷 찾아줘"}
    )
    assert omitted.status_code == 200, omitted.text
    assert omitted.json()["result"] is None
    assert evaluations == [(UUID(pet_id), "walking")]

    output["search_quote"] = "판정검증전용"
    output["conditions"] = [
        {"kind": "product_tag", "value": "walking", "priority": "required",
         "negated": False, "quote": "산책"},
    ]
    named_clothes = client.post(
        "/api/pet-agent/turns",
        json={"petId": pet_id, "message": "콩이 산책 판정검증전용 옷 찾아줘"},
    )
    assert named_clothes.status_code == 200, named_clothes.text
    assert [
        item["productId"] for item in named_clothes.json()["result"]["recommended"]
    ] == [str(product.id)]

    without_size = Product(
        name="근거없는산책복", brand="검증", category="clothes", price=9000,
        s3_key="products/no-size.png", tags=["walking"],
    )
    db.add(without_size)
    db.flush()
    db.add(ProductOption(product_id=without_size.id, name="단일 상품", stock=1, sort_order=0))
    db.flush()
    output["search_quote"] = "근거없는산책복"
    without_evidence = client.post(
        "/api/pet-agent/turns",
        json={"petId": pet_id, "message": "콩이 산책 근거없는산책복 옷 찾아줘"},
    ).json()
    assert without_evidence["result"]["needsCheck"] == []
    assert "치수표" in without_evidence["reply"]

    changed_pet = client.patch(
        f"/api/pets/{pet_id}", json={"preferences": {"like": [], "dislike": ["leg_insertion"]}}
    )
    assert changed_pet.status_code == 200, changed_pet.text
    output["search_quote"] = "판정검증전용"
    needs_check = client.post(
        "/api/pet-agent/turns",
        json={"petId": pet_id, "message": "콩이 산책 판정검증전용 옷 찾아줘"},
    ).json()
    [checked_item] = needs_check["result"]["needsCheck"]
    assert checked_item["size"]["recommendedSizeId"] == str(large.id)
    assert "다리를 끼우는 방식인지" in checked_item["needsCheckAction"]


def test_chat_turn_explains_unavailable_personalization_without_catalog_matches(
    client, db, monkeypatch
):
    sync_codes(db)
    pet = client.post("/api/pets", json={"name": "콩이", "allergyStatus": "none"}).json()
    pet_id = pet["petId"]
    toys = Product(
        name="공 장난감", brand="검증다람상점", category="toy", price=9000,
        s3_key="products/toy.png", tags=["검증노즈워크"],
    )
    snack = Product(
        name="트릿", brand="검증다람상점", category="snack", price=7000,
        s3_key="products/snack.png", tags=[],
    )
    db.add_all([toys, snack])
    db.flush()
    db.add(ProductOption(product_id=toys.id, name="단일 상품", stock=2, sort_order=0))
    db.flush()

    monkeypatch.setattr(agent, "Session", lambda _: nullcontext(db))
    output = {
        "intent": "recommendation",
        "category": {"code": "toy", "quote": "장난감"},
        "pet_name_quote": None,
        "conditions": [],
    }
    monkeypatch.setattr(
        agent, "resolve_model", lambda: (TestModel(custom_output_args=output), "test"),
    )

    def turn(message):
        response = client.post("/api/pet-agent/turns", json={"petId": pet_id, "message": message})
        assert response.status_code == 200, response.text
        return response.json()

    def assert_notice_only(answer):
        assert answer["status"] == "clarification"
        assert "콩이에게 맞는 상품을 확인해 드릴 수 없어요" in answer["reply"]
        assert answer["result"] is None and answer["catalogMatches"] is None
        assert answer["nextAction"] is None

    assert_notice_only(turn("장난감 찾아줘"))

    output.update(category=None, search_quote="검증다람상점")
    assert_notice_only(turn("검증다람상점 찾아줘"))

    output.update(category=None, search_quote="검증노즈워크")
    assert_notice_only(turn("검증노즈워크 찾아줘"))

    output.update(category={"code": "snack", "quote": "간식"}, search_quote=None)
    assert_notice_only(turn("간식 추천해줘"))

    output.update(search_quote="없는브랜드99")
    assert_notice_only(turn("없는브랜드99 간식 찾아줘"))

    output.update(category={"code": "all", "quote": "장난감"}, search_quote=None)
    assert turn("장난감 찾아줘")["status"] == "clarification"

    output.update(category=None, search_quote="검증다람상점")
    assert turn("뭐가 좋을까?")["status"] == "clarification"

    output.update(category=None, search_quote=None)
    assert turn("뭐가 좋을까?")["status"] == "clarification"

    output.update(category={"code": "toy", "quote": "장난감"}, conditions=[{
        "kind": "other", "value": None, "priority": "required",
        "negated": False, "quote": "안전한",
    }])
    limited = turn("안전한 장난감만 찾아줘")
    assert limited["status"] == "clarification"
    assert "안전한" in limited["reply"]
    assert limited["catalogMatches"] is None


@pytest.fixture
def follow_up_chat(client, db, monkeypatch):
    pet_id = client.post("/api/pets", json={"name": "콩이"}).json()["petId"]
    evaluations = []
    monkeypatch.setattr(agent, "Session", lambda _: nullcontext(db))

    def evaluate(context, purpose, *, query):
        evaluations.append((str(context.pet_id), purpose, query))
        return RecommendationResultView(pet_id=context.pet_id)

    monkeypatch.setattr(agent, "_read_clothing_result", evaluate)

    def turn(
        message, *, session_id=None, intent="recommendation", target_pet_id=pet_id,
        expected_status=200, **interpretation,
    ):
        model = TestModel(custom_output_args={
            "intent": intent,
            "category": None,
            "pet_name_quote": None,
            "conditions": [],
            **interpretation,
        })
        monkeypatch.setattr(agent, "resolve_model", lambda: (model, "test"))
        response = client.post("/api/pet-agent/turns", json={
            "petId": target_pet_id,
            "message": message,
            "sessionId": session_id,
        })
        assert response.status_code == expected_status, response.text
        return response.json()

    return turn, pet_id, evaluations


def test_chat_continues_after_answer_to_product_question(client, follow_up_chat, monkeypatch):
    turn, pet_id, evaluations = follow_up_chat
    histories = []
    run_agent = agent.run_agent_guarded

    async def record_model_history(*args, **kwargs):
        histories.append([
            part.content for message in kwargs["message_history"] for part in message.parts
        ])
        return await run_agent(*args, **kwargs)

    monkeypatch.setattr(agent, "run_agent_guarded", record_model_history)
    clarification = turn(
        "산책할 때 쓸 거 찾아줘",
        conditions=[{
            "kind": "product_tag", "value": "walking", "priority": "required",
            "negated": False, "quote": "산책",
        }],
    )
    assert clarification["status"] == "clarification"
    session_id = clarification["sessionId"]
    assert not evaluations

    answer = turn(
        "옷",
        session_id=session_id,
        intent="follow_up",
        category={"code": "clothes", "quote": "옷"},
    )
    assert answer["conditions"] == ["의류", "산책"]
    assert answer["activeConditions"] == ["의류", "산책"]
    assert evaluations == [(pet_id, "walking", "")]
    assert histories == [[], ["산책할 때 쓸 거 찾아줘", clarification["reply"]]]

    restored = client.get(f"/api/pet-agent/sessions/{session_id}", params={"petId": pet_id})
    assert restored.status_code == 200
    assert restored.json()["activeConditions"] == ["의류", "산책"]
    assert restored.json()["messages"] == [
        {"role": "user", "text": "산책할 때 쓸 거 찾아줘"},
        {"role": "assistant", "text": clarification["reply"]},
        {"role": "user", "text": "옷"},
        {"role": "assistant", "text": answer["reply"]},
    ]


def test_chat_narrows_previous_search_without_losing_walking_or_query(follow_up_chat):
    turn, pet_id, evaluations = follow_up_chat
    initial = turn(
        "콩이 산책 패딩 옷 찾아줘",
        category={"code": "clothes", "quote": "옷"},
        pet_name_quote="콩이",
        search_quote="패딩",
        conditions=[{
            "kind": "product_tag", "value": "walking", "priority": "required",
            "negated": False, "quote": "산책",
        }],
    )
    assert initial["sessionId"]

    answer = turn(
        "그중 도그아이만",
        session_id=initial["sessionId"],
        search_quote="도그아이",
    )
    assert answer["status"] == "evaluated"
    assert answer["conditions"] == ["의류", "산책", "패딩 도그아이"]
    assert evaluations == [(pet_id, "walking", "패딩"), (pet_id, "walking", "패딩 도그아이")]

    independent = turn(
        "옷 찾아줘",
        session_id=answer["sessionId"],
        category={"code": "clothes", "quote": "옷"},
    )
    assert independent["conditions"] == ["의류"]
    assert evaluations[-1] == (pet_id, "general", "")


def test_chat_does_not_execute_relative_search_without_session(follow_up_chat):
    turn, _, evaluations = follow_up_chat
    answer = turn("그중 도그아이만", search_quote="도그아이")
    assert answer["status"] == "clarification"
    assert answer["result"] is None and answer["catalogMatches"] is None
    assert not evaluations


def test_chat_session_does_not_carry_over_to_another_pet(client, follow_up_chat):
    turn, pet_id, evaluations = follow_up_chat
    other_pet = client.post("/api/pets", json={"name": "보리"}).json()["petId"]
    initial = turn("옷 찾아줘", category={"code": "clothes", "quote": "옷"})

    turn(
        "그중 도그아이만",
        target_pet_id=other_pet,
        session_id=initial["sessionId"],
        intent="follow_up",
        search_quote="도그아이",
        expected_status=404,
    )
    restored = client.get(
        f"/api/pet-agent/sessions/{initial['sessionId']}", params={"petId": other_pet}
    )
    assert restored.status_code == 404
    assert evaluations == [(pet_id, "general", "")]


def test_chat_follow_up_does_not_weaken_explicit_new_condition(follow_up_chat):
    turn, _, evaluations = follow_up_chat
    initial = turn("옷 찾아줘", category={"code": "clothes", "quote": "옷"})
    answer = turn(
        "그중 방수만",
        session_id=initial["sessionId"],
        intent="follow_up",
        conditions=[{
            "kind": "product_tag", "value": "waterproof", "priority": "required",
            "negated": False, "quote": "방수",
        }],
    )
    assert answer["status"] == "clarification" and "방수" in answer["reply"]
    assert len(evaluations) == 1


def test_harness_keeps_messages_and_search_state_consistent_on_failed_or_stale_save(monkeypatch):
    user_id, pet_id = uuid4(), uuid4()

    async def exercise():
        first = await chat_store.load_chat(user_id, pet_id, None)
        await chat_store.store_turn(first, "산책용 찾아줘", "어떤 상품을 찾으세요?", {"query": ""})
        try:
            stale = await chat_store.load_chat(user_id, pet_id, first.session_id)
            second = await chat_store.load_chat(user_id, pet_id, first.session_id)
            await chat_store.store_turn(second, "옷", "산책용 의류를 찾았어요.", {"query": "옷"})

            with pytest.raises(ConversationConflict):
                await chat_store.store_turn(stale, "간식", "간식을 찾았어요.", {"query": "간식"})

            latest = await chat_store.load_chat(user_id, pet_id, first.session_id)
            assert latest.metadata["query"] == "옷"
            assert [message.text for message in latest.visible_messages()][-2:] == [
                "옷", "산책용 의류를 찾았어요.",
            ]

            async def fail_metadata_update(*args, **kwargs):
                raise RuntimeError("metadata update failed")

            with monkeypatch.context() as patch:
                patch.setattr(chat_store.PostgresConversationStore, "update", fail_metadata_update)
                with pytest.raises(RuntimeError, match="metadata update failed"):
                    await chat_store.store_turn(
                        latest, "그중 도그아이만", "찾았어요.", {"query": "도그아이"}
                    )

            restored = await chat_store.load_chat(user_id, pet_id, first.session_id)
            assert restored.metadata["query"] == "옷"
            assert restored.visible_messages()[-1].text == "산책용 의류를 찾았어요."
        finally:
            async with chat_store._open_store(write=True) as store:
                await store.delete(str(first.session_id), scope=first.scope)

    asyncio.run(exercise())


def test_chicken_allergy_treats_egg_as_unknown_not_safe() -> None:
    pet = _make_pet(allergies=[Allergy(code="chicken", name="닭")])
    egg_snack = _make_record(
        name="계란 트릿",
        category="snack",
        ingredients=[Ingredient(raw_name="계란", ingredient_code="egg")],
    )

    result = judge_recommendation_allergy(egg_snack, pet, [], {"계란": "egg", "닭": "chicken"})

    assert result.status == "unknown"
    assert "계란" in result.unknown_ingredients
    assert "보호자 확인" in result.reason


def test_registered_allergy_matches_nested_ingredient_label() -> None:
    pet = _make_pet(allergies=[Allergy(code=None, name="산양유")])
    snack = _make_record(
        category="snack",
        ingredients=[Ingredient(raw_name="혼합유(산양유)", ingredient_code=None)],
    )

    result = judge_recommendation_allergy(snack, pet, [], {})

    assert result.status == "has"
    assert result.matched_ingredients == ["혼합유(산양유)"]


def test_profile_verdict_uses_stored_ingredients_but_request_exclusions_still_read_raw() -> None:
    aliases = {"치킨": "chicken", "닭": "chicken"}
    snack = _make_record(category="snack", raw_ingredients="치킨 100%")

    profile_only = judge_recommendation_allergy(snack, _make_pet(), [], aliases)
    assert profile_only.status == "unknown"
    assert profile_only.unknown_ingredients == ["원료 미기재"]

    pet_without_allergies = _make_pet(allergy_status="none", allergies=[])
    with_exclusion = judge_recommendation_allergy(snack, pet_without_allergies, ["닭"], aliases)
    assert with_exclusion.status == "has"
    assert with_exclusion.matched_ingredients == ["치킨 100%"]


def test_dislike_option_a_never_excludes_and_ranks_lower_with_warning() -> None:
    pet = _make_pet(preferences=Preferences(like=["lightweight"], dislike=["leg_insertion"]))
    clean = _make_record(name="가벼운 조끼", tags=["lightweight", "no_leg_insertion"])
    disliked = _make_record(name="올인원", tags=["lightweight", "leg_insertion"])
    ports = _stub_ports(
        size_map={
            clean.detail.product_id: SizeResult(status="fit", reason="M 추천"),
            disliked.detail.product_id: SizeResult(status="fit", reason="M 추천"),
        }
    )

    result = evaluate_products(products=[disliked, clean], pet=pet, ports=ports)

    assert [item.name for item in result.recommended] == ["가벼운 조끼", "올인원"]
    assert result.excluded == []
    assert any("비선호 특징 포함: leg_insertion" in w for w in result.recommended[1].warnings)


def test_ambiguous_ab_toggle_switches_bucket_and_keeps_fit_first() -> None:
    pet = _make_pet()
    fit_item = _make_record(name="딱맞는 패딩", sizes=[_make_size(chest_cm=40.0)])
    # PR #230 기준: 안 늘어나는 옷 가슴 8.5cm 여유(7.5 초과 ~ 10)는 ambiguous
    amb_item = _make_record(name="여유경계 패딩", sizes=[_make_size(chest_cm=44.5)])
    ports = DomainPorts(
        judge_size=judge_size_via_service,
        judge_allergy=lambda rec, p, e: AllergyResult(status="not_applicable"),
        read_reviews=lambda rec, p: ReviewResult(
            sample_count=0,
            good_count=0,
            satisfaction_rate=None,
            ranking_score=None,
            is_insufficient=True,
        ),
        read_purchase=lambda rec: PurchaseResult(is_purchased=False, is_consumable=False),
    )

    mode_a = evaluate_products(
        products=[amb_item, fit_item],
        pet=pet,
        ports=ports,
        include_ambiguous=False,
    )
    mode_b = evaluate_products(
        products=[amb_item, fit_item],
        pet=pet,
        ports=ports,
        include_ambiguous=True,
    )

    assert [item.name for item in mode_a.recommended] == ["딱맞는 패딩"]
    assert [item.name for item in mode_a.needs_check] == ["여유경계 패딩"]
    assert [item.name for item in mode_b.recommended] == ["딱맞는 패딩", "여유경계 패딩"]
    assert any("사이즈 애매" in w for w in mode_b.recommended[1].warnings)


def test_budget_excludes_single_item_over_limit_only_when_provided() -> None:
    pet = _make_pet()
    cheap = _make_record(name="저렴 조끼", category="toy", price=15000)
    pricey = _make_record(name="비싼 조끼", category="toy", price=45000)
    ports = _stub_ports()

    no_budget = evaluate_products(products=[cheap, pricey], pet=pet, ports=ports)
    with_budget = evaluate_products(products=[cheap, pricey], pet=pet, ports=ports, budget=30000)

    assert len(no_budget.recommended) == 2
    assert [item.name for item in with_budget.recommended] == ["저렴 조끼"]
    assert [item.name for item in with_budget.excluded] == ["비싼 조끼"]
    assert "예산 초과" in with_budget.excluded[0].conflict_reasons[0]


def test_home_feed_returns_only_purchasable_clothes_in_preference_order(client, db) -> None:
    user = User(email="home-feed@test.dev", display_name="보호자")
    db.add(user)
    db.flush()
    pet = Pet(
        user_id=user.id, name="콩이", neck_cm=24, chest_cm=36, back_cm=28,
        preferences={"like": ["가벼운 옷"], "dislike": ["다리 끼우는 옷"]},
    )
    db.add(pet)
    db.flush()

    def add_clothes(name, tags, *, large_stock=5, product_id=None):
        product = Product(
            id=product_id or uuid4(), name=name, brand="브랜드", category="clothes",
            price=20000, s3_key="products/coat.png", tags=tags, size_measure_type="garment",
            is_active=True,
        )
        db.add(product)
        db.flush()
        for order, (label, chest, stock) in enumerate(
            [("S", 33, 5), ("M", 40, 0), ("L", 42, large_stock)]
        ):
            size = ProductSize(
                product_id=product.id, size_label=label, neck_cm=26, chest_cm=chest,
                back_cm=30, sort_order=order,
            )
            db.add(size)
            db.flush()
            db.add(ProductOption(
                product_id=product.id, size_id=size.id, name=label, extra_price=0,
                stock=stock, sort_order=order,
            ))
        return product

    plain = add_clothes(
        "기본 조끼", ["no_leg_insertion"], product_id=UUID(int=1)
    )
    preferred = add_clothes("가벼운 조끼", ["no_leg_insertion", "lightweight"])
    sold_out = add_clothes("맞는 사이즈만 품절", ["no_leg_insertion"], large_stock=0)
    conflict = add_clothes("올인원", ["all_in_one", "no_leg_insertion"])
    unverified = add_clothes("착용 방식 미확인", ["lightweight"])
    snack = Product(
        name="간식", brand="브랜드", category="snack", price=2000,
        s3_key="products/snack.png", is_active=True,
    )
    db.add(snack)
    db.flush()
    db.add(ProductOption(product_id=snack.id, name="단일", extra_price=0, stock=5, sort_order=0))
    db.flush()

    token = create_access_token(user_id=user.id, family_id=uuid4(), token_version=0)
    headers = {"Authorization": f"Bearer {token}"}
    params = {"petId": str(pet.id), "surface": "home"}
    response = client.get("/api/recommendations/feed", headers=headers, params=params)

    assert response.status_code == 200, response.text
    body = response.json()
    items = body["recommended"]
    assert [item["productId"] for item in items[:2]] == [str(preferred.id), str(plain.id)]
    assert all(item["category"] == "clothes" for item in items)
    assert {item["productId"] for item in items}.isdisjoint(
        str(product.id) for product in (sold_out, conflict, unverified)
    )
    assert items[0]["size"]["recommendedSizeLabel"] == "L"
    assert items[0]["size"]["availability"] == "available"
    assert items[0]["reasons"][0].startswith("L 사이즈")
    assert client.get("/api/recommendations/feed", headers=headers, params=params).json() == body

    add_clothes("여유 후보 1", ["no_leg_insertion"])
    add_clothes("여유 후보 2", ["no_leg_insertion"])
    pet.allergy_status = "none"
    pet.preferences = {"like": ["가벼운 옷", "부드러운 간식"], "dislike": ["다리 끼우는 옷"]}
    snack.tags = ["soft_texture"]
    db.flush()

    mixed = client.get("/api/recommendations/feed", headers=headers, params=params).json()
    categories = [item["category"] for item in mixed["recommended"]]
    assert categories == ["clothes", "snack", "clothes", "clothes"]
    assert mixed["recommended"][0]["productId"] == str(preferred.id)
    assert mixed["recommended"][1]["productId"] == str(snack.id)


def test_home_food_uses_official_verdict_without_requiring_measurements(client, db) -> None:
    user = User(email="home-food@test.dev", display_name="보호자")
    db.add(user)
    db.flush()
    pet = Pet(
        user_id=user.id, name="콩이", allergy_status="has",
        preferences={"like": ["부드러운 간식"], "dislike": []},
    )
    db.add(pet)
    db.flush()
    allergy = PetAllergy(pet_id=pet.id, raw_name="산양유")
    db.add(allergy)

    def add_food(name, *, ingredient=None, stock=5, tags=None):
        product = Product(
            name=name, brand="브랜드", category="snack", price=2000,
            s3_key="products/snack.png", tags=tags or [],
        )
        db.add(product)
        db.flush()
        db.add(ProductOption(
            product_id=product.id, name="단일", stock=stock, sort_order=0,
        ))
        if ingredient:
            raw_name, code = ingredient
            db.add(ProductIngredient(
                product_id=product.id, raw_name=raw_name, ingredient_code=code,
            ))
        return product

    conflict = add_food("산양유 간식", ingredient=("혼합유(산양유)", None), tags=["soft_texture"])
    unread = add_food("원료 미확인 간식", tags=["soft_texture"])
    plain = add_food("취향 근거 없는 간식")
    beef = add_food("쇠고기 간식", ingredient=("쇠고기", "beef"))
    add_food("품절 간식", tags=["soft_texture"], stock=0)
    db.flush()
    headers = {"Authorization": "Bearer " + create_access_token(
        user_id=user.id, family_id=uuid4(), token_version=0,
    )}
    params = {"petId": str(pet.id), "surface": "home"}

    def home_items():
        response = client.get("/api/recommendations/feed", headers=headers, params=params)
        assert response.status_code == 200, response.text
        return response.json()["recommended"]

    def official_verdict(product):
        path = f"/api/pets/{pet.id}/snack-verdicts/{product.id}"
        response = client.get(path, headers=headers)
        assert response.status_code == 200, response.text
        return response.json()["verdict"]

    assert official_verdict(conflict) == "has"
    assert official_verdict(unread) == "unknown"
    assert home_items() == []

    allergy.raw_name, allergy.ingredient_code = "닭", "chicken"
    db.flush()
    assert official_verdict(beef) == "safe"
    [item] = home_items()
    assert item["productId"] == str(beef.id)
    assert item["size"]["recommendedSizeId"] is None

    db.delete(allergy)
    pet.allergy_status = "none"
    db.flush()
    assert official_verdict(unread) == "safe"
    items = {item["productId"]: item for item in home_items()}
    assert str(plain.id) not in items
    assert items[str(unread.id)]["reasons"] == ["부드러운 간식 선호"]


def test_home_feed_distinguishes_missing_measurements_from_no_match(client, db) -> None:
    user = User(email="home-feed-empty@test.dev", display_name="보호자")
    db.add(user)
    db.flush()
    pet = Pet(user_id=user.id, name="보리", neck_cm=25)
    db.add(pet)
    db.flush()
    headers = {"Authorization": "Bearer " + create_access_token(
        user_id=user.id, family_id=uuid4(), token_version=0,
    )}
    params = {"petId": str(pet.id), "surface": "home"}

    missing = client.get("/api/recommendations/feed", headers=headers, params=params).json()
    assert missing["recommended"] == []
    assert missing["needsProfileMeasurements"] is True
    assert "가슴둘레·등길이" in missing["blockedByReason"]
    assert "목둘레" not in missing["blockedByReason"]

    pet.neck_cm, pet.chest_cm, pet.back_cm = 1, 1, 1
    db.flush()
    no_match = client.get("/api/recommendations/feed", headers=headers, params=params).json()
    assert no_match["recommended"] == []
    assert no_match["needsProfileMeasurements"] is False
    assert no_match["blockedByReason"] != missing["blockedByReason"]


def test_recommendations_api_end_to_end_with_auth_and_ownership(
    client,
    db,
) -> None:
    sync_codes(db)
    sync_aliases(db)

    user = User(email="rec-owner@test.dev", display_name="보호자")
    other_user = User(email="rec-other@test.dev", display_name="타인")
    db.add_all([user, other_user])
    db.flush()

    pet = Pet(
        user_id=user.id,
        name="콩이",
        weight_kg=4.2,
        neck_cm=24.0,
        chest_cm=36.0,
        back_cm=28.0,
        allergy_status="has",
        preferences={"like": ["cold_protection"], "dislike": ["leg_insertion"]},
    )
    other_pet = Pet(user_id=other_user.id, name="남의아이", allergy_status="unknown")
    db.add_all([pet, other_pet])
    db.flush()
    db.add(PetAllergy(pet_id=pet.id, ingredient_code="chicken", raw_name="닭"))

    fit_vest = Product(
        name="딱맞는 조끼",
        brand="A",
        category="clothes",
        price=29000,
        s3_key="products/fit.png",
        tags=["cold_protection", "no_leg_insertion"],
        is_stretchy=False,
        size_measure_type="garment",
        is_active=True,
    )
    chicken_snack = Product(
        name="치킨 트릿",
        brand="B",
        category="snack",
        price=12000,
        s3_key="products/chicken.png",
        raw_ingredients="치킨 100%",
        tags=[],
        is_active=True,
    )
    bought_gear = Product(
        name="보유 이동가방",
        brand="C",
        category="outdoor",
        price=55000,
        s3_key="products/bag.png",
        tags=[],
        is_active=True,
    )
    db.add_all([fit_vest, chicken_snack, bought_gear])
    db.flush()

    db.add(
        ProductSize(
            product_id=fit_vest.id,
            size_label="M",
            neck_cm=26.0,
            chest_cm=40.0,
            back_cm=30.0,
            sort_order=0,
        )
    )
    db.add(
        ProductOption(product_id=fit_vest.id, name="M", extra_price=0, stock=5, sort_order=0)
    )
    db.add(
        ProductOption(
            product_id=chicken_snack.id, name="단일", extra_price=0, stock=5, sort_order=0
        )
    )
    db.add(
        ProductIngredient(
            product_id=chicken_snack.id, ingredient_code="chicken", raw_name="치킨"
        )
    )
    bag_opt = ProductOption(
        product_id=bought_gear.id, name="단일", extra_price=0, stock=5, sort_order=0
    )
    db.add(bag_opt)
    db.flush()

    order = Order(
        user_id=user.id,
        subtotal=55000,
        shipping=0,
        total=55000,
        recipient_name="보호자",
        phone="01000000000",
        postal_code="12345",
        address="서울",
        payment_method="card",
    )
    db.add(order)
    db.flush()
    db.add(
        OrderItem(
            order_id=order.id,
            product_id=bought_gear.id,
            option_id=bag_opt.id,
            name=bought_gear.name,
            option="단일",
            quantity=1,
            unit_price=55000,
        )
    )

    # 공식 REVIEW_* 코드 기반 후기 3건 + ReviewSummary({text, reviewIds})
    review_ids: list[str] = []
    for idx in range(3):
        rev = Review(
            product_id=fit_vest.id,
            source="collected",
            external_id=f"test-rec-{uuid4()}",
            answers={"size": "just_right", "satisfaction": "good"},
            rating=5,
            weight_kg=4.0 + idx * 0.2,
            content="좋아요",
        )
        db.add(rev)
        db.flush()
        review_ids.append(str(rev.id))

    db.add(
        ReviewSummary(
            product_id=fit_vest.id,
            review_key=f"key-{uuid4()}",
            source_review_ids=review_ids,
            sample_count=3,
            pros=[{"text": "따뜻해요", "reviewIds": review_ids[:2]}],
            cons=[{"text": "목이 살짝 커요", "reviewIds": [review_ids[2]]}],
            size_opinion="정사이즈예요",
        )
    )
    db.commit()

    token = create_access_token(user_id=user.id, family_id=uuid4(), token_version=0)
    headers = {"Authorization": f"Bearer {token}"}
    unauth = TestClient(app).get("/api/recommendations/feed")
    assert unauth.status_code == 401

    forbidden = client.get(f"/api/recommendations/feed?petId={other_pet.id}", headers=headers)
    assert forbidden.status_code == 404

    feed_resp = client.get(f"/api/recommendations/feed?petId={pet.id}", headers=headers)
    assert feed_resp.status_code == 200
    data = feed_resp.json()

    rec_names = [item["name"] for item in data["recommended"]]
    exc_names = [item["name"] for item in data["excluded"]]
    assert "딱맞는 조끼" in rec_names
    assert "치킨 트릿" in exc_names
    assert "보유 이동가방" in exc_names

    official = client.get(
        f"/api/pets/{pet.id}/snack-verdicts/{chicken_snack.id}", headers=headers
    )
    assert official.status_code == 200, official.text
    snack_item = next(
        item for item in data["excluded"] if item["productId"] == str(chicken_snack.id)
    )
    assert snack_item["allergy"]["status"] == official.json()["verdict"] == "has"

    vest_item = next(item for item in data["recommended"] if item["name"] == "딱맞는 조끼")
    assert vest_item["review"]["sampleCount"] == 3
    assert vest_item["review"]["pros"] == [{"text": "따뜻해요", "reviewIds": review_ids[:2]}]
    assert vest_item["review"]["rankingScore"] is not None

    eval_resp = client.post(
        "/api/recommendations/evaluate",
        headers=headers,
        json=EvaluateRequest(pet_id=pet.id, budget=20000).model_dump(
            by_alias=True, mode="json"
        ),
    )
    assert eval_resp.status_code == 200
    eval_data = eval_resp.json()
    assert all(item["price"] <= 20000 for item in eval_data["recommended"])
    assert not any(item["name"] == "딱맞는 조끼" for item in eval_data["recommended"])
    vest_excluded = next(
        item for item in eval_data["excluded"] if item["name"] == "딱맞는 조끼"
    )
    assert any("예산 초과" in reason for reason in vest_excluded["conflictReasons"])


@pytest.mark.parametrize("bad_budget", [-1])
def test_evaluate_request_rejects_negative_budget(bad_budget: int) -> None:
    with pytest.raises(ValueError):
        EvaluateRequest(budget=bad_budget)


def _first_products(client, pet_id, **params):
    response = client.get("/api/pet-agent/products", params={"petId": str(pet_id), **params})
    assert response.status_code == 200, response.text
    return response.json()["products"]


def _add_product(db, name, category, *, tags=None, sizes=(), stock=5, ingredient=None):
    """sizes = (목, 가슴, 등) 치수. ingredient = (적힌 이름, 원료 코드)"""
    product = Product(
        name=name, brand="브랜드", category=category, price=10_000, s3_key="p.jpg",
        tags=tags or [], size_measure_type="garment" if sizes else None,
    )
    db.add(product)
    db.flush()
    size_id = None
    if sizes:
        neck, chest, back = sizes
        size = ProductSize(
            product_id=product.id, size_label="M", sort_order=0,
            neck_cm=neck, chest_cm=chest, back_cm=back,
        )
        db.add(size)
        db.flush()
        size_id = size.id
    db.add(ProductOption(
        product_id=product.id, size_id=size_id, name="M", stock=stock, sort_order=0
    ))
    if ingredient:
        raw_name, code = ingredient
        db.add(ProductIngredient(product_id=product.id, raw_name=raw_name, ingredient_code=code))
    db.commit()
    return product.id


@pytest.fixture
def first_screen_pet(client, db):
    # 내 DB에 이미 있는 상품이 결과에 섞이지 않게 한다. 테스트가 끝나면 되돌아간다
    db.execute(update(Product).values(is_active=False))
    pet = Pet(
        user_id=db.scalars(select(User).order_by(User.created_at.desc())).first().id,
        name="콩이", weight_kg=4.2, neck_cm=24, chest_cm=36, back_cm=28,
        allergy_status="has", preferences={"like": [], "dislike": ["다리 끼우는 옷"]},
    )
    db.add(pet)
    db.flush()
    db.add(PetAllergy(pet_id=pet.id, ingredient_code="chicken", raw_name="닭"))
    db.commit()
    return pet


def test_first_products_fill_every_tab_and_leave_out_unsafe_ones(client, db, first_screen_pet):
    fit = (27, 40, 30)
    _add_product(db, "맞는 옷", "clothes", sizes=fit)
    _add_product(db, "사이즈표 없는 옷", "clothes")
    _add_product(db, "작은 옷", "clothes", sizes=(15, 22, 15))
    _add_product(db, "맞는 사이즈가 품절인 옷", "clothes", sizes=fit, stock=0)
    _add_product(db, "다리 끼우는 옷", "clothes", sizes=fit, tags=["leg_insertion"])
    _add_product(db, "태그가 있는 가슴줄", "outdoor", tags=["harness"])
    _add_product(db, "이름만 있는 하네스", "outdoor")
    _add_product(db, "이동가방", "outdoor")
    _add_product(db, "샴푸", "hygiene")
    _add_product(db, "눈길 신발", "clothes")
    _add_product(db, "사이즈표 있는 신발", "clothes", sizes=fit)
    _add_product(db, "공", "toy")
    for category in ("food", "snack", "health"):
        _add_product(db, f"연어 {category}", category, ingredient=("연어", "salmon"))
        _add_product(db, f"닭 {category}", category, ingredient=("닭고기", "chicken"))
        _add_product(db, f"모르는 원료 {category}", category, ingredient=("육분", None))
        _add_product(db, f"원료 없음 {category}", category)

    tabs = {}
    for item in _first_products(client, first_screen_pet.id):
        tabs.setdefault(item["tab"], {})[item["name"]] = item["check"]

    assert tabs == {
        "clothes": {"맞는 옷": None, "사이즈표 없는 옷": "사이즈 확인 필요"},
        "harness": {"태그가 있는 가슴줄": None, "이름만 있는 하네스": None},
        "food": {"연어 food": None},
        "snack": {"연어 snack": None},
        "gear": {
            "이동가방": None, "샴푸": None, "눈길 신발": None, "사이즈표 있는 신발": None,
            "연어 health": None,
        },
    }


def test_first_products_put_dressable_clothes_first_and_stop_at_twelve(
    client, db, first_screen_pet
):
    names = {_add_product(db, f"옷 {n}", "clothes", sizes=(27, 40, 30)): n for n in range(14)}
    ids = list(names)
    unknown = _add_product(db, "3D만 있는 옷", "clothes")
    db.add(ProductModel(product_id=ids[13], status="processing", clothes=[{"color": "빨강"}]))
    db.add(ProductModel(product_id=ids[12], status="failed"))
    db.commit()

    items = _first_products(client, first_screen_pet.id, dressableId=[str(unknown), str(ids[5])])
    shown = [UUID(item["productId"]) for item in items]
    assert len(shown) == 12
    assert set(shown[:2]) == {ids[13], ids[5]}
    assert shown[2] == unknown


def test_first_products_do_not_query_per_product(client, db, first_screen_pet):
    def count_queries():
        count = 0

        def add(*_):
            nonlocal count
            count += 1

        connection = db.connection()
        event.listen(connection, "before_cursor_execute", add)
        _first_products(client, first_screen_pet.id)
        event.remove(connection, "before_cursor_execute", add)
        return count

    _add_product(db, "하네스", "outdoor")
    before = count_queries()
    for n in range(5):
        product_id = _add_product(db, f"하네스 {n}", "outdoor")
        db.add_all(
            Review(product_id=product_id, source="collected", rating=5, weight_kg=4)
            for _ in range(3)
        )
    db.commit()
    assert count_queries() == before


def test_first_products_rank_by_reviews_of_similar_weight(client, db, first_screen_pet):
    for name, rating, weight in (("별로", 1, 4), ("큰 아이만 좋아함", 5, 20), ("좋아함", 5, 5.2)):
        product_id = _add_product(db, f"{name} 하네스", "outdoor")
        db.add_all(
            Review(product_id=product_id, source="collected", rating=rating, weight_kg=weight)
            for _ in range(5)
        )
    db.commit()
    names = [item["name"] for item in _first_products(client, first_screen_pet.id)]
    assert names == ["좋아함 하네스", "별로 하네스", "큰 아이만 좋아함 하네스"]


def test_first_products_require_login_and_own_pet(client, first_screen_pet):
    params = {"petId": str(first_screen_pet.id)}
    assert TestClient(app).get("/api/pet-agent/products", params=params).status_code == 401
    other = {"petId": str(uuid4())}
    assert client.get("/api/pet-agent/products", params=other).status_code == 404
