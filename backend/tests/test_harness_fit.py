import asyncio
from contextlib import nullcontext
from dataclasses import replace
from types import SimpleNamespace
from uuid import uuid4

import pytest
from pydantic_ai import ModelRetry

from app.pet_changes.recheck import _judge as recheck_option
from app.pets import service as pets_service
from app.pets.models import Pet
from app.products.models import Product, ProductOption, ProductSize
from app.recommendations import agent
from app.recommendations.first_screen import get_first_screen
from app.recommendations.io.structured_response import ShoppingAnswer
from app.recommendations.policies.product_suitability import evaluate_shopping_turn
from app.recommendations.policies.recommendation_selection.selection import (
    _finish_items,
    _finish_turn,
)
from app.recommendations.policies.search_conditions.scope import (
    SearchScope,
    SearchState,
    TurnContext,
)
from app.recommendations.policies.shopping_table.rows import ShoppingTable
from app.recommendations.policies.stock_replacement.candidates import find_stock_alternatives
from app.recommendations.ports import load_visible_products
from app.seller.models import SellerProductConfig, SellerStore
from app.size_verdicts.service import get_size_verdict
from app.users.models import User

_REPORTED_HARNESS_NAME = "코코넛즈 노터치 라이트 하네스 - 베이지"
_HARNESS_CHECK = "판매자가 안내한 권장 몸 치수와 반려견의 실측을 비교해 주세요."
_SHOE_CHECK = "반려견의 발길이와 발볼을 재어 판매자의 사이즈 안내와 비교해 주세요."
_CARRIER_CHECK = "판매자가 안내한 반려견 체중 기준과 추가 필수 조건을 확인해 주세요."
_COLLAR_CHECK = "판매자가 안내한 착용 가능 목둘레와 반려견의 실측을 비교해 주세요."


@pytest.fixture
def pet(db):
    user = User(email=f"{uuid4()}@example.com", display_name="보호자")
    db.add(user)
    db.flush()
    pet = Pet(
        user_id=user.id, name="콩이", neck_cm=24, chest_cm=36, back_cm=28, allergy_status="none",
    )
    db.add(pet)
    db.flush()
    return pet


def _add_product(
    db, name, *, category="outdoor", tags=(), chart=None, chest_cm=40, stock=4, linked=True,
    category_detail=None,
):
    product = Product(
        category=category, name=name, brand="테스트", price=20000, s3_key="test",
        tags=list(tags), size_measure_type=chart,
    )
    db.add(product)
    db.flush()
    size = None
    if chart:
        size = ProductSize(
            product_id=product.id, size_label="M", neck_cm=26, chest_cm=chest_cm, back_cm=30,
            sort_order=0,
        )
        db.add(size)
        db.flush()
    option = ProductOption(
        product_id=product.id, size_id=size.id if size and linked else None,
        name="M", stock=stock, sort_order=0,
    )
    db.add(option)
    if category_detail:
        store = SellerStore(store_name="테스트 상점")
        db.add(store)
        db.flush()
        db.add(SellerProductConfig(
            product_id=product.id, store_id=store.id, category_detail=category_detail,
            sale_status="on_sale",
        ))
    db.flush()
    return product, option


@pytest.mark.parametrize("pet_chest", [None, 38, 70])
def test_chartless_harness_requires_a_product_size_chart(db, pet, pet_chest):
    pet.chest_cm = pet_chest
    db.flush()
    product, _ = _add_product(db, "무표기 하네스", tags=("harness",))
    scope = SearchScope(category_code="outdoor", query=product.name)

    result = evaluate_shopping_turn(db, pet.user_id, pet.id, scope)

    assert result.recommended == []
    [item] = result.needs_check
    assert item.product_id == product.id
    assert item.size.status == "unknown"
    assert item.size.recommended_size_id is None
    assert item.reasons == [_HARNESS_CHECK]
    assert item.needs_check_action == _HARNESS_CHECK


@pytest.mark.parametrize(("name", "category", "chart", "tags", "tab", "check"), [
    ("파노라마 캐리어 - 라벤더", "outdoor", None, ("carrier",), "gear", _CARRIER_CHECK),
    ("강아지 방한 부츠", "clothes", "garment", ("shoes",), "gear", _SHOE_CHECK),
    ("방수 신발 - 스카이블루", "outdoor", None, ("shoes",), "gear", _SHOE_CHECK),
    ("한강 산책용품 - 라벤더", "outdoor", None, ("collar",), "gear", _COLLAR_CHECK),
    ("하네스 (고리)", "outdoor", None, (), "gear", None),
    ("이동가방 커버 베이지", "outdoor", None, ("transport",), "gear", None),
    ("액세서리 - 이동가방", "outdoor", None, (), "gear", None),
    ("신발 호환 산책 조끼 M", "clothes", "garment", (), "clothes", None),
])
def test_registered_product_type_controls_fit_policy_independent_of_title(
    db, pet, name, category, chart, tags, tab, check,
):
    product, _ = _add_product(db, name, category=category, chart=chart, tags=tags)
    result = evaluate_shopping_turn(
        db, pet.user_id, pet.id, SearchScope(category_code=category, query=name),
    )
    first = get_first_screen(db, pet.user_id, pet.id, dressable_ids={product.id})
    [card] = [item for item in first.products if item.product_id == product.id]
    assert (card.tab, card.check, card.is_shoes) == (tab, check, check == _SHOE_CHECK)
    if check:
        [shopping_card] = result.needs_check
        assert not result.recommended
        assert shopping_card.needs_check_action == check
        assert get_size_verdict(db, pet.user_id, pet.id, product.id).verdict == "unknown"
    else:
        assert [item.product_id for item in result.recommended] == [product.id]


@pytest.mark.parametrize(
    ("name", "category", "category_detail", "parts_to_check"),
    [
        ("조절형 산책 용품", "outdoor", "하네스", _HARNESS_CHECK),
        ("눈길 산책 용품", "clothes", "신발", _SHOE_CHECK),
    ],
    ids=["harness", "shoe"],
)
@pytest.mark.parametrize(
    ("chart", "chest_cm", "pet_chest", "stock", "linked"),
    [
        ("garment", 40, 36, 4, True),
        ("garment", 40, 45, 4, True),
        ("garment", 40, None, 4, True),
        ("garment", 40, 36, 4, False),
        ("garment", 40, 36, 0, True),
        ("garment", 37, 36, 4, True),
        ("garment", None, 36, 4, True),
        ("body", 40, 36, 4, True),
        (None, None, 36, 4, False),
    ],
    ids=[
        "fit", "unfit", "missing-dog-measurement", "unlinked", "fit-option-sold-out",
        "ambiguous", "missing-product-measurement", "body-chart", "no-chart",
    ],
)
def test_harness_and_shoe_need_manual_fit_without_using_clothing_measurements(
    db, pet, name, category, category_detail, parts_to_check, chart, chest_cm, pet_chest,
    stock, linked,
):
    pet.chest_cm = pet_chest
    product, _ = _add_product(
        db, name, category=category, category_detail=category_detail,
        chart=chart, chest_cm=chest_cm, stock=stock, linked=linked,
    )
    # 맞는 옵션만 품절일 때 상품 자체는 판매 중이다.
    if stock == 0:
        db.add(ProductOption(product_id=product.id, name="다른 옵션", stock=4, sort_order=1))
        db.flush()
    scope = SearchScope(category_code=category, query=product.name)

    result = evaluate_shopping_turn(db, pet.user_id, pet.id, scope)

    assert not result.recommended and not result.excluded
    [item] = result.needs_check
    assert item.product_id == product.id
    assert item.size.status == "unknown"
    assert item.size.recommended_size_id is item.size.closest_size_id is None
    assert item.size.missing_dog_parts == []
    assert item.needs_check_action == parts_to_check


@pytest.mark.parametrize(
    ("category", "category_detail", "parts_to_check"),
    [("outdoor", "하네스", _HARNESS_CHECK), ("clothes", "신발", _SHOE_CHECK)],
)
def test_detail_and_cart_recheck_do_not_certify_manual_fit(db, pet, category, category_detail,
                                                        parts_to_check):
    product, option = _add_product(
        db, "용도별 착용품", category=category, category_detail=category_detail, chart="garment",
    )
    record = load_visible_products(db, product_ids={product.id})[0]
    profile = pets_service.get_pet(db, pet.user_id, pet.id)

    detail = get_size_verdict(db, pet.user_id, pet.id, product.id)

    assert (detail.verdict, detail.recommended_size_id, detail.estimate) == ("unknown", None, None)
    assert recheck_option(profile, product.id, record, option) == ("unknown", parts_to_check)


@pytest.mark.parametrize("is_stocked", [True, False])
def test_manual_fit_candidates_still_require_budget_and_stock(db, pet, is_stocked):
    other, _ = _add_product(db, "합성 꿀벌 하네스")
    other.price = 14900
    product, _ = _add_product(
        db, f"{uuid4().hex} 하네스", tags=("harness",), stock=4 if is_stocked else 0,
    )
    scope = SearchScope(category_code="outdoor", query=product.name, budget=19000)

    above_budget = evaluate_shopping_turn(db, pet.user_id, pet.id, scope)
    within_budget = evaluate_shopping_turn(
        db, pet.user_id, pet.id, scope.model_copy(update={"budget": 20000}),
    )

    assert not above_budget.recommended and not above_budget.needs_check
    assert not within_budget.recommended
    assert [item.product_id for item in within_budget.needs_check] == (
        [product.id] if is_stocked else []
    )


def test_first_screen_uses_same_harness_classification_without_confusing_other_goods(db, pet):
    cases = [
        ("태그로 분류한 제품", "outdoor", ("harness",), None, "harness"),
        (_REPORTED_HARNESS_NAME, "outdoor", (), None, "gear"),
        ("노터치 하네스 베이지 에디션", "outdoor", (), "하네스", "harness"),
        ("라이트 산책용 제품", "outdoor", ("harness_compatible",), "하네스", "harness"),
        ("이름에만 적힌 가슴줄", "outdoor", (), None, "gear"),
        ("판매자 분류로 찾는 상품", "outdoor", (), "H형 하네스", "harness"),
        ("상품 종류 불명", "outdoor", (), "산책 하네스 - 블랙", "gear"),
        ("하네스 호환 배변봉투 홀더", "outdoor", ("harness_compatible",), None, "gear"),
        ("하네스용 리드줄", "outdoor", (), None, "gear"),
        ("하네스 연결 리드줄 - 베이지", "outdoor", (), "리드줄", "gear"),
        ("산책 하네스 - 블랙", "outdoor", (), "리드줄", "gear"),
        ("산책 하네스 - 리드줄", "outdoor", (), None, "gear"),
        ("하네스 고리", "outdoor", (), None, "gear"),
        ("배변봉투", "outdoor", (), None, "gear"),
        ("하네스 호환 산책 조끼", "clothes", ("harness_compatible",), None, "clothes"),
        ("신발 호환 산책 조끼", "clothes", (), "조끼", "clothes"),
        ("산책 신발", "clothes", ("shoes",), None, "gear"),
    ]
    dressable_ids = set()
    expected = {}
    for name, category, tags, category_detail, tab in cases:
        product, _ = _add_product(
            db, name, category=category, tags=tags, category_detail=category_detail,
            chart="garment" if tab == "clothes" else None,
        )
        if tab == "clothes":
            dressable_ids.add(product.id)
        check = _HARNESS_CHECK if tab == "harness" else None
        if name == "산책 신발":
            check = _SHOE_CHECK
        expected[product.id] = (tab, check)
    db.flush()

    first = get_first_screen(db, pet.user_id, pet.id, dressable_ids=dressable_ids)

    assert {
        card.product_id: (card.tab, card.check)
        for card in first.products if card.product_id in expected
    } == expected


@pytest.mark.parametrize(
    ("chart", "name", "tags", "category_detail"),
    [
        (None, _REPORTED_HARNESS_NAME, ("harness",), None),
        (None, _REPORTED_HARNESS_NAME, (), "하네스"),
        (None, "코코넛즈 노터치 라이트 하네스 - 라벤더", ("harness",), None),
        (None, "노터치 하네스 베이지 에디션", (), "하네스"),
        ("body", "산책 하네스", ("harness",), None),
        ("garment", "산책 하네스", ("harness",), None),
        ("garment", "산책 신발", (), "신발"),
    ],
    ids=["with-tag", "with-seller-category", "unlisted-color-with-tag", "seller-category-only",
         "body-chart", "missing-measurement", "shoe"],
)
def test_unverified_harness_has_model_evidence_and_keeps_the_previously_selected_coat(
    db, pet, monkeypatch, chart, name, tags, category_detail,
):
    coat, _ = _add_product(db, "산책옷", category="clothes", chart="garment")
    category = "clothes" if category_detail == "신발" else "outdoor"
    check = _SHOE_CHECK if category == "clothes" else _HARNESS_CHECK
    candidate, _ = _add_product(
        db, name, category=category, tags=tags, chart=chart, category_detail=category_detail,
    )
    profile = pets_service.get_pet(db, pet.user_id, pet.id)
    if chart == "garment":
        profile = profile.model_copy(update={"chest_cm": None})
    context = TurnContext(
        user_id=pet.user_id, pet_id=pet.id, pet_name=pet.name, message="",
        dislikes=set(), categories={"clothes": "의류", "outdoor": "산책·외출"},
        session_pet=profile,
    )
    monkeypatch.setattr(agent, "Session", lambda _: nullcontext(db))
    journey = ShoppingTable()
    coat_scope = SearchScope(category_code="clothes", query=coat.name)
    coat_result = evaluate_shopping_turn(db, pet.user_id, pet.id, coat_scope)
    journey.remember_search(coat_scope, coat_result.recommended, previous_scope=None)
    journey.selected[journey.active_key] = [coat.id]
    scope = SearchScope(category_code=category, query=candidate.name)
    turn = agent.ShoppingConversation(
        context, SearchState(scope=scope), retry_deadline=float("inf"),
    )

    observation = asyncio.run(agent._observe_search(turn, turn.search, scope))

    assert observation["available_ids"] == []
    assert "retry_hint" not in observation
    [facts] = observation["needs_check"]
    assert facts["product_id"] == str(candidate.id)
    assert facts["size_status"] == "unknown"
    assert facts["reasons"] == [check]
    assert facts["check"] == check
    with pytest.raises(ModelRetry, match="최신 available_ids"):
        agent.validate_product_ids(
            SimpleNamespace(deps=turn),
            ShoppingAnswer(action="results", headline="추천", product_ids=[candidate.id]),
        )

    output = ShoppingAnswer(action="results", headline="확인 필요", check_ids=[candidate.id])
    draft = asyncio.run(agent._apply_shopping_answer(turn, output, journey))
    response = asyncio.run(agent._build_turn_response(
        SimpleNamespace(session_id=uuid4()), turn, journey, draft,
    )).model_dump(mode="json", by_alias=True)
    [card] = response["result"]["needsCheck"]
    assert card["productId"] == str(candidate.id)
    assert card["size"]["status"] == "unknown"
    assert card["size"]["missingDogParts"] == []
    assert "requiresManualCheck" not in card["size"]
    coat_row, candidate_row = response["table"]
    assert [row["label"] for row in response["table"]] == [coat.name, candidate.name]
    # 새 실측이 없는 경우 기존 행은 보존되지만 옷의 적합 판정도 다시 확인한다.
    assert coat_row["selectedIds"] == ([] if chart == "garment" else [str(coat.id)])
    assert candidate_row["selectedIds"] == []
    assert candidate_row["notices"] == {str(candidate.id): check}
    assert not candidate_row["fittings"]


@pytest.mark.parametrize("previous_chest_cm", [None, 36])
@pytest.mark.parametrize("with_coat", [False, True])
def test_shoe_candidate_does_not_require_new_chest_measurement(
    db, pet, monkeypatch, previous_chest_cm, with_coat,
):
    shoe, _ = _add_product(db, "방수 신발", category="clothes", tags=("shoes",), chart="garment")
    if with_coat:
        _add_product(db, "방수 조끼", category="clothes", chart="garment")
    profile = pets_service.get_pet(db, pet.user_id, pet.id).model_copy(update={"chest_cm": None})
    context = TurnContext(
        user_id=pet.user_id, pet_id=pet.id, pet_name=pet.name, message="",
        dislikes=set(), categories={"clothes": "의류"}, session_pet=profile,
        previous_chest_cm=previous_chest_cm,
    )
    monkeypatch.setattr(agent, "Session", lambda _: nullcontext(db))
    scope = SearchScope(category_code="clothes", query="방수")
    turn = agent.ShoppingTurn(
        replace(context, remeasure=("chest_cm",)), SearchState(scope=scope), float("inf"),
    )

    observation = asyncio.run(agent._observe_search(turn, turn.search, scope))
    draft = _finish_turn(turn, ShoppingAnswer(
        action="results", headline=_SHOE_CHECK, check_ids=[shoe.id],
    ))
    assert [facts["check"] for facts in observation["needs_check"]
            if facts["product_id"] == str(shoe.id)] == [_SHOE_CHECK]
    assert not draft.asked_measurement
    assert draft.previous_chest_cm is None
    assert [card.product_id for card in draft.result.needs_check] == [shoe.id]


@pytest.mark.parametrize("query", ["", "방수"])
@pytest.mark.parametrize("coat_stock", [0, 4])
def test_general_clothing_search_does_not_offer_only_shoes_before_remeasurement(
    db, pet, monkeypatch, query, coat_stock,
):
    _add_product(db, "방수 신발", category="clothes", tags=("shoes",))
    _add_product(db, "방수 조끼", category="clothes", chart="garment", stock=coat_stock)
    profile = pets_service.get_pet(db, pet.user_id, pet.id).model_copy(update={"chest_cm": None})
    context = TurnContext(
        user_id=pet.user_id, pet_id=pet.id, pet_name=pet.name, message="",
        dislikes=set(), categories={"clothes": "의류"}, session_pet=profile,
    )
    monkeypatch.setattr(agent, "Session", lambda _: nullcontext(db))
    scope = SearchScope(category_code="clothes", query=query)
    turn = agent.ShoppingConversation(
        replace(context, remeasure=("chest_cm",)), SearchState(scope=scope), float("inf"),
    )

    observation = asyncio.run(agent._observe_search(turn, turn.search, scope))

    assert observation["needs_check"]
    if coat_stock:
        assert observation["awaiting_measurement"] == [
            {"name": "방수 조끼", "missing": "chest_cm"},
        ]
    else:
        assert "awaiting_measurement" not in observation
        [excluded] = observation["excluded"]
        assert excluded["name"] == "방수 조끼"
        assert excluded["missing_profile_parts"] == ["chest_cm"]
        assert "현재 품절" in excluded["conflicts"]
    with pytest.raises(ModelRetry):
        agent.validate_product_ids(SimpleNamespace(deps=turn), ShoppingAnswer(
            action="results", check_ids=[uuid4()],
        ))
    draft = _finish_turn(turn, ShoppingAnswer(action="ask", measurement_target="chest_cm"))
    assert draft.asked_measurement and draft.result is None


def test_previous_chest_only_blocks_products_that_use_it(db, pet):
    coat, _ = _add_product(db, "방수 조끼", category="clothes", chart="garment")
    bag, _ = _add_product(db, "방수 파우치")
    profile = pets_service.get_pet(db, pet.user_id, pet.id).model_copy(update={"chest_cm": None})
    context = TurnContext(pet.user_id, pet.id, pet.name, "", set(), {},
                          session_pet=profile, previous_chest_cm=36)
    scope = SearchScope(category_code="", query="방수")
    result = agent._read_shopping_result(db, context, scope)
    assert [p.product_id for p in result.recommended] == [bag.id]
    assert [p.product_id for p in result.needs_check] == [coat.id]
    assert result.needs_check[0].size.status == "fit"
    direct = evaluate_shopping_turn(
        db, pet.user_id, pet.id, scope, session_pet=profile, previous_chest_cm=36,
    )
    assert [p.product_id for p in direct.recommended] == [bag.id]


def test_check_selection_is_local_to_the_latest_item_search(db, pet, monkeypatch):
    from app.recommendations.policies.search_conditions.scope import SearchRequest

    shoe, _ = _add_product(db, "방수 신발", category="clothes", tags=("shoes",))
    _add_product(db, "방수 조끼", category="clothes", chart="garment")
    _add_product(db, "목줄", tags=("collar",))
    monkeypatch.setattr(agent, "Session", lambda _: nullcontext(db))
    profile = pets_service.get_pet(db, pet.user_id, pet.id).model_copy(update={"chest_cm": None})
    context = TurnContext(pet.user_id, pet.id, pet.name, "", set(), {"clothes": "의류"},
                          session_pet=profile, previous_chest_cm=36)
    turn = agent.ShoppingConversation(
        replace(context, remeasure=("chest_cm",)), SearchState(), float("inf"),
    )
    ctx = SimpleNamespace(deps=turn)
    first = asyncio.run(agent.tools.search_products(
        ctx, SearchRequest(target="new", keywords="방수"),
    ))
    asyncio.run(agent.tools.search_products(ctx, SearchRequest(target="new", keywords="목줄")))
    output = ShoppingAnswer(action="results", check_ids=[shoe.id], headline="발 치수 확인")
    agent.validate_product_ids(ctx, output)
    draft = _finish_items(turn, output, ShoppingTable())
    assert not draft.asked_measurement
    assert [card.product_id for card in draft.result.needs_check] == [shoe.id]
    retry = SearchRequest(target=first["item_key"], keywords="조끼")
    asyncio.run(agent.tools.search_products(ctx, retry))
    with pytest.raises(ModelRetry):
        agent.validate_product_ids(ctx, output)


def test_measurement_question_never_returns_unselected_recommendations(db, pet, monkeypatch):
    _add_product(db, "방수 조끼", category="clothes", chart="garment")
    _add_product(db, "방수 파우치")
    monkeypatch.setattr(agent, "Session", lambda _: nullcontext(db))
    profile = pets_service.get_pet(db, pet.user_id, pet.id).model_copy(update={"chest_cm": None})
    context = TurnContext(pet.user_id, pet.id, pet.name, "", set(), {},
                          session_pet=profile, previous_chest_cm=36)
    scope = SearchScope(category_code="", query="방수")
    turn = agent.ShoppingTurn(
        replace(context, remeasure=("chest_cm",)), SearchState(scope=scope), float("inf"),
    )
    asyncio.run(agent._observe_search(turn, turn.search, scope))
    draft = _finish_turn(turn, ShoppingAnswer(action="ask", measurement_target="chest_cm"))
    assert draft.asked_measurement
    assert not draft.result.recommended
    assert [p.name for p in draft.result.needs_check] == ["방수 조끼"]


def test_shared_check_candidate_must_be_scoped_before_saving(db, pet, monkeypatch):
    from app.recommendations.policies.search_conditions.scope import SearchRequest

    shoe, _ = _add_product(db, "방수 신발", category="clothes", tags=("shoes",))
    _add_product(db, "방수 조끼", category="clothes", chart="garment")
    monkeypatch.setattr(agent, "Session", lambda _: nullcontext(db))
    profile = pets_service.get_pet(db, pet.user_id, pet.id).model_copy(update={"chest_cm": None})
    context = TurnContext(pet.user_id, pet.id, pet.name, "", set(), {"clothes": "의류"},
                          session_pet=profile)
    turn = agent.ShoppingConversation(
        replace(context, remeasure=("chest_cm",)), SearchState(), float("inf"),
    )
    ctx = SimpleNamespace(deps=turn)
    broad = asyncio.run(agent.tools.search_products(
        ctx, SearchRequest(target="new", keywords="방수"),
    ))
    asyncio.run(agent.tools.search_products(ctx, SearchRequest(target="new", keywords="신발")))
    output = ShoppingAnswer(action="results", check_ids=[shoe.id], measurement_target="chest_cm")
    with pytest.raises(ModelRetry, match="여러 품목"):
        agent.validate_product_ids(ctx, output)
    retry = SearchRequest(target=broad["item_key"], keywords="조끼")
    asyncio.run(agent.tools.search_products(ctx, retry))
    agent.validate_product_ids(ctx, output)
    journey = ShoppingTable()
    draft = _finish_items(turn, output, journey)
    assert draft.asked_measurement
    assert [card.product_id for card in draft.result.needs_check] == [shoe.id]
    assert sum(shoe.id in ids for ids in journey.candidates.values()) == 1


def test_stock_replacement_keeps_harnesses_as_manual_checks(db, pet):
    original, option = _add_product(db, "기존 하네스", tags=("harness",), stock=0)
    fit, fit_option = _add_product(db, "맞는 하네스", tags=("harness",), chart="garment")
    unchecked, _ = _add_product(db, "미확인 하네스", tags=("harness",))
    small, _ = _add_product(db, "작은 하네스", tags=("harness",), chart="garment", chest_cm=30)
    _add_product(db, "하네스용 리드줄")

    result = find_stock_alternatives(db, pet.user_id, pet.id, original.id, option.id)

    assert {card.product.product_id for card in result} == {fit.id, unchecked.id, small.id}
    assert all(card.product.bucket == "needs_check" for card in result)
    assert next(card.option.option_id for card in result if card.product.product_id == fit.id) == (
        fit_option.id
    )
