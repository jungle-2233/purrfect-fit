from collections.abc import Iterator
from uuid import UUID, uuid4

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.auth.dependencies import get_current_user_strict
from app.auth.schemas import AuthUserResponse
from app.auth.security import hash_password
from app.core.db import engine, get_db
from app.main import app
from app.products.models import ProductIngredient, ProductSize
from app.reviews.models import ReviewImage
from app.seller.models import SellerSpecCell, SellerStore
from app.seller.router import require_seller_store
from app.seller.seed import ensure_seller_seed
from app.users.models import AuthIdentity, User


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


def test_seller_access_401_and_403(db_session: Session) -> None:
    def _override_get_db() -> Iterator[Session]:
        yield db_session

    app.dependency_overrides[get_db] = _override_get_db
    try:
        with TestClient(app) as anon_client:
            assert anon_client.get("/api/seller/access").status_code == 401
            assert anon_client.get("/api/seller/dashboard").status_code == 401

        def _override_non_seller() -> AuthUserResponse:
            return AuthUserResponse(
                user_id=uuid4(),
                email="buyer@example.com",
                display_name="일반보호자",
                marketing_opt_in=False,
            )

        app.dependency_overrides[get_current_user_strict] = _override_non_seller
        with TestClient(app) as buyer_client:
            assert buyer_client.get("/api/seller/access").status_code == 403
            assert buyer_client.get("/api/seller/dashboard").status_code == 403
    finally:
        app.dependency_overrides.clear()


def test_dashboard_bootstrap_and_idempotency(client: TestClient) -> None:
    res1 = client.get("/api/seller/dashboard")
    assert res1.status_code == 200
    data1 = res1.json()

    assert data1["store"]["storeName"] == "이렇개딱맞냥 공식 스토어"
    assert data1["badges"]["pendingOrders"] >= 2
    assert data1["badges"]["pendingQna"] >= 3
    assert data1["badges"]["pendingInspections"] >= 2
    assert len(data1["urgentRequests"]) >= 2
    assert len(data1["products"]) >= 4

    res2 = client.get("/api/seller/dashboard")
    assert res2.status_code == 200
    data2 = res2.json()
    assert len(data2["products"]) == len(data1["products"])
    assert data2["badges"] == data1["badges"]


def test_draft_vs_publish_invariants(client: TestClient, db_session: Session) -> None:
    dash = client.get("/api/seller/dashboard").json()
    vest_item = next(p for p in dash["products"] if "베스트" in p["name"])
    vest_id = vest_item["productId"]

    detail = client.get(f"/api/seller/products/{vest_id}").json()
    assert detail["publishedSpecVersion"] == 1
    m_size_before = next(s for s in detail["sizes"] if s["sizeLabel"] == "M")
    assert m_size_before["chestCm"] == 38.0
    assert m_size_before["sleeveCm"] is None

    # 1. Draft save does NOT alter official sizes or publishedSpecVersion
    draft_payload = {
        "name": detail["name"],
        "brand": detail["brand"],
        "category": detail["category"],
        "categoryDetail": "겨울 패딩조끼",
        "price": detail["price"],
        "imageUrl": detail["imageUrl"],
        "saleStatus": "pending_review",
        "isStretchy": detail["isStretchy"],
        "sizeMeasureType": detail["sizeMeasureType"],
        "rawMaterials": detail["rawMaterials"],
        "tags": detail["tags"],
        "description": detail["description"],
        "sizes": detail["sizes"],
        "options": detail["options"],
        "specCells": detail["specCells"],
        "searchKeywords": ["패딩조끼", "강아지옷"],
        "noticeInfo": detail["noticeInfo"],
        "shippingPolicy": detail["shippingPolicy"],
        "action": "draft",
    }
    draft_res = client.put(f"/api/seller/products/{vest_id}", json=draft_payload)
    assert draft_res.status_code == 200
    draft_data = draft_res.json()
    assert draft_data["publishedSpecVersion"] == 1
    assert draft_data["categoryDetail"] == "겨울 패딩조끼"
    m_size_after_draft = next(s for s in draft_data["sizes"] if s["sizeLabel"] == "M")
    assert m_size_after_draft["chestCm"] == 38.0
    assert m_size_after_draft["sleeveCm"] is None

    # 2. AI extract updates only draft cells, never official sizes
    extract_res = client.post(f"/api/seller/products/{vest_id}/ai-extract")
    assert extract_res.status_code == 200
    assert extract_res.json()["publishedSpecVersion"] == 1

    # 3. Publish rejects while pending_anomaly/pending_low_confidence cells remain
    bad_publish_pending = dict(draft_payload, action="publish")
    res_pending = client.put(f"/api/seller/products/{vest_id}", json=bad_publish_pending)
    assert res_pending.status_code == 400

    # 3b. Publish with empty or partial specCells still rejects if DB pending cells remain
    res_empty_cells = client.put(
        f"/api/seller/products/{vest_id}",
        json=dict(draft_payload, specCells=[], action="publish"),
    )
    assert res_empty_cells.status_code == 400

    partial_only_chest = [
        {
            **next(
                c
                for c in detail["specCells"]
                if c["sizeLabel"] == "M" and c["measureKey"] == "chest_cm"
            ),
            "cellStatus": "approved",
            "confirmedValue": "36",
        }
    ]
    res_partial_cells = client.put(
        f"/api/seller/products/{vest_id}",
        json=dict(draft_payload, specCells=partial_only_chest, action="publish"),
    )
    assert res_partial_cells.status_code == 400

    resolved_cells = []
    for cell in extract_res.json()["specCells"]:
        updated = dict(cell)
        if cell["sizeLabel"] == "M" and cell["measureKey"] == "chest_cm":
            updated["cellStatus"] = "approved"
            updated["confirmedValue"] = "36"
        elif cell["measureKey"] == "sleeve_cm" and cell["cellStatus"] == "pending_low_confidence":
            # Explicitly confirm as missing without fabricating a number
            updated["cellStatus"] = "missing_fixed"
            updated["confirmedValue"] = None
        resolved_cells.append(updated)

    # 4. Publish rejects '상세설명 참조' in noticeInfo
    bad_notice_ref = dict(detail["noticeInfo"], careMethod="상세설명 참조")
    res_ref = client.put(
        f"/api/seller/products/{vest_id}",
        json=dict(
            draft_payload,
            specCells=resolved_cells,
            noticeInfo=bad_notice_ref,
            action="publish",
        ),
    )
    assert res_ref.status_code == 400

    # 5. Publish rejects missing required clothes noticeInfo field
    bad_notice_missing = dict(detail["noticeInfo"])
    bad_notice_missing.pop("careMethod", None)
    res_missing = client.put(
        f"/api/seller/products/{vest_id}",
        json=dict(
            draft_payload,
            specCells=resolved_cells,
            noticeInfo=bad_notice_missing,
            action="publish",
        ),
    )
    assert res_missing.status_code == 400

    # 6. Publish rejects illegal return phrases (including newline/tab variants)
    for illegal in (
        "단순변심 반품 불가",
        "단순 변심\n반품\t불가",
        "개봉 후 무조건 반품 불가",
        "왕복 배송비 전액 구매자 부담",
    ):
        bad_shipping = dict(detail["shippingPolicy"], returnNotice=illegal)
        res_illegal = client.put(
            f"/api/seller/products/{vest_id}",
            json=dict(
                draft_payload,
                specCells=resolved_cells,
                shippingPolicy=bad_shipping,
                action="publish",
            ),
        )
        assert res_illegal.status_code == 400

    # 6b. Non-positive price rejected on publish (0 allowed on draft)
    res_zero_draft = client.put(
        f"/api/seller/products/{vest_id}",
        json=dict(draft_payload, price=0, action="draft"),
    )
    assert res_zero_draft.status_code == 200
    res_zero_pub = client.put(
        f"/api/seller/products/{vest_id}",
        json=dict(draft_payload, price=0, specCells=resolved_cells, action="publish"),
    )
    assert res_zero_pub.status_code == 400

    # 7. Reject invalid category code not in common_codes
    res_cat = client.put(
        f"/api/seller/products/{vest_id}",
        json=dict(
            draft_payload,
            category="invalid_cat",
            specCells=resolved_cells,
            action="publish",
        ),
    )
    assert res_cat.status_code == 400

    # 8. Valid publish increments version, syncs confirmed cell, and never fabricates sleeve_cm
    pub_res = client.put(
        f"/api/seller/products/{vest_id}",
        json=dict(
            draft_payload,
            specCells=resolved_cells,
            action="publish",
        ),
    )
    assert pub_res.status_code == 200
    pub_data = pub_res.json()
    assert pub_data["publishedSpecVersion"] == 2
    assert pub_data["saleStatus"] == "on_sale"
    m_size_pub = next(s for s in pub_data["sizes"] if s["sizeLabel"] == "M")
    assert m_size_pub["chestCm"] == 36.0
    assert m_size_pub["sleeveCm"] is None


def test_create_product_draft_vs_publish(client: TestClient) -> None:
    base_payload = {
        "name": "신규 오리안심 져키",
        "brand": "도그아이",
        "category": "snack",
        "categoryDetail": "수제간식",
        "price": 15000,
        "imageUrl": "/home/prod-jogong.png",
        "rawIngredients": "오리안심 100%",
        "tags": ["저알러지"],
        "sizes": [],
        "options": [{"name": "100g", "extraPrice": 0, "stock": 20, "sortOrder": 1}],
        "searchKeywords": ["오리져키"],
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
        "action": "draft",
    }
    draft_res = client.post("/api/seller/products", json=base_payload)
    assert draft_res.status_code == 201
    assert draft_res.json()["saleStatus"] == "pending_review"
    assert draft_res.json()["publishedSpecVersion"] == 1

    pub_payload = dict(base_payload, name="신규 연어 져키", action="publish")
    pub_res = client.post("/api/seller/products", json=pub_payload)
    assert pub_res.status_code == 201
    assert pub_res.json()["saleStatus"] == "on_sale"


def test_order_fulfillment_lifecycle(client: TestClient) -> None:
    orders_res = client.get("/api/seller/orders")
    assert orders_res.status_code == 200
    orders_data = orders_res.json()
    assert orders_data["counts"]["new"] >= 2

    new_order = next(o for o in orders_data["orders"] if o["status"] == "new")
    order_id = new_order["orderId"]

    # Confirm: new -> preparing
    confirm_res = client.post(f"/api/seller/orders/{order_id}/confirm")
    assert confirm_res.status_code == 200
    assert confirm_res.json()["status"] == "preparing"
    assert confirm_res.json()["confirmedAt"] is not None

    # Re-confirming fails
    assert client.post(f"/api/seller/orders/{order_id}/confirm").status_code == 400

    # Blank carrier/tracking rejected
    bad_ship = client.post(
        f"/api/seller/orders/{order_id}/ship",
        json={"carrier": "  ", "trackingNumber": "123456"},
    )
    assert bad_ship.status_code == 400

    bad_ship2 = client.post(
        f"/api/seller/orders/{order_id}/ship",
        json={"carrier": "CJ대한통운", "trackingNumber": ""},
    )
    assert bad_ship2.status_code == 400

    # Valid ship: preparing -> shipping
    ship_res = client.post(
        f"/api/seller/orders/{order_id}/ship",
        json={"carrier": "CJ대한통운", "trackingNumber": "9988776655"},
    )
    assert ship_res.status_code == 200
    assert ship_res.json()["status"] == "shipping"
    assert ship_res.json()["trackingNumber"] == "9988776655"
    assert ship_res.json()["shippedAt"] is not None

    # Deliver: shipping -> delivered
    deliver_res = client.post(f"/api/seller/orders/{order_id}/deliver")
    assert deliver_res.status_code == 200
    assert deliver_res.json()["status"] == "delivered"
    assert deliver_res.json()["deliveredAt"] is not None


def test_qna_cluster_one_click_recovery(client: TestClient, db_session: Session) -> None:
    qna_res = client.get("/api/seller/qna")
    assert qna_res.status_code == 200
    qna_data = qna_res.json()
    assert qna_data["summary"]["pendingClusterCount"] >= 3
    assert len(qna_data["aiAnsweredList"]) >= 2

    # 1. Size missing cluster (2 inquiries, 5 waiting pets) -> 1-click updates ProductSize
    size_cluster = next(
        c for c in qna_data["pendingClusters"] if c["inquiryType"] == "size_missing"
    )
    assert size_cluster["questionCount"] == 2
    assert size_cluster["waitingPetCount"] == 5

    res_size = client.post(
        f"/api/seller/qna/{size_cluster['representativeInquiryId']}/resolve",
        json={"actionType": "set_size", "resolvedValue": "21.0"},
    )
    assert res_size.status_code == 200
    res_size_data = res_size.json()
    assert res_size_data["resolvedCount"] == 2
    assert res_size_data["affectedWaitingPets"] == 5

    updated_size = db_session.scalar(
        select(ProductSize).where(
            ProductSize.product_id == UUID(size_cluster["productId"]),
            ProductSize.size_label == size_cluster["sizeLabel"],
        )
    )
    assert updated_size is not None
    assert updated_size.sleeve_cm == 21.0

    # 2. Ingredient source with unconfirmed preserves no milk ingredient added
    ing_cluster = next(
        c for c in qna_data["pendingClusters"] if c["inquiryType"] == "ingredient_source"
    )
    res_ing = client.post(
        f"/api/seller/qna/{ing_cluster['representativeInquiryId']}/resolve",
        json={"actionType": "set_ingredient", "ingredientConfirmStatus": "unconfirmed"},
    )
    assert res_ing.status_code == 200
    milk_ing = db_session.scalar(
        select(ProductIngredient).where(
            ProductIngredient.product_id == UUID(ing_cluster["productId"]),
            ProductIngredient.ingredient_code == "milk",
        )
    )
    assert milk_ing is None

    # 3. Measure basis updates SellerSpecCell.measure_basis
    basis_cluster = next(
        c for c in qna_data["pendingClusters"] if c["inquiryType"] == "measure_basis"
    )
    res_basis = client.post(
        f"/api/seller/qna/{basis_cluster['representativeInquiryId']}/resolve",
        json={"actionType": "set_measure_basis", "measureBasis": "single_x2"},
    )
    assert res_basis.status_code == 200
    cell = db_session.scalar(
        select(SellerSpecCell).where(
            SellerSpecCell.product_id == UUID(basis_cluster["productId"]),
            SellerSpecCell.size_label == basis_cluster["sizeLabel"],
            SellerSpecCell.measure_key == "chest_cm",
        )
    )
    assert cell is not None
    assert cell.measure_basis == "single_x2"


def test_inspections_approve_modify_reject(client: TestClient, db_session: Session) -> None:
    insp_res = client.get("/api/seller/inspections")
    assert insp_res.status_code == 200
    items = insp_res.json()["items"]
    assert len(items) >= 3

    ai_item = next(i for i in items if i["inspectionType"] == "ai_extract")
    fit_items = [i for i in items if i["inspectionType"] == "fit_correction"]
    assert len(fit_items) >= 2

    # 1. Reject does NOT overwrite official ProductSize
    reject_res = client.post(
        f"/api/seller/inspections/{ai_item['inspectionId']}/decide",
        json={"decision": "rejected", "decisionNote": "실측 재확인 후 직접 입력 예정"},
    )
    assert reject_res.status_code == 200
    assert reject_res.json()["status"] == "rejected"
    assert reject_res.json()["decisionNote"] == "실측 재확인 후 직접 입력 예정"
    assert reject_res.json()["resolvedAt"] is not None

    vest_m = db_session.scalar(
        select(ProductSize).where(
            ProductSize.product_id == UUID(ai_item["productId"]),
            ProductSize.size_label == "M",
        )
    )
    assert vest_m is not None
    assert vest_m.sleeve_cm is None

    # 2. Modified updates official ProductSize with modifiedValue
    fit_1 = fit_items[0]
    mod_res = client.post(
        f"/api/seller/inspections/{fit_1['inspectionId']}/decide",
        json={"decision": "modified", "modifiedValue": "36.5", "decisionNote": "실측 재반영"},
    )
    assert mod_res.status_code == 200
    assert mod_res.json()["status"] == "modified"
    db_session.expire_all()
    vest_m_after = db_session.scalar(
        select(ProductSize).where(
            ProductSize.product_id == UUID(fit_1["productId"]),
            ProductSize.size_label == fit_1["sizeLabel"],
        )
    )
    assert vest_m_after is not None
    assert vest_m_after.chest_cm == 36.5

    # 3. Approved updates official ProductSize with proposedValue
    fit_2 = fit_items[1]
    app_res = client.post(
        f"/api/seller/inspections/{fit_2['inspectionId']}/decide",
        json={"decision": "approved", "decisionNote": "후기 기반 보정 승인"},
    )
    assert app_res.status_code == 200
    assert app_res.json()["status"] == "approved"

    # Re-deciding fails
    re_res = client.post(
        f"/api/seller/inspections/{fit_2['inspectionId']}/decide",
        json={"decision": "rejected"},
    )
    assert re_res.status_code == 400


def test_reviews_summary_and_reply(client: TestClient, db_session: Session) -> None:
    rev_res = client.get("/api/seller/reviews")
    assert rev_res.status_code == 200
    data = rev_res.json()
    assert data["summary"]["totalCount"] >= 5
    assert data["summary"]["unansweredCount"] >= 4
    assert len(data["repeatFitIssueProducts"]) >= 1
    assert data["repeatFitIssueProducts"][0]["issueCount"] >= 2

    unanswered = next(r for r in data["reviews"] if r["sellerReply"] is None)
    review_id = unanswered["reviewId"]

    # Attach review images and verify ordered imageUrls
    db_session.add_all(
        [
            ReviewImage(review_id=UUID(review_id), s3_key="/reviews/img-2.png", sort_order=2),
            ReviewImage(review_id=UUID(review_id), s3_key="/reviews/img-1.png", sort_order=1),
        ]
    )
    db_session.flush()
    rev_with_imgs = client.get("/api/seller/reviews").json()
    matched_rev = next(r for r in rev_with_imgs["reviews"] if r["reviewId"] == review_id)
    assert matched_rev["imageUrls"] == ["/reviews/img-1.png", "/reviews/img-2.png"]

    # Blank reply rejected
    bad_reply = client.post(
        f"/api/seller/reviews/{review_id}/reply",
        json={"sellerReply": "   "},
    )
    assert bad_reply.status_code == 400

    # Valid reply saved
    expected_reply = "소중한 후기 감사합니다. 사이즈 안내에 반영하겠습니다."
    good_reply = client.post(
        f"/api/seller/reviews/{review_id}/reply",
        json={"sellerReply": expected_reply},
    )
    assert good_reply.status_code == 200
    assert good_reply.json()["sellerReply"] == expected_reply
    assert good_reply.json()["sellerRepliedAt"] is not None
    assert good_reply.json()["imageUrls"] == ["/reviews/img-1.png", "/reviews/img-2.png"]

    rev_after = client.get("/api/seller/reviews").json()
    assert rev_after["summary"]["unansweredCount"] == data["summary"]["unansweredCount"] - 1


def test_real_login_cookie_grants_seller_and_blocks_buyer(db_session: Session) -> None:
    ensure_seller_seed(db_session)
    seller_email = f"real-seller-{uuid4().hex[:8]}@example.com"
    buyer_email = f"real-buyer-{uuid4().hex[:8]}@example.com"
    password = f"Test-{uuid4().hex}"

    seller_user = User(email=seller_email, display_name="실제판매자")
    buyer_user = User(email=buyer_email, display_name="실제구매자")
    db_session.add_all([seller_user, buyer_user])
    db_session.flush()
    db_session.add_all(
        [
            AuthIdentity(
                user_id=seller_user.id,
                provider="email",
                password_hash=hash_password(password),
            ),
            AuthIdentity(
                user_id=buyer_user.id,
                provider="email",
                password_hash=hash_password(password),
            ),
            SellerStore(user_id=seller_user.id, store_name="실제 인증 테스트 스토어"),
        ]
    )
    db_session.flush()

    def _override_get_db() -> Iterator[Session]:
        yield db_session

    app.dependency_overrides[get_db] = _override_get_db
    try:
        headers = {"Origin": "http://localhost:3000"}
        with TestClient(app) as seller_client:
            login_res = seller_client.post(
                "/api/auth/login",
                json={"email": seller_email, "password": password},
                headers=headers,
            )
            assert login_res.status_code == 200
            access_res = seller_client.get("/api/seller/access")
            assert access_res.status_code == 200
            assert access_res.json()["storeName"] == "실제 인증 테스트 스토어"
            assert seller_client.get("/api/seller/dashboard").status_code == 200

        with TestClient(app) as buyer_client:
            login_res = buyer_client.post(
                "/api/auth/login",
                json={"email": buyer_email, "password": password},
                headers=headers,
            )
            assert login_res.status_code == 200
            assert buyer_client.get("/api/seller/access").status_code == 403
            assert buyer_client.get("/api/seller/dashboard").status_code == 403
    finally:
        app.dependency_overrides.clear()


def test_publish_uses_official_save_ingredients_and_clears_stale(
    client: TestClient, db_session: Session
) -> None:
    payload = {
        "name": "원료 파싱 검증 간식",
        "brand": "도그아이",
        "category": "snack",
        "categoryDetail": "트릿",
        "price": 12000,
        "imageUrl": "/home/prod-jogong.png",
        "rawIngredients": "치킨, 채소, 정제소금, 밀크씨슬, 영양제",
        "tags": [],
        "sizes": [],
        "options": [{"name": "100g", "extraPrice": 0, "stock": 5, "sortOrder": 1}],
        "searchKeywords": [],
        "noticeInfo": {
            "origin": "대한민국",
            "manufacturer": "도그아이",
            "expirationDate": "제조일로부터 12개월",
            "storageMethod": "서늘한 곳",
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
    created = client.post("/api/seller/products", json=payload)
    assert created.status_code == 201
    product_id = UUID(created.json()["productId"])

    codes = {
        row.ingredient_code
        for row in db_session.scalars(
            select(ProductIngredient).where(ProductIngredient.product_id == product_id)
        ).all()
    }
    assert "chicken" in codes
    assert "beef" not in codes
    assert "wheat" not in codes
    assert "lamb" not in codes

    updated_payload = {**payload, "rawIngredients": "연어 100%"}
    updated = client.put(f"/api/seller/products/{product_id}", json=updated_payload)
    assert updated.status_code == 200
    codes_after = {
        row.ingredient_code
        for row in db_session.scalars(
            select(ProductIngredient).where(ProductIngredient.product_id == product_id)
        ).all()
        if row.ingredient_code is not None
    }
    assert codes_after == {"salmon"}


def test_size_below_min_cm_returns_400_not_500(
    client: TestClient, db_session: Session
) -> None:
    dash = client.get("/api/seller/dashboard").json()
    harness = next(p for p in dash["products"] if "하네스" in p["name"])
    product_id = UUID(harness["productId"])
    detail = client.get(f"/api/seller/products/{product_id}").json()
    size_row = db_session.scalar(
        select(ProductSize).where(
            ProductSize.product_id == product_id,
            ProductSize.size_label == detail["sizes"][0]["sizeLabel"],
        )
    )
    assert size_row is not None
    size_row.neck_min_cm = 30.0
    size_row.neck_cm = 35.0
    db_session.flush()

    bad_sizes = [dict(s) for s in detail["sizes"]]
    bad_sizes[0]["neckCm"] = 25.0
    update_payload = {
        "name": detail["name"],
        "brand": detail["brand"],
        "category": detail["category"],
        "categoryDetail": detail["categoryDetail"],
        "price": detail["price"],
        "imageUrl": detail["imageUrl"],
        "rawIngredients": detail["rawIngredients"],
        "rawMaterials": detail["rawMaterials"],
        "tags": detail["tags"],
        "description": detail["description"],
        "isStretchy": detail["isStretchy"],
        "sizeMeasureType": detail["sizeMeasureType"],
        "sizes": bad_sizes,
        "options": detail["options"],
        "specCells": detail["specCells"],
        "searchKeywords": detail["searchKeywords"],
        "noticeInfo": detail["noticeInfo"],
        "shippingPolicy": detail["shippingPolicy"],
        "action": "publish",
    }
    res = client.put(f"/api/seller/products/{product_id}", json=update_payload)
    assert res.status_code == 400
    assert "neck_min_cm" in res.json()["detail"]
