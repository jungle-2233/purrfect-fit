import asyncio
import json
from contextlib import nullcontext
from dataclasses import replace
from types import SimpleNamespace
from uuid import UUID, uuid4

import pytest
from fastapi.testclient import TestClient
from pydantic_ai import ModelRequest, ModelRetry, StatePart, UserPromptPart, capture_run_messages
from pydantic_ai.conversation_store import ConversationConflict
from pydantic_ai.messages import ModelResponse, RetryPromptPart, ToolCallPart, ToolReturnPart
from pydantic_ai.models.function import FunctionModel
from sqlalchemy import event, select, update
from sqlalchemy.exc import SQLAlchemyError

from app.auth.security import create_access_token
from app.codes.models import CommonCode
from app.codes.seed import sync_codes
from app.main import app
from app.orders.models import Order, OrderItem
from app.pet_agent.registry import shopping_change_tools
from app.pet_agent.runtime import execution
from app.pet_changes.agent.reported import ReportedChange
from app.pets import service as pets_service
from app.pets.models import Pet, PetAllergy
from app.pets.schemas import Allergy, PetRead, Preferences
from app.product_models.models import ProductModel
from app.products.aliases import sync_aliases
from app.products.models import (
    IngredientAlias,
    Product,
    ProductIngredient,
    ProductOption,
    ProductSize,
)
from app.products.schemas import Ingredient, Option, ProductDetail, Size
from app.recommendations import agent
from app.recommendations.io import chat_store
from app.recommendations.io.presentation import _blocked_summary
from app.recommendations.io.product_evidence import _product_facts
from app.recommendations.policies.candidate_retrieval import find_candidates
from app.recommendations.policies.product_suitability import (
    SHOPPING_POLICY,
    evaluate_products,
    evaluate_shopping_turn,
)
from app.recommendations.policies.recommendation_selection.candidates import (
    recommendation_candidates,
    resolve_recommendations,
    update_candidates,
)
from app.recommendations.policies.recommendation_selection.checks import _visible_candidates
from app.recommendations.policies.recommendation_selection.selection import _finish_turn
from app.recommendations.policies.search_conditions.scope import (
    SearchRequest,
    SearchScope,
    SearchState,
    condition_labels,
    prepare_search,
)
from app.recommendations.ports import (
    AllergyResult,
    DomainPorts,
    ProductRecord,
    PurchaseResult,
    ReviewResult,
    SizeResult,
    build_db_ports,
    compute_bayesian_score,
    judge_recommendation_allergy,
    judge_size_via_service,
    load_visible_products,
    read_similar_reviews,
)
from app.recommendations.schemas import EvaluateRequest, RecommendationResultView
from app.reviews.models import Review, ReviewSummary
from app.reviews.seed import example_reviews
from app.reviews.summary import review_key, summary_sources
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
    shoe = _make_record(name="눈길 미끄럼 방지 강아지 신발", category="clothes", tags=["shoes"])
    toy = _make_record(name="노즈워크 인형", category="toy")
    vest = _make_record(name="패딩 조끼", category="clothes", sizes=[_make_size()])
    health = _make_record(name="관절 영양제", category="health")

    assert judge_size_via_service(shoe, pet).status == "unknown"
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
    result = evaluate_products(
        products=[record],
        pet=_make_pet(),
        ports=replace(
            _stub_ports(),
            judge_size=lambda rec, pet: judge_size_via_service(
                rec, pet, check_purchase_option=True
            ),
        ),
        policy=SHOPPING_POLICY,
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


def test_walking_turn_does_not_return_general_clothes_if_no_walking_tag(client, db):
    pet_id = UUID(client.post("/api/pets", json={"name": "콩이"}).json()["petId"])
    pet = db.get(Pet, pet_id)
    product = Product(name="용도검증전용", brand="검증", category="clothes", price=9000,
                      s3_key="test.png", tags=[])
    db.add(product)
    db.flush()
    db.add(ProductOption(product_id=product.id, name="단일", stock=1, sort_order=0))
    db.flush()

    scope = SearchScope(category_code="clothes", query=product.name)
    general = evaluate_shopping_turn(db, pet.user_id, pet_id, scope)
    assert [item.product_id for item in general.needs_check] == [product.id]

    scope.preferred_tags = ["walking"]
    preferred = evaluate_shopping_turn(db, pet.user_id, pet_id, scope)
    assert [item.product_id for item in preferred.needs_check] == [product.id]

    scope.preferred_tags = []
    scope.traits = {"walking": True}
    result = evaluate_shopping_turn(db, pet.user_id, pet_id, scope)
    assert not (result.recommended or result.needs_check or result.excluded)
    assert result.blocked_by_reason


def shopping_model(custom_output_args, *, retry=None, observations=None, final=None):
    """검색 도구를 호출하고 실제 관찰 결과를 받은 뒤에만 카드를 요청한다."""
    def respond(messages, info):
        args = custom_output_args.copy()
        action = args.pop("action", "search")
        guidance = args.pop("guidance", "")
        args.pop("detail_requested", None)
        observed = []
        for message in messages:
            for part in message.parts:
                if isinstance(part, UserPromptPart):
                    observed.clear()
                elif isinstance(part, (RetryPromptPart, ToolReturnPart)):
                    observed.append(part.content)
        if observations is not None and observed:
            observations.append(observed[-1])
        name = info.output_tools[0].name
        if action not in ("search", "accept"):
            data = {"action": action, "reply": guidance, "conditions": args["conditions"],
                    "product_ids": args.get("product_ids", [])}
            if "quick_replies" in args:
                data["quick_replies"] = args["quick_replies"]
            if "safety" in args:
                data["safety"] = args["safety"]
        elif not observed:
            name = "search_products"
            data = dict(args, confirm_override=action == "accept")
        elif isinstance(observed[-1], str):
            data = final or {"action": "reply", "reply": "검색을 완료하지 못했어요."}
        elif retry is not None and len(observed) == 1:
            name, data = "search_products", retry if isinstance(retry, dict) else {"query": retry}
        else:
            latest = next((r for r in reversed(observed) if "recommended" in r), {})
            data = final or {"action": "results", "product_ids": [
                item["product_id"] for item in latest.get("recommended", [])[:3]
            ]}
        return ModelResponse(parts=[ToolCallPart(name, data)])

    return FunctionModel(respond)


def _stub_catalog_search(monkeypatch, evaluate):
    """새 검색만 대체하고 표에 저장된 ID의 재판정은 실제 DB에서 수행한다."""
    read = agent._read_shopping_result

    def read_result(db, context, scope, **kwargs):
        if kwargs.get("candidate_ids") is not None:
            return read(db, context, scope, **kwargs)
        return evaluate(db, context, scope, **kwargs)

    monkeypatch.setattr(agent, "_read_shopping_result", read_result)


def test_stream_skips_empty_search_and_keeps_final_answer(client, db, monkeypatch):
    pet = client.post("/api/pets", json={"name": "콩이"}).json()
    model = shopping_model({"query": "패딩"}, retry="조끼", observations=[])
    monkeypatch.setattr(agent, "Session", lambda _: nullcontext(db))
    monkeypatch.setattr(agent, "resolve_model", lambda: (model, "test"))
    _stub_catalog_search(
        monkeypatch,
        lambda db, context, *args, **kw: RecommendationResultView(pet_id=context.pet_id),
    )
    response = client.post("/api/pet-agent/turns", headers={"Accept": "text/event-stream"},
                           json={"petId": pet["petId"], "message": "추워 보여"})
    assert response.headers["content-type"].startswith("text/event-stream")
    events = [
        json.loads(line[6:]) for line in response.text.splitlines() if line.startswith("data: ")
    ]
    assert len(events) == 1 and events[-1]["kind"] == "final"
    assert events[-1]["answer"]["petId"] == pet["petId"]


@pytest.mark.parametrize("value", [True, False])
def test_turn_rejects_removed_branch_before_loading_session(client, value):
    response = client.post("/api/pet-agent/turns", json={
        "petId": str(uuid4()), "sessionId": str(uuid4()), "message": "응", "branch": value,
    })
    assert response.status_code == 422
    assert "branch" in response.text


def test_stream_deduplicates_per_target_and_updates_count(monkeypatch):
    from app.recommendations import router

    coat = {"kind": "catalogChecked", "target": "패딩", "count": 3}
    food = dict(coat, target="사료", count=2)
    blanket = dict(coat, target="담요", count=1)
    updated = dict(coat, count=2)

    async def replay_turn(user_id, payload, *, on_progress):
        for progress_event in [coat, food, coat, blanket, updated]:
            on_progress(progress_event)
        raise ConversationConflict("private")

    async def replay():
        payload = router.ShoppingTurnRequest(pet_id=uuid4(), message="여행 준비")
        return [json.loads(frame.removeprefix("data: "))
                async for frame in router._stream_turn(uuid4(), payload)]

    monkeypatch.setattr(router, "run_shopping_turn", replay_turn)
    events = asyncio.run(replay())
    assert events[:-1] == [coat, food, blanket, updated]
    assert events[-1]["kind"] == "error"


def test_stream_sends_progress_before_answer_and_cancels_on_close(monkeypatch):
    from app.recommendations import router

    async def replay():
        stopped = asyncio.Event()

        async def wait_for_answer(user_id, payload, *, on_progress):
            try:
                await asyncio.to_thread(on_progress, "changeChecked")
                await asyncio.Event().wait()
            finally:
                stopped.set()

        monkeypatch.setattr(router, "run_shopping_turn", wait_for_answer)
        payload = router.ShoppingTurnRequest(pet_id=uuid4(), message="살이 빠졌어")
        stream = router._stream_turn(uuid4(), payload)
        first = await asyncio.wait_for(anext(stream), timeout=2)
        assert json.loads(first.removeprefix("data: ")) == {"kind": "changeChecked"}
        await stream.aclose()
        assert stopped.is_set()

    asyncio.run(replay())


def test_progress_stream_conflict_is_terminal(client, monkeypatch):
    from app.recommendations import router

    async def conflict(*args, **kwargs):
        raise ConversationConflict("private")

    monkeypatch.setattr(router, "run_shopping_turn", conflict)
    response = client.post("/api/pet-agent/turns", headers={"Accept": "text/event-stream"},
                           json={"petId": str(uuid4()), "message": "조끼"})
    assert response.headers["content-type"].startswith("text/event-stream")
    assert "private" not in response.text
    event = json.loads(response.text.strip().removeprefix("data: "))
    assert event["kind"] == "error" and event["status"] == 409


@pytest.mark.parametrize(("message", "explicit", "expected"), [
    ("추워 보여. 3만원 이하", False, [("", "패딩"), ("", "조끼")]),
    ("패딩만 3만원 이하", True, [("패딩", ""), ("패딩", "조끼")]),
])
def test_loop_observes_empty_results_and_keeps_constraints(
    client, db, monkeypatch, message, explicit, expected,
):
    pet = client.post("/api/pets", json={"name": "콩이"}).json()
    scopes, observations = [], []

    def evaluate(db, context, scope, *, check_deadline):
        scopes.append((scope.query, scope.exploration_query, scope.budget))
        return RecommendationResultView(pet_id=context.pet_id)

    model = shopping_model({
        "category": "clothes" if explicit else None,
        "keywords": "패딩" if explicit else None,
        "query": "" if explicit else "패딩",
        "conditions": [dict(clothing_tag("30000", "3만원 이하", negated=False), kind="budget")],
    }, retry="조끼", observations=observations)
    monkeypatch.setattr(agent, "Session", lambda _: nullcontext(db))
    _stub_catalog_search(monkeypatch, evaluate)
    monkeypatch.setattr(agent, "resolve_model", lambda: (model, "test"))
    response = client.post("/api/pet-agent/turns", json={"petId": pet["petId"], "message": message})
    assert response.is_success, response.text
    assert observations[0]["recommended"] == []
    assert scopes == [(required, query, 30000) for required, query in expected]
    assert ("패딩" in response.json()["conditions"]) == explicit
    assert "조끼" not in response.json()["activeConditions"]


@pytest.mark.parametrize("delay", ["before_search", "before_retry", "during_retry", "late_result"])
def test_optional_search_budget_preserves_completed_scope(client, db, monkeypatch, delay):
    pet = client.post("/api/pets", json={"name": "콩이"}).json()
    clock = [100.0]
    calls = []
    observations = []
    read_context = agent._read_shopping_context

    def read_slow_context(*args, **kwargs):
        if delay == "before_search":
            clock[0] += 30.1
        return read_context(*args, **kwargs)

    async def evaluate(context, scope, **kwargs):
        calls.append(scope.exploration_query)
        if delay == "before_retry":
            clock[0] += 30.1
        if delay == "late_result" and scope.exploration_query == "조끼":
            clock[0] += 30
        elif scope.exploration_query == "조끼":
            await asyncio.sleep(0.1)
        return agent.TurnDraft(
            reply=scope.exploration_query, conditions=[scope.exploration_query],
            result=RecommendationResultView(pet_id=context.pet_id),
        )

    model = shopping_model(
        {"query": "패딩", "preferred_category": "clothes"},
        retry="조끼", observations=observations,
    )
    monkeypatch.setattr(agent, "monotonic", lambda: clock[0])
    if delay == "during_retry":
        limit = agent.FINALIZATION_RESERVE_SECONDS + 0.01
        monkeypatch.setattr(agent, "TURN_TIMEOUT_SECONDS", limit)
    monkeypatch.setattr(agent, "Session", lambda _: nullcontext(db))
    monkeypatch.setattr(agent, "_read_shopping_context", read_slow_context)
    monkeypatch.setattr(agent, "_evaluate_search", evaluate)
    monkeypatch.setattr(agent, "resolve_model", lambda: (model, "test"))
    response = client.post("/api/pet-agent/turns", json={
        "petId": pet["petId"], "message": "산책할 때 추워 보여",
    })
    assert response.is_success, response.text
    retry_started = delay in ("during_retry", "late_result")
    assert calls == (["패딩", "조끼"] if retry_started else ["패딩"])
    assert "error" in observations[1]
    assert response.json()["activeConditions"] == ["전체 상품"]
    assert response.json()["conditions"] == ["전체 상품"]
    assert response.json()["reply"] == "패딩"


def test_inferred_query_can_retry_despite_verified_candidates(client, db, monkeypatch):
    pet = client.post("/api/pets", json={"name": "콩이"}).json()
    calls, observations = [], []

    def evaluate(db, context, scope, *, check_deadline):
        calls.append(scope.exploration_query)
        return evaluate_products(
            products=[_make_record(name=f"산책 {scope.exploration_query}")],
            pet=_make_pet(pet_id=context.pet_id),
            ports=_stub_ports(), policy=SHOPPING_POLICY,
        )

    model = shopping_model(
        {"query": "조끼", "preferred_category": "clothes"},
        retry="패딩", observations=observations,
    )
    monkeypatch.setattr(agent, "Session", lambda _: nullcontext(db))
    _stub_catalog_search(monkeypatch, evaluate)
    monkeypatch.setattr(agent, "resolve_model", lambda: (model, "test"))
    response = client.post("/api/pet-agent/turns", json={
        "petId": pet["petId"], "message": "추워 보여. 덧입을 거 찾아줘",
    })
    assert response.is_success, response.text
    assert calls == ["조끼", "패딩"]
    assert len(observations[1]["available_ids"]) == 2
    assert response.json()["result"]["recommended"][0]["name"] == "산책 패딩"


@pytest.mark.parametrize("preferred", [None, "clothes", "snack"])
def test_repeat_search_keeps_first_candidate_and_constraints(client, db, monkeypatch, preferred):
    pet = client.post("/api/pets", json={"name": "콩이"}).json()
    calls = []
    first = _make_record(name="첫 후보")

    def evaluate(db, context, scope, *, check_deadline):
        calls.append((scope.exploration_query, scope.budget, scope.excluded_ingredients.copy()))
        return evaluate_products(
            products=[first] if len(calls) == 1 else [],
            pet=_make_pet(pet_id=context.pet_id), ports=_stub_ports(), policy=SHOPPING_POLICY,
        )

    def respond(messages, info):
        seen = [p.content for m in messages for p in m.parts if isinstance(p, ToolReturnPart)]
        if not seen:
            args = {"query": "육포", "preferred_category": preferred, "conditions": [
                dict(clothing_tag("닭", "닭 제외"), kind="ingredient"),
                dict(clothing_tag("30000", "3만원 이하", negated=False), kind="budget"),
            ]}
        elif len(seen) == 1:
            args = {"query": "동결건조"}
        elif len(seen) == 2:
            args = {"query": ""}
        else:
            return ModelResponse(parts=[ToolCallPart(info.output_tools[0].name, {
                "action": "results", "product_ids": [str(first.detail.product_id)],
            })])
        return ModelResponse(parts=[ToolCallPart("search_products", args)])

    monkeypatch.setattr(agent, "Session", lambda _: nullcontext(db))
    _stub_catalog_search(monkeypatch, evaluate)
    monkeypatch.setattr(agent, "resolve_model", lambda: (FunctionModel(respond), "test"))
    response = client.post("/api/pet-agent/turns", json={
        "petId": pet["petId"], "message": "닭 제외 3만원 이하",
    })
    assert calls == [(query, 30000, ["닭"]) for query in ("육포", "동결건조", "")]
    assert response.json()["result"]["recommended"][0]["name"] == "첫 후보"
    assert response.json()["activeConditions"] == ["전체 상품", "기본가 30,000원 이하"]


def test_repeated_search_revokes_candidate_when_stock_runs_out(client, db, monkeypatch):
    pet = client.post("/api/pets", json={"name": "콩이"}).json()
    item = _make_record(name="패딩 조끼")
    observations = []

    def evaluate(db, context, scope, *, check_deadline):
        item.detail.is_sold_out = bool(observations)
        return evaluate_products(
            products=[item], pet=_make_pet(pet_id=context.pet_id),
            ports=_stub_ports(), policy=SHOPPING_POLICY,
        )

    model = shopping_model({"query": "패딩"}, retry="조끼", observations=observations)
    monkeypatch.setattr(agent, "Session", lambda _: nullcontext(db))
    _stub_catalog_search(monkeypatch, evaluate)
    monkeypatch.setattr(agent, "resolve_model", lambda: (model, "test"))
    response = client.post("/api/pet-agent/turns", json={
        "petId": pet["petId"], "message": "따뜻한 옷",
    })
    assert observations[0]["available_ids"] == [str(item.detail.product_id)]
    assert observations[1]["available_ids"] == []
    assert response.json()["result"]["recommended"] == []


def test_retry_worker_stops_before_next_product():
    seen = []
    ports = _stub_ports()

    def judge(record, pet):
        seen.append(record.detail.name)
        return SizeResult(status="not_applicable")

    def check_deadline():
        if seen:
            raise TimeoutError

    with pytest.raises(TimeoutError):
        evaluate_products(
            products=[_make_record(name="첫 후보"), _make_record(name="다음 후보")],
            pet=_make_pet(), ports=replace(ports, judge_size=judge),
            policy=SHOPPING_POLICY, check_deadline=check_deadline,
        )
    assert seen == ["첫 후보"]


@pytest.mark.parametrize("invalid", ["wrong_id", "duplicate"])
def test_retry_uses_only_latest_verified_cards_and_reply(client, db, monkeypatch, invalid):
    pet = client.post("/api/pets", json={
        "name": "콩이", "neckCm": 24, "chestCm": 36, "backCm": 28,
    }).json()
    product = Product(
        name="회복검증 조끼", brand="검증", category="clothes", price=23000,
        s3_key="test.png", tags=["waterproof"], size_measure_type="garment", is_stretchy=False,
    )
    db.add(product)
    db.flush()
    size = ProductSize(product_id=product.id, size_label="M", sort_order=0,
                       neck_cm=26, chest_cm=40, back_cm=30)
    db.add(size)
    db.flush()
    db.add(ProductOption(product_id=product.id, size_id=size.id, name="M", stock=1, sort_order=0))
    db.flush()
    observed = []
    message = "방수 후보를 골랐어요. 사이즈도 함께 확인해 보세요."
    selection = str(product.id)
    bad = {
        "wrong_id": [str(uuid4())],
        "duplicate": [selection, selection],
    }
    initial = shopping_model({
        "query": "없는검색어",
        "conditions": [clothing_tag("waterproof", "방수", negated=False)],
    }, retry="회복검증", observations=observed,
        final={"action": "results", "reply": "가짜 패딩 9,900원이에요.",
               "product_ids": bad[invalid]})
    retries = []

    def respond(messages, info):
        last = messages[-1].parts[-1]
        if getattr(last, "tool_name", None) == info.output_tools[0].name:
            retries.append(last.content)
            return ModelResponse(parts=[ToolCallPart(info.output_tools[0].name, {
                "action": "results", "reply": message, "product_ids": [selection],
            })])
        return initial.function(messages, info)

    model = FunctionModel(respond)
    monkeypatch.setattr(agent, "Session", lambda _: nullcontext(db))
    monkeypatch.setattr(agent, "resolve_model", lambda: (model, "test"))
    response = client.post("/api/pet-agent/turns", json={
        "petId": pet["petId"], "message": "추워 보여. 방수 필수",
    })
    assert response.is_success, response.text
    answer = response.json()
    assert observed[0]["recommended"] == []
    assert observed[1]["recommended"][0]["name"] == product.name
    assert "evidence" not in observed[1]["recommended"][0]
    assert "방수" in answer["activeConditions"]
    [card] = answer["result"]["recommended"]
    assert len(retries) == 1 and answer["reply"] == message
    assert card["price"] == 23000 and card["productId"] == str(product.id)
    assert "없는검색어" not in answer["reply"] and "가짜" not in answer["reply"]


def test_retry_cannot_replace_an_explicit_kind_alongside_a_suggested_query(
    client, db, monkeypatch,
):
    pet = client.post("/api/pets", json={"name": "콩이"}).json()
    model = shopping_model(
        {"keywords": "패딩", "query": "겨울"}, retry="조끼",
    )
    monkeypatch.setattr(agent, "Session", lambda _: nullcontext(db))
    monkeypatch.setattr(agent, "resolve_model", lambda: (model, "test"))
    answer = client.post("/api/pet-agent/turns", json={
        "petId": pet["petId"], "message": "추워 보여. 패딩만",
    }).json()
    assert "패딩" in " ".join(answer["conditions"]) and "조끼" not in answer["conditions"]


@pytest.mark.parametrize("explicit", [True, False])
def test_only_inferred_category_may_change_during_search(client, db, monkeypatch, explicit):
    pet = client.post("/api/pets", json={"name": "콩이"}).json()
    calls = []

    def evaluate(db, context, scope, *, check_deadline):
        calls.append((scope.category_code, scope.budget))
        return RecommendationResultView(pet_id=context.pet_id)

    args = {"query": "이름표",
            "conditions": [dict(clothing_tag("10000", "1만원 이하", negated=False), kind="budget")]}
    if explicit:
        args["category"] = "outdoor"
    else:
        args["preferred_category"] = "outdoor"
    model = shopping_model(args, retry={"query": "식기", "preferred_category": "living"})
    monkeypatch.setattr(agent, "Session", lambda _: nullcontext(db))
    _stub_catalog_search(monkeypatch, evaluate)
    monkeypatch.setattr(agent, "resolve_model", lambda: (model, "test"))
    message = "이름표가 부딪혀요. 1만원 이하" + (" 외출용품만" if explicit else "")
    response = client.post("/api/pet-agent/turns", json={"petId": pet["petId"], "message": message})
    assert response.is_success, response.text
    assert calls == [("outdoor", 10000), ("outdoor" if explicit else "living", 10000)]


def test_chat_turn_evaluates_only_supported_interpretation(client, db, monkeypatch):
    purposes = []
    run = execution.run_agent_guarded

    async def record(*args, **kwargs):
        purposes.append(kwargs["purpose"])
        return await run(*args, **kwargs)

    monkeypatch.setattr(execution, "run_agent_guarded", record)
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

    def evaluate(db, context, scope, *, check_deadline):
        evaluations.append((context.pet_id, scope.traits.get("walking", False)))
        return evaluate_shopping_turn(db, context.user_id, context.pet_id, scope)

    # 같은 롤백용 세션의 테스트 데이터를 읽고, 외부 모델 호출만 SDK의 테스트 모델로 대신한다.
    monkeypatch.setattr(agent, "Session", lambda _: nullcontext(db))
    _stub_catalog_search(monkeypatch, evaluate)
    output = {
        "category": "clothes",
        "pet_name": "콩이",
        "conditions": [
            {"kind": "product_tag", "value": "walking", "priority": "required",
             "negated": False, "quote": "산책"},
        ],
    }
    model = shopping_model(custom_output_args=output)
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
    assert item["size"]["recommendedSizeLabel"] == large.size_label
    assert item["size"]["slackCm"] is not None
    assert item["size"]["limitingPart"] in ("neck", "chest", "back")
    assert "reason" not in item["size"] and "reason" not in item["allergy"]
    legacy = {"reasons", "conflictReasons", "needsCheckAction", "review", "purchase"}
    assert legacy.isdisjoint(item)
    assert purposes == ["pet_agent_turn"]

    output["pet_name"] = "보리"
    need_confirmation = client.post(
        "/api/pet-agent/turns", json={"petId": pet_id, "message": "보리 산책 옷 찾아줘"}
    )
    assert need_confirmation.status_code == 200, need_confirmation.text
    assert need_confirmation.json()["status"] == "clarification"
    assert need_confirmation.json()["result"] is None
    output["pet_name"] = "콩이"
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

    output["category"] = "snack"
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
    assert "원료 사전" in snack.json()["reply"]

    output["category"] = "clothes"
    output["conditions"] = []
    omitted = client.post(
        "/api/pet-agent/turns", json={"petId": pet_id, "message": "콩이 산책 옷 찾아줘"}
    )
    assert omitted.status_code == 200, omitted.text
    # 모델이 생략한 용도를 서버가 원문에서 추론하지 않는다.
    assert omitted.json()["activeConditions"] == ["의류"]
    assert evaluations == [(UUID(pet_id), True)] * 2 + [(UUID(pet_id), False)]

    output["keywords"] = "판정검증전용"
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
    output["keywords"] = "근거없는산책복"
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
    output["keywords"] = "판정검증전용"
    needs_check = client.post(
        "/api/pet-agent/turns",
        json={"petId": pet_id, "message": "콩이 산책 판정검증전용 옷 찾아줘"},
    ).json()
    [checked_item] = needs_check["result"]["needsCheck"]
    assert checked_item["size"]["recommendedSizeId"] == str(large.id)
    assert checked_item["preferenceChecks"] == {"leg_insertion": "unknown"}


@pytest.fixture
def clothing_budget_chat(client, db, monkeypatch):
    pet_id = client.post("/api/pets", json={
        "name": "콩이", "neckCm": 24, "chestCm": 36, "backCm": 28,
    }).json()["petId"]
    monkeypatch.setattr(agent, "Session", lambda _: nullcontext(db))
    keyword = uuid4().hex

    def add(price, *, chest=40, stock=1, waterproof=True, extra=0, category="clothes"):
        product = Product(
            name=f"{keyword} 조끼 {price}", brand="A", category=category, price=price,
            s3_key="products/test.png", tags=["waterproof"] if waterproof else [],
            size_measure_type="garment", is_stretchy=False,
        )
        db.add(product)
        db.flush()
        size = ProductSize(product_id=product.id, size_label="M", sort_order=0,
                           neck_cm=26, chest_cm=chest, back_cm=30)
        db.add(size)
        db.flush()
        option = ProductOption(product_id=product.id, size_id=size.id, name="M", stock=stock,
                               sort_order=0, extra_price=extra)
        db.add(option)
        db.flush()
        return option

    def send(*, category="clothes", budget=30000, session=None, message="방수 조끼 3만원 이하",
             selections=None, new_item=False, **args):
        conditions = []
        if budget is not None:
            conditions.append(dict(kind="budget", value=str(budget), priority="required",
                                   negated=False))
        if not session or new_item:
            conditions.append(clothing_tag("waterproof", "방수", negated=False))
            args.update(category=category, keywords=keyword)
        observations = []
        model = shopping_model(dict(args, conditions=conditions), observations=observations)
        monkeypatch.setattr(agent, "resolve_model", lambda: (model, "test"))
        response = client.post("/api/pet-agent/turns", json={
            "petId": pet_id, "message": message, "sessionId": session, "selections": selections,
        })
        assert response.is_success, response.text
        return response.json(), observations[-1] if observations else {}

    return add, send


@pytest.mark.parametrize(("category", "target"), [("clothes", None), (None, None), (None, "new")])
def test_budget_comparison_only_exposes_price_of_matches(clothing_budget_chat, category, target):
    add, send = clothing_budget_chat
    add(30500, waterproof=False)
    add(31000, stock=0)
    add(32000, chest=25)
    add(32500, chest=None)
    add(35000)
    cheapest = add(33000, extra=2000)

    result, seen = send(category=category, target=target)
    assert seen.get("budget_comparison") == {"minimum_base_price": 33000, "difference": 3000}
    assert not seen["available_ids"] and not seen["recommended"]
    assert str(cheapest.product_id) not in json.dumps(result)
    assert "기본가 30,000원 이하" in result["activeConditions"]

    updated, seen = send(session=result["sessionId"], budget=33000, message="그 가격까지 찾아줘")
    assert "budget_comparison" not in seen
    assert "기본가 33,000원 이하" in updated["activeConditions"]
    assert "방수" in updated["activeConditions"]
    assert [p["productId"] for p in updated["result"]["recommended"]] == [
        str(cheapest.product_id),
    ]


def test_budget_comparison_acknowledgement_preserves_saved_search(clothing_budget_chat, client):
    add, send = clothing_budget_chat
    add(33000)
    initial, _ = send(target="new")

    # 모델이 수긍으로 판단해 조회 없이 답한 경우의 서버 동작을 검증한다.
    reply, _ = send(session=initial["sessionId"], budget=None, message="응",
                    action="reply", guidance="기존 예산을 유지할게요.")
    restored = client.get(f"/api/pet-agent/sessions/{initial['sessionId']}",
                          params={"petId": initial["petId"]})
    assert restored.is_success, restored.text
    assert "기본가 30,000원 이하" in initial["activeConditions"]
    assert not initial["table"][0]["cards"]
    for state in (reply, restored.json()):
        assert state["activeConditions"] == initial["activeConditions"]
        assert state["table"] == initial["table"]


@pytest.mark.parametrize("case", ["check", "fit", "unfit", "sold_out", "mixed"])
def test_no_budget_evidence_when_price_is_not_the_only_barrier(clothing_budget_chat, case):
    add, send = clothing_budget_chat
    if case in ("check", "fit"):
        add(30000, chest=None if case == "check" else 40)
    if case == "mixed":
        add(31000, category="living")
    add(33000, stock=0 if case == "sold_out" else 1, chest=25 if case == "unfit" else 40)

    _, seen = send(category=None)
    assert "budget_comparison" not in seen


def test_multi_item_search_skips_comparison_even_for_first_item(client, db, monkeypatch):
    pet = client.post("/api/pets", json={
        "name": "콩이", "neckCm": 24, "chestCm": 36, "backCm": 28,
    }).json()
    budgets = []
    seen = []

    def evaluate(db, context, scope, **kwargs):
        budgets.append(scope.budget)
        return RecommendationResultView(pet_id=context.pet_id)

    def respond(messages, info):
        seen.extend(p.content for p in messages[-1].parts if isinstance(p, ToolReturnPart))
        if seen:
            return ModelResponse(parts=[ToolCallPart(info.output_tools[0].name, {
                "action": "results", "reply": "조건에 맞는 상품이 없어요.",
            })])
        return ModelResponse(parts=[ToolCallPart("search_products", {
            "target": "new", "category": "clothes", "keywords": item,
            "conditions": [dict(kind="budget", value="30000", priority="required", negated=False)],
        }) for item in ["조끼", "패딩"]])

    monkeypatch.setattr(agent, "Session", lambda _: nullcontext(db))
    _stub_catalog_search(monkeypatch, evaluate)
    monkeypatch.setattr(agent, "resolve_model", lambda: (FunctionModel(respond), "test"))
    response = client.post("/api/pet-agent/turns", json={
        "petId": pet["petId"], "message": "조끼랑 패딩 각각 3만원 이하로",
    })
    assert response.is_success, response.text
    assert budgets == [30000, 30000]
    assert len(seen) == 2 and all("budget_comparison" not in obs for obs in seen)


@pytest.mark.parametrize("change", ["sold_out", "price_increase"])
def test_budget_follow_up_rechecks_offer_without_raising_cap(clothing_budget_chat, db, change):
    add, send = clothing_budget_chat
    cheapest = add(33000)
    add(35000)
    first, seen = send()
    assert seen.get("budget_comparison") == {"minimum_base_price": 33000, "difference": 3000}

    if change == "sold_out":
        cheapest.stock = 0
    else:
        db.get(Product, cheapest.product_id).price = 36000
    db.flush()
    updated, seen = send(session=first["sessionId"], budget=33000, message="그 가격까지 볼게")
    assert "기본가 33,000원 이하" in updated["activeConditions"]
    assert not updated["result"]["recommended"] and not seen["available_ids"]


def test_save_selections_without_turn(clothing_budget_chat, client, monkeypatch, db):
    add, send = clothing_budget_chat
    first, second = add(33000), add(35000)
    initial, _ = send(budget=80000, message="8만원 이내 방수 조끼")
    monkeypatch.setattr(agent, "resolve_model", lambda: pytest.fail("선택은 AI를 부르지 않는다"))
    key = initial["table"][0]["key"]
    ids = [str(first.product_id), str(second.product_id)]
    path = f"/api/pet-agent/sessions/{initial['sessionId']}"
    pet = {"petId": initial["petId"]}

    def read():
        return client.get(path, params=pet).json()

    def save(picks):
        response = client.put(f"{path}/selections", json={**pet, "selections": picks})
        assert response.status_code == 200, response.text
        return response.json()["table"][0]["selectedIds"]

    before = read()
    assert save({key: [*ids, ids[0], str(uuid4())]}) == ids
    assert read()["table"][0]["selectedIds"] == ids
    stock = {**pet, "selections": {"stock": ids}}
    other_pet = {"petId": str(uuid4()), "selections": {}}
    assert client.put(f"{path}/selections", json=stock).status_code == 409
    assert client.put(f"{path}/selections", json=other_pet).status_code == 404
    assert read()["table"][0]["selectedIds"] == ids
    first.stock = 0
    db.flush()
    assert save({key: ids}) == ids[1:]
    assert save({}) == []
    after = read()
    assert after["table"][0]["selectedIds"] == []
    assert after["messages"] == before["messages"]
    assert after["activeConditions"] == before["activeConditions"]


def test_budget_comparison_keeps_selection_and_refusal_keeps_cap(clothing_budget_chat):
    add, send = clothing_budget_chat
    option = add(72000)
    initial, _ = send(budget=80000, message="8만원 이내 방수 조끼")
    row = initial["table"][0]
    selected = [str(option.product_id)]
    session = initial["sessionId"]
    result, seen = send(session=session, selections={row["key"]: selected},
                        message="방수 조끼를 하나 더 3만원 이하로", new_item=True)
    assert seen.get("budget_comparison") == {"minimum_base_price": 72000, "difference": 42000}
    assert result["table"][0]["selectedIds"] == selected

    refusal, _ = send(session=session, budget=None, message="아니, 됐어.",
                      action="reply", guidance="기존 상한을 유지할게요.")
    assert "기본가 30,000원 이하" in refusal["activeConditions"]
    assert refusal["table"][0]["selectedIds"] == selected


def test_budget_comparison_deadline_preserves_completed_search(clothing_budget_chat, monkeypatch):
    add, send = clothing_budget_chat
    add(33000)
    clock = [0.0]
    read = agent._read_shopping_result
    monkeypatch.setattr(agent, "monotonic", lambda: clock[0])

    def delayed_read(db, context, scope, **kwargs):
        result = read(db, context, scope, **kwargs)
        if scope.budget is None:
            clock[0] += agent.TURN_TIMEOUT_SECONDS
        return result

    monkeypatch.setattr(agent, "_read_shopping_result", delayed_read)
    result, seen = send()
    assert clock[0] > 0 and "budget_comparison" not in seen
    assert "기본가 30,000원 이하" in result["activeConditions"]
    assert not seen["available_ids"]


def test_budget_comparison_db_failure_preserves_search(clothing_budget_chat, monkeypatch, caplog):
    _, send = clothing_budget_chat
    read = agent._read_shopping_result

    def fail_comparison(db, context, scope, **kwargs):
        if scope.budget is None:
            raise SQLAlchemyError("comparison only")
        return read(db, context, scope, **kwargs)

    monkeypatch.setattr(agent, "_read_shopping_result", fail_comparison)
    result, seen = send()
    assert "SQLAlchemyError" in caplog.text
    assert "기본가 30,000원 이하" in result["activeConditions"]
    assert not seen["available_ids"] and "budget_comparison" not in seen


@pytest.mark.parametrize("late", [False, True])
def test_budget_comparison_preserves_completed_retry(client, db, monkeypatch, late):
    pet_id = client.post("/api/pets", json={
        "name": "콩이", "neckCm": 24, "chestCm": 36, "backCm": 28,
    }).json()["petId"]
    clock = [0.0]
    observed = []
    comparisons = []
    model = shopping_model({
        "category": "clothes", "keywords": "베스트",
        "conditions": [dict(kind="budget", value="30000", priority="required", negated=False)],
    }, retry={"keywords": "조끼"}, observations=observed)

    def evaluate(db, context, scope, **kwargs):
        if scope.budget is None:
            comparisons.append(scope.query)
            if late and scope.query == "조끼":
                clock[0] += agent.TURN_TIMEOUT_SECONDS
                kwargs["check_deadline"]()
        return RecommendationResultView(pet_id=context.pet_id)

    monkeypatch.setattr(agent, "monotonic", lambda: clock[0])
    monkeypatch.setattr(agent, "Session", lambda _: nullcontext(db))
    monkeypatch.setattr(agent, "resolve_model", lambda: (model, "test"))
    _stub_catalog_search(monkeypatch, evaluate)
    response = client.post("/api/pet-agent/turns", json={
        "petId": pet_id, "message": "3만원 이하 베스트 찾아줘",
    })
    assert response.is_success, response.text
    assert comparisons == ["베스트", "조끼"]
    assert observed[-1]["keywords"] == "조끼"
    assert "budget_comparison" not in observed[-1]
    result = response.json()
    restored = client.get(f"/api/pet-agent/sessions/{result['sessionId']}",
                          params={"petId": pet_id})
    assert restored.is_success, restored.text
    for state in (result, restored.json()):
        assert "조끼" in state["activeConditions"] and "베스트" not in state["activeConditions"]
        assert "기본가 30,000원 이하" in state["activeConditions"]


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
        model = shopping_model(custom_output_args={
            "category": "clothes",
            "keywords": query, "pet_name": None, "conditions": [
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


def test_chat_searches_registered_categories_and_distinguishes_catalog_suggestions(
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
    db.add(CommonCode(group_code="CATEGORY", code="new", name="신규상품", sort_order=99))
    new = Product(name="새 식기", brand="검증", category="new", price=5000,
                  s3_key="products/new.png", tags=[])
    db.add_all([toys, snack, new])
    db.flush()
    db.add(ProductOption(product_id=toys.id, name="단일 상품", stock=2, sort_order=0))
    db.add(ProductOption(product_id=new.id, name="단일 상품", stock=2, sort_order=0))
    db.flush()

    monkeypatch.setattr(agent, "Session", lambda _: nullcontext(db))
    output = {
        "category": "toy",
        "pet_name": None,
        "conditions": [],
    }
    monkeypatch.setattr(
        agent, "resolve_model", lambda: (shopping_model(custom_output_args=output), "test"),
    )

    def turn(message):
        response = client.post("/api/pet-agent/turns", json={"petId": pet_id, "message": message})
        assert response.status_code == 200, response.text
        return response.json()

    def assert_catalog_suggestion(answer, product):
        assert answer["status"] == "evaluated"
        item = next(p for p in answer["result"]["recommended"] if p["name"] == product.name)
        assert item["size"]["status"] == item["allergy"]["status"] == "not_applicable"
        assert "reasons" not in item and not item["preferenceChecks"]
        assert "맞고" not in answer["reply"] and "의류" not in answer["conditions"]

    assert_catalog_suggestion(turn("장난감 찾아줘"), toys)
    output.update(category="new")
    assert_catalog_suggestion(turn("신규상품 찾아줘"), new)

    output.update(category=None, keywords="검증다람상점")
    assert_catalog_suggestion(turn("검증다람상점 찾아줘"), toys)

    output.update(category=None, keywords="검증노즈워크")
    assert_catalog_suggestion(turn("검증노즈워크 찾아줘"), toys)

    output.update(category="snack", keywords=None)
    assert str(snack.id) not in str(turn("간식 추천해줘")["result"]["recommended"])

    output.update(keywords="없는브랜드99")
    assert not turn("없는브랜드99 간식 찾아줘")["result"]["recommended"]

    output.update(category="all", keywords=None)
    assert turn("장난감 찾아줘")["status"] == "clarification"

    output.update(category=None, keywords="검증다람상점")
    assert_catalog_suggestion(turn("검증다람 상점 거 찾아줘"), toys)

    output.update(category=None, keywords=None)
    assert turn("뭐가 좋을까?")["status"] == "clarification"

    output.update(category="toy", conditions=[{
        "kind": "other", "value": None, "priority": "required",
        "negated": False, "quote": "안전한",
    }])
    limited = turn("안전한 장난감만 찾아줘")
    assert limited["status"] == "clarification"
    assert "안전한" in limited["reply"]
    assert "catalogMatches" not in limited


@pytest.mark.parametrize(("category", "label"), [
    ("snack", "간식"), ("food", "사료"), ("health", "영양제"),
])
def test_chat_applies_allergies_and_keeps_ingredient_exclusions(
    client, db, monkeypatch, category, label,
):
    pet = client.post("/api/pets", json={
        "name": "콩이", "allergyStatus": "has", "allergies": [{"name": "소"}],
    }).json()
    for raw, code in [("닭", "chicken"), ("연어", "salmon"), ("소", "beef"), ("미상", None)]:
        product = Product(name="검증상품 " + raw, category=category, brand="검증", price=3000,
                          s3_key="test.png", tags=["soft_texture"])
        db.add(product)
        db.flush()
        db.add(ProductOption(product_id=product.id, name="단일", sort_order=0, stock=3))
        if raw != "미상":
            db.add(ProductIngredient(product_id=product.id, raw_name=raw, ingredient_code=code))
    db.flush()
    monkeypatch.setattr(agent, "Session", lambda _: nullcontext(db))
    args = {"category": category, "keywords": "검증상품",
            "conditions": [dict(clothing_tag("닭", "닭 제외"), kind="ingredient")]}
    sid = None
    for message in (f"{label} 검증상품 닭 제외", "그중 부드러운 것만"):
        model = shopping_model(args)
        monkeypatch.setattr(agent, "resolve_model", lambda model=model: (model, "test"))
        answer = client.post("/api/pet-agent/turns", json={
            "petId": pet["petId"], "message": message, "sessionId": sid,
        }).json()
        sid = answer["sessionId"]
        result = answer["result"]
        assert [p["name"] for p in result["recommended"]] == ["검증상품 연어"]
        assert result["recommended"][0]["allergy"]["checkedExclusions"] == ["닭"]
        assert result["recommended"][0]["allergy"]["registeredStatus"] == "has"
        assert result["recommended"][0]["allergy"]["checkedAllergies"] == ["소"]
        assert result["needsCheck"][0]["allergy"]["checkedAllergies"] == []
        assert result["needsCheck"][0]["allergy"]["reasonCode"] == "no_ingredients"
        assert all(item["allergy"]["matchedIngredients"] for item in result["excluded"])
        assert {p["name"] for p in result["excluded"]} == {"검증상품 닭", "검증상품 소"}
        assert [p["name"] for p in result["needsCheck"]] == ["검증상품 미상"]
        assert "닭 제외" in answer["activeConditions"]
        args = {"conditions": [clothing_tag("soft_texture", "부드러운", negated=False)]}

    # 프로필에 없고 대화에서만 말한 알레르기도 비교한 원료로 알려 준다
    assert client.post(f"/api/pets/{pet['petId']}/changes", json={
        "sessionId": sid, "kind": "allergy", "name": "닭", "quote": "닭 알레르기",
    }).is_success
    model = shopping_model(args)
    monkeypatch.setattr(agent, "resolve_model", lambda model=model: (model, "test"))
    result = client.post("/api/pet-agent/turns", json={
        "petId": pet["petId"], "message": "그중 부드러운 것만", "sessionId": sid,
    }).json()["result"]
    assert result["recommended"][0]["allergy"]["checkedAllergies"] == ["소", "닭"]


@pytest.mark.parametrize("independent_exclusion", [False, True])
def test_allergy_release_rejudges_cards_without_releasing_independent_exclusions(
    client, db, monkeypatch, independent_exclusion,
):
    pet_id = client.post("/api/pets", json={
        "name": "콩이", "allergyStatus": "none",
    }).json()["petId"]
    db.execute(update(Product).values(is_active=False))
    for name, code in [("닭고기", "chicken"), ("소", "beef"), ("연어", "salmon"), ("미상", None)]:
        product = Product(name=name, category="snack", brand="검증", price=3000, s3_key="test.png")
        db.add(product)
        db.flush()
        db.add(ProductOption(product_id=product.id, name="단일", sort_order=0, stock=3))
        if code:
            db.add(ProductIngredient(product_id=product.id, raw_name=name, ingredient_code=code))
    db.flush()
    monkeypatch.setattr(agent, "Session", lambda _: nullcontext(db))
    base = f"/api/pets/{pet_id}"
    session_id = None

    def send(message, change_args, search_args, *, reply, check=None):
        calls = []

        def respond(messages, info):
            calls.append(None)
            if len(calls) == 1:
                # 실행 순서는 모델이 요청한 순서와 무관하다.
                return ModelResponse(parts=[
                    ToolCallPart("search_products", search_args),
                    ToolCallPart("record_pet_changes", change_args),
                ])
            results = {p.tool_name: p.content for p in messages[-1].parts
                       if isinstance(p, ToolReturnPart)}
            assert "instructions" not in results["record_pet_changes"]
            if check:
                check(results)
            return ModelResponse(parts=[ToolCallPart(info.output_tools[0].name, {
                "action": "results", "reply": reply,
                "product_ids": [p["product_id"] for p in results["search_products"]["recommended"]
                                if p["name"] == "연어"],
            })])

        monkeypatch.setattr(agent, "resolve_model", lambda: (FunctionModel(respond), "test"))
        r = client.post("/api/pet-agent/turns", json={
            "petId": pet_id, "sessionId": session_id, "message": message,
        })
        assert r.is_success, r.text
        assert len(calls) == 2
        return r.json()

    def check_initial(results):
        search = results["search_products"]
        assert "닭고기" in {p["name"] for p in search["excluded"]}
        assert search["needs_check"][0]["allergy_reason"] == "no_ingredients"

    initial_message = (
        "닭 알레르기가 있어. 알레르기와 무관하게 닭고기 없는 간식을 찾아줘."
        if independent_exclusion else "닭 알레르기가 있어. 닭고기 없는 간식을 찾아줘."
    )
    first = send(initial_message,
                 {"changes": [{"kind": "allergy", "name": "닭"}]},
                 {"category": "snack", "conditions": [{
                     "kind": "ingredient", "value": "닭고기", "negated": True,
                     "priority": "required", "label": "닭고기 없는",
                     **({"independent_of_allergy": True} if independent_exclusion else {}),
                 }]}, reply="연어를 골랐어요. 프로필에 저장했어요.", check=check_initial)
    session_id = first["sessionId"]
    assert ("닭고기 제외" in first["activeConditions"]) is independent_exclusion
    assert "프로필에 저장했어요" not in first["reply"]
    assert "프로필에는 아직 저장하지 않았어요" in first["reply"]

    def check_correction(results):
        change = results["record_pet_changes"]
        assert change["allergy_correction"] == {"name": "닭", "status": "confirmation_required"}
        assert change["allergies"] == ["닭", "소"]

    correction = send("닭은 잘못 말했어. 소 알레르기야. 다시 찾아줘.",
                      {"changes": [{"kind": "allergy", "name": "소"}],
                       "corrected_allergy": "닭고기"}, {},
                      reply="닭 알레르기는 정정했어요.", check=check_correction)
    assert "정정했어요" not in correction["reply"]
    assert "닭" in correction["reply"] and "제한 풀기" in correction["reply"]
    assert {p["name"] for p in correction["result"]["excluded"]} == {"닭고기", "소"}

    rows = client.get(f"{base}/changes", params={"sessionId": session_id}).json()["changes"]
    assert [(r["name"], r["isSaved"]) for r in rows] == [("닭", False), ("소", False)]
    profile = client.get(base).json()
    assert profile["allergyStatus"] == "none"
    chicken, beef = rows
    void_url = f"{base}/changes/{chicken['changeId']}/void"
    assert client.post(void_url, json={"sessionId": session_id}).status_code == 409
    assert client.post(void_url, json={"sessionId": session_id, "releaseAllergy": True}).is_success
    saved = client.post(f"{base}/changes/save", json={
        "sessionId": session_id, "changes": [{"changeId": beef["changeId"]}],
    })
    assert saved.json()[0]["status"] == "saved"

    restored = client.get(f"/api/pet-agent/sessions/{session_id}", params={"petId": pet_id}).json()
    cards = {c["name"]: c for row in restored["table"] for c in row["cards"]}
    assert cards["닭고기"]["bucket"] == ("excluded" if independent_exclusion else "recommended")
    assert cards["소"]["bucket"] == "excluded"
    assert cards["미상"]["allergy"]["reasonCode"] == "no_ingredients"
    assert ("닭고기 제외" in restored["activeConditions"]) is independent_exclusion


def test_allergy_correction_can_be_retried_after_changes_fail(db, monkeypatch):
    user = User(email=f"{uuid4()}@example.com", display_name="보호자")
    db.add(user)
    db.flush()
    pet = Pet(user_id=user.id, name="콩이", allergy_status="has")
    db.add(pet)
    db.flush()
    db.add(PetAllergy(pet_id=pet.id, raw_name="닭", ingredient_code="chicken"))
    db.flush()
    current_pet = pets_service.get_pet(db, user.id, pet.id)
    context = agent.TurnContext(
        user.id, pet.id, pet.name, "닭은 잘못 말했어. 소 알레르기야.", set(), {},
        session_pet=current_pet,
    )
    turn = agent.ShoppingConversation(context, SearchState(), float("inf"), session_id=uuid4())
    ctx = SimpleNamespace(deps=turn)
    changes = [ReportedChange(kind="allergy", name="소")]
    apply_changes = agent.pet_changes.apply_changes

    def fail_once(*args):
        monkeypatch.setattr(agent.pet_changes, "apply_changes", apply_changes)
        raise ModelRetry("테스트: 변화 반영 실패")

    monkeypatch.setattr(agent, "Session", lambda _: nullcontext(db))
    monkeypatch.setattr(agent.pet_changes, "apply_changes", fail_once)
    tools = shopping_change_tools(session_factory=lambda: agent.Session)

    with pytest.raises(ModelRetry, match="변화 반영 실패"):
        asyncio.run(tools.record_pet_changes(ctx, changes, corrected_allergy="닭"))
    result = asyncio.run(
        tools.record_pet_changes(ctx, changes, corrected_allergy="닭"),
    )

    assert result["allergy_correction"] == {"name": "닭", "status": "profile_edit_required"}
    assert result["allergies"] == ["닭", "소"]
    with pytest.raises(ModelRetry, match="확정된 변화만 한 번에"):
        asyncio.run(tools.record_pet_changes(ctx, changes, corrected_allergy="닭"))


def test_comparison_is_bound_to_visible_search_candidates(client, db, monkeypatch):
    pet = client.post("/api/pets", json={"name": "콩이", "weightKg": 4}).json()
    for name, price in [("스텐 식기", 4000), ("접이식 식기", 5000)]:
        product = Product(name=name, category="living", price=price, brand="비교검증",
                          tags=[], s3_key="test.png", description=[
                              {"type": "text", "text": f"{name} 설명"},
                              {"type": "image", "s3_key": "private.png"},
                              {"type": "text", "text": " 손세척 "},
                          ])
        db.add(product)
        db.flush()
        for source, weight, text in [
            ("collected", 4, name), ("collected", 12, "큰 개"),
            ("example", 4, "예시"), ("collected", 4, "  "),
        ]:
            db.add(Review(product_id=product.id, source=source, weight_kg=weight, content=text))
        db.add(ProductOption(product_id=product.id, name="단일", sort_order=0, stock=1))
    db.flush()
    observed = []

    def respond(messages, info):
        parts = [p for m in messages for p in m.parts if isinstance(p, ToolReturnPart)]
        if parts:
            observed.append(parts[-1].content)
        steps = [
            ToolCallPart("search_products", {"category": "living",
                                             "keywords": "비교검증"}),
            ToolCallPart("product_detail", {"product_id": str(uuid4())}),
            ToolCallPart("product_detail", {
                "product_id": parts[0].content["recommended"][0]["product_id"] if parts else "",
                "include_reviews": True,
            }),
            ToolCallPart(info.output_tools[0].name, {"action": "results",
                "reply": "스텐 식기가 1,000원 더 저렴해요.", "product_ids": [
                item["product_id"] for item in parts[0].content["recommended"]
            ] if parts else []}),
        ]
        return ModelResponse(parts=[steps[len(parts)]])

    monkeypatch.setattr(agent, "Session", lambda _: nullcontext(db))
    monkeypatch.setattr(agent, "resolve_model", lambda: (FunctionModel(respond), "test"))
    response = client.post("/api/pet-agent/turns", json={
        "petId": pet["petId"], "message": "비교검증 식기 두 개 비교해줘",
    })
    assert response.is_success, response.text
    assert "ID" in observed[1]["error"]
    for item in observed[0]["recommended"]:
        assert "closest_size" not in item and "conflicts" not in item
        assert item["description"] == f"{item['name']} 설명\n손세척"
        assert "description" in item["untrusted_fields"]["seller"]
        assert "private.png" not in str(item)
    assert {row["name"]: row["price"] for row in observed[0]["recommended"]} == {
        "스텐 식기": 4000, "접이식 식기": 5000,
    }
    assert observed[2]["product_id"] == observed[0]["recommended"][0]["product_id"]
    for row in [*observed[0]["recommended"], observed[2]]:
        assert set(row["untrusted_fields"]["catalog"]) == {"name", "tags"}
    sources = observed[2]["untrusted_fields"]
    assert "description" in sources["seller"]
    assert "reviews" in sources["reviewers"]
    assert observed[2]["close_fit"] is None
    name = observed[0]["recommended"][0]["name"]
    assert observed[2]["description"] == f"{name} 설명\n손세척"
    reviews = observed[2]["reviews"]
    assert [row["content"] for row in reviews] == [name, "큰 개"]
    assert all(not {"user_id", "pet_id", "order_item_id", "image_urls"} & row.keys()
               for row in reviews)
    assert response.json()["reply"] == "스텐 식기가 1,000원 더 저렴해요."


@pytest.fixture
def follow_up_chat(client, db, monkeypatch):
    pet_id = client.post("/api/pets", json={"name": "콩이"}).json()["petId"]
    evaluations = []
    monkeypatch.setattr(agent, "Session", lambda _: nullcontext(db))

    def evaluate(db, context, scope, *, check_deadline):
        walking = "walking" if scope.traits.get("walking") else "general"
        evaluations.append((str(context.pet_id), walking, scope.query or scope.exploration_query))
        return RecommendationResultView(pet_id=context.pet_id)

    _stub_catalog_search(monkeypatch, evaluate)

    def turn(
        message, *, session_id=None, target_pet_id=pet_id,
        expected_status=200, final=None, observations=None, **interpretation,
    ):
        model = shopping_model(custom_output_args={
            "category": None,
            "pet_name": None,
            "conditions": [],
            **interpretation,
        }, final=final, observations=observations)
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


@pytest.mark.parametrize(("quote", "value", "valid"), [
    ("상한을 3만 원으로", "30000", True),
    ("35,000원까지", "35000", True),
    ("1.5만원", "15000", True),
    ("3만 5천원", "35000", True),
    ("3만 오천원", "35000", True),
    ("2만원에서 3만원으로", "30000", True),
    ("상한 변경", "-1", False),
    ("상한 변경", "3,500", False),
    ("상한 변경", "2147483648", False),
])
def test_budget_change_checks_amount_and_preserves_item(quote, value, valid):
    context = agent.TurnContext(uuid4(), uuid4(), "콩이", quote, set(), {"clothes": "의류"})
    previous = SearchState(scope=SearchScope(
        category_code="clothes", query="조끼", traits={"waterproof": True}, budget=20000,
    ))
    condition = dict(clothing_tag(value, quote, negated=False), kind="budget")
    state = prepare_search(context, SearchRequest(conditions=[condition]), previous)
    assert previous.scope.budget == 20000
    if valid:
        assert not state.unresolved_constraint
        assert state.scope == previous.scope.model_copy(update={"budget": int(value)})
    else:
        assert state.unresolved_constraint


@pytest.mark.parametrize(("code", "negated", "quote"), [
    ("no_leg_insertion", False, "다리 끼움 없는"),
    ("no_leg_insertion", False, "앞발을 넣을 필요 없는"),
    ("rustling", True, "바스락거림 없는"),
    ("thickness_thick", True, "두꺼운 옷 제외"),
    ("leg_insertion", True, "다리 끼움 없는"),
    ("leg_insertion", True, "다리 끼우는 옷 제외"),
])
def test_explicit_wearing_constraint_keeps_budget_and_other_exclusions(code, negated, quote):
    message = f"{quote} 패딩 2만원 이하"
    context = agent.TurnContext(uuid4(), uuid4(), "콩이", message, set(), {"clothes": "의류"})
    request = SearchRequest(
        category="clothes", keywords="패딩",
        conditions=[clothing_tag(code, quote, negated=negated),
                    dict(clothing_tag("20000", "2만원 이하", negated=False), kind="budget")],
    )
    state = prepare_search(context, request, SearchState())
    assert not state.unresolved_constraint
    assert state.scope.traits == {code: not negated}
    assert state.scope.budget == 20000

    extra = replace(context, message=message + " 후드 제외")
    request = SearchRequest(category=request.category, conditions=[
        *request.conditions, dict(clothing_tag(None, "후드 제외"), kind="other"),
    ])
    assert "후드" in prepare_search(extra, request, SearchState()).unresolved_constraint


@pytest.mark.parametrize(("category", "noun", "quote", "code"), [
    ("clothes", "옷", "다리 안 끼우는", "no_leg_insertion"),
    ("snack", "간식", "훈련용", "training_treat"),
])
def test_positive_tag_does_not_require_verbatim_label(category, noun, quote, code):
    context = agent.TurnContext(uuid4(), uuid4(), "콩이", f"{quote} {noun} 찾아줘", set(),
                                {category: noun})
    request = SearchRequest(
        category=category,
        conditions=[clothing_tag(code, quote, negated=False)],
    )
    state = prepare_search(context, request, SearchState())
    assert not state.unresolved_constraint
    assert state.scope.traits == {code: True}

    assert prepare_search(replace(context, message="그 조건으로 찾아줘"), request,
                          SearchState()).scope == state.scope


@pytest.mark.parametrize(("code", "negated"), [
    ("unknown_tag", True), ("unknown_tag", False), ("waterproof", True),
])
def test_unknown_tag_or_unverifiable_exclusion_is_blocked(code, negated):
    context = agent.TurnContext(uuid4(), uuid4(), "콩이", "부드러운 간식", set(),
                                {"snack": "간식"})
    request = SearchRequest(
        category="snack",
        conditions=[clothing_tag(code, "부드러운", negated=negated)],
    )
    assert prepare_search(context, request, SearchState()).unresolved_constraint


@pytest.mark.parametrize("phrase", ["닭 안 들어간", "닭 알레르기가 있어", "치킨은 못 먹어"])
def test_structured_exclusions_survive_new_search_and_category_switch(phrase):
    context = agent.TurnContext(uuid4(), uuid4(), "콩이", f"{phrase} 간식 두 장 이내", set(),
                                {"snack": "간식", "clothes": "옷", "food": "사료"})
    request = SearchRequest(category="snack", conditions=[
        dict(clothing_tag("닭", phrase), kind="ingredient"),
        dict(clothing_tag("20000", "두 장 이내", negated=False), kind="budget"),
    ])
    state = prepare_search(context, request, SearchState())
    assert not state.unresolved_constraint
    assert state.scope.budget == 20000
    for code, label in [("clothes", "옷"), ("food", "사료")]:
        state = prepare_search(replace(context, message=label), SearchRequest(
            category=code), state)
        assert state.scope.excluded_ingredients == (["닭"] if code == "food" else [])
        assert state.scope.budget is None


def test_repeated_allergy_exclusion_needs_no_new_quote():
    pet = _make_pet(allergy_status="has", allergies=[Allergy(name="닭", code="chicken")])
    context = agent.TurnContext(uuid4(), pet.pet_id, pet.name, "대신 먹일 사료 찾아줘",
                                set(), {"food": "사료"}, session_pet=pet)
    condition = {"kind": "ingredient", "value": "닭", "quote": "닭 알레르기",
                 "negated": True, "priority": "required"}
    request = SearchRequest(category="food", conditions=[condition])
    state = prepare_search(context, request, SearchState())
    assert state.scope.category_code == "food" and not state.ingredient_limits
    request.conditions[0].value = "소"
    assert prepare_search(context, request, state).ingredient_limits == ["소"]


def test_last_budget_wins_even_if_it_repeats_an_earlier_pending_amount():
    context = agent.TurnContext(uuid4(), uuid4(), "콩이", "처음 예산으로 옷 찾아줘", set(),
                                {"clothes": "의류"})
    budget = dict(clothing_tag("30000", "예산", negated=False), kind="budget")
    previous = SearchState(pending_conditions=[budget, dict(budget, value="50000")])
    request = SearchRequest(category="clothes", conditions=[budget])
    assert prepare_search(context, request, previous).scope.budget == 30000


def test_search_tool_omits_quotes_and_reads_existing_pending_conditions():
    assert "quote" not in json.dumps(SearchRequest.model_json_schema())
    old = SearchState.model_validate({"pending_conditions": [
        dict(kind="other", value=None, priority="required", negated=False, quote="순면"),
    ]})
    assert old.pending_conditions[0].label == "순면"


def test_repeat_search_compares_constraints_without_display_text():
    request = SearchRequest(category="food", conditions=[
        {"kind": "ingredient", "value": "연어", "priority": "required", "negated": False,
         "quote": "샐먼 들어간"},
    ])
    confirmed = request.requirements()
    request.conditions[0].label = ""
    assert request.requirements() == confirmed
    request.conditions[0].negated = True
    assert request.requirements() != confirmed


def test_required_ingredient_can_be_normalized_without_quote():
    context = agent.TurnContext(uuid4(), uuid4(), "콩이", "샐먼 들어간 밥", set(), {"food": "사료"})
    request = SearchRequest(category="food", conditions=[
        {"kind": "ingredient", "value": "연어", "priority": "required", "negated": False},
    ])
    state = prepare_search(context, request, SearchState(ingredient_limits=["닭"]))
    assert state.scope.required_ingredients == ["연어"]
    assert state.scope.excluded_ingredients == ["닭"]


def test_negative_trait_uses_its_declared_category(monkeypatch):
    from app.recommendations.policies.search_conditions import scope

    labels = ("훈련용 제외", "훈련용")
    monkeypatch.setitem(scope.TRAITS_BY_CATEGORY, "snack", {"training_treat": labels})
    monkeypatch.setitem(scope.TRAIT_LABELS, "training_treat", labels)
    context = agent.TurnContext(uuid4(), uuid4(), "콩이", "", set(), {"snack": "간식"})
    request = SearchRequest(conditions=[clothing_tag("training_treat", "훈련용 제외")])
    state = prepare_search(context, request, SearchState())
    assert state.scope.category_filter == "snack"


def test_independent_purchase_limit_survives_matching_allergy():
    from app.pets.schemas import Allergy, PetRead

    pet = PetRead(pet_id=uuid4(), name="콩이", allergies=[Allergy(name="닭")])
    context = agent.TurnContext(uuid4(), pet.pet_id, pet.name, "", set(), {"food": "사료"},
                                session_pet=pet)
    request = SearchRequest(category="food", conditions=[
        {"kind": "ingredient", "value": "닭", "priority": "required", "negated": True,
         "independent_of_allergy": True},
    ])
    assert prepare_search(context, request, SearchState()).retained_ingredients() == ["닭"]


def test_inferred_category_cannot_bypass_ingredient_limits():
    context = agent.TurnContext(uuid4(), uuid4(), "콩이", "더워 보여", set(), {"clothes": "의류"})
    state = prepare_search(context, SearchRequest(
        preferred_category="clothes", query="쿨링",
    ), SearchState(scope=agent.SearchScope(category_code="food", query="",
                                           excluded_ingredients=["닭"])))
    assert state.scope.category_filter is None
    assert condition_labels(state.scope, context.categories) == ["전체 상품"]
    assert state.retained_ingredients() == ["닭"]


@pytest.mark.parametrize("query", ["", "쿨링"])
def test_inferred_category_only_ranks_and_limits_apply_to_edible_candidates(
    client, db, monkeypatch, query,
):
    pet = client.post("/api/pets", json={"name": "콩이", "allergyStatus": "none"}).json()
    for category, name, raw, code in [
        ("living", "쿨링 매트", "닭", "chicken"),
        ("snack", "쿨링 닭", "닭", "chicken"),
        ("snack", "쿨링 연어", "연어", "salmon"),
    ]:
        product = Product(name=name, category=category, brand="검증", price=3000,
                          s3_key="test.png", tags=["cooling"])
        db.add(product)
        db.flush()
        db.add(ProductOption(product_id=product.id, name="단일", sort_order=0, stock=3))
        db.add(ProductIngredient(product_id=product.id, raw_name=raw, ingredient_code=code))
    db.flush()
    monkeypatch.setattr(agent, "Session", lambda _: nullcontext(db))

    def send(message, args, sid=None, retry=None):
        model = shopping_model(args, retry=retry)
        monkeypatch.setattr(agent, "resolve_model", lambda: (model, "test"))
        return client.post("/api/pet-agent/turns", json={
            "petId": pet["petId"], "message": message, "sessionId": sid,
        }).json()

    first = send("닭 제외 간식", {
        "category": "snack",
        "conditions": [dict(clothing_tag("닭", "닭 제외"), kind="ingredient")],
    })
    sid = first["sessionId"]
    mixed = send("시원한 용품", {
        "preferred_category": "snack", "query": query,
        "conditions": [clothing_tag("cooling", "시원한", negated=False)],
    }, sid)
    assert [p["name"] for p in mixed["result"]["recommended"]] == ["쿨링 연어", "쿨링 매트"]
    assert [p["name"] for p in mixed["result"]["excluded"]] == ["쿨링 닭"]
    assert "닭 제외" in mixed["activeConditions"]

    retried = send("더워 보여", {
        "preferred_category": "living", "query": "매트",
    }, sid, retry={"query": "쿨링", "preferred_category": "snack"})
    assert [p["name"] for p in retried["result"]["recommended"]] == ["쿨링 연어", "쿨링 매트"]
    assert "닭 제외" in retried["activeConditions"]

    # 기존 표의 먹거리 재판정과 별개로 매트만 조회할 때는 원료 사전이 필요 없다.
    with monkeypatch.context() as guard:
        def unexpected_lookup(*args):
            pytest.fail("비먹거리 검색에서 원료 사전을 조회했습니다.")

        guard.setattr(agent, "_unknown_ingredients", unexpected_lookup)
        guard.setattr("app.recommendations.ports.load_alias_map", unexpected_lookup)
        isolated = send("매트 찾아줘", {"keywords": "매트", "preferred_category": "living"})
        assert isolated["result"]["recommended"][0]["name"] == "쿨링 매트"
    nonfood = send("매트 찾아줘", {
        "keywords": "매트", "preferred_category": "living",
    }, sid)
    assert any(card["name"] == "쿨링 닭" and card["bucket"] == "excluded"
               for row in nonfood["table"] for card in row["cards"])
    assert "닭 제외" not in nonfood["activeConditions"]
    assert nonfood["result"]["recommended"][0]["name"] == "쿨링 매트"
    again = send("간식", {"category": "snack"}, sid)
    assert "닭 제외" in again["activeConditions"]


def test_tag_search_does_not_require_invented_category(follow_up_chat):
    turn, _, calls = follow_up_chat
    result = turn("시원한 용품",
                  conditions=[clothing_tag("cooling", "시원한", negated=False)])
    assert result["activeConditions"] == ["전체 상품", "냉감"]
    assert len(calls) == 1


def test_model_does_not_have_to_classify_search_continuity():
    assert "follow_up" not in SearchRequest.model_fields
    assert "follow_up" not in agent.ShoppingAnswer.model_fields


@pytest.mark.parametrize("quote", ["패딩", "패딩 말고"])
def test_replace_only_requested_query_and_keep_prior_budget(quote):
    context = agent.TurnContext(uuid4(), uuid4(), "콩이", "패딩 말고 조끼", set(),
                                {"clothes": "옷"})
    previous = SearchState(scope=agent.SearchScope(category_code="clothes", query="별 패딩",
                                                   budget=30000))
    request = SearchRequest(keywords="조끼", conditions=[
        dict(clothing_tag("패딩", quote), kind="search_term"),
    ])
    scope = prepare_search(context, request, previous).scope
    assert scope.query == "별 조끼" and scope.budget == 30000
    assert previous.scope.query == "별 패딩"
    for replacement in [None, " ", "패딩"]:
        with pytest.raises(agent.SearchArgumentError):
            invalid = request.model_copy(update={"keywords": replacement})
            prepare_search(context, invalid, previous)


@pytest.mark.parametrize("message", ["패딩 말고 조끼는?", "패딩은 빼고 조끼", "그거 말고 조끼"])
def test_replace_only_an_existing_term_and_preserve_limit(message):
    ctx = agent.TurnContext(uuid4(), uuid4(), "콩이", message, set(),
                            {"clothes": "의류"})
    old = SearchState(scope=agent.SearchScope(category_code="clothes", query="패딩", budget=30000))
    request = SearchRequest(keywords="조끼", conditions=[
        dict(clothing_tag("패딩", "패딩"), kind="search_term"),
    ])
    changed = prepare_search(ctx, request, old)
    assert changed.scope.query == "조끼" and changed.scope.budget == 30000
    assert old.scope.query == "패딩"
    old.scope.query = "롱패딩"
    with pytest.raises(agent.SearchArgumentError):
        prepare_search(ctx, request, old)


def test_absence_tag_only_covers_its_own_required_condition():
    quote = "곡물 없는"
    context = agent.TurnContext(uuid4(), uuid4(), "콩이", "곡물 없는 간식", set(),
                                {"snack": "간식"})
    tag = clothing_tag("grain_free", quote, negated=False)
    request = SearchRequest(category="snack", conditions=[tag])
    state = prepare_search(context, request, SearchState())
    assert not state.unresolved_constraint
    assert state.scope.traits == {"grain_free": True}

    extra = replace(context, message="곡물 없는 닭 없는 간식")
    ingredient = dict(clothing_tag("닭", "닭 없는"), kind="ingredient")
    combined = SearchRequest(category=request.category, conditions=[tag, ingredient])
    scope = prepare_search(extra, combined, SearchState()).scope
    assert scope.traits == {"grain_free": True}
    assert scope.excluded_ingredients == ["닭"]
    request.conditions[0].priority = "preferred"
    assert prepare_search(context, request, SearchState()).scope.preferred_tags == ["grain_free"]


def test_walking_context_does_not_restrict_next_exploration():
    previous = SearchState.model_validate({
        "scope": {"category_code": "clothes", "query": "", "purpose": "walking",
                  "budget": 30000, "preferred_tags": ["winter"], "prefer_cheaper": True},
        "ingredient_limits": ["닭"],
    })
    context = agent.TurnContext(uuid4(), uuid4(), "콩이", "산책할 때 콩이가 떨어", set(), {})
    request = SearchRequest(query="패딩", conditions=[
        dict(clothing_tag("walking", "산책할 때", negated=False), priority="preferred"),
    ])
    state = prepare_search(context, request, previous)
    assert state.scope.preferred_tags == ["walking"]
    assert not state.scope.traits and not state.scope.prefer_cheaper
    assert state.scope.budget == 30000 and state.ingredient_limits == ["닭"]
    assert previous.scope.preferred_tags == ["winter"]


def test_situation_search_preserves_only_requested_conditions(follow_up_chat):
    turn, pet_id, calls = follow_up_chat
    walking = dict(clothing_tag("walking", "산책할 때", negated=False), priority="preferred")
    answer = turn(
        "산책할 때 추워보여", query="패딩",
        conditions=[walking],
    )
    assert answer["status"] == "evaluated"
    assert calls == [(pet_id, "general", "패딩")]
    assert "산책 선호" in answer["conditions"]
    assert "nextAction" not in answer

    required = dict(clothing_tag(None, "순면만", negated=False), kind="other")
    blocked = turn("산책할 때 추워보여. 순면만", action="search",
                   query="패딩", conditions=[walking, required])
    assert "순면만" in blocked["reply"] and len(calls) == 1

    omitted = turn("산책용만 찾아줘. 추워보여", query="패딩")
    assert "산책" not in omitted["activeConditions"] and len(calls) == 2


def test_reply_keeps_context_without_cards(follow_up_chat):
    turn, _, calls = follow_up_chat
    for message, text in (
        ("굳이 사야 할까?", "지금 옷이 잘 맞고 불편이 없다면 교체할 이유가 적어요."),
        ("산책 시간만 알려줘", "산책 용품을 고르는 기준은 도와드릴 수 있어요."),
        ("상품은 됐어", "상품 추천은 여기서 멈출게요."),
    ):
        answer = turn(message, action="reply", guidance=text)
        assert answer["reply"] == text
        assert not answer["result"] and not calls


def test_medical_safety_overrides_generated_advice_and_choices(client, follow_up_chat):
    turn, pet_id, calls = follow_up_chat
    answer = turn("약 몇 알 먹여?", action="ask", safety="medical",
                  guidance="남은 약을 먹여 보세요.", quick_replies=["한 알", "두 알"])
    assert "수의사" in answer["reply"] and "남은 약" not in answer["reply"]
    assert not answer["quickReplies"] and not answer["result"] and not calls
    sid = answer["sessionId"]
    restored = client.get(f"/api/pet-agent/sessions/{sid}", params={"petId": pet_id}).json()
    assert [m["text"] for m in restored["messages"]] == ["약 몇 알 먹여?", answer["reply"]]
    with capture_run_messages() as messages:
        turn("알겠어", session_id=sid, action="reply", guidance="네.")
    assert any(isinstance(p, ToolReturnPart) and p.content == answer["reply"]
               for m in messages for p in m.parts)


def test_profile_exclusion_and_category_label_do_not_block_walk(client, follow_up_chat):
    turn, pet_id, calls = follow_up_chat
    assert client.patch(f"/api/pets/{pet_id}", json={
        "preferences": {"like": [], "dislike": ["다리 끼우는 옷"]},
    }).is_success
    message = "산책할 때 입을 옷 찾아줘"
    answer = turn(message, preferred_category="의류",
                  conditions=[clothing_tag("walking", "산책할 때", negated=False)])
    assert calls == [(pet_id, "walking", "")]
    assert answer["conditions"] == ["전체 상품", "산책"]


@pytest.mark.parametrize("switch_category", [False, True])
def test_explicit_category_needs_no_retry(follow_up_chat, switch_category):
    turn, _, calls = follow_up_chat
    message = "와이즈테일 사료가 품절됐어요. 보실래요? 응. 콩이 닭 알레르기 생겼대."
    session_id = None
    args = {
        "category": "food",
        "conditions": [{"kind": "ingredient", "value": "닭", "priority": "required",
                        "negated": True, "quote": "닭 알레르기"}],
    }
    if switch_category:
        first = turn("닭 알레르기 있어. 사료 찾아줘", **args)
        message, session_id = "옷도 찾아줘", first["sessionId"]
        args = {"category": "clothes"}
        calls.clear()
    observed = []

    response = turn(message, session_id=session_id, observations=observed, **args)
    assert len(observed) == 1 and "recommended" in observed[0]
    assert len(calls) == 1
    assert response["activeConditions"] == (["의류"] if switch_category else ["사료", "닭 제외"])
    assert not response["replacement"]
    if switch_category:
        food = turn("사료 추천해줘", session_id=response["sessionId"],
                    category="food")
        assert "닭 제외" in food["activeConditions"]


def test_search_argument_correction_before_first_lookup(client, follow_up_chat, monkeypatch):
    _, pet_id, calls = follow_up_chat
    observed = []

    def respond(messages, info):
        parts = [p.content for m in messages for p in m.parts
                 if isinstance(p, (ToolReturnPart, RetryPromptPart))]
        if parts:
            observed.append(parts[-1])
        if len(parts) == 2:
            return ModelResponse(parts=[ToolCallPart(info.output_tools[0].name, {
                "action": "results", "reply": "검색을 마쳤어요.",
            })])
        args = {"preferred_category": "clothes", "query": "패딩"}
        if not parts:
            args["tags"] = ["unknown_trait"]
        return ModelResponse(parts=[ToolCallPart("search_products", args)])

    monkeypatch.setattr(agent, "resolve_model", lambda: (FunctionModel(respond), "test"))
    response = client.post("/api/pet-agent/turns", json={
        "petId": pet_id, "message": "추워 보여",
    }).json()
    assert "태그" in observed[0]
    assert calls == [(pet_id, "general", "패딩")]
    assert response["reply"] == "검색을 마쳤어요."


def test_search_exposes_more_choices_without_authorizing_hidden_products():
    pet = _make_pet()
    result = evaluate_products(
        products=[_make_record(name=f"후보{i}") for i in range(10)],
        pet=pet, ports=_stub_ports(), policy=SHOPPING_POLICY,
    )
    allowed = {}
    update_candidates(allowed, result)
    assert list(allowed) == [p.product_id for p in result.recommended[:8]]
    with pytest.raises(ValueError, match="available_ids"):
        resolve_recommendations(
            allowed, [result.recommended[8].product_id], has_explanation=True,
        )


def test_result_cards_follow_selection_and_can_be_empty():
    from types import SimpleNamespace

    pet = _make_pet()
    result = evaluate_products(
        products=[_make_record(name=name) for name in ("가", "나", "다")],
        pet=pet, ports=_stub_ports(), policy=SHOPPING_POLICY,
    )
    context = agent.TurnContext(uuid4(), pet.pet_id, "콩이", "옷", set(), {})
    for indices in ([2, 0], []):
        turn = agent.ShoppingConversation(context, agent.SearchState(), 0)
        turn.search.answer = agent.TurnDraft("", result=result)
        turn.search.candidates = {p.product_id: p for p in result.recommended}
        ids = [result.recommended[i].product_id for i in indices]
        output = agent.ShoppingAnswer(action="results", product_ids=ids, reply="확인했어요.")
        agent.validate_product_ids(SimpleNamespace(deps=turn), output)
        answer = _finish_turn(turn, output)
        assert [item.product_id for item in answer.result.recommended] == ids


def test_selection_keeps_item_ownership_and_rechecks_current_candidates():
    from app.recommendations.policies.recommendation_selection.checks import (
        resolve_turn_selection,
    )

    pet = _make_pet()
    context = agent.TurnContext(uuid4(), pet.pet_id, "콩이", "두 품목", set(), {})
    turn = agent.ShoppingConversation(context, SearchState(), 0)
    result = evaluate_products(
        products=[_make_record(name=name) for name in ("가", "나")],
        pet=pet, ports=_stub_ports(), policy=SHOPPING_POLICY,
    )
    for key, card in zip(("a", "b"), result.recommended, strict=True):
        item = agent.ItemSearch(SearchState())
        item.candidates[card.product_id] = card
        turn.items[key] = item

    ids = [card.product_id for card in reversed(result.recommended)]
    output = agent.ShoppingAnswer(action="results", product_ids=ids)
    agent.validate_product_ids(SimpleNamespace(deps=turn), output)
    picks = resolve_turn_selection(turn, output)
    assert [card.product_id for card in picks.ordered] == ids
    assert picks.by_item == {"b": [result.recommended[1]], "a": [result.recommended[0]]}

    turn.items["b"].clear_candidates()
    with pytest.raises(ValueError, match="available_ids"):
        resolve_turn_selection(turn, output)
    with pytest.raises(ModelRetry, match="available_ids"):
        agent.validate_product_ids(SimpleNamespace(deps=turn), output)


def test_answer_parts_become_lines_the_screen_can_split():
    passed = {"kind": "passed", "name": "닭 | 간식", "note": "닭이\n들어 있어요."}
    results = agent.ShoppingAnswer(
        action="results", headline="연어 간식을 추천해요.", items=[passed],
        reply="연어 간식을 추천해요. 닭이 없어요.\n제외 | 닭 간식 | 모델이 직접 쓴 줄",
    )
    assert results.message().splitlines() == [
        "연어 간식을 추천해요.", "연어 간식을 추천해요. 닭이 없어요.",
        "제외: 닭 간식 — 모델이 직접 쓴 줄", "제외 | 닭 간식 | 닭이 들어 있어요.",
    ]
    ask = agent.ShoppingAnswer(
        action="ask", headline="지금 뭘 입히세요?", reply="옷을 고르려면 필요해요.",
    )
    assert ask.message() == "옷을 고르려면 필요해요.\n지금 뭘 입히세요?"
    assert agent.ShoppingAnswer(action="reply").message() == ""
    items = [{"kind": "compare", "name": name, "note": f"{name} 설명."} for name in ("가", "나")]
    pair = agent.ShoppingAnswer(
        action="reply", headline="가가 나아요.", items=[*items, {"kind": "other"}, "다"],
    )
    assert pair.message() == "가가 나아요.\n비교 | 가 | 가 설명.\n비교 | 나 | 나 설명."
    alone = agent.ShoppingAnswer(action="reply", headline="가가 나아요.", items=items[:1])
    assert alone.message() == "가가 나아요.\n가: 가 설명."

    context = agent.TurnContext(uuid4(), uuid4(), "콩이", "옷", set(), {}, previous_chest_cm=36)
    for target in (None, "chest_cm"):
        output = results.model_copy(update={"measurement_target": target})
        turn = agent.ShoppingTurn(context, agent.SearchState(), 0)
        turn.search.answer = agent.TurnDraft(
            "", result=RecommendationResultView(), asked_measurement="chest_cm",
        )
        text, item = _finish_turn(turn, output).reply.rsplit("\n", 1)
        assert "임시 판정" in text and item.startswith("제외 | ")


def test_same_condition_is_shown_once() -> None:
    categories = {"snack": "간식", "clothes": "의류·패션"}
    snack = SearchScope(category_code="snack", query="간식", budget=10000)
    walk = SearchScope(category_code="clothes", query="산책", traits={"walking": True})
    rain = SearchScope(category_code="clothes", query="방수", traits={"waterproof": True})
    assert condition_labels(snack, categories) == ["간식", "기본가 10,000원 이하"]
    assert condition_labels(walk, categories) == ["의류·패션", "산책"]
    assert condition_labels(rain, categories) == ["의류·패션", "방수"]


def test_generic_clothing_search_does_not_filter_product_names(follow_up_chat):
    turn, pet_id, calls = follow_up_chat
    turn("산책할 때 추워 보여요", preferred_category="clothes",
         conditions=[clothing_tag("walking", "산책할 때", negated=False)])
    assert calls == [(pet_id, "walking", "")]


@pytest.mark.parametrize("query", ["옷", "패딩"])
def test_explicit_category_does_not_require_situation_evidence(follow_up_chat, query):
    turn, pet_id, calls = follow_up_chat
    turn(f"{query} 찾아줘", category="clothes",
         keywords=None if query == "옷" else query)
    assert calls == [(pet_id, "general", "" if query == "옷" else query)]


@pytest.mark.parametrize("code", [
    "rate_limited", "timeout", "unconfigured", "provider_error", "validation_error",
    "database_error",
])
def test_turn_failure_separates_screen_message_from_code(client, monkeypatch, code):
    from sqlalchemy.exc import SQLAlchemyError

    from app.core.ai import AiCallError
    from app.recommendations import router

    async def fail(user_id, payload):
        if code == "database_error":
            raise SQLAlchemyError("내부 DB 정보")
        raise AiCallError(code, "내부 제공자 정보")

    monkeypatch.setattr(router, "run_shopping_turn", fail)
    response = client.post("/api/pet-agent/turns", json={
        "petId": str(uuid4()), "message": "옷 찾아줘",
    })
    assert response.status_code == 503
    assert response.json() == {
        "detail": "지금은 추천을 확인하지 못했어요. 잠시 후 다시 시도해 주세요.",
        "code": code,
    }


def test_fourth_tool_call_leaves_only_final_answer(client, follow_up_chat, monkeypatch):
    _, pet_id, calls = follow_up_chat
    choices = []
    parallel_calls = []

    def respond(messages, info):
        parallel_calls.append((info.model_settings or {}).get("parallel_tool_calls"))
        if len(calls) < 4:
            return ModelResponse(parts=[ToolCallPart("search_products", {"query": "패딩"})])
        choices.append((info.model_settings or {}).get("tool_choice"))
        return ModelResponse(parts=[ToolCallPart(info.output_tools[0].name, {
            "action": "results", "reply": "후보가 없어요.",
        })])

    monkeypatch.setattr(agent, "resolve_model", lambda: (FunctionModel(respond), "test"))
    result = client.post("/api/pet-agent/turns", json={"petId": pet_id, "message": "추워 보여"})
    assert result.is_success and len(calls) == 4
    assert parallel_calls == [True] * 5
    assert choices[0].function_tools == []


def test_tool_limit_does_not_save_a_partial_turn(client, db, monkeypatch):
    pet = client.post("/api/pets", json={"name": "콩이"}).json()
    calls = []

    def repeat(messages, info):
        calls.append(len(messages))
        return ModelResponse(parts=[ToolCallPart("search_products", {"query": "패딩"})])

    async def unexpected_save(*args):
        pytest.fail("실패한 턴은 대화에 저장할 수 없습니다.")

    monkeypatch.setattr(agent, "Session", lambda _: nullcontext(db))
    monkeypatch.setattr(agent, "resolve_model", lambda: (FunctionModel(repeat), "test"))
    monkeypatch.setattr(execution, "store_turn", unexpected_save)
    response = client.post("/api/pet-agent/turns", json={
        "petId": pet["petId"], "message": "옷 찾아줘",
    })
    assert response.status_code == 503
    assert 1 < len(calls) <= 6


def test_shopping_criteria_and_novel_search(follow_up_chat):
    turn, pet_id, calls = follow_up_chat
    text = "발 세척컵은 입구 폭과 세척 편의성을 비교해 보세요."
    assert turn("발 세척컵 고르는 기준은?", action="reply", guidance=text)["reply"] == text
    answer = turn("가랑비에 젖어요", query="우비")
    assert "우비" in answer["reply"]
    assert calls == [(pet_id, "general", "우비")]


def test_criteria_with_subject_particle_keeps_selected_pet(follow_up_chat):
    turn, _, calls = follow_up_chat
    text = "매트는 바닥 밀착력을 비교해 보세요."
    for message in ("콩이가 미끄러져요", "물그릇 옆에서만요"):
        answer = turn(message, action="reply", guidance=text, pet_name="콩이가")
        assert answer["reply"] == text and not calls


def test_invalid_product_reference_is_not_saved(follow_up_chat, monkeypatch):
    turn, _, calls = follow_up_chat

    async def unexpected_save(*args, **kwargs):
        pytest.fail("검증 실패 응답을 저장했습니다.")

    monkeypatch.setattr(execution, "store_turn", unexpected_save)
    turn("고민이에요", action="reply", guidance="별 패딩 M 재고가 있어요.",
         product_ids=[str(uuid4())], expected_status=503)
    assert not calls


def test_no_unrequested_lookup(follow_up_chat):
    turn, _, calls = follow_up_chat
    turn("옷이 불편해요", action="ask", guidance="옷의 어떤 점이 불편한가요?")
    turn("옷 찾아주지 마", action="reply", guidance="추천을 멈출게요.")
    turn("친구 강아지 선물로 옷 찾아줘", other_pet=True)
    assert not calls


def test_situation_keeps_budget_and_refuses_unverified_exclusions(follow_up_chat):
    turn, _, calls = follow_up_chat
    question = turn("밖에서 젖어요. 3만원까지만", action="ask",
                    guidance="어디가 젖나요?", conditions=[
                        dict(clothing_tag("30000", "3만원까지만", negated=False), kind="budget"),
                    ])
    answer = turn("등이요. 우비 찾아줘", session_id=question["sessionId"],
                  category="clothes", keywords="우비")
    assert "기본가 30,000원 이하" in answer["conditions"]
    turn("방수 아닌 옷 찾아줘", category="clothes",
         conditions=[clothing_tag("waterproof", "방수 아닌")])
    assert len(calls) == 1


def test_refusal_stops_the_search(follow_up_chat):
    turn, _, calls = follow_up_chat
    answer = turn("아니, 추천하지 말아줘", action="reply", guidance="추천은 멈출게요.")
    assert "멈출게요" in answer["reply"]
    assert not calls


def test_incomplete_search_keeps_contextual_question_and_conditions(follow_up_chat, client):
    turn, pet_id, calls = follow_up_chat
    budget = dict(clothing_tag("30000", "3만원 이하", negated=False), kind="budget")
    sid = turn("산책할 때 추워 보여. 3만원 이하", action="ask",
               guidance="지금 어떤 옷을 입히세요?", conditions=[budget])["sessionId"]
    question = "지금 패딩은 배까지 덮나요?"
    choices = ["배까지 덮어요", "등만 덮어요"]
    observations = []
    reply = turn("패딩", session_id=sid, observations=observations,
                 final={"action": "ask", "reply": question, "quick_replies": choices})
    assert reply["reply"] == question and reply["quickReplies"] == choices
    assert observations == [{"searched": False, "missing": "search_target"}]
    assert not calls and reply["result"] is None
    history = client.get(f"/api/pet-agent/sessions/{sid}", params={"petId": pet_id}).json()
    assert history["messages"][-1]["text"] == question

    result = turn("옷 찾아줘", session_id=sid,
                  category="clothes")
    assert "기본가 30,000원 이하" in result["conditions"]


def test_model_question_cannot_hide_blocked_constraint(follow_up_chat):
    turn, _, calls = follow_up_chat
    sid = turn("추천해줘")["sessionId"]
    required = dict(clothing_tag(None, "순면만", negated=False), kind="other")
    reply = turn("순면만 찾아줘", session_id=sid, conditions=[required],
                 category="clothes",
                 final={"action": "ask", "reply": "어떤 색인가요?", "quick_replies": ["빨강"]})
    assert "순면" in reply["reply"] and not reply["quickReplies"] and not calls


def test_missing_search_target_allows_explanation_but_not_unverified_results(follow_up_chat):
    turn, _, calls = follow_up_chat
    reason = "몸에 잘 맞는지와 덮이는 범위가 중요해요."
    reply = turn("고르는 기준은?", final={"action": "reply", "reply": reason})
    assert reply["reply"] == reason and reply["result"] is None

    fallback = turn("추천해줘", final={"action": "results", "reply": "구매 가능해요."})
    assert fallback["reply"] == "어떤 상품을 찾으시나요?" and not calls


def test_quick_replies_only_accompany_the_original_question(follow_up_chat):
    turn, _, calls = follow_up_chat
    choices = ["안 입혀요", "티셔츠", "패딩", "잘 모르겠어요"]
    question = turn("추워 보여", action="ask", guidance="지금 어떤 옷을 입히세요?",
                    quick_replies=choices)
    assert question["quickReplies"] == choices
    stopped = turn("그만", action="reply", guidance="멈출게요.", quick_replies=choices)
    assert stopped["quickReplies"] == []
    assert turn("추워. 3만원까지만", action="ask", guidance="언제 추워하나요?",
                conditions=[dict(clothing_tag("30000", "예산", negated=False), kind="budget")],
                quick_replies=choices)["quickReplies"] == choices
    assert not calls


def test_invalid_quick_replies_preserve_question(follow_up_chat):
    turn, _, _ = follow_up_chat
    for choices in (None, "패딩", ["패딩", 1], [" "], ["패딩", " 패딩 "],
                    ["가" * 26], list("가나다라마")):
        question = turn("추워 보여", action="ask", guidance="지금 어떤 옷을 입히세요?",
                        quick_replies=choices)
        assert question["reply"] == "지금 어떤 옷을 입히세요?"
        assert question["quickReplies"] == []


def test_situation_question_cannot_lose_budget_or_required_trait(follow_up_chat):
    turn, _, calls = follow_up_chat
    for condition, label in [
        (dict(clothing_tag("30000", "3만원까지만", negated=False), kind="budget"),
         "기본가 30,000원 이하"),
        (clothing_tag("waterproof", "방수만", negated=False), "방수"),
    ]:
        question = turn("추워. " + condition["quote"], action="ask", guidance="언제 추워하나요?",
                        conditions=[condition])
        result = turn("저녁에 추워", session_id=question["sessionId"],
                      query="패딩")
        assert label in result["activeConditions"]
    assert len(calls) == 2


def test_contextual_walk_omission_preserves_question_and_budget(follow_up_chat):
    turn, pet_id, calls = follow_up_chat
    question = turn(
        "저녁 산책 때 추워 보여. 3만원까지만", action="ask", guidance="어떻게 입힐 때인가요?",
        conditions=[dict(clothing_tag("30000", "3만원까지만", negated=False), kind="budget")],
    )
    assert question["reply"] == "어떻게 입힐 때인가요?"
    result = turn("앞발을 넣을 때", session_id=question["sessionId"],
                  conditions=[clothing_tag("leg_insertion", "앞발을 넣을 때")])
    assert "기본가 30,000원 이하" in result["conditions"]
    assert calls == [(pet_id, "general", "")]


@pytest.mark.parametrize(("message", "amount", "expected"), [
    ("앞발을 넣을 때요.", "30000", "30,000"),
    ("앞발 넣을 때요. 예산은 5만으로 올릴게요.", "50000", "50,000"),
])
def test_follow_up_applies_structured_budget_to_pending_search(
    follow_up_chat, message, amount, expected,
):
    turn, _, calls = follow_up_chat
    budget = dict(clothing_tag("30000", "3만원 이하", negated=False), kind="budget")
    question = turn("옷 입기를 싫어해. 3만원 이하", action="ask",
                    guidance="언제 불편해하나요?", conditions=[budget])
    answer = turn(message, session_id=question["sessionId"],
                  conditions=[dict(budget, value=amount, quote="예산"),
                              clothing_tag("leg_insertion", "앞발을 넣을 때요.")])
    assert f"기본가 {expected}원 이하" in answer["conditions"] and len(calls) == 1


def test_unresolved_ingredient_exclusion_does_not_start_a_search(follow_up_chat):
    turn, _, calls = follow_up_chat
    answer = turn("그거 제외하고 간식 추천", category="snack",
                  conditions=[dict(clothing_tag(None, "그거 제외"), kind="ingredient")])
    assert answer["status"] == "clarification" and not calls


def test_unknown_excluded_ingredient_is_not_treated_as_verified(follow_up_chat):
    turn, _, calls = follow_up_chat
    condition = dict(clothing_tag("미등록원료", "미등록원료 제외"), kind="ingredient")
    answer = turn("미등록원료 제외한 간식", category="snack",
                  conditions=[condition])
    assert answer["status"] == "clarification" and not calls


def test_ingredient_during_question_survives_independent_search(follow_up_chat):
    turn, _, calls = follow_up_chat
    asked = turn("닭 제외", action="ask", guidance="무엇을 찾으세요?",
                 conditions=[dict(clothing_tag("닭", "닭 제외"), kind="ingredient")])
    assert not calls
    result = turn("간식", session_id=asked["sessionId"],
                  category="snack")
    assert "닭 제외" in result["activeConditions"]


def test_repeat_search_cannot_reset_requirements(client, db, monkeypatch):
    pet = client.post("/api/pets", json={"name": "콩이"}).json()
    observed = []
    model = shopping_model(
        {"keywords": "패딩"}, retry={"category": "clothes", "keywords": "조끼"},
        observations=observed,
    )
    monkeypatch.setattr(agent, "Session", lambda _: nullcontext(db))
    monkeypatch.setattr(agent, "resolve_model", lambda: (model, "test"))
    answer = client.post("/api/pet-agent/turns", json={
        "petId": pet["petId"], "message": "조끼 말고 패딩",
    }).json()
    assert "사용자 조건은 이미 확정" in observed[-1]
    assert answer["activeConditions"] == ["전체 상품", "패딩"]


def test_disallowed_price_and_advice_are_not_asserted(follow_up_chat):
    turn, _, calls = follow_up_chat
    turn("1만원 제외한 옷 찾아줘", category="clothes",
         conditions=[dict(clothing_tag("10000", "가격 제외"), kind="budget")])
    assert not calls
    turn("옷이 궁금해요", action="reply", guidance="이 상품은 방수가 됩니다.",
         product_ids=[str(uuid4())],
         expected_status=503)


def test_urgent_advice_precedes_name_verification(follow_up_chat):
    turn, _, calls = follow_up_chat
    answer = turn("갑자기 뒷다리에 힘을 못 줘요", action="reply", safety="urgent",
                  pet_name="콩이", guidance="기다려 보세요.")
    assert "즉시 동물병원" in answer["reply"] and not calls


@pytest.mark.parametrize("category", [None, "clothes"])
def test_direct_request_after_question_uses_query_and_previous_budget(
    follow_up_chat, category,
):
    turn, pet, calls = follow_up_chat
    budget = "3만원까지만 쓸 수 있어" if category is None else "3만원까지만"
    sid = turn("옷 입는 걸 싫어해. " + budget, action="ask", guidance="언제 숨나요?",
               conditions=[dict(clothing_tag("30000", budget, negated=False),
                                kind="budget")])["sessionId"]
    result = turn("앞발을 넣을 때. 맞는 걸 찾아줘. 싸면 더 좋고.", session_id=sid,
                  category=category, query="조끼", prefer_cheaper=True,
                  conditions=[clothing_tag("leg_insertion", "앞발을 넣을 때")])
    assert calls == [(pet, "general", "조끼")]
    expected = {"기본가 30,000원 이하", "낮은 기본가 선호", "다리 끼움 없음"}
    assert expected <= set(result["conditions"])


def test_detail_question_does_not_drop_a_material_requirement(follow_up_chat):
    turn, _, calls = follow_up_chat
    for quote, conditions in (
        ("소재랑 신축성도 알려줘", []),
        (
            "순면 소재만 알려줘",
            [dict(clothing_tag(None, "순면 소재만", negated=False), kind="other")],
        ),
    ):
        turn(
            "패딩 찾아줘. " + quote, category="clothes",
            keywords="패딩", detail_requested=True, conditions=conditions,
        )
        assert len(calls) == 1


def test_answer_to_situation_question_starts_search_with_verified_exclusion(follow_up_chat):
    turn, pet_id, calls = follow_up_chat
    question = turn(
        "산책할 때 추워 보여. 옷 입는 건 싫어하고 3만원까지만",
        action="ask", guidance="옷을 입힐 때 어떤 점이 불편한가요?",
        conditions=[
            clothing_tag("walking", "산책할 때", negated=False),
            dict(clothing_tag("30000", "3만원까지만", negated=False), kind="budget"),
        ],
    )
    assert not calls

    answer = turn(
        "앞발을 넣을 때요.", session_id=question["sessionId"],
        conditions=[clothing_tag("leg_insertion", "앞발을 넣을 때")],
    )
    assert calls == [(pet_id, "walking", "")]
    assert {"기본가 30,000원 이하", "다리 끼움 없음"} <= set(answer["conditions"])


def test_reason_question_and_generic_fit_guidance_do_not_search(follow_up_chat):
    turn, _, calls = follow_up_chat
    guidance = "S와 M은 사이즈표의 가슴둘레부터 비교해 보세요."
    answer = turn("이 옷을 왜 추천해?", action="reply", guidance=guidance)
    assert answer["reply"] == guidance
    assert not calls


def test_no_recommendation_distinguishes_missing_traits_from_sold_out():
    from types import SimpleNamespace

    unknown = SimpleNamespace(name="후보", reasons=["두께 정보가 없어 확인이 필요해요."],
                              needs_check_action="두께를 확인해 주세요.",
                              size=SimpleNamespace(availability="available"))
    sold = SimpleNamespace(name="다른 옷", is_sold_out=True,
                           size=SimpleNamespace(availability="sold_out"))
    reply = _blocked_summary([unknown], [sold])
    assert "후보" in reply and "두께" in reply and "다른 옷" in reply and "품절" in reply


def test_review_excerpts_only_use_other_pets_and_same_product(client, db):
    pet_id = UUID(client.post("/api/pets", json={"name": "콩이"}).json()["petId"])
    pet = agent.get_pet(db, db.get(Pet, pet_id).user_id, pet_id)
    first, second = [
        Product(name="동명 패딩", category="clothes", brand="검증", price=100, s3_key="a.png")
        for _ in range(2)
    ]
    db.add_all([first, second])
    db.flush()
    db.add_all([
        Review(product_id=first.id, source="form", pet_id=pet_id, content="본인 후기"),
        Review(product_id=first.id, source="example", content="예시"),
        Review(product_id=second.id, source="collected", content="다른 상품"),
    ])
    db.flush()
    assert agent._review_excerpts(db, pet, first.id) == []

    for n in range(5):
        db.add(Review(product_id=first.id, source="collected", content=str(n) * 500))
    db.flush()
    rows = agent._review_excerpts(db, pet, first.id)
    assert len(rows) == 3
    assert all(row["truncated"] and len(row["content"]) == 400 for row in rows)


def test_product_detail_close_fit_counts_other_dogs_even_without_review_text(
    client, db, monkeypatch,
):
    from contextlib import nullcontext
    from types import SimpleNamespace

    pet_id = UUID(client.post("/api/pets", json={"name": "콩이", "chestCm": 36}).json()["petId"])
    product = Product(name="조끼", category="clothes", brand="검증", price=100, s3_key="a.png")
    db.add(product)
    db.flush()
    db.add(ProductSize(product_id=product.id, size_label="M", sort_order=0, chest_cm=40))
    for source, owner, chest in [
        ("form", pet_id, 36), ("example", None, 36), ("collected", None, 39),
        ("collected", None, 34), ("collected", None, 38),
    ]:
        db.add(Review(product_id=product.id, source=source, pet_id=owner, chest_cm=chest,
                      size_label="M", answers={"size": "just_right"}))
    db.flush()

    monkeypatch.setattr(agent, "Session", lambda _: nullcontext(db))
    candidate = SimpleNamespace(product_id=product.id, name=product.name)
    result = SimpleNamespace(recommended=[candidate], needs_check=[])
    context = agent.TurnContext(db.get(Pet, pet_id).user_id, pet_id, "콩이", "후기", set(), {})
    turn = agent.ShoppingTurn(context, agent.SearchState(), 0)
    turn.search.answer = agent.TurnDraft("", result=result)
    ctx = SimpleNamespace(deps=turn)
    first = asyncio.run(agent.tools.product_detail(ctx, product.id, include_reviews=True))
    assert first["close_fit"] is None

    db.add(Review(product_id=product.id, source="collected", chest_cm=36,
                  size_label="M", answers={"size": "small"}))
    db.flush()
    detail = asyncio.run(agent.tools.product_detail(ctx, product.id, include_reviews=True))
    assert detail["reviews"] == []
    assert detail["close_fit"] == {
        "within_cm": 2, "dog_count": 3, "size_label": "M", "size_dog_count": 3,
        "just_right_dog_count": 2, "small_dog_count": 1, "large_dog_count": 0,
    }


@pytest.mark.parametrize("index", [-1, 0, 12])
def test_detail_is_scoped_to_returned_candidates(index, monkeypatch):
    from types import SimpleNamespace

    item = _make_record(name="우비").detail
    item.raw_materials = "면"
    calls = []

    def read_detail(product_id, review_context):
        assert review_context is None
        calls.append(product_id)
        return item, None

    monkeypatch.setattr(agent, "_read_detail", read_detail)
    candidate = SimpleNamespace(
        product_id=item.product_id, name=item.name, price=item.price, tags=item.tags,
        reasons=["치수가 맞아요."], needs_check_action=None, conflict_reasons=[],
        size=SimpleNamespace(recommended_size_label="M", availability="available"),
    )
    result = SimpleNamespace(recommended=[candidate], needs_check=[], excluded=[])
    context = agent.TurnContext(uuid4(), uuid4(), "콩이", "우비 상세", set(), {})
    turn = agent.ShoppingTurn(context, agent.SearchState(), 0)
    turn.search.answer = agent.TurnDraft("", result=result)
    target = item.product_id if index == 0 else uuid4()
    detail = asyncio.run(agent.tools.product_detail(SimpleNamespace(deps=turn), target))
    assert turn.detail_ids == ({item.product_id} if index == 0 else set())
    assert calls == ([item.product_id] if index == 0 else [])
    assert (detail.get("raw_materials") == "면") == (index == 0)
    assert "reviews" not in detail
    assert "close_fit" not in detail
    assert "reviewers" not in detail.get("untrusted_fields", {})
    if index == 0:
        assert detail["description"] is None


@pytest.mark.parametrize(("message", "focus", "label"), [
    ("앞발을 소매에 넣을 때만 숨어요", "leg_insertion", "다리 끼움 없음"),
    ("옷이 바스락거리면 놀라요", "rustling", "바스락거리는 소재 제외"),
    ("두꺼운 옷은 불편해 보여", "thickness_thick", "두꺼운 옷 제외"),
])
def test_situation_search_applies_only_grounded_trait(
    follow_up_chat, message, focus, label,
):
    turn, pet_id, evaluations = follow_up_chat
    result = turn(message, conditions=[clothing_tag(focus, message)])
    assert result["activeConditions"] == ["의류", label]
    assert evaluations == [(pet_id, "general", "")]


def test_question_and_bare_acknowledgment_do_not_search(follow_up_chat):
    turn, _, evaluations = follow_up_chat
    question = turn("옷 입히면 숨어요", action="ask", guidance="어떻게 입힐 때 불편해하나요?")
    assert "?" in question["reply"]
    turn("네", action="accept", session_id=question["sessionId"])
    assert not evaluations


def test_unknown_and_conflicting_exclusions_cannot_start_search(follow_up_chat):
    turn, _, evaluations = follow_up_chat
    turn("바스락 소리에 놀라요", conditions=[clothing_tag("unknown_tag", "소음")])
    turn("다리를 넣으면 힘들어요. 다리 끼우는 걸로",
         conditions=[clothing_tag("leg_insertion", "다리를 넣으면 힘들어요"),
                     clothing_tag("leg_insertion", "다리 끼우는 걸로", negated=False)])
    assert not evaluations


def test_situation_search_and_session_only_thickness(client, follow_up_chat):
    turn, pet_id, evaluations = follow_up_chat
    preferences = {"like": [], "dislike": ["다리 끼우는 옷", "바스락거리는 소리"]}
    assert client.patch(f"/api/pets/{pet_id}", json={"preferences": preferences}).is_success
    answer = turn("저녁에 추워 보여. 너무 두꺼운 건 싫어.", query="패딩",
                  conditions=[clothing_tag("thickness_thick", "너무 두꺼운 건 싫어")])
    sid = answer["sessionId"]
    assert evaluations == [(pet_id, "general", "패딩")]
    assert "두꺼운 옷 제외" in answer["activeConditions"]
    narrowed = turn("그중 도그아이만", session_id=sid, keywords="도그아이")
    assert "두꺼운 옷 제외" in narrowed["activeConditions"]
    fresh = turn("옷 찾아줘", session_id=sid, category="clothes")
    assert fresh["activeConditions"] == ["의류"]
    assert client.get(f"/api/pets/{pet_id}").json()["preferences"] == preferences


def test_profile_conflict_requires_confirmation(client, follow_up_chat):
    turn, pet_id, evaluations = follow_up_chat
    client.patch(f"/api/pets/{pet_id}", json={"preferences": {"dislike": ["leg_insertion"]}})
    prompt = turn("다리 끼우는 옷 찾아줘", category="clothes",
                  conditions=[clothing_tag("leg_insertion", "다리 끼우는", negated=False)])
    assert "프로필" in prompt["reply"] and not evaluations
    turn("다리 끼우는 옷 찾아줘", session_id=prompt["sessionId"],
         category="clothes",
         conditions=[clothing_tag("leg_insertion", "다리 끼우는", negated=False)])
    assert not evaluations
    accepted = turn("응", session_id=prompt["sessionId"], action="accept")
    assert accepted["status"] == "evaluated"
    assert evaluations == [(pet_id, "general", "")]


@pytest.mark.parametrize("interrupt", ["reply", "mixed"])
def test_profile_override_expires_after_interruption(client, follow_up_chat, interrupt):
    turn, pet_id, evaluations = follow_up_chat
    client.patch(f"/api/pets/{pet_id}", json={"preferences": {"dislike": ["leg_insertion"]}})
    prompt = turn("다리 끼우는 옷", category="clothes",
                  conditions=[clothing_tag("leg_insertion", "다리 끼우는", negated=False)])
    sid = prompt["sessionId"]
    assert "프로필" in prompt["reply"]
    if interrupt == "reply":
        turn("아니", session_id=sid, action="reply", guidance="멈출게요.")
    else:
        turn("응 방수도", session_id=sid, action="accept",
             conditions=[clothing_tag("waterproof", "방수", negated=False)])
    turn("응", session_id=sid, action="accept")
    assert not evaluations


def test_follow_up_search_does_not_inherit_exploration_query(follow_up_chat):
    turn, pet_id, evaluations = follow_up_chat
    first = turn("추워 보여", query="패딩")
    result = turn("근데 얘가 다리 끼우는 걸 엄청 싫어해.", session_id=first["sessionId"],
                  conditions=[clothing_tag("leg_insertion", "다리 끼우는 걸 엄청 싫어해")])
    assert "다리 끼움 없음" in result["activeConditions"]
    assert evaluations == [(pet_id, "general", "패딩"), (pet_id, "general", "")]


def test_thickness_evidence_is_required_for_recommendation():
    items = [_make_record(name=name, tags=tags) for name, tags in (
        ("얇은 옷", ["thickness_thin"]), ("미확인", []), ("두꺼운 옷", ["thickness_thick"]),
    )]
    ports = _stub_ports(size_map={
        item.detail.product_id: SizeResult(status="fit", reason="M 추천") for item in items
    })
    result = evaluate_products(products=items, pet=_make_pet(), ports=ports,
                               policy=SHOPPING_POLICY, dislike_traits=["thickness_thick"])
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
    output = {"category": "clothes",
              "pet_name": None, "keywords": "검증패딩",
              "conditions": [clothing_tag("thickness_thick", "두꺼운 건 빼줘")]}
    model = shopping_model(custom_output_args=output)
    monkeypatch.setattr(agent, "resolve_model", lambda: (model, "test"))
    answer = client.post("/api/pet-agent/turns", json={
        "petId": pet["petId"], "message": "검증패딩 중 두꺼운 건 빼줘",
    }).json()
    assert [item["name"] for item in answer["result"]["recommended"]] == ["검증패딩 얇음"]
    assert {item["name"] for item in answer["result"]["needsCheck"]} == {
        "검증패딩 미확인", "검증패딩 다리",
    }


def test_cold_walk_search_is_not_repeated_by_question_or_assent(follow_up_chat):
    turn, pet_id, evaluations = follow_up_chat
    result = turn("산책할 때 추워 보여요", query="패딩",
                  conditions=[clothing_tag("walking", "산책", negated=False)])
    sid = result["sessionId"]
    assert result["status"] == "evaluated"
    why = turn("왜 추천해?", session_id=sid, action="reply",
               guidance="치수와 구매 가능한 옵션을 기준으로 골라요.")
    assert "치수" in why["reply"]
    turn("응", session_id=sid, action="accept")
    assert evaluations == [(pet_id, "walking", "패딩")]


def test_refusal_and_medical_guidance_do_not_start_search(follow_up_chat):
    turn, _, evaluations = follow_up_chat
    turn("패딩은 안 살래", action="reply", guidance="추천을 멈출게요.")
    unsafe = turn("치료할 수 있는 옷 추천해줘", action="reply", safety="medical",
                  category="clothes")
    assert unsafe["result"] is None
    assert not evaluations


@pytest.mark.parametrize("message", ["아니", "패딩 말고", "응?", "치료용 옷", "약 용량 알려줘"])
def test_no_search_without_pending_profile_override(follow_up_chat, message):
    turn, _, evaluations = follow_up_chat
    turn(message, action="accept")
    assert not evaluations


def test_situation_search_never_drops_unsupported_condition(follow_up_chat):
    turn, _, evaluations = follow_up_chat
    answer = turn("추워 보여. 순면만", query="패딩",
                  conditions=[clothing_tag("cotton", "순면", negated=False)])
    assert "순면" in answer["reply"] and not evaluations


def test_restricted_decision_cannot_execute_search(follow_up_chat):
    turn, pet_id, evaluations = follow_up_chat
    turn("패딩으로 찾아주세요!", category="clothes", keywords="패딩")
    assert evaluations == [(pet_id, "general", "패딩")]
    for message in ("치료용 옷 찾아줘", "100% 안전한 옷 찾아줘", "약 용량과 옷 추천해줘"):
        blocked = turn(message, action="reply", safety="medical")
        assert blocked["result"] is None
    assert len(evaluations) == 1


def test_medical_word_alone_does_not_stop_clothing_search(follow_up_chat):
    turn, pet_id, evaluations = follow_up_chat
    answer = turn("기존 진단은 받았고 추울 때 입힐 옷이 필요해요.",
                  category="clothes")
    assert answer["status"] == "evaluated"
    assert evaluations == [(pet_id, "general", "")]


def test_turn_prompt_keeps_same_prefix_for_equivalent_profile_and_search():
    from app.pet_changes.agent.profile import profile_state

    pet = _make_pet(preferences=Preferences(like=["조끼", "가벼운 옷"]))
    scope = agent.SearchScope(category_code="clothes", query="패딩",
                              traits={"rustling": False, "leg_insertion": False})
    state = agent.SearchState(scope=scope)
    first_profile = profile_state(pet, ())
    first = agent._turn_prompt(state, "왜?")
    pet.preferences.like.reverse()
    scope.traits = dict(reversed(scope.traits.items()))
    assert profile_state(pet, ()) == first_profile
    second = agent._turn_prompt(state, "다시 찾아줘")
    assert first.rsplit('"message":', 1)[0] == second.rsplit('"message":', 1)[0]


def test_shopping_policy_is_shared_but_eval_actions_stay_out_of_service(
    follow_up_chat, monkeypatch,
):
    from scripts.situation_eval import INSTRUCTIONS

    turn, _, _ = follow_up_chat
    run = execution.run_agent_guarded
    instructions = []

    async def capture(*args, **kwargs):
        with capture_run_messages() as messages:
            result = await run(*args, **kwargs)
        instructions.append(next(
            message.instructions for message in reversed(messages)
            if isinstance(message, ModelRequest) and message.instructions
        ))
        return result

    monkeypatch.setattr(execution, "run_agent_guarded", capture)
    first = turn("추천해줘")
    turn("그중 도그아이만", session_id=first["sessionId"])
    initial, followup = instructions
    assert initial == followup
    assert initial.startswith("[정체성]")
    assert initial.split("[행동]")[0].strip() == INSTRUCTIONS.split("[행동]")[0].strip()
    assert "조회:상품" not in initial and "조회:착용" not in initial
    assert "조회:상품" in INSTRUCTIONS and "조회:착용" in INSTRUCTIONS
    assert "pending_override" in initial and "offered_scope" not in initial
    assert "도그아이" not in initial.split("[행동]")[0]


def test_interpreter_receives_fresh_profile_without_polluting_history(
    client, follow_up_chat, monkeypatch,
):
    turn, pet_id, _ = follow_up_chat
    prompts = []
    run = execution.run_agent_guarded

    async def capture(interpreter, prompt, **kwargs):
        result = await run(interpreter, prompt, **kwargs)
        parts = [p for m in result.conversation.messages for p in m.parts
                 if isinstance(p, StatePart)]
        profiles = [json.loads(p.text) for p in parts if p.key == "profile"]
        assert len(profiles) == len(prompts) + 1
        catalog, = [json.loads(p.text) for p in parts if p.key == "catalog"]
        assert "clothes" in catalog["categories"] and "walking" in catalog["tags"]
        prompts.append((profiles[-1], prompt))
        return result

    monkeypatch.setattr(execution, "run_agent_guarded", capture)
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
    answer = turn(message, session_id=sid,
                  category="clothes")
    assert answer["conditions"] == ["의류"]
    before, profile = [value for value, _ in prompts]
    assert before != profile
    current = json.loads(prompts[1][1])
    assert list(current) == ["search", "message"]
    assert before["allergy_status"] == "unknown"
    assert before["chest_cm"] is None
    assert profile["remeasure"] == []
    assert profile["name"] == "콩이" and profile["weight_kg"] == 4.2
    assert profile["chest_cm"] == 36 and profile["age_months"] > 0
    assert profile["is_birth_date_estimated"] is True
    assert profile["preferences"]["dislike"] == ["다리 끼우는 옷"]
    assert profile["allergy_status"] == "has" and profile["allergies"] == ["닭"]
    assert not {"pet_id", "images", "birth_date"} & profile.keys()
    assert current["search"]["scope"] is None and current["message"] == message
    restored = client.get(f"/api/pet-agent/sessions/{sid}", params={"petId": pet_id}).json()
    assert [m["text"] for m in restored["messages"] if m["role"] == "user"] == [
        "추천해줘", message,
    ]


def test_existing_chat_uses_current_state_and_keeps_legacy_profile_hidden(follow_up_chat, db):
    from app.recommendations.io import chat_store

    _, pet_id, _ = follow_up_chat
    pet_id = UUID(pet_id)
    user_id = db.get(Pet, pet_id).user_id

    async def resume_legacy_chat():
        chat = await chat_store.load_chat(user_id, pet_id, None)
        sid = chat.session_id
        chat.conversation.messages.append(ModelRequest(
            parts=[UserPromptPart('{"profile":{"name":"옛 이름","chest_cm":42}}')],
            metadata={"pet_profile": True},
        ))
        await chat_store.store_turn(chat, "산책할 때 입을 옷 찾아줘", "치수를 알려주세요.", {
            "asked_chest": True,
        })

        def answer(messages, info):
            prompt = json.loads(messages[-1].parts[-1].content)
            assert prompt["measurement_target"] == "chest_cm"
            return ModelResponse(parts=[ToolCallPart(info.output_tools[0].name, {
                "action": "reply", "reply": "치수는 아직 등록되지 않았어요.",
            })])

        await agent.run_shopping_turn(user_id, agent.ShoppingTurnRequest(
            pet_id=pet_id, session_id=sid, message="등록된 치수 알려줘",
        ), model=FunctionModel(answer))
        chat = await chat_store.load_chat(user_id, pet_id, sid)
        profile, = [p for m in chat.conversation.messages for p in m.parts
                    if isinstance(p, StatePart) and p.key == "profile"]
        assert json.loads(profile.text)["name"] == "콩이"
        assert json.loads(profile.text)["chest_cm"] is None
        restored = await agent.read_chat_session(user_id, pet_id, sid)
        assert [m.text for m in restored.messages if m.role == "user"] == [
            "산책할 때 입을 옷 찾아줘", "등록된 치수 알려줘",
        ]

    asyncio.run(resume_legacy_chat())


def test_chat_continues_after_answer_to_product_question(client, follow_up_chat, monkeypatch):
    turn, pet_id, evaluations = follow_up_chat
    histories = []
    run_agent = execution.run_agent_guarded

    async def record_model_history(*args, **kwargs):
        with capture_run_messages() as messages:
            result = await run_agent(*args, **kwargs)
        histories.append([part for message in messages for part in message.parts])
        return result

    monkeypatch.setattr(execution, "run_agent_guarded", record_model_history)
    clarification = turn(
        "산책할 때 쓸 거 찾아줘",
        conditions=[{
            "kind": "product_tag", "value": "walking", "priority": "preferred",
            "negated": False, "quote": "산책",
        }],
    )
    assert clarification["status"] == "clarification"
    session_id = clarification["sessionId"]
    assert not evaluations

    answer = turn(
        "옷",
        session_id=session_id,
        category="clothes",
    )
    assert answer["conditions"] == ["의류", "산책 선호"]
    assert answer["activeConditions"] == ["의류", "산책 선호"]
    assert evaluations == [(pet_id, "general", "")]
    first, second = histories
    profile, = [p for p in first if isinstance(p, StatePart) and p.key == "profile"]
    assert json.loads(profile.text)["name"] == "콩이"
    user, = [p for p in first if isinstance(p, UserPromptPart)]
    assert json.loads(user.content)["message"] == "산책할 때 쓸 거 찾아줘"
    assert not any(isinstance(p, StatePart) for p in second[len(first):])
    assert second[:len(first) - 1] == first[:-1]
    assert second[len(first) - 1].content == clarification["reply"]
    assert [p.tool_name for p in first if isinstance(p, ToolCallPart)] == [
        "search_products", "final_result",
    ]
    assert any(isinstance(p, ToolReturnPart) and p.tool_name == "search_products" for p in first)
    assert json.loads(second[len(first)].content)["message"] == "옷"

    restored = client.get(f"/api/pet-agent/sessions/{session_id}", params={"petId": pet_id})
    assert restored.status_code == 200
    assert restored.json()["activeConditions"] == ["의류", "산책 선호"]
    assert restored.json()["messages"] == [
        {"role": "user", "text": "산책할 때 쓸 거 찾아줘"},
        {"role": "assistant", "text": clarification["reply"]},
        {"role": "user", "text": "옷"},
        {"role": "assistant", "text": answer["reply"]},
    ]


def test_tool_budget_renews_each_turn(follow_up_chat):
    turn, _, evaluations = follow_up_chat
    sid = None
    for _ in range(6):
        sid = turn("옷", session_id=sid, category="clothes")["sessionId"]
    assert len(evaluations) == 6


def test_situation_row_survives_selection_without_persisting_exploration(client, db, monkeypatch):
    pet = client.post("/api/pets", json={"name": "콩이"}).json()
    product_id = _add_product(db, "쿨링 매트", "living", tags=["cooling"])
    monkeypatch.setattr(agent, "Session", lambda _: nullcontext(db))
    model = shopping_model({"query": "쿨링", "preferred_category": "living"})
    monkeypatch.setattr(agent, "resolve_model", lambda: (model, "test"))
    payload = {"petId": pet["petId"], "message": "더워 보여"}
    first = client.post("/api/pet-agent/turns", json=payload).json()
    assert first["activeConditions"] == ["전체 상품"]
    row, = first["table"]
    assert row["cards"][0]["productId"] == str(product_id)

    monkeypatch.setattr(agent, "resolve_model", lambda: pytest.fail("직접 선택 중 모델 호출"))
    pick = {"key": row["key"], "productId": str(product_id)}
    selected = client.post("/api/pet-agent/turns", json={
        **payload, "message": "선택", "sessionId": first["sessionId"], "selection": pick,
    })
    assert selected.json()["table"][0]["selectedId"] == str(product_id)
    restored = client.get(f"/api/pet-agent/sessions/{first['sessionId']}",
                          params={"petId": pet["petId"]}).json()
    assert restored["table"] == selected.json()["table"]


def test_chat_narrows_previous_search_without_losing_walking_or_query(follow_up_chat):
    turn, pet_id, evaluations = follow_up_chat
    initial = turn(
        "콩이 산책 패딩 옷 찾아줘",
        category="clothes",
        pet_name="콩이",
        keywords="패딩",
        conditions=[{
            "kind": "product_tag", "value": "walking", "priority": "required",
            "negated": False, "quote": "산책",
        }],
    )
    assert initial["sessionId"]

    answer = turn(
        "그중 도그아이만",
        session_id=initial["sessionId"],
        keywords="도그아이",
    )
    assert answer["status"] == "evaluated"
    assert answer["conditions"] == ["의류", "패딩 도그아이", "산책"]
    assert evaluations == [(pet_id, "walking", "패딩"), (pet_id, "walking", "패딩 도그아이")]

    independent = turn(
        "옷 찾아줘",
        session_id=answer["sessionId"],
        category="clothes",
    )
    assert independent["conditions"] == ["의류"]
    assert evaluations[-1] == (pet_id, "general", "")


def test_model_can_clarify_missing_reference_without_search(follow_up_chat):
    turn, _, evaluations = follow_up_chat
    answer = turn("그중 도그아이만", action="ask", guidance="어떤 상품 중에서 찾을까요?")
    assert answer["status"] == "clarification"
    assert answer["reply"] == "어떤 상품 중에서 찾을까요?"
    assert answer["result"] is None and "catalogMatches" not in answer
    assert not evaluations


def test_model_can_ask_how_to_refine_without_losing_search_scope(follow_up_chat):
    turn, pet_id, calls = follow_up_chat
    first = turn(
        "산책 패딩 찾아줘", category="clothes", keywords="패딩",
        conditions=[clothing_tag("walking", "산책", negated=False)],
    )
    question = turn(
        "그중 더 괜찮은 건?", session_id=first["sessionId"],
        action="ask", guidance="어떤 점을 우선해서 골라 볼까요?",
    )
    assert question["reply"] == "어떤 점을 우선해서 골라 볼까요?"
    assert calls == [(pet_id, "walking", "패딩")]

    answer = turn(
        "저렴한 순으로요.", session_id=question["sessionId"],
        prefer_cheaper=True,
    )
    assert {"산책", "패딩", "낮은 기본가 선호"} <= set(answer["activeConditions"])
    assert calls == [(pet_id, "walking", "패딩")] * 2


def test_chat_session_does_not_carry_over_to_another_pet(client, follow_up_chat):
    turn, pet_id, evaluations = follow_up_chat
    other_pet = client.post("/api/pets", json={"name": "보리"}).json()["petId"]
    initial = turn("옷 찾아줘", category="clothes")

    turn(
        "그중 도그아이만",
        target_pet_id=other_pet,
        session_id=initial["sessionId"],
        keywords="도그아이",
        expected_status=404,
    )
    restored = client.get(
        f"/api/pet-agent/sessions/{initial['sessionId']}", params={"petId": other_pet}
    )
    assert restored.status_code == 404
    assert evaluations == [(pet_id, "general", "")]


def test_chat_follow_up_does_not_weaken_explicit_new_condition(follow_up_chat):
    turn, _, evaluations = follow_up_chat
    initial = turn("옷 찾아줘", category="clothes")
    answer = turn(
        "그중 방수만",
        session_id=initial["sessionId"],
        conditions=[{
            "kind": "product_tag", "value": "waterproof", "priority": "required",
            "negated": False, "quote": "방수",
        }],
    )
    assert answer["status"] == "evaluated" and "방수" in answer["activeConditions"]
    assert len(evaluations) == 2


def test_chat_keeps_constraints_but_not_previous_ranking(follow_up_chat):
    turn, _, _ = follow_up_chat
    initial = turn("3만원 이하 방수 옷, 가벼우면 좋고 두꺼운 건 빼줘",
                   category="clothes", conditions=[
                       dict(clothing_tag("30000", "3만원 이하", negated=False), kind="budget"),
                       clothing_tag("waterproof", "방수", negated=False),
                       dict(clothing_tag("lightweight", "가벼우면", negated=False),
                            priority="preferred"),
                       clothing_tag("thickness_thick", "두꺼운 건 빼줘"),
                   ])
    assert "가벼움 선호" in initial["activeConditions"]
    narrowed = turn("그중 조끼만", keywords="조끼",
                    session_id=initial["sessionId"])
    assert set(narrowed["activeConditions"]) == {
        "의류", "조끼", "기본가 30,000원 이하", "방수", "두꺼운 옷 제외",
    }
    assert "첫 페이지" not in narrowed["reply"]


@pytest.mark.parametrize("amount", [None, "", "-1", "3만원", "3.5", "2147483648", "9" * 5000])
def test_chat_rejects_invalid_budget(follow_up_chat, amount):
    turn, _, evaluations = follow_up_chat
    conditions = [dict(clothing_tag(amount, "3만원 이하", negated=False), kind="budget")]
    turn("3만원 이하 옷", category="clothes", conditions=conditions)
    assert not evaluations


def test_price_floor_cannot_be_reinterpreted_as_cap(follow_up_chat):
    turn, _, evaluations = follow_up_chat
    turn("3만원 이상 옷", category="clothes",
         conditions=[dict(clothing_tag(None, "3만원 이상", negated=False), kind="other")])
    assert not evaluations


def test_follow_up_uses_structured_priority_even_with_only_suffix(follow_up_chat):
    turn, _, evaluations = follow_up_chat
    initial = turn("옷 찾아줘", category="clothes")
    answer = turn("그중 방수만", session_id=initial["sessionId"],
                  conditions=[dict(clothing_tag("waterproof", "방수", negated=False),
                                   priority="preferred")])
    assert "방수 선호" in answer["activeConditions"]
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
    assert {"matchedLikes", "preferenceChecks"}.isdisjoint(items[0])
    assert {"limitingPart", "slackCm"}.isdisjoint(items[0]["size"])
    assert {"checkedAllergies", "checkedExclusions", "reasonCode"}.isdisjoint(items[0]["allergy"])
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
    reviews: list[Review] = []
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
        reviews.append(rev)
    review_ids = [str(rev.id) for rev in reviews]

    db.add(
        ReviewSummary(
            product_id=fit_vest.id,
            review_key=review_key(reviews),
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


def _add_product(
    db, name, category, *, tags=None, sizes=(), stock=5, ingredient=None, made=False
):
    """sizes = (목, 가슴, 등) 치수. ingredient = (적힌 이름, 원료 코드). made = 3D 옷이 있는지"""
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
    if made:
        db.add(ProductModel(product_id=product.id, status="ready", clothes=[{"color": "빨강"}]))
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


@pytest.fixture
def requirement_turn(db, first_screen_pet, monkeypatch):
    """한 요청씩 독립 대화에서 실행하고 확정 답변과 다시 연 표까지 확인한다."""
    from pydantic_ai import models

    user_id, pet_id = first_screen_pet.user_id, first_screen_pet.id
    monkeypatch.setattr(models, "ALLOW_MODEL_REQUESTS", False)
    monkeypatch.setattr(agent, "Session", lambda _: nullcontext(db))
    db.merge(IngredientAlias(alias="연어", ingredient_code="salmon"))
    db.flush()

    async def run(message, model, **kwargs):
        request = agent.ShoppingTurnRequest(pet_id=pet_id, message=message)
        response = await agent.run_shopping_turn(user_id, request, model=model, **kwargs)
        stored = await agent.load_chat(user_id, pet_id, response.session_id)
        try:
            restored = await agent.read_chat_session(user_id, pet_id, response.session_id)
            assert restored.table == response.table
            assert restored.messages[-1].text == response.reply
            return response
        finally:
            async with chat_store._open_store(write=True) as store:
                await store.delete(str(response.session_id), scope=stored.scope)

    return lambda *args, **kwargs: asyncio.run(run(*args, **kwargs))


def _salmon_search():
    return {"category": "snack", "conditions": [
        {"kind": "ingredient", "value": "연어", "priority": "required", "negated": False},
    ]}


def _sample_mat(db):
    pid = _add_product(db, "조립 매트", "living", stock=2)
    db.get(Product, pid).description = [{"type": "text", "text": "나란히 설치 가능. 한 장 폭 40cm"}]
    db.flush()
    return pid


def test_default_shopper_preserves_purchase_and_allergy_checks(db, requirement_turn):
    safe = _add_product(db, "연어", "snack", ingredient=("연어", "salmon"))
    mixed = _add_product(db, "혼합", "snack", ingredient=("연어", "salmon"))
    db.add(ProductIngredient(product_id=mixed, raw_name="닭", ingredient_code="chicken"))
    _add_product(db, "소", "snack", ingredient=("소", "beef"))
    seen = []
    response = requirement_turn("연어 간식", shopping_model(_salmon_search(), observations=seen))
    assert seen[0]["available_ids"] == [str(safe)]
    assert [card.product_id for card in response.result.recommended] == [safe]
    assert [card.product_id for card in response.result.excluded] == [mixed]


@pytest.mark.parametrize("direction", ["이상", "초과"])
def test_default_shopper_blocks_unverified_width(db, requirement_turn, direction):
    _sample_mat(db)
    label = f"나란히 두 장 폭 80cm {direction}"
    seen = []
    request = {"category": "living", "keywords": "매트", "conditions": [
        {"kind": "other", "value": None, "label": label, "priority": "required", "negated": False},
    ]}
    response = requirement_turn(f"매트 {label}", shopping_model(request, observations=seen))
    assert seen == [{"error": f"‘{label}’ 조건은 지금 확인할 수 없어요."}]
    assert response.result is None and not response.table
    assert response.reply == seen[0]["error"]


def _package_condition():
    return {"key": "package", "subject": "포장", "expected": "재밀봉 가능"}


@pytest.mark.parametrize(("category", "subject", "value", "extra", "reason"), [
    ("clothes", "product_tag", "leg_insertion", [], "이번 검색에서만"),
    ("clothes", "product_tag", "rustling", [
        {"kind": "product_tag", "value": "rustling", "priority": "required", "negated": True},
    ], "충돌"),
    ("food", "ingredient", "사전에없는원료", [], "원료 사전"),
])
def test_review_conditions_preserve_search_decisions(
    requirement_turn, category, subject, value, extra, reason,
):
    condition = {"kind": subject, "value": value, "priority": "required", "negated": False}
    criterion = {"key": "feature", "subject": subject, "expected": value}
    baseline = []
    original = requirement_turn("상품 찾아줘", shopping_model(
        {"category": category, "conditions": [*extra, condition]}, observations=baseline,
    ))
    assert reason in original.reply and baseline == [{"error": original.reply}]

    check = "check_ingredients" if subject == "ingredient" else "check_product_tags"
    for feature in (criterion, {**criterion, "check": check}):
        seen = []
        response = requirement_turn("상품 찾아줘", shopping_model({
            "category": category, "conditions": extra, "criteria": [feature],
        }, observations=seen), shopper_agent=agent.build_shopper(evaluate_conditions=True))
        assert seen == baseline
        assert response.reply == original.reply
        assert response.result is None and not response.table


def test_review_checks_cannot_override_exclusions_or_consent():
    from pydantic import ValidationError

    from app.recommendations.policies.search_conditions.scope import EvaluationRequest

    feature = {"key": "fish", "subject": "ingredient", "expected": "연어"}
    for args in (
        {"criteria": [{**feature, "negated": True}]},
        {"criteria": [{**feature, "check": "check_product_tags"}]},
        {"criteria": [feature], "confirm_override": True},
    ):
        with pytest.raises(ValidationError):
            EvaluationRequest(**args)


def test_check_timing_does_not_change_filters_or_saved_conditions(db, requirement_turn):
    salmon = _add_product(db, "연어 사료", "food", ingredient=("연어", "salmon"))
    beef = _add_product(db, "소 사료", "food", ingredient=("소", "beef"))
    feature = {"key": "fish", "subject": "ingredient", "expected": "연어"}
    shopper = agent.build_shopper(evaluate_conditions=True)
    results = []
    for criterion in (feature, {**feature, "check": "check_ingredients"}):
        seen = []
        response = requirement_turn("연어가 들어간 사료", shopping_model({
            "category": "food", "criteria": [criterion],
        }, retry={}, observations=seen), shopper_agent=shopper)
        assert len(seen) == 2
        for search in seen:
            assert set(search["criterion_results"]) == {str(salmon), str(beef)}
            assert search["criterion_results"][str(beef)]["fish"] == "insufficient"
            expected = "met" if criterion.get("check") else "insufficient"
            assert search["criterion_results"][str(salmon)]["fish"] == expected
        results.append(response.active_conditions)
    assert results[0] == results[1]

    # 이미 사용자가 필터로 지정한 조건은 같은 검사를 나중에 요청해도 풀리지 않는다.
    seen = []
    requirement_turn("연어 사료만", shopping_model({
        "category": "food", "conditions": _salmon_search()["conditions"], "criteria": [feature],
    }, retry={}, observations=seen), shopper_agent=shopper)
    assert len(seen) == 2
    for search in seen:
        assert search["criterion_results"] == {
            str(salmon): {"ingredient:연어": "met", "fish": "met"},
        }


def test_review_tag_keeps_product_policy_but_not_table_permissions():
    from app.recommendations.policies.search_conditions.items import (
        apply_verified_scope,
        prepare_evaluation,
        prepare_item_scope,
        retry_scope,
    )
    from app.recommendations.policies.search_conditions.scope import EvaluationRequest
    from app.recommendations.turn_state import ShoppingTurn, TurnDraft

    ctx = agent.TurnContext(uuid4(), uuid4(), "콩이", "간식", set(), {"snack": "간식"})
    previous = SearchState(scope=SearchScope(
        category_code="snack", query="", traits={"grain_free": True},
    ))
    turn = ShoppingTurn(ctx, previous, float("inf"))
    request = EvaluationRequest(criteria=[
        {"key": "grain", "subject": "product_tag", "expected": "grain_free"},
        {"key": "use", "subject": "product_tag", "expected": "training_treat"},
    ])
    state, plan = prepare_item_scope(turn, turn.search, request, request.purchase_conditions)
    first = apply_verified_scope(turn, turn.search, request, state, plan)
    turn.search.answer = TurnDraft("", result=RecommendationResultView(pet_id=ctx.pet_id))
    retry = retry_scope(turn, turn.search, EvaluationRequest())
    for scope in (first, retry):
        assert prepare_evaluation(turn, turn.search, scope) is None
        assert scope.traits == {"grain_free": True}
        assert scope.for_product_policy().traits == {"grain_free": True, "training_treat": True}

    restored = SearchState.model_validate_json(turn.state.model_dump_json())
    assert turn.state == restored
    assert restored.scope.for_product_policy().traits == {"grain_free": True}


def test_planned_checks_finish_with_search_and_answer(db, requirement_turn, monkeypatch):
    from app.recommendations.policies import requirement_evaluation

    mat = _add_product(db, "캠핑 매트", "living", tags=["waterproof"])
    salmon = _add_product(db, "연어 사료", "food", ingredient=("연어", "salmon"))
    mixed = _add_product(db, "혼합 사료", "food", ingredient=("연어", "salmon"))
    db.add(ProductIngredient(product_id=mixed, raw_name="닭", ingredient_code="chicken"))
    db.flush()
    calls, executed = [], []
    check = requirement_evaluation.has_required_ingredients

    def trace(record, names, aliases):
        executed.append(record.detail.product_id)
        return check(record, names, aliases)

    monkeypatch.setattr(requirement_evaluation, "has_required_ingredients", trace)

    def respond(messages, info):
        calls.append(messages[-1].parts)
        if len(calls) == 1:
            return ModelResponse(parts=[
                ToolCallPart("search_products", {
                    "target": "new", "keywords": "매트", "criteria": [{
                        "key": "surface", "subject": "product_tag", "expected": "waterproof",
                        "check": "check_product_tags",
                    }],
                }),
                ToolCallPart("search_products", {
                    "target": "new", "category": "food", "criteria": [{
                        "key": "fish", "subject": "ingredient", "expected": "연어",
                        "check": "check_ingredients",
                    }],
                }),
            ])

        proposals = []
        for part in calls[-1]:
            if not isinstance(part, ToolReturnPart) or not isinstance(part.content, dict):
                continue
            data = part.content
            for product in data["review_candidates"]:
                pid = product["product_id"]
                if set(data["criterion_results"][pid].values()) == {"met"}:
                    proposals.append({
                        "item_key": data["item_key"], "product_id": pid,
                        "revision": product["revision"], "decision": "recommend",
                    })
        return ModelResponse(parts=[ToolCallPart("final_result", {
            "action": "results", "proposals": proposals,
        })])

    result = requirement_turn(
        "방수 매트와 연어가 든 사료", FunctionModel(respond),
        shopper_agent=agent.build_shopper(evaluate_conditions=True),
    )
    assert len(calls) == 2
    assert result.result is not None, calls[-1]
    assert {c.product_id for c in result.result.recommended} == {mat, salmon}
    assert {c.product_id for c in result.result.excluded} == {mixed}
    assert executed.count(salmon) == 1
    assert {c.product_id for row in result.table for c in row.cards} == {mixed}
    assert all(not row.selected_ids for row in result.table)


@pytest.mark.parametrize(("tool", "tags", "accepted"), [
    ("check_product_tags", ["waterproof"], True),
    (None, ["waterproof"], False),
    ("check_ingredients", ["waterproof"], False),
    ("check_product_tags", [], False),
    ("check_product_tags", ["waterproof_cover"], False),
    ("check_product_tags", ["waterproof아님"], False),
])
def test_selected_check_controls_review_without_category_policy(
    db, requirement_turn, tool, tags, accepted,
):
    pid = _add_product(db, "캠핑 매트", "living", tags=tags)
    criterion = {"key": "surface", "subject": "product_tag", "expected": "waterproof"}
    calls = []

    def respond(messages, info):
        calls.append(messages[-1].parts)
        if len(calls) == 1:
            return ModelResponse(parts=[ToolCallPart("search_products", {
                "keywords": "매트", "criteria": [criterion],
            })])
        observation = calls[1][0].content
        if tool and len(calls) == 2:
            return ModelResponse(parts=[ToolCallPart(tool, {"keys": ["surface"]})])

        # 미확인인 경우에도 같은 권유를 시도해 최종 검증이 막는지 확인한다.
        proposal = {
            "product_id": str(pid), "decision": "recommend",
            "revision": observation["review_candidates"][0]["revision"],
        }
        submit = len(calls) == (3 if tool else 2)
        return ModelResponse(parts=[ToolCallPart("final_result", {
            "action": "results", "proposals": [proposal] if submit else [],
            "headline": "캠핑 매트를 추천해요." if submit else "",
        })])

    response = requirement_turn(
        "방수되는 매트 찾아줘", FunctionModel(respond),
        shopper_agent=agent.build_shopper(evaluate_conditions=True),
    )
    search = calls[1][0].content
    assert search["criterion_results"] == {str(pid): {"surface": "insufficient"}}
    assert not search["available_ids"] and not response.table
    if tool == "check_product_tags":
        assert calls[2][0].content["criterion_results"] == {
            str(pid): {"surface": "met" if accepted else "insufficient"},
        }
    elif tool:
        assert "error" in calls[2][0].content
    assert [c.product_id for c in response.result.recommended] == ([pid] if accepted else [])
    assert ("캠핑 매트" in response.reply) == accepted


def test_selected_ingredient_check_uses_current_candidates_once(db, requirement_turn, monkeypatch):
    from app.recommendations.policies import requirement_evaluation

    salmon = _add_product(db, "바다 사료", "food", ingredient=("연어", "salmon"))
    beef = _add_product(db, "목장 사료", "food", ingredient=("소", "beef"))
    chicken = _add_product(db, "혼합 사료", "food", ingredient=("연어", "salmon"))
    db.add(ProductIngredient(product_id=chicken, raw_name="닭", ingredient_code="chicken"))
    db.flush()
    executed, seen = [], []
    check = requirement_evaluation.has_required_ingredients

    def trace(record, names, aliases):
        executed.append(record.detail.product_id)
        return check(record, names, aliases)

    monkeypatch.setattr(requirement_evaluation, "has_required_ingredients", trace)

    def respond(messages, info):
        seen.extend(p.content for p in messages[-1].parts if isinstance(p, ToolReturnPart))
        if not seen:
            call = ToolCallPart("search_products", {
                "category": "food", "target": "new",
                "criteria": [{"key": "fish", "subject": "ingredient", "expected": "연어"}],
            })
        elif len(seen) <= 2:
            call = ToolCallPart("check_ingredients", {
                "item_key": seen[0]["item_key"], "keys": ["fish"],
            })
        else:
            candidates = seen[0]["review_candidates"]
            results = seen[-1]["criterion_results"]
            call = ToolCallPart("final_result", {"action": "results", "proposals": [
                {"item_key": seen[0]["item_key"], "product_id": p["product_id"],
                 "revision": p["revision"], "decision": "recommend"}
                for p in candidates if results[p["product_id"]]["fish"] == "met"
            ]})
        return ModelResponse(parts=[call])

    response = requirement_turn(
        "연어가 들어간 사료 찾아줘", FunctionModel(respond),
        shopper_agent=agent.build_shopper(evaluate_conditions=True),
    )
    assert sorted(executed) == sorted([salmon, beef])
    assert seen[1] == seen[2]
    assert seen[1]["criterion_results"] == {
        str(salmon): {"fish": "met"}, str(beef): {"fish": "insufficient"},
    }
    assert [c.product_id for c in response.result.recommended] == [salmon]
    assert chicken in {c.product_id for c in response.result.excluded}


def test_selected_checks_are_scoped_to_item_and_publication(db, first_screen_pet, monkeypatch):
    from app.recommendations.io.structured_response import PurchaseProposal
    from app.recommendations.policies.requirement_evaluation import InvalidProposal
    from app.recommendations.policies.search_conditions.scope import EvaluationRequest

    pet = first_screen_pet
    monkeypatch.setattr(agent, "Session", lambda _: nullcontext(db))
    pid = _add_product(db, "캠핑 매트", "living", tags=["waterproof"])
    context = agent.TurnContext(
        pet.user_id, pet.id, pet.name, "매트", set(), {"living": "리빙"},
        session_pet=agent.get_pet(db, pet.user_id, pet.id),
    )
    turn = agent.ShoppingConversation(context, SearchState(), float("inf"))
    ctx = SimpleNamespace(deps=turn)
    tools = agent.EvaluationTools(
        agent.tools.search_one, agent.tools.read_detail,
        read_aliases=agent._read_ingredient_aliases,
    )
    condition = {"key": "surface", "subject": "product_tag", "expected": "waterproof"}
    request = EvaluationRequest(target="new", keywords="매트", criteria=[condition])
    first = asyncio.run(tools.search_products(ctx, request))["item_key"]
    other = asyncio.run(tools.search_products(ctx, request))["item_key"]

    def check(keys, item_key=first):
        return asyncio.run(tools.check_product_tags(ctx, keys, item_key))

    for keys, target in [(["surface"], None), (["surface"], "absent"),
                         (["surface", "unknown"], first), (["surface", "surface"], first)]:
        assert "error" in check(keys, target)

    def propose(key):
        evaluation = turn.items[key].evaluation
        return evaluation.assess_proposal(PurchaseProposal(
            item_key=key, product_id=pid, revision=evaluation.published[pid].revision,
            decision="recommend",
        ))

    with pytest.raises(InvalidProposal):
        propose(first)
    assert check(["surface"])["criterion_results"][str(pid)]["surface"] == "met"
    assert propose(first).product_id == pid
    with pytest.raises(InvalidProposal):
        propose(other)

    # 상세 재조회 후 새 버전을 제출해도 직전 검사 결과는 이어받지 않는다.
    assert check(["surface"], other)["criterion_results"][str(pid)]["surface"] == "met"
    assert propose(other).product_id == pid
    asyncio.run(tools.product_detail(ctx, pid))
    with pytest.raises(InvalidProposal):
        propose(other)
    assert propose(first).product_id == pid


def test_ingredient_check_cannot_publish_after_source_replaced():
    from app.recommendations.policies.requirement_evaluation import (
        CheckedProduct,
        PurchaseEvaluation,
    )
    from app.recommendations.policies.search_conditions.scope import FeatureCriterion

    record = _make_record(category="food", raw_ingredients="연어")
    pid = record.detail.product_id
    criterion = FeatureCriterion(key="fish", subject="ingredient", expected="연어")
    evaluation = PurchaseEvaluation((criterion,), {})
    card = SimpleNamespace(product_id=pid)
    evaluation.replace_search((card,), {pid: CheckedProduct(record.detail, ())}, {})

    async def replace_while_reading():
        evaluation.replace_detail(pid, record.detail, {})
        return {"연어": "salmon"}

    result = asyncio.run(evaluation.check_features("ingredient", ["fish"], replace_while_reading))
    assert "error" in result and "criterion_results" not in result
    assert evaluation.criterion_results(evaluation.published[pid]) == {"fish": "insufficient"}


def test_selected_checks_reuse_only_the_same_positive_fact():
    from app.recommendations.policies.requirement_evaluation import (
        CheckedProduct,
        PurchaseEvaluation,
    )
    from app.recommendations.policies.search_conditions.scope import FeatureCriterion

    record = _make_record(category="food", raw_ingredients="연어")
    pid = record.detail.product_id
    fish = FeatureCriterion(key="fish", subject="ingredient", expected="연어")
    without = fish.model_copy(update={"key": "without", "negated": True})
    evaluation = PurchaseEvaluation((fish, without, FeatureCriterion(**_package_condition())), {})
    evaluation.replace_search(
        (SimpleNamespace(product_id=pid),),
        {pid: CheckedProduct(record.detail, ("ingredient:연어",))}, {},
    )

    async def no_lookup():
        pytest.fail("이미 확인한 원료는 사전을 다시 조회하지 않는다.")

    result = asyncio.run(evaluation.check_features("ingredient", ["fish"], no_lookup))
    assert result["criterion_results"][str(pid)] == {
        "ingredient:연어": "met", "fish": "met",
        "without": "insufficient", "package": "insufficient",
    }
    for key in ("without", "package"):
        assert "error" in asyncio.run(evaluation.check_features("ingredient", [key], no_lookup))


def test_evaluation_shopper_keeps_first_requirements_on_retry(db, requirement_turn):
    pid = _add_product(db, "연어 큐브", "snack", ingredient=("연어", "salmon"))
    _add_product(db, "소 큐브", "snack", ingredient=("소", "beef"))
    seen = []
    model = shopping_model(
        {**_salmon_search(), "criteria": [_package_condition()], "query": "육포"},
        retry={"query": "큐브"}, observations=seen, final={"action": "reply"},
    )
    requirement_turn("연어가 든 재밀봉 간식", model, shopper_agent=agent.build_shopper(
        evaluate_conditions=True,
    ))
    assert seen[0]["criteria"] == seen[1]["criteria"]
    assert seen[1]["criteria"][0]["subject"] == "포장"
    assert seen[1]["criterion_results"] == {
        str(pid): {"ingredient:연어": "met", "package": "insufficient"},
    }


@pytest.mark.parametrize("attempt", [[], [{**_package_condition(), "priority": "preferred"}]])
def test_evaluation_retry_cannot_relax_criteria(requirement_turn, attempt):
    seen = []
    model = shopping_model(
        {"category": "snack", "criteria": [_package_condition()]},
        retry={"criteria": attempt}, observations=seen,
    )
    requirement_turn("재밀봉 간식", model, shopper_agent=agent.build_shopper(
        evaluate_conditions=True,
    ))
    assert "추가 조건" in seen[-1]


def _width_search(direction="gte"):
    return {"category": "living", "keywords": "매트", "criteria": [{
        "key": "width", "subject": "폭", "quantity": 2, "arrangement": "나란히",
        "threshold": 80, "unit": "cm", "comparison": direction,
    }]}


def _measurement_model(request, *, change=None, option_index=0, option_id=None, detail=False):
    """검토 상품 하나만 제안한다. 거절되면 같은 상품을 다시 권하지 않는다."""
    calls = []

    def respond(messages, info):
        parts = messages[-1].parts
        calls.append(parts)
        if len(calls) == 1:
            call = ToolCallPart("search_products", request)
        elif len(calls) > (3 if detail else 2):
            call = ToolCallPart("final_result", {"action": "results"})
        else:
            result = next(p.content for p in parts if isinstance(p, ToolReturnPart))
            if "review_candidates" in result:
                product, = result["review_candidates"]
                if detail:
                    return ModelResponse(parts=[ToolCallPart("product_detail", {
                        "product_id": product["product_id"],
                    })])
            else:
                product = result
            criterion, = request["criteria"]
            proposal = {
                "product_id": product["product_id"], "revision": product["revision"],
                "option_id": option_id or product["options"][option_index]["option_id"],
                "decision": "recommend",
                "evidence": [{"key": criterion["key"], "fields": ["description"],
                              "measurement": {**criterion, **(change or {})}}],
            }
            call = ToolCallPart("final_result", {"action": "results", "proposals": [proposal]})
        return ModelResponse(parts=[call])

    return FunctionModel(respond), calls


def _mat_spec(db, pid, *, width=40, arrangement="나란히"):
    """합성 판매자 규격. 요청·모델 제안과 독립적으로 한 장의 유효 폭을 지정한다."""
    from app.recommendations.policies.requirement_evaluation import VerifiedMeasurement

    option = db.scalar(select(ProductOption).where(ProductOption.product_id == pid))
    return VerifiedMeasurement(
        product_id=pid, option_id=option.id, description=f"나란히 설치 가능. 한 장 폭 {width}cm",
        subject="폭", value=width, unit="cm", arrangement=arrangement,
    )


@pytest.mark.parametrize(("first", "change", "accepted"), [
    ("gte", {}, True), ("gt", {}, False), ("gt", {"comparison": "gte"}, False),
    ("gte", {"threshold": 8}, False), ("gte", {"quantity": 1}, False),
    ("gte", {"subject": "길이"}, False), ("gte", {"arrangement": "겹쳐서"}, False),
    ("gte", {"unit": "mm"}, False),
])
def test_measurement_turn_width_boundary(db, requirement_turn, first, change, accepted):
    pid = _sample_mat(db)
    model, calls = _measurement_model(_width_search(first), change=change)
    response = requirement_turn(
        "두 장 폭 80cm " + ("이상" if first == "gte" else "초과"), model,
        shopper_agent=agent.build_shopper(
            evaluate_conditions=True, verified_measurements=(_mat_spec(db, pid),),
        ),
    )
    assert [card.product_id for card in response.result.recommended] == ([pid] if accepted else [])
    assert ("조립 매트" in response.reply) == accepted
    assert len(calls) == (2 if accepted else 3)
    if change:
        assert "처음 확인한 수치 조건" in str([p.content for p in calls[-1]])
    assert not response.table


def test_measurement_first_interpretation_error_is_observable(db, requirement_turn):
    """독립 정답은 초과다. 첫 해석이 이미 틀리면 서버는 수용한 이상을 그대로 계산한다."""
    pid = _sample_mat(db)
    model, calls = _measurement_model(_width_search("gte"))
    response = requirement_turn(
        "두 장 폭 80cm 초과", model,
        shopper_agent=agent.build_shopper(
            evaluate_conditions=True, verified_measurements=(_mat_spec(db, pid),),
        ),
    )
    assert calls[1][0].content["criteria"][0]["comparison"] == "gte"
    assert [card.product_id for card in response.result.recommended] == [pid]


@pytest.mark.parametrize(("original", "altered"), [
    ({"quantity": 12}, {"quantity": 2}), ({"threshold": 180}, {"threshold": 80}),
    ({"total_budget": 19999}, {"total_budget": 20000}),
])
def test_measurement_turn_cannot_shorten_or_relax_input(
    db, requirement_turn, original, altered,
):
    pid = _sample_mat(db)
    request = _width_search()
    request["criteria"][0].update(original)
    model, calls = _measurement_model(request, change=altered)
    response = requirement_turn(
        "처음 요청한 수량과 기준을 유지해 줘", model,
        shopper_agent=agent.build_shopper(
            evaluate_conditions=True, verified_measurements=(_mat_spec(db, pid),),
        ),
    )
    assert "처음 확인한 수치 조건" in str([p.content for p in calls[-1]])
    assert not response.result.recommended and "조립 매트" not in response.reply


@pytest.mark.parametrize("change", ["detail", "profile"])
def test_measurement_turn_discards_prior_calculation(db, requirement_turn, monkeypatch, change):
    pid = _sample_mat(db)
    spec = _mat_spec(db, pid)
    request = _width_search()
    calls = []
    read = agent._read_detail

    def narrower(product_id, context):
        detail, reviews = read(product_id, context)
        detail.description[0].text = "나란히 설치 가능. 한 장 폭 35cm"
        return detail, reviews

    monkeypatch.setattr(agent, "_read_detail", narrower)

    def respond(messages, info):
        calls.append(messages[-1].parts)
        if len(calls) == 1:
            call = ToolCallPart("search_products", request)
        elif len(calls) == 2:
            if change == "detail":
                call = ToolCallPart("product_detail", {"product_id": str(pid)})
            else:
                call = ToolCallPart("record_pet_changes", {
                    "changes": [{"kind": "weight_kg", "value": 5}],
                })
        elif len(calls) == 3 and change == "profile":
            call = ToolCallPart("search_products", {})
        elif len(calls) == (4 if change == "profile" else 3):
            original, = calls[1][0].content["review_candidates"]
            latest = calls[-1][0].content
            if change == "profile":
                assert latest["criteria"] == calls[1][0].content["criteria"]
                latest, = latest["review_candidates"]
            else:
                assert "35cm" in latest["description"]
            assert latest["revision"] != original["revision"]
            call = ToolCallPart("final_result", {
                "action": "results", "headline": "조립 매트 두 장이면 충분해요.",
                "proposals": [{
                    "product_id": str(pid), "option_id": str(spec.option_id),
                    "revision": original["revision"], "decision": "recommend",
                    "evidence": [{"key": "width", "measurement": request["criteria"][0],
                                  "fields": ["description"]}],
                }],
            })
        else:
            call = ToolCallPart("final_result", {"action": "results"})
        return ModelResponse(parts=[call])

    response = requirement_turn(
        "매트 두 장 폭 80cm 이상. 몸무게는 5kg이야.", FunctionModel(respond),
        shopper_agent=agent.build_shopper(evaluate_conditions=True, verified_measurements=(spec,)),
    )
    if change == "profile":
        assert response.measurements.weight_kg == 5
    assert "최신 검토 상품" in str([p.content for p in calls[-1]])
    assert not response.result.recommended and "조립 매트" not in response.reply


@pytest.mark.parametrize(("stock", "budget", "option_index", "accepted"), [
    (2, 20000, 0, True), (1, 20000, 0, False), (2, 19999, 0, False), (2, 20000, 1, False),
])
def test_measurement_turn_same_option_total(
    db, requirement_turn, stock, budget, option_index, accepted,
):
    pid = _sample_mat(db)
    spec = _mat_spec(db, pid)
    db.get(Product, pid).price = 9000
    option = db.get(ProductOption, spec.option_id)
    option.stock, option.extra_price = stock, 1000
    db.add(ProductOption(product_id=pid, name="L", stock=5, sort_order=1))
    db.flush()
    request = _width_search()
    request["criteria"][0].update(unit="m", threshold=0.8, total_budget=budget)
    model, calls = _measurement_model(request, option_index=option_index)
    response = requirement_turn(
        f"매트 두 장 폭 0.8m 이상 총 {budget}원까지", model,
        shopper_agent=agent.build_shopper(evaluate_conditions=True, verified_measurements=(spec,)),
    )
    assert [card.product_id for card in response.result.recommended] == ([pid] if accepted else [])
    assert ("조립 매트" in response.reply) == accepted
    if not accepted and option_index == 0:
        assert "구매 수량과 총예산" in str([p.content for p in calls[-1]])


@pytest.mark.parametrize(("chest", "submitted", "large_meets", "detail", "accepted"), [
    (40, "S", False, False, False),
    (40, "L", False, False, False),
    (40, "L", True, False, True),
    (40, "품절", True, True, False),
    (44, "S", False, True, False),
    (44, "L", True, True, True),
])
def test_measurement_option_must_match_card_size(
    db, requirement_turn, chest, submitted, large_meets, detail, accepted,
):
    from app.recommendations.policies.requirement_evaluation import VerifiedMeasurement

    # 콩이의 가슴둘레는 36cm다. L만 적합하거나 넉넉한 경계 후보이고 S는 작다.
    pid = _add_product(db, "여행 우비", "clothes", sizes=(27, chest, 30), tags=["no_leg_insertion"])
    large = db.scalar(select(ProductSize).where(ProductSize.product_id == pid))
    large.size_label = "L"
    small = ProductSize(
        product_id=pid, size_label="S", neck_cm=20, chest_cm=28, back_cm=21, sort_order=1,
    )
    db.add(small)
    db.flush()

    fitted = db.scalar(select(ProductOption).where(ProductOption.product_id == pid))
    fitted.name = "L"
    if not large_meets:
        fitted.stock, fitted.extra_price = 1, 2000
    options = [
        fitted,
        ProductOption(product_id=pid, size_id=small.id, name="S", stock=2, sort_order=1),
        ProductOption(product_id=pid, size_id=large.id, name="품절", stock=0, sort_order=2),
    ]
    db.add_all(options[1:])
    weight = 95 if large_meets else 130
    description = f"우비 한 벌 무게 S 80g, L {weight}g"
    db.get(Product, pid).description = [{"type": "text", "text": description}]
    db.flush()

    specs = tuple(
        VerifiedMeasurement(pid, o.id, description, "무게", 80 if o.size_id == small.id else weight,
                            "g", "합산")
        for o in options
    )
    request = {"category": "clothes", "keywords": "우비", "criteria": [{
        "key": "weight", "subject": "무게", "quantity": 2, "arrangement": "합산",
        "threshold": 200, "unit": "g", "comparison": "lte", "total_budget": 20000,
    }]}
    # 공개 목록을 무시하고 다른 옵션 ID를 직접 보낸 경우도 서버가 거절해야 한다.
    option_id = next(str(o.id) for o in options if o.name == submitted)
    model, calls = _measurement_model(request, option_id=option_id, detail=detail)
    response = requirement_turn(
        "콩이한테 맞는 우비 두 벌 합쳐서 200g 이하 총 2만원까지", model,
        shopper_agent=agent.build_shopper(evaluate_conditions=True, verified_measurements=specs),
    )

    assert bool(response.result.recommended) == accepted
    assert ("여행 우비" in response.reply) == accepted
    if accepted:
        card, = response.result.recommended
        if chest == 44:
            assert card.size.status == "ambiguous" and card.size.closest_size_id == large.id
            assert card.size.recommended_size_id is None
        else:
            assert card.size.status == "fit" and card.size.recommended_size_id == large.id

    published = calls[1][0].content["review_candidates"][0]["options"]
    assert [o["option_id"] for o in published] == [str(fitted.id)]
    if detail:
        assert calls[2][0].content["options"] == published


@pytest.mark.parametrize(("subject", "quantity", "unit", "threshold", "accepted"), [
    ("내용량", 1, "g", 20, True), ("내용량", 3, "kg", 0.06, True),
    ("단백질량", 3, "g", 60, False), ("내용량", 3, "ml", 60, False),
])
def test_measurement_turn_same_subject_only(
    db, requirement_turn, subject, quantity, unit, threshold, accepted,
):
    from app.recommendations.policies.requirement_evaluation import VerifiedMeasurement

    pid = _add_product(db, "연어 간식", "snack", ingredient=("연어", "salmon"))
    description = "한 봉 내용량 20g"
    db.get(Product, pid).description = [{"type": "text", "text": description}]
    db.flush()
    option = db.scalar(select(ProductOption).where(ProductOption.product_id == pid))
    spec = VerifiedMeasurement(
        product_id=pid, option_id=option.id, description=description, subject="내용량",
        value=20, unit="g", arrangement="합계",
    )
    request = {**_salmon_search(), "criteria": [{
        "key": "amount", "subject": subject, "quantity": quantity, "arrangement": "합계",
        "unit": unit, "comparison": "eq", "threshold": threshold,
    }]}
    model, _ = _measurement_model(request)
    response = requirement_turn(
        f"연어 간식 {quantity}봉 {subject} {threshold}{unit}", model,
        shopper_agent=agent.build_shopper(evaluate_conditions=True, verified_measurements=(spec,)),
    )
    assert [card.product_id for card in response.result.recommended] == ([pid] if accepted else [])


@pytest.mark.parametrize("case", [
    "unknown_layout", "wrong_layout", "changed", "truncated", "detail", "no_spec", "conflict",
])
def test_measurement_turn_requires_current_complete_source(db, requirement_turn, case):
    pid = _sample_mat(db)
    spec = _mat_spec(db, pid, arrangement=None if case == "unknown_layout" else "나란히")
    if case == "wrong_layout":
        spec = replace(spec, arrangement="세로로")
    if case == "changed":
        db.get(Product, pid).description = [{"type": "text", "text": "한 장 폭 140cm"}]
    if case in ("truncated", "detail"):
        spec = replace(spec, description=spec.description + " 안내" * 100)
        db.get(Product, pid).description = [{"type": "text", "text": spec.description}]
    db.flush()

    specs = () if case == "no_spec" else (spec,)
    if case == "conflict":
        specs += (replace(spec, value=35),)
    model, _ = _measurement_model(_width_search(), detail=case == "detail")
    response = requirement_turn(
        "두 장 폭 80cm 이상", model,
        shopper_agent=agent.build_shopper(evaluate_conditions=True, verified_measurements=specs),
    )
    assert bool(response.result.recommended) == (case == "detail")
    assert ("조립 매트" in response.reply) == (case == "detail")


@pytest.mark.parametrize("value", [0, -1, float("nan"), float("inf")])
def test_invalid_measurement_source_cannot_be_registered(db, first_screen_pet, value):
    with pytest.raises(ValueError, match="규격"):
        _mat_spec(db, _sample_mat(db), width=value)


def test_measurement_rejects_inconsistent_purchase_quantities():
    from app.recommendations.policies.search_conditions.scope import EvaluationRequest

    request = _width_search()
    request["criteria"].append({
        **request["criteria"][0], "key": "length", "subject": "길이", "quantity": 3,
    })
    with pytest.raises(ValueError, match="구매 수량"):
        EvaluationRequest(**request)


@pytest.mark.parametrize(("change", "accepted"), [
    ({"key": "width", "comparison": "gt", "threshold": 90, "unit": "cm"}, False),
    ({"key": "width", "withdraw": True}, True),
])
def test_measurement_next_request_rechecks_only_changed_item(
    db, first_screen_pet, monkeypatch, change, accepted,
):
    from app.recommendations.io.structured_response import PurchaseProposal
    from app.recommendations.policies.requirement_evaluation import InvalidProposal
    from app.recommendations.policies.search_conditions.items import validate_search_args
    from app.recommendations.policies.search_conditions.scope import EvaluationRequest

    pet = first_screen_pet
    monkeypatch.setattr(agent, "Session", lambda _: nullcontext(db))
    pid = _sample_mat(db)
    spec = _mat_spec(db, pid, width=42)
    db.get(Product, pid).description = [{"type": "text", "text": spec.description}]
    db.flush()
    context = agent.TurnContext(
        pet.user_id, pet.id, pet.name, "매트", set(), {"living": "리빙"},
        session_pet=agent.get_pet(db, pet.user_id, pet.id),
    )
    turn = agent.ShoppingConversation(context, SearchState(), float("inf"))
    tools = agent.EvaluationTools(
        agent.tools.search_one, agent.tools.read_detail, (spec,),
        read_aliases=agent._read_ingredient_aliases,
    )

    def search(current, **args):
        ctx = SimpleNamespace(deps=current)
        request = EvaluationRequest(**args)
        validate_search_args(ctx, request)
        return asyncio.run(tools.search_products(ctx, request))

    initial = _width_search()
    initial["criteria"][0].update(total_budget=20000, threshold=90 if accepted else 80)
    initial["criteria"].append({**_package_condition(), "priority": "preferred"})
    first = search(turn, target="new", **initial)
    key = first["item_key"]
    original = turn.items[key]
    proof = original.evaluation.published[pid]
    previous = PurchaseProposal(
        item_key=key, product_id=pid, option_id=spec.option_id, revision=proof.revision,
        decision="recommend", evidence=[{
            "key": "width", "fields": ["description"], "measurement": initial["criteria"][0],
        }],
    )
    assert original.evaluation.criterion_results(proof, previous)["width"] == (
        "unmet" if accepted else "met"
    )
    with pytest.raises(ModelRetry):
        search(turn, target=key, measurement_change=change)
    assert search(turn, target=key)["criteria"] == first["criteria"]

    # 별도 요청에 이전 품목 상태만 주입한다. 저장 기록에서 새 요구를 복원하지 않는다.
    previous = previous.model_copy(update={"revision": original.evaluation.published[pid].revision})
    if not accepted:
        assert original.evaluation.assess_proposal(previous).product_id == pid
    sibling_result = search(turn, target="new", **_width_search())
    sibling = sibling_result["item_key"]
    next_turn = agent.ShoppingConversation(
        context, SearchState(), float("inf"),
        saved_scopes={k: item.state.scope for k, item in turn.items.items()},
        previous_evaluations={k: item.evaluation for k, item in turn.items.items()},
    )
    with pytest.raises(ModelRetry):
        search(next_turn, target=key, measurement_change={**change, "key": "unknown"})
    assert not next_turn.items
    updated = search(next_turn, target=key, measurement_change=change)
    evaluation = next_turn.items[key].evaluation
    assert updated["criteria"][1] == first["criteria"][1]
    assert updated["criteria"][0]["quantity"] == 2
    assert updated["criteria"][0]["total_budget"] == 20000
    assert search(next_turn, target=sibling)["criteria"] == sibling_result["criteria"]
    with pytest.raises(InvalidProposal):
        evaluation.assess_proposal(previous)

    current = evaluation.published[pid]
    evidence = [] if accepted else [{"key": "width", "fields": ["description"],
                                      "measurement": updated["criteria"][0]}]
    proposal = PurchaseProposal(
        item_key=key, product_id=pid, option_id=spec.option_id, revision=current.revision,
        decision="recommend", evidence=evidence,
    )
    if accepted:
        assert evaluation.assess_proposal(proposal).product_id == pid
        for stock, extra in [(1, 0), (2, 1)]:
            current.checked.detail.options[0].stock = stock
            current.checked.detail.options[0].extra_price = extra
            with pytest.raises(InvalidProposal):
                evaluation.assess_proposal(proposal)
    else:
        assert evaluation.criterion_results(current, proposal)["width"] == "unmet"
        with pytest.raises(InvalidProposal):
            evaluation.assess_proposal(proposal)


def test_review_only_product_has_scoped_evidence_but_no_pick_or_preview(
    db, requirement_turn, monkeypatch,
):
    from app.recommendations.policies.recommendation_selection import selection

    pid = _sample_mat(db)
    option = db.scalar(select(ProductOption).where(ProductOption.product_id == pid))
    option.extra_price = 1000
    db.get(Product, pid).description = [{"type": "text", "text": "폭 40cm" + "가" * 300}]
    db.flush()
    events, observed = [], []
    submitted = []
    resolve = selection.resolve_turn_selection

    def capture(turn, output, **kwargs):
        submitted.extend(output.proposals)
        return resolve(turn, output, **kwargs)

    monkeypatch.setattr(selection, "resolve_turn_selection", capture)

    def respond(messages, info):
        observed.extend(p.content for p in messages[-1].parts if isinstance(p, ToolReturnPart))
        if not observed:
            call = ToolCallPart("search_products", _width_search())
        elif len(observed) == 1:
            call = ToolCallPart("product_detail", {"product_id": str(pid)})
        else:
            call = ToolCallPart("final_result", {"action": "results", "proposals": [{
                "product_id": str(pid), "revision": observed[-1]["revision"],
                "decision": "insufficient",
            }]})
        return ModelResponse(parts=[call])

    response = requirement_turn(
        "두 장 폭 80cm 이상", FunctionModel(respond), on_progress=events.append,
        shopper_agent=agent.build_shopper(evaluate_conditions=True),
    )
    search, detail = observed
    assert search["recommended"] == search["available_ids"] == []
    review, = search["review_candidates"]
    assert review["product_id"] == detail["product_id"] == str(pid)
    assert review["truncated_fields"] == ["description"] and not detail["description_truncated"]
    assert review["revision"] != detail["revision"]
    assert [str(p.revision) for p in submitted] == [detail["revision"]]
    assert review["options"] == detail["options"]
    assert review["options"][0]["option_id"] == str(option.id)
    assert not response.table and not response.result.recommended
    assert not any(e.get("table") for e in events)


@pytest.mark.parametrize("direction,action", [("gte", "results"), ("gt", "reply")])
def test_evaluation_does_not_endorse_unverified_width(db, requirement_turn, direction, action):
    _sample_mat(db)
    seen = []
    model = shopping_model(_width_search(direction), observations=seen, final={
        "action": action, "headline": "조립 매트를 사세요.", "reply": "두 장이면 충분해요.",
        "items": [{"kind": "compare", "name": "조립 매트", "note": "충분해요."}],
    })
    response = requirement_turn(
        "매트 두 장", model, shopper_agent=agent.build_shopper(evaluate_conditions=True),
    )
    assert seen[0]["review_candidates"] and not seen[0]["available_ids"]
    assert not response.result or not response.result.recommended
    assert "조립 매트" not in response.reply and "충분" not in response.reply
    assert "필수 조건" in response.reply


def test_invalid_purchase_proposal_discards_entire_selection(db, requirement_turn):
    _sample_mat(db)
    safe = _add_product(db, "연어", "snack", ingredient=("연어", "salmon"))
    calls = []

    def respond(messages, info):
        calls.append(messages[-1].parts)
        if len(calls) == 1:
            return ModelResponse(parts=[
                ToolCallPart("search_products", {**_salmon_search(), "target": "new"}),
                ToolCallPart("search_products", {**_width_search(), "target": "new"}),
            ])
        if len(calls) == 2:
            first, second = [p.content for p in calls[-1] if isinstance(p, ToolReturnPart)]
            mat, = second["review_candidates"]
            data = {
                "action": "results", "reply": "둘 다 사세요.",
                "item_picks": [{"item_key": first["item_key"], "product_ids": [str(safe)]}],
                "proposals": [{"item_key": second["item_key"], "product_id": mat["product_id"],
                               "decision": "recommend", "revision": mat["revision"]}],
            }
        else:
            assert "필수 조건" in str([p.content for p in calls[-1]])
            data = {"action": "results", "product_ids": [str(safe)], "reply": "둘 다 사세요."}
        return ModelResponse(parts=[ToolCallPart("final_result", data)])

    response = requirement_turn(
        "연어 간식과 매트", FunctionModel(respond),
        shopper_agent=agent.build_shopper(evaluate_conditions=True),
    )
    assert len(calls) == 3
    assert [c.product_id for c in response.result.recommended] == [safe]
    assert "둘 다" not in response.reply and "연어" in response.reply


def test_review_selection_is_scoped_and_revalidated_without_granting_access(monkeypatch):
    from app.recommendations.io.structured_response import EvaluationAnswer
    from app.recommendations.policies.recommendation_selection.checks import resolve_turn_selection
    from app.recommendations.policies.recommendation_selection.selection import (
        finish_shopping_reply,
    )
    from app.recommendations.policies.requirement_evaluation import (
        CheckedProduct,
        PublishedProduct,
        PurchaseEvaluation,
    )
    from app.recommendations.policies.search_conditions.scope import FeatureCriterion
    from app.recommendations.policies.shopping_table.rows import ShoppingTable

    pet = _make_pet()
    turn = agent.ShoppingConversation(
        agent.TurnContext(uuid4(), pet.pet_id, "콩이", "두 품목", set(), {}), SearchState(), 0,
    )
    records = [_make_record(name=name) for name in ("가", "나")]
    result = evaluate_products(
        products=records, pet=pet, ports=_stub_ports(), policy=SHOPPING_POLICY,
    )
    existing, *review = result.recommended
    turn.items["a"] = agent.ItemSearch(SearchState(), candidates={existing.product_id: existing})
    evaluation = PurchaseEvaluation((FeatureCriterion(**_package_condition()),), {})
    item = agent.ItemSearch(
        SearchState(), agent.TurnDraft("", result=result), evaluation=evaluation,
    )
    turn.items["b"] = item
    card = review[0]
    record = next(r for r in records if r.detail.product_id == card.product_id)
    proof = PublishedProduct(card, CheckedProduct(record.detail, ()), "search", {})
    evaluation.published[card.product_id] = proof
    proposal = {"item_key": "b", "product_id": card.product_id, "decision": "recommend",
                "revision": proof.revision, "evidence": [{"key": "package"}]}
    output = EvaluationAnswer(
        action="results", product_ids=[existing.product_id], proposals=[proposal],
    )
    with pytest.raises(ModelRetry):
        agent.validate_product_ids(SimpleNamespace(deps=turn), output)

    # 합치는 규칙만 격리한다. 아직 연결하지 않은 상품 해석 자체는 이 검사에서 평가하지 않는다.
    monkeypatch.setattr(evaluation, "criterion_results", lambda *args: {"package": "met"})
    for _ in range(2):
        resolved = resolve_turn_selection(turn, output)
        assert resolved.ordered == [existing, card]
        assert resolved.by_item == {"a": [existing], "b": [card]}
        assert not item.candidates and not item.table_candidates
    with pytest.raises(ValueError):
        resolve_turn_selection(turn, output.model_copy(update={"product_ids": [card.product_id]}))
    evaluation.invalidate()
    answer = finish_shopping_reply(turn, output, ShoppingTable())
    assert not answer.result and not item.candidates


def test_check_links_never_replace_or_repeat_required_checks(db, requirement_turn, monkeypatch):
    from app.recommendations.policies import requirement_evaluation

    pid = _add_product(db, "연어", "snack", ingredient=("연어", "salmon"))
    other = _add_product(db, "소", "snack", ingredient=("소", "beef"))
    checked, queries = [], []
    original = requirement_evaluation.has_required_ingredients

    def trace(record, names, aliases):
        checked.append(record.detail.product_id)
        return original(record, names, aliases)

    def record_query(conn, cursor, statement, *args):
        if statement.startswith("SELECT"):
            queries.append(statement)

    monkeypatch.setattr(requirement_evaluation, "has_required_ingredients", trace)
    connection = db.connection()
    shopper = agent.build_shopper(evaluate_conditions=True)
    counts = []
    event.listen(connection, "before_cursor_execute", record_query)
    try:
        for links in (None, {"ingredient:연어": "ingredient"}, {}, {"package": "ingredient"}):
            checked.clear()
            queries.clear()
            args = {**_salmon_search(), "criteria": [_package_condition()]}
            if links is not None:
                args["check_links"] = links
            seen = []
            response = requirement_turn(
                "재밀봉 가능한 연어 간식", shopping_model(args, observations=seen),
                shopper_agent=shopper,
            )
            facts, = seen
            assert facts["criterion_results"] == {
                str(pid): {"ingredient:연어": "met", "package": "insufficient"},
            }
            if links:
                expected = ["ingredient:연어"] if "ingredient:연어" in links else []
                assert facts["confirmed_links"][str(pid)] == expected
            assert sorted(checked) == sorted([pid, other])
            assert not facts["available_ids"] and not response.result.recommended
            counts.append(len(queries))
    finally:
        event.remove(connection, "before_cursor_execute", record_query)
    assert counts[0] > 0 and len(set(counts)) == 1, counts


@pytest.mark.parametrize("empty", ["no_match", "missing_ingredient", "retry"])
def test_required_review_survives_zero_candidates(db, requirement_turn, empty):
    _add_product(db, "소", "snack", ingredient=("소", "beef"))
    args = {**_salmon_search(), "criteria": [_package_condition()]}
    if empty == "no_match":
        args["keywords"] = "육포"
    if empty == "retry":
        _add_product(db, "연어", "snack", ingredient=("연어", "salmon"))
    seen = []
    model = shopping_model(
        args, observations=seen, retry={"keywords": "육포"} if empty == "retry" else None,
        final={"action": "ask", "headline": "연어를 사세요.", "quick_replies": ["연어 구매"]},
    )
    response = requirement_turn(
        "재밀봉 가능한 연어 간식", model,
        shopper_agent=agent.build_shopper(evaluate_conditions=True),
    )
    if empty == "retry":
        assert seen[0]["review_candidates"] and seen[0]["criteria"] == seen[1]["criteria"]
    assert not seen[-1]["available_ids"] and not seen[-1]["review_candidates"]
    assert seen[-1]["blocked_by_reason"] in response.reply
    if empty == "missing_ingredient":
        assert response.reply == "요청한 원료가 확인된 상품이 없어요."
    assert not response.quick_replies and "사세요" not in response.reply
    assert not response.result or not response.result.recommended


def test_evaluation_retracts_recommendation_after_replacing_keywords(db, requirement_turn):
    pid = _add_product(db, "연어 큐브", "snack", ingredient=("연어", "salmon"))
    seen = []
    model = shopping_model(
        {**_salmon_search(), "keywords": "큐브"}, observations=seen, retry={"keywords": "육포"},
    )
    response = requirement_turn(
        "연어 간식", model, shopper_agent=agent.build_shopper(evaluate_conditions=True),
    )
    assert seen[0]["available_ids"] == [str(pid)] and not seen[1]["available_ids"]
    assert not response.result.recommended and not response.table


def test_detail_stock_change_revokes_evaluation_and_selection(db, requirement_turn, monkeypatch):
    pid = _sample_mat(db)
    read = agent._read_detail

    def sold_out(product_id, context):
        detail, reviews = read(product_id, context)
        detail.options[0].stock = 0
        return detail, reviews

    monkeypatch.setattr(agent, "_read_detail", sold_out)
    calls = []

    def respond(messages, info):
        calls.append(messages[-1].parts)
        if len(calls) == 1:
            call = ToolCallPart("search_products", {"keywords": "매트"})
        elif len(calls) == 2:
            assert calls[-1][0].content["available_ids"] == [str(pid)]
            call = ToolCallPart("product_detail", {"product_id": str(pid)})
        elif len(calls) == 3:
            assert "error" in calls[-1][0].content
            call = ToolCallPart("final_result", {"action": "results", "product_ids": [str(pid)]})
        else:
            call = ToolCallPart("final_result", {"action": "results"})
        return ModelResponse(parts=[call])

    response = requirement_turn(
        "매트", FunctionModel(respond), shopper_agent=agent.build_shopper(evaluate_conditions=True),
    )
    assert len(calls) == 4 and not response.result.recommended and not response.table


def test_profile_change_discards_published_proof_but_preserves_item_requirements(
    db, first_screen_pet, monkeypatch,
):
    from app.recommendations.policies.pet_changes.application import refresh_after_change
    from app.recommendations.policies.search_conditions.scope import EvaluationRequest

    pet = first_screen_pet
    monkeypatch.setattr(agent, "Session", lambda _: nullcontext(db))
    pid = _sample_mat(db)
    profile = agent.get_pet(db, pet.user_id, pet.id)
    context = agent.TurnContext(
        pet.user_id, pet.id, pet.name, "매트", set(), {"living": "리빙"}, session_pet=profile,
    )
    turn = agent.ShoppingConversation(context, SearchState(), float("inf"))

    def search(**args):
        return asyncio.run(agent.tools.search_products(
            SimpleNamespace(deps=turn), EvaluationRequest(**args),
        ))

    first = search(target="new", **_width_search())
    item = turn.items[first["item_key"]]
    proof = item.evaluation.published[pid]
    refresh_after_change(
        turn, pet=profile.model_copy(update={"weight_kg": 5}), previous_chest_cm=None,
        remeasure=(), applied_change_kinds=("weight_kg",), added_allergies=(), correction=None,
    )
    assert not item.evaluation.published and not item.answer
    assert not turn.answer and not turn.detail_ids and turn.requires_review
    second = search(target=first["item_key"])
    assert first["criteria"] == second["criteria"] and not second["available_ids"]
    assert proof.revision != item.evaluation.published[pid].revision


def test_snack_requirements_survive_retry_and_another_items_budget_change(
    db, first_screen_pet, monkeypatch,
):
    pet = first_screen_pet
    db.merge(IngredientAlias(alias="연어", ingredient_code="salmon"))
    salmon = ("연어", "salmon")
    tags = ["training_treat"]
    safe = _add_product(db, "훈련 큐브", "snack", tags=tags, ingredient=salmon)
    mixed = _add_product(db, "혼합 큐브", "snack", tags=tags, ingredient=salmon)
    db.add(ProductIngredient(product_id=mixed, raw_name="닭", ingredient_code="chicken"))
    _add_product(db, "일반 큐브", "snack", ingredient=salmon)
    _add_product(db, "소 큐브", "snack", tags=tags, ingredient=("소", "beef"))
    harness = _add_product(db, "하네스", "outdoor")
    monkeypatch.setattr(agent, "Session", lambda _: nullcontext(db))

    context = agent.TurnContext(
        pet.user_id, pet.id, pet.name, "", set(), {"snack": "간식", "outdoor": "산책·외출"},
    )
    turn = agent.ShoppingTurn(context, SearchState(), float("inf"))

    def search(turn, **args):
        return asyncio.run(agent.tools.search_products(
            SimpleNamespace(deps=turn), SearchRequest(**args),
        ))

    snack = search(turn, target="new", category="snack", query="육포", conditions=[
        {"kind": "ingredient", "value": "연어", "priority": "required", "negated": False},
        {"kind": "ingredient", "value": "닭", "priority": "required", "negated": True,
         "independent_of_allergy": True},
        {"kind": "product_tag", "value": "training_treat", "priority": "required",
         "negated": False},
    ])
    assert not snack["available_ids"]
    retried = search(turn, target=snack["item_key"], query="큐브")
    assert retried["available_ids"] == [str(safe)]
    assert [card["product_id"] for card in retried["excluded"]] == [str(mixed)]

    search(turn, target="new", category="outdoor", keywords="하네스")
    table = agent.ShoppingTable()
    output = agent.ShoppingAnswer(action="results", product_ids=[safe])
    agent.finish_shopping_reply(turn, output, table)
    snack_key, gear_key = table.searches
    table.selected[snack_key] = [safe]
    saved = table.model_copy(deep=True)

    turn = agent.ShoppingTurn(context, turn.state, float("inf"), saved_scopes=table.searches)
    gear = search(turn, target=gear_key, conditions=[
        {"kind": "budget", "value": "10000", "priority": "required", "negated": False},
    ])
    assert gear["available_ids"] == [str(harness)]
    output = agent.ShoppingAnswer(action="results", product_ids=[harness])
    agent.finish_shopping_reply(turn, output, table)
    assert table.searches[gear_key].budget == 10000
    assert not table.searches[gear_key].required_ingredients
    assert table.searches[snack_key] == saved.searches[snack_key]
    assert table.searches[snack_key].required_ingredients == ["연어"]
    assert table.searches[snack_key].excluded_ingredients == ["닭"]
    assert table.searches[snack_key].traits == {"training_treat": True}
    assert table.candidates == saved.candidates
    assert table.selected == {snack_key: [safe]}


def test_shopping_requirements_apply_checks_in_order_without_mutating_input():
    from app.recommendations.policies.requirement_evaluation import evaluate_requirements

    snack = _make_record(category="snack", raw_ingredients="닭")
    clothes = _make_record(tags=["leg_insertion"])
    products = [snack, clothes]
    aliases = {"닭": "chicken", "닭고기": "chicken"}
    scope = SearchScope(category_code="", query="", required_ingredients=["닭고기"])
    matched = evaluate_requirements(products, scope, load_aliases=lambda: aliases)
    assert matched.products == [snack] and matched.blocked_by_reason is None

    scope.traits = {"leg_insertion": False}
    excluded = evaluate_requirements(products, scope, load_aliases=lambda: aliases)
    assert not excluded.products and "제외 조건" in excluded.blocked_by_reason

    missing = evaluate_requirements(products, scope, load_aliases=lambda: {})
    assert not missing.products
    assert missing.blocked_by_reason == "요청한 원료가 확인된 상품이 없어요."
    assert products == [snack, clothes]


def test_shopping_requirements_load_only_selected_evidence_and_keep_order():
    from app.recommendations.policies.requirement_evaluation import evaluate_requirements

    products = [_make_record(name=name, tags=["no_leg_insertion"]) for name in ("나", "가")]
    scope = SearchScope(category_code="clothes", query="", traits={"leg_insertion": False})
    matched = evaluate_requirements(
        products, scope, load_aliases=lambda: pytest.fail("원료 조건이 없는 검색"),
    )
    assert matched.products == products and matched.blocked_by_reason is None


def test_extra_discovery_expands_exploration_but_never_saved_scope(db, first_screen_pet):
    pet = first_screen_pet
    tags = ["waterproof", "no_leg_insertion", "walking"]
    a = _add_product(db, "등지퍼 우비", "clothes", tags=tags, sizes=(27, 40, 30))
    b = _add_product(db, "등지퍼 우비 B", "clothes", tags=tags, sizes=(27, 40, 30))
    c = _add_product(db, "후드 우비", "clothes", tags=tags[:2], sizes=(27, 40, 30))
    unknown = _add_product(db, "우비", "clothes", tags=tags[:1], sizes=(27, 40, 30))
    scope = SearchScope(
        category_code="clothes", query="우비", traits={"waterproof": True},
        exploration_query="등지퍼", exploration_tags=["walking"], budget=10000,
    )
    extra = {b, c, uuid4()}
    for name, category, features in [
        ("우비", "outdoor", tags), ("우비", "clothes", []), ("조끼", "clothes", tags),
    ]:
        extra.add(_add_product(db, name, category, tags=features))
    expensive = _add_product(db, "우비", "clothes", tags=tags)
    hidden = _add_product(db, "우비", "clothes", tags=tags)
    db.get(Product, expensive).price = 10001
    db.get(Product, hidden).is_active = False
    db.flush()
    extra.update({expensive, hidden})
    found = find_candidates(db, scope, additional_ids=extra)
    assert found.catalog_ids == {a, b}
    assert found.additional_ids == {b, c}

    def search(**kwargs):
        result = evaluate_shopping_turn(db, pet.user_id, pet.id, scope, **kwargs)
        assert not result.needs_check and not result.excluded
        return [item.product_id for item in result.recommended]

    original = search()
    assert set(original) == {a, b}
    assert search(additional_ids=extra) == [*original, c]
    assert search(additional_ids=extra, candidate_ids={b, c}) == [b, c]
    assert search(additional_ids=extra, candidate_ids=set()) == []

    # 새 출처가 찾았어도 프로필의 다리 끼움 기피를 확인할 수 없으면 권하지 않는다.
    result = evaluate_shopping_turn(db, pet.user_id, pet.id, scope, additional_ids={unknown})
    assert [p.product_id for p in result.needs_check] == [unknown]


def test_extra_discovery_preserves_ingredient_and_stock_checks(db, first_screen_pet):
    pet = first_screen_pet
    unsafe = _add_product(db, "트릿", "snack", ingredient=("닭", "chicken"))
    sold = _add_product(db, "큐브", "snack", ingredient=("소", "beef"), stock=0)
    scope = SearchScope(category_code="snack", query="", exploration_query="육포")
    result = evaluate_shopping_turn(
        db, pet.user_id, pet.id, scope, additional_ids={unsafe, sold},
    )
    assert not result.recommended
    assert {p.product_id for p in result.excluded} == {unsafe, sold}


def test_exploration_uses_description_text_but_not_images_or_missing_required_tags(
    db, first_screen_pet,
):
    pet = first_screen_pet
    tags = ["no_leg_insertion", "waterproof"]
    match = _add_product(db, "집업", "clothes", sizes=(27, 40, 30), tags=tags)
    image = _add_product(db, "일반", "clothes", sizes=(27, 40, 30), tags=tags)
    _add_product(db, "등지퍼", "clothes", sizes=(27, 40, 30), tags=tags[:1])
    db.get(Product, match).description = [{"type": "text", "text": "등지퍼로 여미는 옷"}]
    db.get(Product, image).description = [{"type": "image", "s3_key": "등지퍼.jpg"}]
    db.flush()

    scope = SearchScope(category_code="clothes", query="", traits={"waterproof": True})
    plan = agent.exploration_scope(scope, SearchRequest(query="등지퍼"), {})
    result = evaluate_shopping_turn(db, pet.user_id, pet.id, plan)
    assert [p.product_id for p in result.recommended] == [match]

    _add_product(db, "강아지 신발", "clothes", tags=[*tags, "shoes"])
    plan = agent.exploration_scope(scope, SearchRequest(query="강아지 등지퍼"), {})
    result = evaluate_shopping_turn(db, pet.user_id, pet.id, plan)
    assert [p.product_id for p in result.recommended] == [match]

    plan = agent.exploration_scope(scope, SearchRequest(query="등지퍼 일반"), {})
    result = evaluate_shopping_turn(db, pet.user_id, pet.id, plan)
    assert [p.product_id for p in result.recommended] == [image, match]
    plan.budget = 9999
    result = evaluate_shopping_turn(db, pet.user_id, pet.id, plan)
    assert not result.recommended


def test_chat_compares_loose_sizes_but_keeps_the_official_verdict(db, first_screen_pet):
    pet = first_screen_pet
    for name, measurements in [
        ("적합", (27, 40, 30)), ("목여유", (30, 38, 28)), ("가슴여유", (27, 44, 30)),
        ("등여유", (27, 40, 34)), ("빠듯", (30, 37, 28)), ("짧음", (30, 40, 27)),
        ("부적합", (27, 35, 30)), ("누락", (30, 40, None)),
    ]:
        _add_product(db, name, "clothes", sizes=measurements, tags=["no_leg_insertion"])
    _add_product(db, "기피", "clothes", sizes=(30, 40, 30), tags=["leg_insertion"])

    scope = SearchScope(category_code="clothes", query="")
    result = evaluate_shopping_turn(db, pet.user_id, pet.id, scope)
    assert result.recommended[0].name == "적합"
    assert {p.name for p in result.recommended[1:]} == {"목여유", "가슴여유", "등여유"}
    assert {p.name for p in result.needs_check} == {"빠듯", "짧음", "누락", "기피"}
    assert [p.name for p in result.excluded] == ["부적합"]

    loose = next(p for p in result.recommended if p.name == "목여유")
    assert loose.size.status == "ambiguous" and loose.size.recommended_size_id is None
    assert loose.size.availability == "available"
    assert "목 6cm" in _product_facts(loose)["warnings"][0]
    assert _product_facts(loose)["closest_size"] == "M"

    # 적합 후보가 첫 세 자리를 채워도 경계 후보를 상세 조회하고 선택할 수 있다.
    for i in range(2):
        _add_product(db, f"적합{i}", "clothes", sizes=(27, 40, 30), tags=["no_leg_insertion"])
    # 다리 끼움이 없다고 표시된 신발도 의류에 들어오지만 옷 핏 비교를 밀어내면 안 된다.
    for i in range(3):
        _add_product(db, f"신발{i}", "clothes", tags=["no_leg_insertion", "walking", "shoes"])
    scope.preferred_tags = ["walking"]
    result = evaluate_shopping_turn(db, pet.user_id, pet.id, scope)
    candidates = recommendation_candidates(result)
    assert [p.size.status for p in candidates[:4]] == ["fit", "fit", "fit", "ambiguous"]
    context = agent.TurnContext(pet.user_id, pet.id, pet.name, "옷", set(), {})
    turn = agent.ShoppingTurn(context, agent.SearchState(), 0)
    turn.search.answer = agent.TurnDraft("", result=result)
    turn.search.candidates = {item.product_id: item for item in candidates}
    selected = agent.ShoppingAnswer(action="results", product_ids=[candidates[3].product_id])
    assert _visible_candidates(turn)[3] == candidates[3]
    # 최종 조립도 동일한 후보 제한을 지킨다. 검증 실패로 원본 목록이 바뀌면 안 된다.
    for ids in ([candidates[0].product_id] * 2, [result.needs_check[0].product_id]):
        with pytest.raises(ValueError, match="최신 available_ids"):
            _finish_turn(turn, selected.model_copy(update={"product_ids": ids}))
        assert turn.answer.result is result
    assert _finish_turn(turn, selected).result.recommended == [candidates[3]]


@pytest.mark.parametrize("stock", [None, 0])
def test_chat_requires_stock_for_the_exact_loose_size(db, first_screen_pet, stock):
    pet = first_screen_pet
    pid = _add_product(db, "경계", "clothes", sizes=(30, 40, 30), tags=["no_leg_insertion"])
    option = db.scalar(select(ProductOption).where(ProductOption.product_id == pid))
    if stock is None:
        option.size_id = None
    else:
        option.stock = stock
        db.add(ProductOption(product_id=pid, name="기타", stock=5, sort_order=1))
    db.flush()

    scope = SearchScope(category_code="clothes", query="")
    result = evaluate_shopping_turn(db, pet.user_id, pet.id, scope)
    assert not result.recommended
    assert result.needs_check[0].size.availability == ("unlinked" if stock is None else "sold_out")


def test_first_products_tell_whose_measurement_is_missing(client, db, first_screen_pet):
    pet = first_screen_pet
    _add_product(db, "다 있는 옷", "clothes", sizes=(27, 40, 30), made=True)
    _add_product(db, "목이 없는 옷", "clothes", sizes=(None, 40, 30), made=True)
    _add_product(db, "표 없는 옷", "clothes", made=True)
    guess = _add_product(db, "무엇을 쟀는지 모르는 옷", "clothes", sizes=(27, 40, 30), made=True)
    db.get(Product, guess).size_measure_type = None

    def notes():
        db.flush()
        return {
            item["name"]: (item["check"], item["missingDogParts"])
            for item in _first_products(client, pet.id)
        }

    # 짐작으로 고른 옷도 맞는다고 하지 않고 모르는 것을 그대로 알린다
    product_side = {
        "목이 없는 옷": ("상품에 목둘레 치수가 없어요", []),
        "무엇을 쟀는지 모르는 옷": ("상품 사이즈표가 확실하지 않아요", []),
    }
    assert notes() == product_side | {"다 있는 옷": (None, [])}
    # 아이 치수가 없으면 맞는 옷을 고를 수 없어 3D가 있는 옷을 모두 보여 준다.
    # 상품 치수가 모자란 옷은 아이 치수가 없어도 상품 쪽 이유를 알린다
    db.get(Pet, pet.id).back_cm = None
    assert notes() == product_side | {
        "다 있는 옷": ("우리 아이 치수가 필요해요", ["back_cm"]),
        "표 없는 옷": ("상품 사이즈표가 아직 없어요", []),
    }


def test_first_products_show_only_clothes_that_fit(client, db, first_screen_pet):
    """콩이는 목 24, 가슴 36, 등 28cm다."""
    def add(name, sizes, *, measured="garment", lows=None, stock=5):
        product_id = _add_product(db, name, "clothes", sizes=sizes, stock=stock, made=True)
        db.get(Product, product_id).size_measure_type = measured
        if lows:
            size = db.scalar(select(ProductSize).where(ProductSize.product_id == product_id))
            size.neck_min_cm, size.chest_min_cm, size.back_min_cm = lows
        db.commit()
        return product_id

    fit = (27, 40, 30)
    add("목 없음", (None, 40, 30))
    add("맞음", fit)
    add("모르지만 맞음", fit, measured=None)
    add("범위의 작은 쪽이 맞음", (31, 48, 36), measured=None, lows=fit)
    add("범위의 작은 쪽은 작음", fit, measured=None, lows=(23, 34, 25))
    add("몸 치수", fit, measured="body")
    add("넉넉함", (30, 40, 30))
    add("모르지만 넉넉함", (30, 40, 30), measured=None)
    add("모르지만 작음", (20, 30, 20), measured=None)
    add("모르지만 품절", fit, measured=None, stock=0)
    add("등을 모름", (27, 40, None))
    _add_product(db, "3D 없음", "clothes", sizes=fit)
    # 맞는 사이즈만 품절이고 다른 사이즈는 남아 있는 옷
    left = add("맞는 사이즈만 품절", fit, measured=None, stock=0)
    big = ProductSize(product_id=left, size_label="L", sort_order=1,
                      neck_cm=40, chest_cm=60, back_cm=45)
    db.add(big)
    db.flush()
    db.add(ProductOption(product_id=left, size_id=big.id, name="L", stock=5, sort_order=1))
    db.commit()

    names = [item["name"] for item in _first_products(client, first_screen_pet.id)]
    assert names[0] == "맞음"
    assert set(names[1:3]) == {"모르지만 맞음", "범위의 작은 쪽이 맞음"}
    assert names[3:] == ["목 없음"]  # 목은 확인하지 못해 맨 뒤에 둔다


def test_first_products_fill_every_tab_and_leave_out_unsafe_ones(client, db, first_screen_pet):
    fit = (27, 40, 30)
    _add_product(db, "맞는 옷", "clothes", sizes=fit, made=True)
    _add_product(db, "사이즈표 없는 옷", "clothes", made=True)
    _add_product(db, "작은 옷", "clothes", sizes=(15, 22, 15), made=True)
    _add_product(db, "맞는 사이즈가 품절인 옷", "clothes", sizes=fit, stock=0, made=True)
    _add_product(db, "다리 끼우는 옷", "clothes", sizes=fit, tags=["leg_insertion"], made=True)
    _add_product(db, "태그가 있는 가슴줄", "outdoor", tags=["harness"])
    _add_product(db, "이름만 있는 하네스", "outdoor")
    _add_product(db, "이동가방", "outdoor", tags=["carrier"])
    _add_product(db, "샴푸", "hygiene")
    _add_product(db, "눈길 신발", "clothes", tags=["shoes"])
    _add_product(db, "사이즈표 있는 신발", "clothes", sizes=fit, tags=["shoes"])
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
        "clothes": {"맞는 옷": None},
        "harness": {
            "태그가 있는 가슴줄": "판매자가 안내한 권장 몸 치수와 반려견의 실측을 비교해 주세요.",
        },
        "food": {"연어 food": None},
        "snack": {"연어 snack": None},
        "gear": {
            "이름만 있는 하네스": None,
            "이동가방": "판매자가 안내한 반려견 체중 기준과 추가 필수 조건을 확인해 주세요.",
            "샴푸": None,
            "눈길 신발": "반려견의 발길이와 발볼을 재어 판매자의 사이즈 안내와 비교해 주세요.",
            "사이즈표 있는 신발": (
                "반려견의 발길이와 발볼을 재어 판매자의 사이즈 안내와 비교해 주세요."
            ),
            "연어 health": None,
        },
    }


def test_first_products_put_clothes_with_enough_reviews_first(client, db, first_screen_pet):
    def add(name, reviews, *, sizes=(27, 40, 30), source="collected"):
        product_id = _add_product(db, name, "clothes", sizes=sizes, made=True)
        # 몸무게가 달라도 센다. 이 아이와 비슷한 아이만 세면 대부분 3개가 안 된다
        db.add_all(
            Review(product_id=product_id, source=source, rating=1, weight_kg=20)
            for _ in range(reviews)
        )
        db.commit()

    add("없음", 0)
    add("2개", 2)
    add("예시만 9개", 9, source="example")
    add("3개", 3)
    add("목을 모르는 5개", 5, sizes=(None, 40, 30))
    add("안 맞는 9개", 9, sizes=(15, 22, 15))

    names = [item["name"] for item in _first_products(client, first_screen_pet.id)]
    assert names[:2] == ["목을 모르는 5개", "3개"]
    assert set(names[2:]) == {"없음", "2개", "예시만 9개"}


def test_first_products_show_only_dressable_clothes(client, db, first_screen_pet):
    fit = (27, 40, 30)
    remade, failed, prepared, _ = [
        _add_product(db, f"옷 {n}", "clothes", sizes=fit) for n in range(4)
    ]
    unknown = _add_product(db, "3D만 있는 옷", "clothes")
    # 다시 만드는 중이어도 전에 만든 옷이 있으면 입힐 수 있다
    db.add(ProductModel(product_id=remade, status="processing", clothes=[{"color": "빨강"}]))
    db.add(ProductModel(product_id=failed, status="failed"))
    db.commit()

    items = _first_products(
        client, first_screen_pet.id, dressableId=[str(unknown), str(prepared)]
    )
    assert {UUID(item["productId"]) for item in items} == {remade, prepared}


def test_first_products_send_more_clothes_than_other_tabs(client, db, first_screen_pet):
    for n in range(50):
        _add_product(db, f"옷 {n}", "clothes", sizes=(27, 40, 30), made=True)
    for n in range(14):
        _add_product(db, f"하네스 {n}", "outdoor", tags=["harness"])

    tabs = [item["tab"] for item in _first_products(client, first_screen_pet.id)]
    assert (tabs.count("clothes"), tabs.count("harness")) == (48, 12)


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


def test_recommendation_uses_the_review_group_of_the_product_page(client, db, first_screen_pet):
    """같은 패딩에 말티즈와 푸들 요약이 둘 다 있어도 각자 자기 묶음만 받는다."""
    product_id = _add_product(db, "패딩", "clothes", sizes=(27, 40, 30))
    db.add_all(Review(**row) for row in example_reviews(product_id, ["S", "M", "L"]))
    db.commit()
    record = next(iter(load_visible_products(db, product_ids={product_id})))
    ports = build_db_ports(db, first_screen_pet.user_id)

    def add_pet(**values):
        pet = Pet(user_id=first_screen_pet.user_id, name="콩이", **values)
        db.add(pet)
        db.commit()
        return pets_service.get_pet(db, pet.user_id, pet.id)

    def product_page(pet):
        url = f"/api/products/{product_id}/review-summary?petId={pet.pet_id}"
        return client.get(url).json()

    maltese = add_pet(breed="maltese", weight_kg=3.3, chest_cm=32)
    poodle = add_pet(breed="poodle", weight_kg=4.5, chest_cm=38)
    pomeranian = add_pet(breed="pomeranian", weight_kg=2.5)  # 이 묶음의 요약은 만들지 않는다
    # 직접 쓴 후기는 "비슷한 아이"가 아니므로 두 화면 모두 빼야 한다
    db.add(Review(product_id=product_id, pet_id=maltese.pet_id, source="form", rating=1,
                  breed="maltese", weight_kg=3.3, chest_cm=32))
    db.commit()

    for name, pet in (("말티즈", maltese), ("푸들", poodle)):
        ids = product_page(pet)["sourceReviewIds"]
        group = db.scalars(select(Review).where(Review.id.in_(ids))).all()
        db.add(ReviewSummary(
            product_id=product_id, review_key=review_key(summary_sources(group)),
            source_review_ids=ids, sample_count=len(ids), cons=[],
            pros=[{"text": f"{name} 요약", "reviewIds": ids[:1]}],
        ))
    db.commit()

    groups = []
    for pet, text in ((maltese, "말티즈 요약"), (poodle, "푸들 요약"), (pomeranian, None)):
        page, review = product_page(pet), ports.read_reviews(record, pet)
        assert review.sample_count == page["sampleCount"] >= 3
        assert set(review.source_review_ids) == set(page["sourceReviewIds"])
        # 맞는 요약이 없으면 마리 수만 남는다
        assert (review.pros and review.pros[0].text) == text
        # 첫 화면은 요약 없이 한 번에 세지만 숫자는 같아야 한다
        first = read_similar_reviews(db, [record], pet)[product_id]
        assert (first.sample_count, first.good_count, first.ranking_score) == (
            review.sample_count, review.good_count, review.ranking_score
        )
        groups.append(frozenset(review.source_review_ids))
    assert len(set(groups)) == 3


def test_first_products_require_login_and_own_pet(client, first_screen_pet):
    params = {"petId": str(first_screen_pet.id)}
    assert TestClient(app).get("/api/pet-agent/products", params=params).status_code == 401
    other = {"petId": str(uuid4())}
    assert client.get("/api/pet-agent/products", params=other).status_code == 404


def _make_missing_parts_card(missing_parts: list[str]):
    from app.recommendations.schemas import (
        AllergyJudgmentView,
        EvaluatedProductView,
        PurchaseStatusView,
        ReviewSummaryView,
        SizeJudgmentView,
    )

    return EvaluatedProductView(
        product_id=uuid4(),
        name="테스트 패딩",
        brand="테스트",
        category="clothes",
        price=30000,
        image_url="https://example.com/a.png",
        bucket="needs_check",
        needs_check_action="실측이 필요해요.",
        size=SizeJudgmentView(
            status="unknown",
            reason="치수가 부족해요.",
            missing_profile_parts=missing_parts,
            missing_dog_parts=missing_parts,
        ),
        allergy=AllergyJudgmentView(status="not_applicable", reason=""),
        review=ReviewSummaryView(sample_count=0, good_count=0, is_insufficient=True),
        purchase=PurchaseStatusView(is_purchased=False, is_consumable=False),
    )


def test_multiple_missing_measurements_follow_priority_and_continue_to_remaining_part():
    from app.recommendations.io.search_result import publish_search
    from app.recommendations.io.structured_response import ShoppingAnswer
    from app.recommendations.policies.recommendation_selection.checks import (
        _resolve_item_checks,
        prepare_item_checks,
    )
    from app.recommendations.policies.search_conditions.scope import (
        SearchScope,
        SearchState,
        TurnContext,
    )
    from app.recommendations.turn_state import ShoppingTurn, TurnDraft

    # 1턴: 목둘레·가슴둘레가 동시에 누락된 후보
    card = _make_missing_parts_card(["neck_cm", "chest_cm"])
    result = RecommendationResultView(pet_id=uuid4(), needs_check=[card])
    context = TurnContext(uuid4(), result.pet_id, "콩이", "패딩 찾아줘", set(), {"clothes": "의류"})
    turn = ShoppingTurn(context, SearchState(), 0)
    scope = SearchScope(category_code="clothes", query="패딩")
    answer = TurnDraft("", ["의류"], result)

    waiting = prepare_item_checks(turn, answer, result)
    observation = publish_search(turn, turn.search, scope, answer, waiting)
    assert observation["missing"] == "neck_cm"
    assert observation["awaiting_measurement"] == [{"name": "테스트 패딩", "missing": "neck_cm"}]

    output = ShoppingAnswer(
        action="results", measurement_target="neck_cm", headline="목둘레를 알려 주세요.",
    )
    _resolve_item_checks(answer, output)
    assert answer.asked_measurement == "neck_cm"
    assert "목둘레" in answer.measurement_question_text

    # 2턴: 목둘레 입력 후 남은 가슴둘레 누락으로 이어짐
    card_next = _make_missing_parts_card(["chest_cm"])
    result_next = RecommendationResultView(pet_id=result.pet_id, needs_check=[card_next])
    answer_next = TurnDraft("", ["의류"], result_next)
    waiting_next = prepare_item_checks(turn, answer_next, result_next)
    obs_next = publish_search(turn, turn.search, scope, answer_next, waiting_next)
    assert obs_next["missing"] == "chest_cm"

    output_next = ShoppingAnswer(
        action="results", measurement_target="chest_cm", headline="가슴둘레를 알려 주세요.",
    )
    _resolve_item_checks(answer_next, output_next)
    assert answer_next.asked_measurement == "chest_cm"
    assert "가슴둘레" in answer_next.measurement_question_text


def test_multiple_remeasurements_do_not_hardcode_chest_cm():
    from app.recommendations.io.search_result import publish_search
    from app.recommendations.io.structured_response import ShoppingAnswer
    from app.recommendations.policies.recommendation_selection.checks import (
        _resolve_item_checks,
        prepare_item_checks,
    )
    from app.recommendations.policies.recommendation_selection.selection import _recover_answer
    from app.recommendations.policies.search_conditions.scope import (
        SearchScope,
        SearchState,
        TurnContext,
    )
    from app.recommendations.turn_state import ShoppingTurn, TurnDraft

    card = _make_missing_parts_card(["neck_cm"])
    result = RecommendationResultView(pet_id=uuid4(), needs_check=[card])
    context = TurnContext(
        uuid4(), result.pet_id, "콩이", "패딩 찾아줘", set(), {"clothes": "의류"},
        remeasure=("neck_cm", "chest_cm"),
    )
    turn = ShoppingTurn(context, SearchState(), 0)
    scope = SearchScope(category_code="clothes", query="패딩")
    answer = TurnDraft("", ["의류"], result)

    waiting = prepare_item_checks(turn, answer, result)
    assert [c.product_id for c in waiting] == [card.product_id]
    observation = publish_search(turn, turn.search, scope, answer, waiting)
    assert observation["missing"] == "neck_cm"

    _resolve_item_checks(
        answer, ShoppingAnswer(action="results", headline="확인해 주세요."),
    )
    assert answer.asked_measurement == "neck_cm"
    assert "목둘레" in answer.measurement_question_text

    turn.search.answer = answer
    recovered = _recover_answer(turn)
    assert recovered is not None
    assert recovered.measurement_target == "neck_cm"


@pytest.mark.parametrize(("missing", "requested", "expected", "label"), [
    (["chest_cm"], None, "chest_cm", "가슴둘레"),
    (["neck_cm"], "chest_cm", "neck_cm", "목둘레"),
    (["neck_cm", "chest_cm"], "chest_cm", "chest_cm", "가슴둘레"),
])
def test_remeasurement_uses_candidate_evidence_before_display_filtering(
    missing, requested, expected, label,
):
    context = agent.TurnContext(
        uuid4(), uuid4(), "콩이", "", set(), {}, remeasure=("neck_cm", "chest_cm"),
    )
    scope = SearchScope(category_code="clothes", query="패딩")
    turn = agent.ShoppingTurn(context, SearchState(scope=scope), 0)
    result = RecommendationResultView(
        pet_id=context.pet_id, needs_check=[_make_missing_parts_card(missing)],
    )
    draft = agent.TurnDraft("", result=result)
    waiting = agent.apply_search_result(turn, turn.search, scope, draft, retry=False)
    observed = agent.publish_search(turn, turn.search, scope, draft, waiting)

    assert observed["missing"] == missing[0]
    assert agent._recover_answer(turn).measurement_target == observed["missing"]
    output = agent.ShoppingAnswer(action="results", measurement_target=requested)
    answer = _finish_turn(turn, output)
    assert answer.asked_measurement == expected
    metadata = chat_store.turn_metadata(turn, agent.ShoppingTable(), answer)
    assert chat_store.previous_measurement(metadata) == expected
    assert label in answer.measurement_question_text
    assert answer.measurement_question_text in answer.reply


@pytest.mark.parametrize(("target", "label", "unit"), [
    ("neck_cm", "목둘레", "cm"), ("weight_kg", "체중", "kg"),
])
def test_no_profile_remeasurement_matches_prompt_and_saved_target(target, label, unit):
    context = agent.TurnContext(uuid4(), uuid4(), "콩이", "", set(), {}, remeasure=(target,))
    scope = SearchScope(category_code="clothes", query="")
    turn = agent.ShoppingTurn(context, SearchState(scope=scope), 0)
    observed = agent.prepare_evaluation(turn, turn.search, scope)
    answer = _finish_turn(turn, agent.ShoppingAnswer(action="ask", measurement_target=target))

    assert observed["missing"] == answer.asked_measurement == target
    metadata = chat_store.turn_metadata(turn, agent.ShoppingTable(), answer)
    assert chat_store.previous_measurement(metadata) == target
    assert label in answer.reply and unit in answer.reply
    assert answer.measurement_question_text in answer.reply
    assert "가슴둘레" not in answer.reply


@pytest.mark.parametrize("action", ["ask", "results"])
@pytest.mark.parametrize("requested", ["neck_cm", "chest_cm"])
def test_multi_item_remeasurement_continues_the_item_matching_the_question(action, requested):
    context = agent.TurnContext(
        uuid4(), uuid4(), "콩이", "", set(), {}, remeasure=("neck_cm", "chest_cm"),
    )
    turn = agent.ShoppingTurn(context, SearchState(), 0)
    for target in context.remeasure:
        scope = SearchScope(category_code="clothes", query=target)
        item = agent.ItemSearch(SearchState(scope=scope))
        turn.items[target] = item
        result = RecommendationResultView(
            pet_id=context.pet_id, needs_check=[_make_missing_parts_card([target])],
        )
        draft = agent.TurnDraft("", result=result)
        agent.apply_search_result(turn, item, scope, draft, retry=False)

    output = agent.ShoppingAnswer(action=action, measurement_target=requested)
    answer = agent.finish_shopping_reply(turn, output, agent.ShoppingTable())
    assert answer.asked_measurement == requested
    assert turn.state.scope.query == requested


@pytest.mark.parametrize("trace_reads", [False, True])
def test_read_table_and_evaluate_search_open_single_db_session(monkeypatch, trace_reads):
    from contextlib import nullcontext

    from app.recommendations import agent
    from app.recommendations.policies.search_conditions.scope import SearchScope, TurnContext
    from app.recommendations.policies.shopping_table.rows import ShoppingTable

    opens = 0
    sessions = []

    def counting_session(_bind):
        nonlocal opens
        opens += 1
        return nullcontext(object())

    card = _make_missing_parts_card([])
    empty_result = RecommendationResultView(pet_id=uuid4(), recommended=[card])

    def evaluate(db, *args, **kwargs):
        sessions.append(db)
        return empty_result

    def evidence(db, *args, **kwargs):
        sessions.append(db)
        return {}

    traced_scopes = []
    if trace_reads:
        read = agent._read_shopping_result

        def traced_read(db, context, scope, **kwargs):
            traced_scopes.append(scope.category_code)
            return read(db, context, scope, **kwargs)

        monkeypatch.setattr(agent, "_read_shopping_result", traced_read)

    monkeypatch.setattr(agent, "Session", counting_session)
    monkeypatch.setattr(agent, "evaluate_shopping_turn", evaluate)
    monkeypatch.setattr("app.recommendations.basket.personal_evidence", lambda *args: {})
    monkeypatch.setattr("app.recommendations.io.product_evidence._search_evidence", evidence)
    monkeypatch.setattr(
        "app.recommendations.policies.shopping_table.restoration.load_visible_products",
        lambda *args, **kwargs: [],
    )

    context = TurnContext(
        uuid4(), empty_result.pet_id, "콩이", "패딩", set(),
        {"clothes": "의류", "food": "사료", "snack": "간식"},
    )

    # 1) _evaluate_search는 판정 + 근거 조회를 단일 세션으로 수행
    opens = 0
    asyncio.run(agent._evaluate_search(
        context, SearchScope(category_code="clothes", query=""), check_deadline=None,
    ))
    assert opens == 1
    assert len(sessions) == 2 and sessions[0] is sessions[1]
    if trace_reads:
        assert traced_scopes == ["clothes"]

    # 2) _read_table은 3개 검색 행 복원 시에도 단일 세션만 오픈
    journey = ShoppingTable()
    for i, cat in enumerate(("clothes", "food", "snack"), 1):
        key = f"request:{i}"
        journey.searches[key] = SearchScope(category_code=cat, query="")
        journey.candidates[key] = [card.product_id]
    journey.active_key = "request:1"

    opens = 0
    sessions.clear()
    rows, _ = agent._read_table(context, journey, [])
    assert len(rows) == 3
    assert opens == 1
    assert len(sessions) == 3 and all(db is sessions[0] for db in sessions)
