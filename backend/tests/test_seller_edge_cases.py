from collections.abc import Iterator
from typing import Any
from uuid import UUID, uuid4

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.db import engine, get_db
from app.main import app
from app.orders.models import Order, OrderItem
from app.products.models import Product, ProductIngredient, ProductOption, ProductSize
from app.seller.models import SellerInquiry, SellerProductConfig, SellerSpecCell, SellerStore
from app.seller.router import require_seller_store
from app.seller.seed import ensure_seller_seed
from app.users.models import User


@pytest.fixture()
def db_session() -> Iterator[Session]:
    connection = engine.connect()
    transaction = connection.begin()
    session = Session(bind=connection, join_transaction_mode="create_savepoint")
    try:
        yield session
    finally:
        session.close()
        transaction.rollback()
        connection.close()


@pytest.fixture()
def client(db_session: Session) -> Iterator[TestClient]:
    ensure_seller_seed(db_session)
    seeded_store = db_session.scalar(select(SellerStore).limit(1))
    assert seeded_store is not None

    def _override_get_db() -> Iterator[Session]:
        yield db_session

    def _override_seller_store() -> SellerStore:
        return seeded_store

    app.dependency_overrides[get_db] = _override_get_db
    app.dependency_overrides[require_seller_store] = _override_seller_store
    with TestClient(app) as test_client:
        yield test_client
    app.dependency_overrides.clear()


def _find_snake_keys(obj: Any, path: str = "") -> list[str]:
    bad: list[str] = []
    if isinstance(obj, dict):
        for key, value in obj.items():
            if "_" in key and not path.endswith(".noticeInfo") and not path.endswith(".answers"):
                bad.append(f"{path}.{key}")
            bad.extend(_find_snake_keys(value, f"{path}.{key}"))
    elif isinstance(obj, list):
        for item in obj:
            bad.extend(_find_snake_keys(item, f"{path}[]"))
    return bad


def _valid_snack_payload(**overrides: Any) -> dict[str, Any]:
    base: dict[str, Any] = {
        "name": "테스트 연어 트릿",
        "brand": "도그아이",
        "category": "snack",
        "categoryDetail": "동결건조 간식",
        "price": 15000,
        "imageUrl": "/home/prod-jogong.png",
        "rawIngredients": "연어 100%",
        "tags": ["저알러지"],
        "sizes": [],
        "options": [{"name": "100g", "extraPrice": 0, "stock": 10, "sortOrder": 1}],
        "searchKeywords": ["연어트릿"],
        "noticeInfo": {
            "origin": "대한민국",
            "manufacturer": "도그아이",
            "expirationDate": "제조일로부터 12개월",
            "storageMethod": "직사광선 피해 보관",
        },
        "shippingPolicy": {
            "shippingFee": 3000,
            "freeThreshold": 50000,
            "courier": "CJ대한통운",
            "returnFee": 3000,
            "exchangeFee": 6000,
            "returnNotice": "수령 후 7일 이내 반품 가능",
        },
        "action": "publish",
    }
    base.update(overrides)
    return base


def _resolved_vest_cells(detail: dict[str, Any]) -> list[dict[str, Any]]:
    resolved: list[dict[str, Any]] = []
    for cell in detail["specCells"]:
        updated = dict(cell)
        if cell["sizeLabel"] == "M" and cell["measureKey"] == "chest_cm":
            updated["cellStatus"] = "approved"
            updated["confirmedValue"] = "36"
        elif cell["sizeLabel"] == "M" and cell["measureKey"] == "sleeve_cm":
            updated["cellStatus"] = "missing_fixed"
            updated["confirmedValue"] = None
        resolved.append(updated)
    return resolved


def test_get_endpoints_idempotent_seed_and_camel_case_keys(client: TestClient) -> None:
    endpoints = [
        "/api/seller/dashboard",
        "/api/seller/orders",
        "/api/seller/qna",
        "/api/seller/inspections",
        "/api/seller/reviews",
    ]
    first_snapshots: dict[str, Any] = {}
    for endpoint in endpoints:
        res = client.get(endpoint)
        assert res.status_code == 200, f"{endpoint} returned {res.status_code}"
        body = res.json()
        assert _find_snake_keys(body) == [], f"snake_case key leaked in {endpoint}"
        first_snapshots[endpoint] = body

    product_id = first_snapshots["/api/seller/dashboard"]["products"][0]["productId"]
    prod_res = client.get(f"/api/seller/products/{product_id}")
    assert prod_res.status_code == 200
    assert _find_snake_keys(prod_res.json()) == []

    # Idempotency check across repeated GET calls
    for endpoint in endpoints:
        res2 = client.get(endpoint)
        assert res2.status_code == 200
        assert res2.json() == first_snapshots[endpoint]


def test_invalid_category_returns_400_not_500(client: TestClient) -> None:
    for action in ("draft", "publish"):
        res_post = client.post(
            "/api/seller/products",
            json=_valid_snack_payload(category="unknown_cat", action=action),
        )
        assert res_post.status_code == 400

    dash = client.get("/api/seller/dashboard").json()
    vest_id = next(p["productId"] for p in dash["products"] if "베스트" in p["name"])
    detail = client.get(f"/api/seller/products/{vest_id}").json()

    for action in ("draft", "publish"):
        res_put = client.put(
            f"/api/seller/products/{vest_id}",
            json={
                "name": detail["name"],
                "brand": detail["brand"],
                "category": "not_in_common_codes",
                "categoryDetail": detail["categoryDetail"],
                "price": detail["price"],
                "imageUrl": detail["imageUrl"],
                "sizes": detail["sizes"],
                "options": detail["options"],
                "specCells": _resolved_vest_cells(detail),
                "noticeInfo": detail["noticeInfo"],
                "shippingPolicy": detail["shippingPolicy"],
                "action": action,
            },
        )
        assert res_put.status_code == 400


def test_cross_product_option_id_hijack_rejected(
    client: TestClient, db_session: Session
) -> None:
    dash = client.get("/api/seller/dashboard").json()
    vest_id = next(p["productId"] for p in dash["products"] if "베스트" in p["name"])
    harness_id = next(p["productId"] for p in dash["products"] if "하네스" in p["name"])

    vest_detail = client.get(f"/api/seller/products/{vest_id}").json()
    harness_detail = client.get(f"/api/seller/products/{harness_id}").json()
    foreign_option_id = harness_detail["options"][0]["optionId"]
    foreign_option_name_before = harness_detail["options"][0]["name"]

    res = client.put(
        f"/api/seller/products/{vest_id}",
        json={
            "name": vest_detail["name"],
            "brand": vest_detail["brand"],
            "category": vest_detail["category"],
            "categoryDetail": vest_detail["categoryDetail"],
            "price": vest_detail["price"],
            "imageUrl": vest_detail["imageUrl"],
            "sizes": vest_detail["sizes"],
            "options": [
                {
                    "optionId": foreign_option_id,
                    "sizeLabel": "M",
                    "name": "탈취 시도 옵션",
                    "extraPrice": 99999,
                    "stock": 1,
                    "isActive": True,
                    "sortOrder": 1,
                }
            ],
            "specCells": _resolved_vest_cells(vest_detail),
            "noticeInfo": vest_detail["noticeInfo"],
            "shippingPolicy": vest_detail["shippingPolicy"],
            "action": "publish",
        },
    )
    assert res.status_code == 400

    foreign_opt_row = db_session.get(ProductOption, UUID(foreign_option_id))
    assert foreign_opt_row is not None
    assert foreign_opt_row.name == foreign_option_name_before


@pytest.mark.parametrize("bad_value", [0, -1])
def test_non_positive_sleeve_and_chest_rejected(client: TestClient, bad_value: int) -> None:
    for field_name in ("sleeveCm", "chestCm"):
        size_row = {
            "sizeLabel": "M",
            "neckCm": 25.0,
            "chestCm": 36.0,
            "backCm": 27.0,
            "sleeveCm": 20.0,
            "sortOrder": 1,
        }
        size_row[field_name] = bad_value
        payload = _valid_snack_payload(
            category="clothes",
            sizes=[size_row],
            options=[{"sizeLabel": "M", "name": "기본 / M", "extraPrice": 0, "stock": 5}],
            noticeInfo={
                "material": "면 100%",
                "origin": "대한민국",
                "manufacturer": "도그아이",
                "careMethod": "손세탁",
            },
        )
        res = client.post("/api/seller/products", json=payload)
        assert res.status_code in (400, 422), f"{field_name}={bad_value} should be rejected"


@pytest.mark.parametrize("bad_price", [0, -1])
def test_non_positive_price_rejected(client: TestClient, bad_price: int) -> None:
    res = client.post(
        "/api/seller/products",
        json=_valid_snack_payload(price=bad_price, action="publish"),
    )
    assert res.status_code in (400, 422), f"price={bad_price} must be rejected"


@pytest.mark.parametrize(
    "return_notice",
    [
        "단순 변심  반품  불가",
        "개봉 후  무조건  반품  불가합니다.",
        "왕복 배송비  전액  구매자  부담입니다.",
        "단순 변심\n반품 불가",
    ],
)
def test_illegal_return_phrases_with_whitespace_blocked(
    client: TestClient, return_notice: str
) -> None:
    payload = _valid_snack_payload()
    payload["shippingPolicy"]["returnNotice"] = return_notice
    res = client.post("/api/seller/products", json=payload)
    assert res.status_code == 400


@pytest.mark.parametrize(
    "ref_value",
    [
        "상세설명 참조",
        "상세 설명 참조",
        "상세페이지 참조",
        "상세 페이지 참조",
    ],
)
def test_notice_reference_detail_phrases_blocked(client: TestClient, ref_value: str) -> None:
    payload = _valid_snack_payload()
    payload["noticeInfo"]["storageMethod"] = ref_value
    res = client.post("/api/seller/products", json=payload)
    assert res.status_code == 400


def test_invalid_order_state_transitions_and_blank_tracking(client: TestClient) -> None:
    orders = client.get("/api/seller/orders").json()["orders"]
    new_order = next(o for o in orders if o["status"] == "new")
    prep_order = next(o for o in orders if o["status"] == "preparing")
    ship_order = next(o for o in orders if o["status"] == "shipping")
    deliv_order = next(o for o in orders if o["status"] == "delivered")

    # Cannot confirm non-new orders
    for o in (prep_order, ship_order, deliv_order):
        assert client.post(f"/api/seller/orders/{o['orderId']}/confirm").status_code == 400

    # Cannot deliver non-shipping orders
    for o in (new_order, prep_order, deliv_order):
        assert client.post(f"/api/seller/orders/{o['orderId']}/deliver").status_code == 400

    # Cannot ship non-preparing orders
    for o in (new_order, ship_order, deliv_order):
        res = client.post(
            f"/api/seller/orders/{o['orderId']}/ship",
            json={"carrier": "CJ대한통운", "trackingNumber": "1234567890"},
        )
        assert res.status_code == 400

    # Cannot ship preparing order with whitespace-only trackingNumber or carrier
    res_ws_track = client.post(
        f"/api/seller/orders/{prep_order['orderId']}/ship",
        json={"carrier": "CJ대한통운", "trackingNumber": "   "},
    )
    assert res_ws_track.status_code == 400

    res_ws_carrier = client.post(
        f"/api/seller/orders/{prep_order['orderId']}/ship",
        json={"carrier": "   ", "trackingNumber": "1234567890"},
    )
    assert res_ws_carrier.status_code == 400

    # Invalid status query parameter & nonexistent orderId
    assert client.get("/api/seller/orders?status=unknown").status_code == 400
    assert client.post(f"/api/seller/orders/{uuid4()}/confirm").status_code == 404


def test_qna_unconfirmed_ingredient_and_measure_basis_invariants(
    client: TestClient, db_session: Session
) -> None:
    qna = client.get("/api/seller/qna").json()

    # 1. ingredient_source resolved as 'unconfirmed' must NOT fabricate answer or add ingredient
    ing_cluster = next(
        c for c in qna["pendingClusters"] if c["inquiryType"] == "ingredient_source"
    )
    res_ing = client.post(
        f"/api/seller/qna/{ing_cluster['representativeInquiryId']}/resolve",
        json={"actionType": "set_ingredient", "ingredientConfirmStatus": "unconfirmed"},
    )
    assert res_ing.status_code == 200
    milk_row = db_session.scalar(
        select(ProductIngredient).where(
            ProductIngredient.product_id == UUID(ing_cluster["productId"]),
            ProductIngredient.ingredient_code == "milk",
        )
    )
    assert milk_row is None

    resolved_rows = db_session.scalars(
        select(SellerInquiry).where(
            SellerInquiry.product_id == UUID(ing_cluster["productId"]),
            SellerInquiry.cluster_key == ing_cluster["clusterKey"],
        )
    ).all()
    assert len(resolved_rows) == 2
    for row in resolved_rows:
        assert row.ingredient_confirm_status == "unconfirmed"
        assert row.status == "seller_resolved"
        assert "미확인" in (row.ai_answer or "")

    # 2. measure_basis 'single_x2' without resolvedValue updates basis without touching size
    basis_cluster = next(
        c for c in qna["pendingClusters"] if c["inquiryType"] == "measure_basis"
    )
    size_before = db_session.scalar(
        select(ProductSize).where(
            ProductSize.product_id == UUID(basis_cluster["productId"]),
            ProductSize.size_label == basis_cluster["sizeLabel"],
        )
    )
    assert size_before is not None
    chest_before = size_before.chest_cm

    res_basis = client.post(
        f"/api/seller/qna/{basis_cluster['representativeInquiryId']}/resolve",
        json={"actionType": "set_measure_basis", "measureBasis": "single_x2"},
    )
    assert res_basis.status_code == 200

    db_session.expire_all()
    size_after = db_session.scalar(
        select(ProductSize).where(
            ProductSize.product_id == UUID(basis_cluster["productId"]),
            ProductSize.size_label == basis_cluster["sizeLabel"],
        )
    )
    assert size_after is not None
    assert size_after.chest_cm == chest_before

    cell = db_session.scalar(
        select(SellerSpecCell).where(
            SellerSpecCell.product_id == UUID(basis_cluster["productId"]),
            SellerSpecCell.size_label == basis_cluster["sizeLabel"],
            SellerSpecCell.measure_key == "chest_cm",
        )
    )
    assert cell is not None
    assert cell.measure_basis == "single_x2"
    assert cell.confirmed_value is None

    # 3. set_size rejects non-positive numbers and re-resolving an already resolved cluster fails
    size_cluster = next(c for c in qna["pendingClusters"] if c["inquiryType"] == "size_missing")
    for bad_val in ("0", "-1", "abc", "   "):
        res_bad = client.post(
            f"/api/seller/qna/{size_cluster['representativeInquiryId']}/resolve",
            json={"actionType": "set_size", "resolvedValue": bad_val},
        )
        assert res_bad.status_code == 400

    assert (
        client.post(
            f"/api/seller/qna/{basis_cluster['representativeInquiryId']}/resolve",
            json={"actionType": "set_measure_basis", "measureBasis": "circumference"},
        ).status_code
        == 400
    )


def test_inspection_reject_and_invalid_modified_values(
    client: TestClient, db_session: Session
) -> None:
    items = client.get("/api/seller/inspections").json()["items"]
    fit_chest = next(
        i
        for i in items
        if i["inspectionType"] == "fit_correction" and i["targetField"] == "chest_cm"
    )

    size_before = db_session.scalar(
        select(ProductSize).where(
            ProductSize.product_id == UUID(fit_chest["productId"]),
            ProductSize.size_label == fit_chest["sizeLabel"],
        )
    )
    assert size_before is not None
    chest_before = size_before.chest_cm

    # Reject must NOT overwrite official ProductSize
    res_rej = client.post(
        f"/api/seller/inspections/{fit_chest['inspectionId']}/decide",
        json={"decision": "rejected", "decisionNote": "표기 유지"},
    )
    assert res_rej.status_code == 200
    assert res_rej.json()["status"] == "rejected"

    db_session.expire_all()
    size_after = db_session.scalar(
        select(ProductSize).where(
            ProductSize.product_id == UUID(fit_chest["productId"]),
            ProductSize.size_label == fit_chest["sizeLabel"],
        )
    )
    assert size_after is not None
    assert size_after.chest_cm == chest_before

    # Modified with non-positive / blank / non-numeric must fail cleanly with 400
    other_fit = next(
        i
        for i in items
        if i["inspectionType"] == "fit_correction"
        and i["inspectionId"] != fit_chest["inspectionId"]
    )
    for bad_val in ("0", "-1", "   ", "not-a-number"):
        res_bad = client.post(
            f"/api/seller/inspections/{other_fit['inspectionId']}/decide",
            json={"decision": "modified", "modifiedValue": bad_val},
        )
        assert res_bad.status_code == 400

    assert client.post(
        f"/api/seller/inspections/{uuid4()}/decide",
        json={"decision": "rejected"},
    ).status_code == 404


def test_review_reply_whitespace_and_not_found(client: TestClient) -> None:
    reviews = client.get("/api/seller/reviews").json()["reviews"]
    target_id = next(r["reviewId"] for r in reviews if r["sellerReply"] is None)

    for blank in ("   ", "", "\n\t"):
        res = client.post(
            f"/api/seller/reviews/{target_id}/reply",
            json={"sellerReply": blank},
        )
        assert res.status_code in (400, 422)

    assert (
        client.post(
            f"/api/seller/reviews/{uuid4()}/reply",
            json={"sellerReply": "감사합니다."},
        ).status_code
        == 404
    )


def test_publish_with_empty_spec_cells_blocked_when_pending_db_cells_exist(
    client: TestClient, db_session: Session
) -> None:
    dash = client.get("/api/seller/dashboard").json()
    vest_id = next(p["productId"] for p in dash["products"] if "베스트" in p["name"])
    detail = client.get(f"/api/seller/products/{vest_id}").json()

    cfg_before = db_session.scalar(
        select(SellerProductConfig).where(SellerProductConfig.product_id == UUID(vest_id))
    )
    assert cfg_before is not None
    version_before = cfg_before.published_spec_version
    sale_status_before = cfg_before.sale_status

    res = client.put(
        f"/api/seller/products/{vest_id}",
        json={
            "name": detail["name"],
            "brand": detail["brand"],
            "category": detail["category"],
            "categoryDetail": "무단 발행 시도",
            "price": detail["price"],
            "imageUrl": detail["imageUrl"],
            "sizes": detail["sizes"],
            "options": detail["options"],
            "specCells": [],
            "noticeInfo": detail["noticeInfo"],
            "shippingPolicy": detail["shippingPolicy"],
            "action": "publish",
        },
    )
    assert res.status_code == 400

    db_session.expire_all()
    cfg_after = db_session.scalar(
        select(SellerProductConfig).where(SellerProductConfig.product_id == UUID(vest_id))
    )
    assert cfg_after is not None
    assert cfg_after.published_spec_version == version_before
    assert cfg_after.sale_status == sale_status_before
    assert cfg_after.category_detail == detail["categoryDetail"]


def test_payload_keys_match_frontend_types_1_to_1(client: TestClient) -> None:
    dash = client.get("/api/seller/dashboard").json()
    assert set(dash.keys()) == {"store", "badges", "kpis", "urgentRequests", "products"}
    assert set(dash["store"].keys()) == {"storeId", "storeName"}
    assert set(dash["badges"].keys()) == {
        "pendingOrders",
        "preparingOrders",
        "pendingQna",
        "pendingInspections",
        "fitCorrections",
    }
    assert set(dash["kpis"].keys()) == {
        "todayNewOrders",
        "preparingOrders",
        "unansweredQna",
        "pendingInspections",
    }
    assert set(dash["products"][0].keys()) == {
        "productId",
        "name",
        "brand",
        "category",
        "categoryDetail",
        "price",
        "stock",
        "saleStatus",
        "inspectionStatus",
        "pendingCellCount",
        "publishedSpecVersion",
        "imageUrl",
        "updatedAt",
    }

    product_id = dash["products"][0]["productId"]
    prod = client.get(f"/api/seller/products/{product_id}").json()
    assert set(prod.keys()) == {
        "productId",
        "name",
        "brand",
        "category",
        "categoryDetail",
        "price",
        "imageUrl",
        "saleStatus",
        "isStretchy",
        "sizeMeasureType",
        "rawIngredients",
        "rawMaterials",
        "tags",
        "description",
        "publishedSpecVersion",
        "aiExtractStatus",
        "sizes",
        "options",
        "specCells",
        "searchKeywords",
        "noticeInfo",
        "shippingPolicy",
    }

    orders = client.get("/api/seller/orders").json()
    assert set(orders.keys()) == {"counts", "orders"}
    assert set(orders["orders"][0].keys()) == {
        "orderId",
        "orderCode",
        "createdAt",
        "status",
        "recipientName",
        "phone",
        "postalCode",
        "address",
        "addressDetail",
        "deliveryRequest",
        "paymentMethod",
        "subtotal",
        "shipping",
        "total",
        "carrier",
        "trackingNumber",
        "confirmedAt",
        "shippedAt",
        "deliveredAt",
        "items",
    }

    qna = client.get("/api/seller/qna").json()
    assert set(qna.keys()) == {"summary", "pendingClusters", "aiAnsweredList"}
    assert set(qna["pendingClusters"][0].keys()) == {
        "clusterKey",
        "representativeInquiryId",
        "productId",
        "productName",
        "inquiryType",
        "targetField",
        "sizeLabel",
        "questionCount",
        "waitingPetCount",
        "ingredientConfirmStatus",
        "sampleQuestions",
        "inquiries",
    }
    assert set(qna["pendingClusters"][0]["inquiries"][0].keys()) == {
        "inquiryId",
        "buyerLabel",
        "questionText",
        "waitingPetCount",
        "createdAt",
    }
    assert set(qna["aiAnsweredList"][0].keys()) == {
        "inquiryId",
        "productId",
        "productName",
        "inquiryType",
        "buyerLabel",
        "questionText",
        "aiAnswer",
        "evidenceSource",
        "answeredAt",
    }

    inspections = client.get("/api/seller/inspections").json()
    assert set(inspections.keys()) == {"pendingCount", "fitCorrectionCount", "items"}
    assert set(inspections["items"][0].keys()) == {
        "inspectionId",
        "productId",
        "productName",
        "inspectionType",
        "targetField",
        "sizeLabel",
        "currentValue",
        "proposedValue",
        "appliedValue",
        "cropRef",
        "evidenceSummary",
        "status",
        "decisionNote",
        "resolvedAt",
        "createdAt",
    }

    reviews = client.get("/api/seller/reviews").json()
    assert set(reviews.keys()) == {"summary", "repeatFitIssueProducts", "reviews"}
    assert set(reviews["reviews"][0].keys()) == {
        "reviewId",
        "productId",
        "productName",
        "source",
        "rating",
        "content",
        "breed",
        "weightKg",
        "chestCm",
        "sizeLabel",
        "answers",
        "imageUrls",
        "sellerReply",
        "sellerRepliedAt",
        "sellerReplyUpdatedAt",
        "createdAt",
    }


def test_cross_store_access_returns_404_and_empty_lists(
    client: TestClient, db_session: Session
) -> None:
    dash_a = client.get("/api/seller/dashboard").json()
    product_a_id = dash_a["products"][0]["productId"]
    order_a_id = client.get("/api/seller/orders").json()["orders"][0]["orderId"]
    qna_a = client.get("/api/seller/qna").json()
    inquiry_a_id = qna_a["pendingClusters"][0]["representativeInquiryId"]
    inspection_a_id = client.get("/api/seller/inspections").json()["items"][0]["inspectionId"]
    review_a_id = client.get("/api/seller/reviews").json()["reviews"][0]["reviewId"]

    other_user = User(email=f"other-{uuid4().hex[:8]}@example.com", display_name="타판매자")
    db_session.add(other_user)
    db_session.flush()
    store_b = SellerStore(user_id=other_user.id, store_name="다른 스토어")
    db_session.add(store_b)
    db_session.flush()

    app.dependency_overrides[require_seller_store] = lambda: store_b

    access_b = client.get("/api/seller/access")
    assert access_b.status_code == 200
    assert access_b.json() == {
        "status": "ok",
        "storeId": str(store_b.id),
        "storeName": "다른 스토어",
    }

    dash_b = client.get("/api/seller/dashboard").json()
    assert dash_b["products"] == []
    assert dash_b["urgentRequests"] == []
    assert dash_b["badges"] == {
        "pendingOrders": 0,
        "preparingOrders": 0,
        "pendingQna": 0,
        "pendingInspections": 0,
        "fitCorrections": 0,
    }

    orders_b = client.get("/api/seller/orders").json()
    assert orders_b["orders"] == []
    assert orders_b["counts"]["all"] == 0

    qna_b = client.get("/api/seller/qna").json()
    assert qna_b["pendingClusters"] == []
    assert qna_b["aiAnsweredList"] == []

    inspections_b = client.get("/api/seller/inspections").json()
    assert inspections_b["items"] == []
    assert inspections_b["pendingCount"] == 0

    reviews_b = client.get("/api/seller/reviews").json()
    assert reviews_b["reviews"] == []
    assert reviews_b["summary"]["totalCount"] == 0

    assert client.get(f"/api/seller/products/{product_a_id}").status_code == 404
    assert (
        client.put(
            f"/api/seller/products/{product_a_id}",
            json=_valid_snack_payload(),
        ).status_code
        == 404
    )
    assert client.post(f"/api/seller/products/{product_a_id}/ai-extract").status_code == 404
    assert client.post(f"/api/seller/orders/{order_a_id}/confirm").status_code == 404
    assert (
        client.post(
            f"/api/seller/orders/{order_a_id}/ship",
            json={"carrier": "CJ대한통운", "trackingNumber": "123456"},
        ).status_code
        == 404
    )
    assert client.post(f"/api/seller/orders/{order_a_id}/deliver").status_code == 404
    assert (
        client.post(
            f"/api/seller/qna/{inquiry_a_id}/resolve",
            json={"actionType": "reply_only", "answerText": "타 스토어 답변 시도"},
        ).status_code
        == 404
    )
    assert (
        client.post(
            f"/api/seller/inspections/{inspection_a_id}/decide",
            json={"decision": "rejected"},
        ).status_code
        == 404
    )
    assert (
        client.post(
            f"/api/seller/reviews/{review_a_id}/reply",
            json={"sellerReply": "타 스토어 답글 시도"},
        ).status_code
        == 404
    )


def test_orders_status_validation_pagination_and_order_code_search(client: TestClient) -> None:
    bad = client.get("/api/seller/orders?status=invalid_status")
    assert bad.status_code == 400

    all_orders_res = client.get("/api/seller/orders").json()
    total = all_orders_res["counts"]["all"]
    assert total >= 2

    page_1 = client.get("/api/seller/orders?limit=1&offset=0").json()
    page_2 = client.get("/api/seller/orders?limit=1&offset=1").json()
    assert page_1["counts"]["all"] == total
    assert len(page_1["orders"]) == 1
    assert len(page_2["orders"]) == 1
    assert page_1["orders"][0]["orderId"] != page_2["orders"][0]["orderId"]

    target = all_orders_res["orders"][0]
    found = client.get(f"/api/seller/orders?q={target['orderCode']}").json()
    assert found["counts"]["all"] == total
    assert [o["orderId"] for o in found["orders"]] == [target["orderId"]]


def test_seed_refuses_preexisting_non_seller_demo_email(
    db_session: Session, monkeypatch: pytest.MonkeyPatch
) -> None:
    hijacked_email = f"hijack-{uuid4().hex[:8]}@example.com"
    monkeypatch.setattr("app.seller.seed.DEMO_SELLER_EMAIL", hijacked_email)
    db_session.add(User(email=hijacked_email, display_name="선점 일반계정"))
    db_session.flush()

    with pytest.raises(RuntimeError, match="일반 계정"):
        ensure_seller_seed(db_session)


def test_publish_prefers_seller_edited_size_over_stale_ai_cell(client: TestClient) -> None:
    create_payload = {
        **_valid_snack_payload(),
        "name": "치수 덮어쓰기 방지 티",
        "category": "clothes",
        "categoryDetail": "티셔츠",
        "rawIngredients": None,
        "sizes": [{"sizeLabel": "M", "chestCm": 35.0, "sortOrder": 1}],
        "options": [{"name": "M", "sizeLabel": "M", "extraPrice": 0, "stock": 5, "sortOrder": 1}],
        "specCells": [
            {
                "sizeLabel": "M",
                "measureKey": "chest_cm",
                "extractedValue": "35",
                "confirmedValue": "35",
                "confidence": 0.99,
                "cellStatus": "approved",
                "measureBasis": "circumference",
            }
        ],
        "noticeInfo": {
            "material": "면 100%",
            "origin": "대한민국",
            "manufacturer": "도그아이",
            "careMethod": "손세탁",
        },
    }
    created = client.post("/api/seller/products", json=create_payload)
    assert created.status_code == 201
    detail = created.json()
    assert detail["sizes"][0]["chestCm"] == 35.0

    # 판매자가 사이즈표를 35 -> 40으로 직접 수정하고 예전 AI 셀(35)은 그대로 둔다
    edited_sizes = [dict(detail["sizes"][0], chestCm=40.0)]
    updated = client.put(
        f"/api/seller/products/{detail['productId']}",
        json={**create_payload, "sizes": edited_sizes, "specCells": detail["specCells"]},
    )
    assert updated.status_code == 200
    after = updated.json()
    assert after["sizes"][0]["chestCm"] == 40.0
    chest_cell = next(
        c for c in after["specCells"] if c["sizeLabel"] == "M" and c["measureKey"] == "chest_cm"
    )
    assert chest_cell["confirmedValue"] == "40.0"
    assert chest_cell["isPublishedSynced"] is True


def test_draft_saves_all_fields_and_blocks_on_sale(
    client: TestClient, db_session: Session
) -> None:
    bad_draft = _valid_snack_payload(action="draft", price=0, noticeInfo={}, saleStatus="on_sale")
    assert client.post("/api/seller/products", json=bad_draft).status_code == 400

    create_draft = _valid_snack_payload(
        action="draft",
        name="초안 상품",
        price=0,
        category="clothes",
        rawIngredients="닭고기",
        noticeInfo={},
        sizes=[{"sizeLabel": "M", "chestCm": 35.0, "sortOrder": 1}],
    )
    created = client.post("/api/seller/products", json=create_draft)
    assert created.status_code == 201
    draft_id = UUID(created.json()["productId"])
    assert created.json()["sizes"][0]["chestCm"] == 35.0
    prod_row = db_session.get(Product, draft_id)
    assert prod_row is not None and prod_row.is_active is False

    edited = client.put(
        f"/api/seller/products/{draft_id}",
        json={
            **create_draft,
            "name": "수정된 초안",
            "price": 9900,
            "rawIngredients": "연어 100%",
        },
    )
    assert edited.status_code == 200
    assert edited.json()["name"] == "수정된 초안"
    assert edited.json()["price"] == 9900
    assert edited.json()["rawIngredients"] == "연어 100%"

    # 발행된 상품을 draft로 sold_out 처리하면 Product.is_active도 False로 동기화된다
    pub = client.post("/api/seller/products", json=_valid_snack_payload(name="판매중 간식"))
    assert pub.status_code == 201
    pub_id = UUID(pub.json()["productId"])
    sold_out_res = client.put(
        f"/api/seller/products/{pub_id}",
        json=_valid_snack_payload(
            name="판매중 간식", action="draft", saleStatus="sold_out"
        ),
    )
    assert sold_out_res.status_code == 200
    assert sold_out_res.json()["saleStatus"] == "sold_out"
    pub_row = db_session.get(Product, pub_id)
    assert pub_row is not None
    db_session.refresh(pub_row)
    assert pub_row.is_active is False


def test_publish_deactivates_removed_options_and_no_fake_stock(
    client: TestClient, db_session: Session
) -> None:
    created = client.post(
        "/api/seller/products",
        json=_valid_snack_payload(
            name="옵션 정리 간식",
            options=[
                {"name": "100g", "extraPrice": 0, "stock": 5, "sortOrder": 1},
                {"name": "200g", "extraPrice": 5000, "stock": 7, "sortOrder": 2},
            ],
        ),
    )
    assert created.status_code == 201
    detail = created.json()
    keep_opt = next(o for o in detail["options"] if o["name"] == "100g")
    drop_opt = next(o for o in detail["options"] if o["name"] == "200g")

    updated = client.put(
        f"/api/seller/products/{detail['productId']}",
        json=_valid_snack_payload(name="옵션 정리 간식", options=[keep_opt]),
    )
    assert updated.status_code == 200
    dropped_row = db_session.get(ProductOption, UUID(drop_opt["optionId"]))
    assert dropped_row is not None
    assert dropped_row.is_active is False

    no_opt_res = client.post(
        "/api/seller/products",
        json=_valid_snack_payload(name="옵션 없는 간식", options=[]),
    )
    assert no_opt_res.status_code == 201
    assert no_opt_res.json()["options"] == []


def test_multistore_order_hides_other_store_amount(
    client: TestClient, db_session: Session
) -> None:
    dash_a = client.get("/api/seller/dashboard").json()
    prod_a_id = UUID(dash_a["products"][0]["productId"])
    opt_a = db_session.scalar(
        select(ProductOption).where(ProductOption.product_id == prod_a_id)
    )
    assert opt_a is not None

    other_user = User(email=f"ms-{uuid4().hex[:8]}@example.com", display_name="타스토어")
    buyer = User(email=f"buyer-{uuid4().hex[:8]}@example.com", display_name="구매자")
    db_session.add_all([other_user, buyer])
    db_session.flush()

    store_b = SellerStore(user_id=other_user.id, store_name="스토어B")
    prod_b = Product(
        name="타스토어 상품", brand="B", category="snack", price=40000, s3_key="/x.png"
    )
    db_session.add_all([store_b, prod_b])
    db_session.flush()
    db_session.add(SellerProductConfig(product_id=prod_b.id, store_id=store_b.id))
    opt_b = ProductOption(product_id=prod_b.id, name="기본", stock=10, sort_order=1)
    db_session.add(opt_b)
    db_session.flush()

    mixed_order = Order(
        user_id=buyer.id,
        subtotal=95000,
        shipping=3000,
        total=98000,
        recipient_name="멀티구매자",
        phone="010-1111-2222",
        postal_code="01234",
        address="서울",
        payment_method="card",
    )
    db_session.add(mixed_order)
    db_session.flush()
    db_session.add_all(
        [
            OrderItem(
                order_id=mixed_order.id,
                product_id=prod_a_id,
                option_id=opt_a.id,
                name="내상품",
                option="기본",
                quantity=1,
                unit_price=15000,
            ),
            OrderItem(
                order_id=mixed_order.id,
                product_id=prod_b.id,
                option_id=opt_b.id,
                name="남의상품",
                option="기본",
                quantity=2,
                unit_price=40000,
            ),
        ]
    )
    db_session.flush()

    res = client.get("/api/seller/orders?q=멀티구매자")
    assert res.status_code == 200
    assert len(res.json()["orders"]) == 1
    found = res.json()["orders"][0]
    assert len(found["items"]) == 1
    assert found["subtotal"] == 15000
    assert found["shipping"] == 0
    assert found["total"] == 15000
