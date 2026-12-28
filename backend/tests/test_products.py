from datetime import UTC, datetime, timedelta
from unittest.mock import Mock
from uuid import uuid4

import pytest
from fastapi.testclient import TestClient
from sqlalchemy.exc import SQLAlchemyError
from sqlalchemy.orm import Session

from app.core.config import settings
from app.core.db import engine, get_db
from app.main import app
from app.products.convert_tags import convert_tags
from app.products.models import Product, ProductIngredient, ProductOption, ProductSize
from app.products.service import PAGE_SIZE, search_candidate_products
from app.products.tags import validate_tags
from app.reviews.models import Review
from app.seller.models import SellerProductConfig, SellerStore


@pytest.fixture
def db():
    with engine.connect() as connection, connection.begin() as transaction:
        with Session(connection, join_transaction_mode="create_savepoint") as session:
            yield session
        transaction.rollback()


@pytest.fixture
def client(db, monkeypatch):
    monkeypatch.setattr(settings, "image_base_url", "")
    app.dependency_overrides[get_db] = lambda: db
    try:
        with TestClient(app) as client:
            yield client
    finally:
        del app.dependency_overrides[get_db]


def add_product(db, name, price=100, category="clothes", **values):
    product = Product(
        name=name,
        brand="테스트",
        price=price,
        category=category,
        s3_key="products/a b.jpg",
        **values,
    )
    db.add(product)
    db.flush()
    return product.id


def test_candidates_combine_query_tags_and_budget(db):
    prefix = str(uuid4())
    tags = ["cold_protection", "no_leg_insertion"]
    match = add_product(db, f"{prefix} 패딩", price=16900, tags=tags)
    add_product(db, f"{prefix} 조끼", price=16900, tags=tags)
    add_product(db, f"{prefix} 패딩", price=16900, tags=tags[:1])
    add_product(db, f"{prefix} 패딩", price=16901, tags=tags)
    add_product(db, f"{prefix} 패딩", price=16900, tags=tags, category="outdoor")

    def search(budget):
        return search_candidate_products(
            db,
            category="clothes",
            query=f"  {prefix.upper()}   테스트 패딩 ",
            required_tags=tags,
            budget=budget,
        )

    assert search(16900) == [match]
    assert search(16899) == []


def test_candidates_filter_beyond_first_search_page(client, db):
    query = str(uuid4())
    now = datetime.now(UTC)
    match = add_product(db, query, tags=["walking"], created_at=now - timedelta(days=1))
    for _ in range(PAGE_SIZE):
        add_product(db, query, created_at=now)

    page = client.get("/api/products", params={"q": query, "sort": "latest"}).json()
    assert page["total"] == PAGE_SIZE + 1
    assert str(match) not in {item["productId"] for item in page["items"]}
    assert search_candidate_products(
        db, category="clothes", query=query, required_tags=["walking"]
    ) == [match]


def test_candidates_require_all_tag_codes_and_base_price(db):
    tags = ["walking", "waterproof", "no_leg_insertion"]
    exact = add_product(db, "경계값", price=30000, tags=tags)
    cheaper = add_product(db, "추가 태그", price=29000, tags=["lightweight", *reversed(tags)])
    db.add(ProductOption(product_id=cheaper, name="M", extra_price=3000, stock=1, sort_order=1))
    excluded = {
        add_product(db, "예산 초과", price=30001, tags=tags),
        add_product(db, "다른 분류", category="toy", tags=tags),
        add_product(db, "walking", tags=tags[1:]),
        add_product(db, "부분 일치", tags=["walking_extra", *tags[1:]]),
        add_product(db, "한글 표시명", tags=["산책", *tags[1:]]),
        add_product(db, "태그 없음"),
    }
    db.flush()

    ids = search_candidate_products(db, category="clothes", budget=30000, required_tags=tags)
    assert {exact, cheaper} <= set(ids)
    assert excluded.isdisjoint(ids)


def test_candidates_filter_by_tags_alone_without_duplicates(db):
    match = add_product(db, "방수 산책복", tags=["waterproof", "walking"])
    partial = add_product(db, "산책복", tags=["walking"])
    ids = search_candidate_products(
        db, category="clothes", required_tags=["walking", "waterproof", "walking"]
    )
    assert ids.count(match) == 1
    assert partial not in ids


def test_candidates_budget_ignores_shipping_fee(db):
    store = SellerStore(store_name="유료 배송")
    db.add(store)
    db.flush()
    match = add_product(db, "예산 이내", price=29000)
    over = add_product(db, "예산 초과", price=30001)
    db.add(
        SellerProductConfig(
            product_id=match,
            store_id=store.id,
            sale_status="on_sale",
            shipping_policy={"shippingFee": 3000},
        )
    )
    db.flush()
    ids = search_candidate_products(db, category="clothes", budget=30000)
    assert match in ids
    assert over not in ids


def test_candidates_keep_sold_out_but_hide_inactive_and_pending(db):
    store = SellerStore(store_name="후보 검색")
    db.add(store)
    db.flush()
    pending = add_product(db, "심사 중")
    sold = add_product(db, "품절")
    inactive = add_product(db, "비활성", is_active=False)
    for pid, status in [(pending, "pending_review"), (sold, "sold_out")]:
        db.add(SellerProductConfig(product_id=pid, store_id=store.id, sale_status=status))
    db.flush()

    ids = search_candidate_products(db, category="clothes")
    assert sold in ids
    assert {pending, inactive}.isdisjoint(ids)


def test_candidates_apply_zero_budget_without_pagination(db):
    free = {add_product(db, str(i), price=0) for i in range(PAGE_SIZE + 1)}
    paid = add_product(db, "유료", price=1)
    ids = search_candidate_products(db, category="clothes", budget=0)
    assert free <= set(ids)
    assert paid not in ids


def test_candidates_return_empty_when_no_match(db):
    assert search_candidate_products(db, category="clothes", required_tags=[str(uuid4())]) == []


def test_candidates_propagate_database_failure():
    db = Mock(spec=Session)
    db.scalars.side_effect = SQLAlchemyError("조회 실패")
    with pytest.raises(SQLAlchemyError, match="조회 실패"):
        search_candidate_products(db, category="clothes")


def test_search_and_pagination(client, db):
    prefix = str(uuid4())
    now = datetime.now(UTC)
    for i in range(21):
        add_product(db, f"{prefix}%{i}", price=i, created_at=now - timedelta(seconds=i))
    add_product(db, prefix + "X")
    add_product(db, prefix + "%", category="food")
    params = {"q": prefix.upper() + "%", "category": "clothes"}
    first = client.get("/api/products", params=params).json()
    assert first["total"] == 21
    assert first["page"] == 1
    assert first["pageSize"] == 20
    assert [p["price"] for p in first["items"]] == list(range(20))
    for sort, last in [("priceAsc", 20), ("priceDesc", 0)]:
        page = client.get("/api/products", params={**params, "page": 2, "sort": sort}).json()
        assert [p["price"] for p in page["items"]] == [last]
    assert client.get("/api/products", params={**params, "page": 3}).json()["items"] == []


def test_search_brand_and_individual_tags(client, db):
    prefix = str(uuid4())
    pid = add_product(db, prefix, tags=["겨울%", "겨울%용"])
    add_product(db, prefix, tags=["겨울옷"])
    params = {"q": f"{prefix} 테스트 겨울%"}
    result = client.get("/api/products", params=params).json()
    assert result["total"] == 1
    assert result["items"][0]["productId"] == str(pid)
    assert client.get("/api/products", params={**params, "category": "food"}).json()["total"] == 0


@pytest.mark.parametrize("invalid", ["문자열", {"name": "객체"}, 123])
def test_search_skips_non_array_tags(client, db, invalid):
    name = str(uuid4())
    pid = add_product(db, name, tags=invalid)
    assert client.get("/api/products", params={"q": name}).json()["total"] == 1
    assert client.get("/api/products", params={"q": f"{name} 객체"}).json()["total"] == 0
    assert client.get(f"/api/products/{pid}").json()["tags"] == []


def test_visibility_and_stock(client, db):
    name = str(uuid4())
    store = SellerStore(store_name="테스트")
    db.add(store)
    db.flush()
    inactive = add_product(db, name, is_active=False)
    pending, sold, empty, normal = [add_product(db, name) for _ in range(4)]
    for pid, status in [(pending, "pending_review"), (sold, "sold_out"), (empty, "on_sale")]:
        db.add(SellerProductConfig(product_id=pid, store_id=store.id, sale_status=status))
    for pid in (normal, sold, empty):
        db.add(ProductOption(product_id=pid, name="단일", stock=int(pid != empty), sort_order=1))
    db.flush()
    items = client.get("/api/products", params={"q": name}).json()["items"]
    assert {p["productId"]: p["isSoldOut"] for p in items} == {
        str(normal): False,
        str(sold): True,
        str(empty): True,
    }
    for pid in (inactive, pending, uuid4()):
        assert client.get(f"/api/products/{pid}").status_code == 404
    assert client.get(f"/api/products/{sold}").json()["isSoldOut"] is True


def test_detail(client, db, monkeypatch):
    monkeypatch.setattr(settings, "image_base_url", "https://example.org/img/")
    pid = add_product(
        db,
        "상의",
        description=[
            {"type": "text", "text": "소개"},
            {"type": "image", "s3_key": "products/detail.png"},
        ],
    )
    size = ProductSize(product_id=pid, size_label="M", chest_min_cm=30, chest_cm=35, sort_order=2)
    db.add_all([size, ProductSize(product_id=pid, size_label="S", sort_order=1)])
    db.flush()
    db.add_all(
        [
            ProductOption(product_id=pid, name="M", size_id=size.id, stock=0, sort_order=1),
            ProductOption(product_id=pid, name="숨김", stock=5, is_active=False, sort_order=2),
            ProductIngredient(product_id=pid, raw_name="가금류"),
        ]
    )
    db.flush()
    data = client.get(f"/api/products/{pid}").json()
    assert data["imageUrl"] == "https://example.org/img/products/a%20b.jpg"
    assert data["description"] == [
        {"type": "text", "text": "소개"},
        {"type": "image", "imageUrl": "https://example.org/img/products/detail.png"},
    ]
    assert [s["sizeLabel"] for s in data["sizes"]] == ["S", "M"]
    assert data["sizes"][1]["chestMinCm"] == 30
    assert data["isSoldOut"] is True
    assert [o["sizeId"] for o in data["options"]] == [str(size.id)]
    assert data["ingredients"] == [{"rawName": "가금류", "ingredientCode": None}]


def test_no_options_is_sold_out(client, db):
    name = str(uuid4())
    pid = add_product(db, name)
    items = client.get("/api/products", params={"q": name}).json()["items"]
    assert [item["isSoldOut"] for item in items] == [True]
    detail = client.get(f"/api/products/{pid}").json()
    assert detail["options"] == []
    assert detail["isSoldOut"] is True


def test_missing_image_keys_and_empty_base_url(client, db):
    pid = add_product(
        db,
        "조끼",
        description=[
            {"type": "text", "text": "앞"},
            {"type": "image", "imageUrl": "/legacy.png"},
            {"type": "image", "s3_key": None},
            {"type": "image", "s3_key": "  "},
            {"type": "image", "s3_key": 123},
            {"type": "image", "s3_key": "products/detail.png"},
            {"type": "text", "text": "뒤"},
        ],
    )
    response = client.get(f"/api/products/{pid}")
    assert response.status_code == 200
    assert response.json()["imageUrl"] == "/products/a%20b.jpg"
    assert response.json()["description"] == [
        {"type": "text", "text": "앞"},
        {"type": "image", "imageUrl": "/products/detail.png"},
        {"type": "text", "text": "뒤"},
    ]


@pytest.mark.parametrize(("field", "limit"), [("q", 100), ("category", 50)])
def test_query_length(client, field, limit):
    assert client.get("/api/products", params={field: "가" * limit}).status_code == 200
    response = client.get("/api/products", params={field: "가" * (limit + 1)})
    assert response.status_code == 422
    assert response.json()["detail"][0]["loc"] == ["query", field]


@pytest.mark.parametrize("suffix", ["?page=0", "?sort=invalid", "/invalid"])
def test_bad_request(client, suffix):
    assert client.get("/api/products" + suffix).status_code == 422


@pytest.mark.parametrize(
    "tags",
    [
        ["no_leg_insertion", "leg_insertion"],
        ["all_in_one", "no_leg_insertion"],
        ["thickness_thin", "thickness_thick"],
        ["방수"],
        ["winter", "winter"],
    ],
)
def test_invalid_tags(tags):
    with pytest.raises(ValueError):
        validate_tags(tags)


def test_tag_conversion(client, db):
    store = SellerStore(store_name="태그 테스트")
    db.add(store)
    db.flush()

    def sample(key, name, tags, active=True):
        product = Product(
            name=name,
            brand="테스트",
            price=123,
            category="clothes",
            tags=tags,
            s3_key=f"products/{key}/main.png",
            is_active=active,
        )
        db.add(product)
        db.flush()
        config = SellerProductConfig(
            product_id=product.id,
            store_id=store.id,
            sale_status="on_sale" if active else "pending_review",
            search_keywords=["에어메쉬"],
        )
        db.add(config)
        db.flush()
        return product, config

    harness, _ = sample(
        "baileypet", "베일리 소프트 에어 하네스", ["산책용", "숨쉬는메쉬", "기관지보호"]
    )
    snack, _ = sample("jogong", "조공 닭가슴살 동결건조 트릿 120g", ["훈련간식", "동결건조"])
    vest, config = sample("vest", "포근 누빔 플리스 베스트", ["가을겨울"], False)
    other, _ = sample("other", "기타", ["방수", "겨울", "치킨"])

    def check(product, queries, visible=True):
        for query in queries:
            items = client.get("/api/products", params={"q": query}).json()["items"]
            assert (str(product.id) in {p["productId"] for p in items}) == visible, query
            ids = search_candidate_products(db, category="clothes", query=query)
            assert (product.id in ids) == visible, query

    for converted in (False, True):
        if converted:
            convert_tags(db)
            assert convert_tags(db) == 0
            assert client.get(f"/api/products/{harness.id}").json()["tags"] == [
                "walking",
                "breathable_mesh",
            ]
            check(harness, ["통기성 메쉬"])
            check(snack, ["훈련용 간식"])
        check(harness, ["산책용", "산책", "숨쉬는메쉬"])
        check(harness, ["에어메쉬"], False)
        check(snack, ["훈련간식"])
        check(other, ["방수", "치킨"])
        check(other, ["닭", "waterproof", "가을"], False)
        check(vest, ["가을겨울", "가을"], False)
        vest.is_active, config.sale_status = True, "on_sale"
        db.flush()
        check(vest, ["가을겨울", "가을"])
        vest.is_active, config.sale_status = False, "pending_review"
        db.flush()


def test_list_and_detail_show_review_count_and_average(client, db):
    rated = add_product(db, "후기 있는 상품")
    empty = add_product(db, "후기 없는 상품")
    db.add_all(
        [
            Review(product_id=rated, source="example", rating=5),
            Review(product_id=rated, source="example", rating=4),
            Review(product_id=rated, source="collected"),  # 별점이 없으면 평균에서 뺀다
        ]
    )
    db.flush()

    items = client.get("/api/products", params={"q": "후기"}).json()["items"]
    found = {item["productId"]: (item["reviewCount"], item["ratingAverage"]) for item in items}
    assert found == {str(rated): (3, 4.5), str(empty): (0, None)}

    detail = client.get(f"/api/products/{rated}").json()
    assert (detail["reviewCount"], detail["ratingAverage"]) == (3, 4.5)
