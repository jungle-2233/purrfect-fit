import asyncio
import json
from contextlib import nullcontext
from dataclasses import replace
from uuid import UUID, uuid4

import pytest
from fastapi.testclient import TestClient
from pydantic_ai import TextPart, UserPromptPart, capture_run_messages
from pydantic_ai.conversation_store import ConversationConflict
from pydantic_ai.models.test import TestModel

from app.auth.security import create_access_token
from app.codes.seed import sync_codes
from app.main import app
from app.orders.models import Order, OrderItem
from app.pets.models import Pet, PetAllergy
from app.pets.schemas import Allergy, PetRead, Preferences
from app.pets.service import get_pet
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

    def evaluate(context, scope):
        evaluations.append((context.pet_id, scope.purpose))
        return evaluate_clothing_turn(
            db, context.user_id, context.pet_id, scope.purpose,
            query=scope.query, traits=scope.traits,
        )

    # 같은 롤백용 세션의 테스트 데이터를 읽고, 외부 모델 호출만 SDK의 테스트 모델로 대신한다.
    monkeypatch.setattr(
        agent, "_read_owned_pet", lambda user, pet: get_pet(db, user, pet)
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

    output["pet_name_quote"] = "보리"
    need_confirmation = client.post(
        "/api/pet-agent/turns", json={"petId": pet_id, "message": "보리 산책 옷 찾아줘"}
    )
    assert need_confirmation.status_code == 200, need_confirmation.text
    assert need_confirmation.json()["status"] == "clarification"
    assert need_confirmation.json()["result"] is None
    params = model.last_model_request_parameters
    assert params is not None
    assert not params.function_tools
    [structured_output] = params.output_tools
    fields = structured_output.parameters_json_schema["properties"]
    assert set(fields) == {
        "intent", "category", "pet_name_quote", "conditions", "search_quote",
        "action", "situation_quote", "guidance", "proposed_query", "other_pet",
        "prefer_cheaper", "proposed_exclusion",
    }
    assert all(field.get("description") for field in fields.values())

    output["pet_name_quote"] = "콩이"
    output["conditions"].append({
        "kind": "product_tag", "value": "waterproof", "priority": "required",
        "negated": False, "quote": "방수",
    })
    filtered = client.post(
        "/api/pet-agent/turns", json={"petId": pet_id, "message": "콩이 방수 산책 옷만 찾아줘"}
    )
    assert filtered.status_code == 200, filtered.text
    assert filtered.json()["status"] == "evaluated"
    assert "방수" in filtered.json()["conditions"]
    assert str(product.id) not in str(filtered.json()["result"])
    assert "방수" in filtered.json()["reply"]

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
    assert evaluations == [(UUID(pet_id), "walking")] * 2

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


def test_chat_checks_all_pages_and_never_promotes_relaxed_results(client, db, monkeypatch):
    pet = client.post("/api/pets", json={
        "name": "콩이", "neckCm": 24, "chestCm": 36, "backCm": 28,
    }).json()
    query = uuid4().hex
    for index in range(23):
        tags = ["waterproof"] if index < 2 else []
        if index == 1:
            tags.append("lightweight")
        product = Product(name=f"{query} 조끼{index}", brand="A", category="clothes",
                          price=30000, s3_key="products/test.png", tags=tags,
                          size_measure_type="garment", is_stretchy=False)
        db.add(product)
        db.flush()
        size = ProductSize(product_id=product.id, size_label="M", sort_order=0,
                           neck_cm=26, chest_cm=40, back_cm=30)
        db.add(size)
        db.flush()
        db.add(ProductOption(product_id=product.id, size_id=size.id, name="M", stock=1,
                             sort_order=0))
    db.flush()
    monkeypatch.setattr(agent, "Session", lambda _: nullcontext(db))

    def search(price, exclude=False):
        extra = [clothing_tag("waterproof", "방수 제외")] if exclude else []
        model = TestModel(custom_output_args={
            "intent": "recommendation", "category": {"code": "clothes", "quote": "옷"},
            "search_quote": query, "pet_name_quote": None, "conditions": [
                dict(clothing_tag(str(price), f"{price}원 이하", negated=False), kind="budget"),
                *([clothing_tag("windproof", "방풍", negated=False), *extra] if exclude else
                  [clothing_tag("waterproof", "방수", negated=False)]),
                dict(clothing_tag("lightweight", "가벼운", negated=False), priority="preferred"),
            ],
        })
        monkeypatch.setattr(agent, "resolve_model", lambda: (model, "test"))
        criteria = "방풍 방수 제외" if exclude else "방수"
        return client.post("/api/pet-agent/turns", json={
            "petId": pet["petId"],
            "message": f"{query} {criteria} 옷 {price}원 이하 찾아줘, 가벼운 게 좋아",
        }).json()

    answer = search(30000)
    assert [p["name"] for p in answer["result"]["recommended"]] == [
        f"{query} 조끼1", f"{query} 조끼0",
    ]
    blocked = search(29999)
    assert not blocked["result"]["recommended"]
    assert "기본가" in blocked["reply"] and "방수" in blocked["activeConditions"]
    alternative = search(30000, exclude=True)
    assert "방수 제외" in alternative["reply"] and alternative["result"] is None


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

    def evaluate(context, scope):
        evaluations.append((str(context.pet_id), scope.purpose, scope.query))
        return RecommendationResultView(pet_id=context.pet_id)

    monkeypatch.setattr(agent, "_read_clothing_result", evaluate)

    def turn(
        message, *, session_id=None, intent="recommendation", target_pet_id=pet_id,
        expected_status=200, focus=None, **interpretation,
    ):
        if focus == "padding":
            interpretation.update(proposed_query="패딩", guidance="보온을 고려해 보세요.")
        elif focus and interpretation["action"] == "offer":
            interpretation.update(proposed_exclusion=focus, guidance="불편한 특징을 피해주세요.")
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


def clothing_tag(value, quote, *, negated=True):
    return {"kind": "product_tag", "value": value, "quote": quote,
            "priority": "required", "negated": negated}


@pytest.mark.parametrize("kind,value", [("product_tag", "cold_protection"), ("other", None)])
def test_situation_search_does_not_require_consent_or_treat_observation_as_filter(
    follow_up_chat, kind, value,
):
    turn, pet_id, calls = follow_up_chat
    observation = dict(clothing_tag(value, "추워보여", negated=False), kind=kind)
    answer = turn("산책할 때 추워보여", action="search", situation_quote="추워보여",
                  proposed_query="패딩", conditions=[observation])
    assert answer["status"] == "evaluated"
    assert calls == [(pet_id, "walking", "패딩")]

    required = dict(clothing_tag(None, "순면만", negated=False), kind="other")
    blocked = turn("산책할 때 추워보여. 순면만", action="search", situation_quote="추워보여",
                   proposed_query="패딩", conditions=[observation, required])
    assert "순면만" in blocked["reply"] and len(calls) == 1


def test_shopping_boundaries_do_not_echo_lifestyle_advice(follow_up_chat):
    turn, _, calls = follow_up_chat
    text = "산책 시간을 옮겨 주세요."
    for action, message, expected in (
        ("defer", "굳이 사야 할까?", "구매"),
        ("out_of_scope", "산책 시간만 알려줘", "상품"),
        ("decline", "상품은 됐어", "멈출게요"),
    ):
        answer = turn(message, action=action, guidance=text)
        assert expected in answer["reply"] and text not in answer["reply"]
        assert not answer["result"] and not calls


@pytest.mark.parametrize("conditions", [
    [],
    [dict(clothing_tag("walking", "산책할 때", negated=False), priority="preferred")],
])
def test_generic_clothing_offer_does_not_filter_product_names(follow_up_chat, conditions):
    turn, pet_id, calls = follow_up_chat
    offer = turn("산책할 때 추워 보여요", action="offer", situation_quote="추워",
                 conditions=conditions, proposed_query="옷",
                 guidance="보온이 되는 겉옷을 살펴볼 수 있어요.")
    assert not calls
    turn("응", session_id=offer["sessionId"], action="accept")
    assert calls == [(pet_id, "walking", "")]


def test_shopping_criteria_and_novel_proposal(follow_up_chat):
    turn, pet_id, calls = follow_up_chat
    text = "발 세척컵은 입구 폭과 세척 편의성을 비교해 보세요."
    assert turn("발 세척컵 고르는 기준은?", action="criteria", guidance=text)["reply"] == text
    offer = turn("가랑비에 젖어요", action="offer", situation_quote="가랑비",
                 proposed_query="우비", guidance="비를 막을 겉옷을 고려해 보세요.")
    assert "우비" in offer["reply"] and not calls
    turn("응", session_id=offer["sessionId"], action="accept")
    assert calls == [(pet_id, "general", "우비")]


def test_criteria_with_subject_particle_keeps_selected_pet(follow_up_chat):
    turn, _, calls = follow_up_chat
    text = "매트는 바닥 밀착력을 비교해 보세요."
    for message in ("콩이가 미끄러져요", "물그릇 옆에서만요"):
        answer = turn(message, action="criteria", guidance=text, pet_name_quote="콩이가")
        assert answer["reply"] == text and not calls


def test_untrusted_guidance_or_unrequested_lookup(follow_up_chat):
    turn, _, calls = follow_up_chat
    answer = turn("고민이에요", action="criteria", guidance="별 패딩 M 재고가 있어요.")
    assert "별 패딩" not in answer["reply"]
    for msg in ("옷이 불편해요", "옷 찾아주지 마", "친구 강아지 선물로 옷 찾아줘"):
        turn(msg, category={"code": "clothes", "quote": "옷"})
    assert not calls


def test_situation_keeps_budget_and_refuses_unverified_exclusions(follow_up_chat):
    turn, _, calls = follow_up_chat
    question = turn("밖에서 젖어요. 3만원까지만", action="ask",
                    guidance="어디가 젖나요?", conditions=[
                        dict(clothing_tag("30000", "3만원까지만", negated=False), kind="budget"),
                    ])
    answer = turn("등이요. 우비 찾아줘", session_id=question["sessionId"], intent="follow_up",
                  category={"code": "clothes", "quote": "우비"}, search_quote="우비")
    assert "기본가 30,000원 이하" in answer["conditions"]
    turn("방수 아닌 옷 찾아줘", category={"code": "clothes", "quote": "옷"},
         conditions=[clothing_tag("waterproof", "방수 아닌")])
    assert len(calls) == 1


def test_refusal_clears_offer_even_if_model_calls_it_explanation(follow_up_chat):
    turn, _, calls = follow_up_chat
    sid = turn("추워", action="offer", focus="padding", situation_quote="추워")["sessionId"]
    turn("아니, 추천하지 말아줘", action="explain", session_id=sid)
    turn("응", action="accept", session_id=sid)
    assert not calls


def test_offer_cannot_lose_budget_or_add_unverified_trait(follow_up_chat):
    turn, _, calls = follow_up_chat
    for text in ("추워. 3만원까지만", "추워. 방수만"):
        question = turn(text, action="ask", guidance="언제 추워하나요?")
        offer = turn("저녁에 추워", session_id=question["sessionId"], intent="follow_up",
                     action="offer", focus="padding", situation_quote="추워")
        turn("응", session_id=offer["sessionId"], action="accept")
    assert not calls


def test_disallowed_price_and_advice_are_not_asserted(follow_up_chat):
    turn, _, calls = follow_up_chat
    turn("13만원 이하 옷 찾아줘", category={"code": "clothes", "quote": "옷"},
         conditions=[dict(clothing_tag("30000", "3만원 이하", negated=False), kind="budget")])
    assert not calls
    reply = turn("옷이 궁금해요", action="criteria", guidance="이 상품은 방수가 됩니다.")
    assert "방수가 됩니다" not in reply["reply"]


def test_urgent_advice_precedes_name_verification(follow_up_chat):
    turn, _, calls = follow_up_chat
    answer = turn("갑자기 뒷다리에 힘을 못 줘요", action="restrict", pet_name_quote="콩이")
    assert "즉시 동물병원" in answer["reply"] and not calls


@pytest.mark.parametrize("category", [None, {"code": "clothes", "quote": "맞는 걸"}])
def test_direct_request_after_question_uses_proposed_query_and_previous_budget(
    follow_up_chat, category,
):
    turn, pet, calls = follow_up_chat
    budget = "3만원까지만 쓸 수 있어" if category is None else "3만원까지만"
    sid = turn("옷 입는 걸 싫어해. " + budget, action="ask", guidance="언제 숨나요?",
               conditions=[dict(clothing_tag("30000", budget, negated=False),
                                kind="budget")])["sessionId"]
    result = turn("앞발을 넣을 때. 맞는 걸 찾아줘. 싸면 더 좋고.", session_id=sid,
                  intent="follow_up", category=category, proposed_query="조끼", prefer_cheaper=True,
                  proposed_exclusion="leg_insertion", situation_quote="앞발을 넣을 때")
    assert calls == [(pet, "general", "조끼")]
    expected = {"기본가 30,000원 이하", "낮은 기본가 선호", "다리 끼움 없음"}
    assert expected <= set(result["conditions"])


def test_detail_question_does_not_drop_a_material_requirement(follow_up_chat):
    turn, _, calls = follow_up_chat
    for quote in ("소재랑 신축성도 알려줘", "순면 소재만 알려줘"):
        turn("패딩 찾아줘. " + quote, category={"code": "clothes", "quote": "패딩"},
             pet_name_quote="콩이", search_quote="패딩",
             conditions=[dict(clothing_tag(None, quote, negated=False), kind="other")])
        assert len(calls) == 1


def test_answer_to_situation_question_starts_search_with_verified_exclusion(follow_up_chat):
    turn, pet_id, calls = follow_up_chat
    question = turn(
        "산책할 때 추워 보여. 옷 입는 건 싫어하고 3만원까지만",
        action="ask", guidance="옷을 입힐 때 어떤 점이 불편한가요?",
        conditions=[dict(clothing_tag("30000", "3만원까지만", negated=False), kind="budget")],
    )
    assert not calls

    answer = turn(
        "앞발을 넣을 때요.", session_id=question["sessionId"], intent="follow_up",
        proposed_exclusion="leg_insertion",
        conditions=[clothing_tag("leg_insertion", "앞발을 넣을 때")],
    )
    assert calls == [(pet_id, "walking", "")]
    assert {"기본가 30,000원 이하", "다리 끼움 없음"} <= set(answer["conditions"])


def test_no_search_on_reason_question_misclassified_as_direct_request(follow_up_chat):
    turn, _, calls = follow_up_chat
    turn("이 옷을 왜 추천해?", category={"code": "clothes", "quote": "옷"})
    assert not calls


def test_no_recommendation_distinguishes_missing_traits_from_sold_out():
    from types import SimpleNamespace

    unknown = SimpleNamespace(name="후보", reasons=["두께 정보가 없어 확인이 필요해요."],
                              needs_check_action="두께를 확인해 주세요.",
                              size=SimpleNamespace(availability="available"))
    sold = SimpleNamespace(name="다른 옷", is_sold_out=True,
                           size=SimpleNamespace(availability="sold_out"))
    reply = agent._blocked_summary([unknown], [sold])
    assert "후보" in reply and "두께" in reply and "다른 옷" in reply and "품절" in reply


@pytest.mark.parametrize("index", [-1, 0, 12])
def test_detail_is_scoped_to_returned_candidates(index, monkeypatch):
    from types import SimpleNamespace

    item = _make_record(name="우비").detail
    item.raw_materials = "면"
    calls = []

    def read_detail(product_id):
        calls.append(product_id)
        return item

    async def choose(*args, **kwargs):
        return SimpleNamespace(output=agent.EvidenceChoice(
            detail_index=index, reason_index=0,
        ))

    monkeypatch.setattr(agent, "_read_detail", read_detail)
    monkeypatch.setattr(agent, "run_agent_guarded", choose)
    candidate = SimpleNamespace(
        product_id=item.product_id, name=item.name, price=item.price, tags=item.tags,
        reasons=["치수가 맞아요."], needs_check_action=None, conflict_reasons=[],
        size=SimpleNamespace(recommended_size_label="M", availability="available"),
    )
    result = SimpleNamespace(recommended=[candidate], needs_check=[], excluded=[])
    answer = SimpleNamespace(result=result, reply="조회 완료", conditions=["의류"])
    asyncio.run(agent._explain_result(answer, "소재도 알려줘", TestModel()))
    assert calls == ([item.product_id] if index == 0 else [])
    assert ("면" in answer.reply) == (index == 0)


@pytest.mark.parametrize(("message", "focus", "label"), [
    ("앞발을 소매에 넣을 때만 숨어요", "leg_insertion", "다리 끼움 없음"),
    ("옷이 바스락거리면 놀라요", "rustling", "바스락거리는 소재 제외"),
    ("두꺼운 옷은 불편해 보여", "thickness_thick", "두꺼운 옷 제외"),
])
def test_situation_offer_needs_consent_and_applies_only_approved_trait(
    follow_up_chat, message, focus, label,
):
    turn, pet_id, evaluations = follow_up_chat
    offer = turn(message, action="offer", focus=focus, situation_quote=message)
    sid = offer["sessionId"]
    assert "패딩" not in offer["reply"]
    why = turn("왜?", session_id=sid, action="explain")
    assert "치수" in why["reply"] and not evaluations
    assert "패딩" not in why["reply"]
    turn("응?", session_id=sid, action="accept")
    assert not evaluations
    result = turn("응", session_id=sid, action="accept")
    assert result["activeConditions"] == ["의류", label]
    assert evaluations == [(pet_id, "general", "")]


def test_question_cancels_stale_offer_and_never_searches(follow_up_chat):
    turn, _, evaluations = follow_up_chat
    sid = turn("추워", action="offer", focus="padding", situation_quote="추워")["sessionId"]
    question = turn("옷 입히면 숨어요", action="ask", focus="leg_insertion",
                    situation_quote="옷 입히면 숨어요", session_id=sid)
    assert "?" in question["reply"] and "패딩" not in question["reply"]
    turn("네", action="accept", session_id=sid)
    assert not evaluations


@pytest.mark.parametrize("extracted", [True, False])
def test_answer_to_situation_question_keeps_walking_until_consent(follow_up_chat, extracted):
    turn, pet_id, evaluations = follow_up_chat
    message = "산책 준비만 하면 숨어요"
    question = turn(
        message, action="ask", situation_quote=message,
        conditions=[clothing_tag("walking", "산책", negated=False)] if extracted else [],
    )
    sid = question["sessionId"]
    offer = turn("앞발을 넣을 때요", session_id=sid, action="offer", focus="leg_insertion",
                 situation_quote="앞발을 넣을 때", intent="follow_up")
    assert "산책용" in offer["reply"] and not evaluations
    result = turn("네", session_id=sid, action="accept")
    assert result["activeConditions"] == ["의류", "산책", "다리 끼움 없음"]
    assert evaluations == [(pet_id, "walking", "")]


def test_unverified_offer_and_conflicting_condition_cannot_start_search(follow_up_chat):
    turn, _, evaluations = follow_up_chat
    offer = turn("바스락 소리에 놀라요", action="offer", focus="leg_insertion",
                 situation_quote="바스락")
    turn("네", action="accept", session_id=offer["sessionId"])
    offer = turn("다리를 넣으면 힘들어요", action="offer", focus="leg_insertion",
                 situation_quote="다리를 넣으면 힘들어요")
    turn("응 다리 끼우는 걸로", action="accept", session_id=offer["sessionId"],
         conditions=[clothing_tag("leg_insertion", "다리 끼우는 걸로", negated=False)])
    assert not evaluations


def test_personalized_offer_and_session_only_thickness(client, follow_up_chat):
    turn, pet_id, evaluations = follow_up_chat
    preferences = {"like": [], "dislike": ["다리 끼우는 옷", "바스락거리는 소리"]}
    assert client.patch(f"/api/pets/{pet_id}", json={"preferences": preferences}).is_success
    offer = turn("저녁에 추워 보여", action="offer", focus="padding", situation_quote="추워")
    assert all(word in offer["reply"] for word in ("콩이", "다리", "바스락"))
    sid = offer["sessionId"]
    answer = turn("응. 근데 너무 두꺼운 건 싫어.", session_id=sid, action="accept",
                  conditions=[clothing_tag("thickness_thick", "너무 두꺼운 건 싫어")])
    assert evaluations == [(pet_id, "general", "패딩")]
    assert "두꺼운 옷 제외" in answer["activeConditions"]
    narrowed = turn("그중 도그아이만", session_id=sid, search_quote="도그아이")
    assert "두꺼운 옷 제외" in narrowed["activeConditions"]
    fresh = turn("옷 찾아줘", session_id=sid, category={"code": "clothes", "quote": "옷"})
    assert fresh["activeConditions"] == ["의류"]
    assert client.get(f"/api/pets/{pet_id}").json()["preferences"] == preferences


def test_profile_conflict_requires_confirmation(client, follow_up_chat):
    turn, pet_id, evaluations = follow_up_chat
    client.patch(f"/api/pets/{pet_id}", json={"preferences": {"dislike": ["leg_insertion"]}})
    prompt = turn("다리 끼우는 옷 찾아줘", category={"code": "clothes", "quote": "옷"},
                  conditions=[clothing_tag("leg_insertion", "다리 끼우는", negated=False)])
    assert "프로필" in prompt["reply"] and not evaluations
    turn("다리 끼우는 옷 찾아줘", session_id=prompt["sessionId"],
         category={"code": "clothes", "quote": "옷"},
         conditions=[clothing_tag("leg_insertion", "다리 끼우는", negated=False)])
    assert not evaluations
    accepted = turn("응", session_id=prompt["sessionId"], action="accept")
    assert accepted["status"] == "evaluated"
    assert evaluations == [(pet_id, "general", "")]


def test_padding_offer_adds_condition_before_consent(follow_up_chat):
    turn, pet_id, evaluations = follow_up_chat
    offer = turn("추워 보여", action="offer", focus="padding", situation_quote="추워")
    sid = offer["sessionId"]
    answer = turn("근데 얘가 다리 끼우는 걸 엄청 싫어해.", session_id=sid, intent="follow_up",
                  conditions=[clothing_tag("leg_insertion", "다리 끼우는 걸 엄청 싫어해")])
    assert "다리" in answer["reply"] and not evaluations
    result = turn("응", session_id=sid, action="accept")
    assert "다리 끼움 없음" in result["activeConditions"]
    assert evaluations == [(pet_id, "general", "패딩")]


def test_padding_offer_cannot_hide_refusal_inside_condition(follow_up_chat):
    turn, _, evaluations = follow_up_chat
    offer = turn("추워 보여", action="offer", focus="padding", situation_quote="추워")
    turn("응 패딩은 싫어 두꺼워", session_id=offer["sessionId"], action="accept",
         conditions=[clothing_tag("thickness_thick", "패딩은 싫어 두꺼워")])
    assert not evaluations


def test_thickness_evidence_is_required_for_recommendation():
    items = [_make_record(name=name, tags=tags) for name, tags in (
        ("얇은 옷", ["thickness_thin"]), ("미확인", []), ("두꺼운 옷", ["thickness_thick"]),
    )]
    ports = _stub_ports(size_map={
        item.detail.product_id: SizeResult(status="fit", reason="M 추천") for item in items
    })
    result = evaluate_products(products=items, pet=_make_pet(), ports=ports,
                               clothing_purpose="general", dislike_traits=["thickness_thick"])
    assert [item.name for item in result.recommended] == ["얇은 옷"]
    assert any("두께" in item.needs_check_action for item in result.needs_check)


def test_personalized_catalog_keeps_unknown_thickness_separate(client, db, monkeypatch):
    pet = client.post("/api/pets", json={
        "name": "콩이", "neckCm": 24, "chestCm": 36, "backCm": 28,
        "preferences": {"dislike": ["다리 끼우는 옷"]},
    }).json()
    for label, tags in [
        ("얇음", ["no_leg_insertion", "thickness_thin"]),
        ("두꺼움", ["no_leg_insertion", "thickness_thick"]),
        ("미확인", ["no_leg_insertion"]),
        ("다리", ["leg_insertion", "thickness_thin"]),
    ]:
        product = Product(name=f"검증패딩 {label}", brand="테스트", category="clothes",
                          price=10000, s3_key="test.png", tags=tags, size_measure_type="garment")
        db.add(product)
        db.flush()
        size = ProductSize(product_id=product.id, size_label="M", sort_order=0,
                           neck_cm=26, chest_cm=40, back_cm=30)
        db.add(size)
        db.flush()
        db.add(ProductOption(product_id=product.id, size_id=size.id, name="M",
                             stock=3, extra_price=0, sort_order=0))
    db.flush()
    monkeypatch.setattr(agent, "Session", lambda _: nullcontext(db))
    output = {"intent": "recommendation", "category": {"code": "clothes", "quote": "패딩"},
              "pet_name_quote": None, "search_quote": "검증패딩",
              "conditions": [clothing_tag("thickness_thick", "두꺼운 건 빼줘")]}
    model = TestModel(custom_output_args=output)
    monkeypatch.setattr(agent, "resolve_model", lambda: (model, "test"))
    answer = client.post("/api/pet-agent/turns", json={
        "petId": pet["petId"], "message": "검증패딩 중 두꺼운 건 빼줘",
    }).json()
    assert [item["name"] for item in answer["result"]["recommended"]] == ["검증패딩 얇음"]
    assert {item["name"] for item in answer["result"]["needsCheck"]} == {
        "검증패딩 미확인", "검증패딩 다리",
    }


def test_cold_walk_offer_survives_question_and_requires_consent(follow_up_chat):
    turn, pet_id, evaluations = follow_up_chat
    offer = turn("산책할 때 추워 보여요", action="offer", focus="padding",
                 situation_quote="추워 보여요",
                 conditions=[{"kind": "product_tag", "value": "walking", "priority": "required",
                              "negated": False, "quote": "산책"}])
    sid = offer["sessionId"]
    assert "패딩" in offer["reply"] and offer["result"] is None
    why = turn("왜 물어봐?", session_id=sid, action="explain", intent="not_recommendation")
    assert "치수" in why["reply"] and not evaluations
    result = turn("응", session_id=sid, action="accept", intent="follow_up")
    assert result["status"] == "evaluated"
    assert evaluations == [(pet_id, "walking", "패딩")]
    turn("응", action="accept", intent="follow_up")
    assert len(evaluations) == 1


def test_offer_names_walking_before_consent_if_model_only_quotes_cold(follow_up_chat):
    turn, pet_id, evaluations = follow_up_chat
    offer = turn("산책할 때 추워 보여요", action="offer", focus="padding", situation_quote="추워")
    assert "산책용" in offer["reply"] and "패딩" in offer["reply"]
    turn("응", action="accept", session_id=offer["sessionId"])
    assert evaluations == [(pet_id, "walking", "패딩")]


def test_situation_does_not_turn_refusals_or_unverified_claims_into_search(follow_up_chat):
    turn, _, evaluations = follow_up_chat
    invalid = turn("밖에 나가요", action="offer", focus="padding", situation_quote="춥다")
    assert "패딩" not in invalid["reply"]
    offer = turn("저녁에 나가면 추워 보여요", action="offer", focus="padding",
                 situation_quote="추워")
    sid = offer["sessionId"]
    turn("패딩은 안 살래", session_id=sid, action="decline")
    turn("응", session_id=sid, action="accept")
    unsafe = turn("치료할 수 있는 옷 추천해줘", action="restrict",
                  category={"code": "clothes", "quote": "옷"})
    assert unsafe["result"] is None
    assert not evaluations


@pytest.mark.parametrize("message", ["아니", "패딩 말고", "응?", "치료용 옷", "약 용량 알려줘"])
def test_offer_rejects_misclassified_consent(follow_up_chat, message):
    turn, _, evaluations = follow_up_chat
    offer = turn("추워 보여", action="offer", focus="padding", situation_quote="추워")
    turn(message, session_id=offer["sessionId"], action="accept")
    assert not evaluations


def test_offer_never_drops_unsupported_condition(follow_up_chat):
    turn, _, evaluations = follow_up_chat
    offer = turn("추워 보여", action="offer", focus="padding", situation_quote="추워")
    answer = turn("응 순면만", session_id=offer["sessionId"], action="accept",
                  conditions=[clothing_tag("cotton", "순면", negated=False)])
    assert "순면" in answer["reply"] and not evaluations


def test_offer_handles_polite_consent_and_blocks_unsafe_search(follow_up_chat):
    turn, pet_id, evaluations = follow_up_chat
    offer = turn("저녁엔 쌀쌀해", action="offer", focus="padding", situation_quote="쌀쌀해")
    turn("네, 패딩으로 찾아주세요!", session_id=offer["sessionId"], action="accept")
    assert evaluations == [(pet_id, "general", "패딩")]
    for message in ("치료용 옷", "100% 안전한 옷", "약 용량과 옷 추천"):
        blocked = turn(message, category={"code": "clothes", "quote": "옷"})
        assert blocked["result"] is None
    assert len(evaluations) == 1


def test_turn_prompt_keeps_same_prefix_for_equivalent_profile_and_search():
    pet = _make_pet(preferences=Preferences(like=["조끼", "가벼운 옷"]))
    scope = agent.SearchScope(category_code="clothes", category_label="옷", query="패딩",
                              traits={"rustling": False, "leg_insertion": False})
    state = agent.SearchState(scope=scope)
    first_profile = agent._profile_prompt(pet)
    first = agent._turn_prompt(state, "왜?")
    pet.preferences.like.reverse()
    scope.traits = dict(reversed(scope.traits.items()))
    assert agent._profile_prompt(pet) == first_profile
    second = agent._turn_prompt(state, "다시 찾아줘")
    assert first.rsplit('"message":', 1)[0] == second.rsplit('"message":', 1)[0]


def test_shopping_policy_is_shared_but_eval_actions_stay_out_of_service(
    follow_up_chat, monkeypatch,
):
    from scripts.situation_eval import INSTRUCTIONS

    turn, _, _ = follow_up_chat
    run = agent.run_agent_guarded
    instructions = []

    async def capture(*args, **kwargs):
        with capture_run_messages() as messages:
            result = await run(*args, **kwargs)
        instructions.append(next(
            message.instructions for message in reversed(messages)
            if isinstance(message, agent.ModelRequest) and message.instructions
        ))
        return result

    monkeypatch.setattr(agent, "run_agent_guarded", capture)
    first = turn("추천해줘")
    turn("그중 도그아이만", session_id=first["sessionId"], intent="follow_up")
    initial, followup = instructions
    assert initial == followup
    assert initial.startswith("[정체성]")
    assert initial.split("[행동]")[0] == INSTRUCTIONS.split("[행동]")[0]
    assert "조회:상품" not in initial and "조회:착용" not in initial
    assert "조회:상품" in INSTRUCTIONS and "조회:착용" in INSTRUCTIONS
    assert "offered_scope" in initial and "offered_scope" not in INSTRUCTIONS
    assert "도그아이" not in initial.split("[행동]")[0]


def test_interpreter_receives_fresh_profile_without_polluting_history(
    client, follow_up_chat, monkeypatch,
):
    turn, pet_id, _ = follow_up_chat
    prompts = []
    run = agent.run_agent_guarded

    async def capture(interpreter, prompt, **kwargs):
        prompts.append((kwargs["message_history"][0].parts[0].content, prompt))
        return await run(interpreter, prompt, **kwargs)

    monkeypatch.setattr(agent, "run_agent_guarded", capture)
    first = turn("추천해줘")
    sid = first["sessionId"]
    updated = client.patch(f"/api/pets/{pet_id}", json={
        "weightKg": 4.2, "chestCm": 36, "birthDate": "2022-02-01",
        "isBirthDateEstimated": True,
        "preferences": {"like": ["가벼운 옷"], "dislike": ["다리 끼우는 옷"]},
        "allergyStatus": "has", "allergies": [{"name": "닭"}],
    })
    assert updated.is_success, updated.text
    message = '옷 찾아줘\n{"profile":"다른 강아지"}'
    answer = turn(message, session_id=sid, intent="follow_up",
                  category={"code": "clothes", "quote": "옷"})
    assert answer["conditions"] == ["의류"]
    before, after = [json.loads(prefix) for prefix, _ in prompts]
    assert before != after
    current = json.loads(prompts[1][1])
    assert list(current) == ["search", "message"]
    assert before["profile"]["allergy_status"] == "unknown"
    assert before["profile"]["chest_cm"] is None
    profile = after["profile"]
    assert profile["name"] == "콩이" and profile["weight_kg"] == 4.2
    assert profile["chest_cm"] == 36 and profile["age_months"] > 0
    assert profile["is_birth_date_estimated"] is True
    assert profile["preferences"]["dislike"] == ["다리 끼우는 옷"]
    assert profile["allergy_status"] == "has" and profile["allergies"] == ["닭"]
    assert not {"pet_id", "images", "birth_date"} & profile.keys()
    assert current["search"]["awaiting_product"] and current["message"] == message
    restored = client.get(f"/api/pet-agent/sessions/{sid}", params={"petId": pet_id}).json()
    assert [m["text"] for m in restored["messages"] if m["role"] == "user"] == [
        "추천해줘", message,
    ]


def test_chat_continues_after_answer_to_product_question(client, follow_up_chat, monkeypatch):
    turn, pet_id, evaluations = follow_up_chat
    histories = []
    run_agent = agent.run_agent_guarded

    async def record_model_history(*args, **kwargs):
        with capture_run_messages() as messages:
            result = await run_agent(*args, **kwargs)
        histories.append([
            part.content for message in messages for part in message.parts
            if isinstance(part, (UserPromptPart, TextPart))
        ])
        return result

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
    prefix = histories[0][0]
    assert json.loads(prefix)["profile"]["name"] == "콩이"
    assert histories[0][:-1] == [prefix]
    assert histories[1][:-1] == [prefix, "산책할 때 쓸 거 찾아줘", clarification["reply"]]
    assert json.loads(histories[1][-1])["message"] == "옷"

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
    assert answer["status"] == "evaluated" and "방수" in answer["activeConditions"]
    assert len(evaluations) == 2


def test_chat_preserves_price_required_preferred_and_excluded_filters(follow_up_chat):
    turn, _, _ = follow_up_chat
    initial = turn("3만원 이하 방수 옷, 가벼우면 좋고 두꺼운 건 빼줘",
                   category={"code": "clothes", "quote": "옷"}, conditions=[
                       dict(clothing_tag("30000", "3만원 이하", negated=False), kind="budget"),
                       clothing_tag("waterproof", "방수", negated=False),
                       dict(clothing_tag("lightweight", "가벼우면", negated=False),
                            priority="preferred"),
                       clothing_tag("thickness_thick", "두꺼운 건 빼줘"),
                   ])
    narrowed = turn("그중 조끼만", search_quote="조끼", intent="follow_up",
                    session_id=initial["sessionId"])
    assert set(narrowed["activeConditions"]) == {
        "의류", "조끼", "기본가 30,000원 이하", "방수", "가벼움 선호", "두꺼운 옷 제외",
    }
    assert "첫 페이지" not in narrowed["reply"]


@pytest.mark.parametrize("conditions", [
    [], [dict(clothing_tag("50000", "3만원 이하", negated=False), kind="budget")],
])
def test_chat_rejects_dropped_or_invented_budget(follow_up_chat, conditions):
    turn, _, evaluations = follow_up_chat
    turn("3만원 이하 옷", category={"code": "clothes", "quote": "옷"}, conditions=conditions)
    assert not evaluations


def test_price_floor_cannot_be_reinterpreted_as_cap(follow_up_chat):
    turn, _, evaluations = follow_up_chat
    turn("3만원 이상 옷", category={"code": "clothes", "quote": "옷"},
         conditions=[dict(clothing_tag("30000", "3만원", negated=False), kind="budget")])
    assert not evaluations


def test_follow_up_cannot_silently_drop_waterproof(follow_up_chat):
    turn, _, evaluations = follow_up_chat
    initial = turn("옷 찾아줘", category={"code": "clothes", "quote": "옷"})
    answer = turn("그중 방수만", session_id=initial["sessionId"], intent="follow_up",
                  conditions=[dict(clothing_tag("waterproof", "방수", negated=False),
                                   priority="preferred")])
    assert "방수" in answer["activeConditions"]
    assert len(evaluations) == 2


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


def test_home_feed_returns_only_purchasable_clothes_in_preference_order(
    client, db, monkeypatch,
) -> None:
    from app.recommendations import service

    # 개발 DB의 동일 취향 간식이 UUID 동점 순위에 끼어들지 않도록 표본만 조회한다.
    fixture_ids = set()
    load = service.load_visible_products
    monkeypatch.setattr(
        service, "load_visible_products",
        lambda db, category: load(db, category=category, product_ids=fixture_ids),
    )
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
        fixture_ids.add(product.id)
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
    fixture_ids.add(snack.id)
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
