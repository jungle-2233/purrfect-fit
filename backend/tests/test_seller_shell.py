from collections.abc import Iterator
from datetime import UTC, datetime, timedelta
from uuid import uuid4

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.auth.security import hash_password
from app.core.config import settings
from app.core.db import engine, get_db
from app.core.images import build_public_image_url
from app.main import app
from app.orders.models import Order, OrderItem
from app.products.models import Product, ProductOption
from app.seller.models import SellerAiInspection, SellerProductConfig, SellerStore
from app.seller.seed import ensure_seller_seed
from app.seller.service import get_seller_dashboard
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


def _create_user_with_email(db: Session, password: str) -> User:
    user = User(email=f"seller-shell-{uuid4().hex[:8]}@example.com", display_name="테스트")
    db.add(user)
    db.flush()
    db.add(
        AuthIdentity(
            user_id=user.id,
            provider="email",
            password_hash=hash_password(password),
        )
    )
    db.flush()
    return user


def _login(client: TestClient, email: str, password: str) -> None:
    res = client.post(
        "/api/auth/login",
        json={"email": email, "password": password},
        headers={"Origin": "http://localhost:3000"},
    )
    assert res.status_code == 200


def test_seller_access_401_403_and_200_with_real_login(db_session: Session) -> None:
    ensure_seller_seed(db_session)
    password = f"Pw-{uuid4().hex}"
    seller_user = _create_user_with_email(db_session, password)
    buyer_user = _create_user_with_email(db_session, password)
    store = SellerStore(user_id=seller_user.id, store_name="실제 인증 스토어")
    db_session.add(store)
    db_session.flush()

    def _override_get_db() -> Iterator[Session]:
        yield db_session

    app.dependency_overrides[get_db] = _override_get_db
    try:
        with TestClient(app) as anon_client:
            assert anon_client.get("/api/seller/access").status_code == 401
            assert anon_client.get("/api/seller/dashboard").status_code == 401

        with TestClient(app) as buyer_client:
            _login(buyer_client, buyer_user.email, password)
            assert buyer_client.get("/api/seller/access").status_code == 403
            assert buyer_client.get("/api/seller/dashboard").status_code == 403

        with TestClient(app) as seller_client:
            _login(seller_client, seller_user.email, password)
            access_res = seller_client.get("/api/seller/access")
            assert access_res.status_code == 200
            assert access_res.json() == {
                "status": "ok",
                "storeId": str(store.id),
                "storeName": "실제 인증 스토어",
                "isHospitalWaiting": False,
            }
            dash_res = seller_client.get("/api/seller/dashboard")
            assert dash_res.status_code == 200
            dash = dash_res.json()
            assert dash["store"]["storeId"] == str(store.id)
            assert dash["products"] == []
            assert dash["urgentRequests"] == []
            assert dash["badges"] == {
                "pendingOrders": 0,
                "preparingOrders": 0,
                "pendingQna": 0,
                "unansweredReviews": 0,
                "pendingInspections": 0,
                "fitCorrections": 0,
            }
    finally:
        app.dependency_overrides.clear()


def test_seeded_seller_dashboard_and_store_isolation(db_session: Session) -> None:
    ensure_seller_seed(db_session)
    seeded_store = db_session.scalar(select(SellerStore).limit(1))
    assert seeded_store is not None
    assert seeded_store.user_id is not None

    password = f"Pw-{uuid4().hex}"
    identity = db_session.scalar(
        select(AuthIdentity).where(
            AuthIdentity.user_id == seeded_store.user_id,
            AuthIdentity.provider == "email",
        )
    )
    if identity is None:
        db_session.add(
            AuthIdentity(
                user_id=seeded_store.user_id,
                provider="email",
                password_hash=hash_password(password),
            )
        )
    else:
        identity.password_hash = hash_password(password)
    seeded_user = db_session.get(User, seeded_store.user_id)
    assert seeded_user is not None

    other_user = _create_user_with_email(db_session, password)
    db_session.add(SellerStore(user_id=other_user.id, store_name="다른 스토어"))
    db_session.flush()

    def _override_get_db() -> Iterator[Session]:
        yield db_session

    app.dependency_overrides[get_db] = _override_get_db
    try:
        with TestClient(app) as client_a:
            _login(client_a, seeded_user.email, password)
            dash_a = client_a.get("/api/seller/dashboard").json()
            assert dash_a["store"]["storeName"] == seeded_store.store_name
            assert len(dash_a["products"]) >= 4
            assert dash_a["badges"]["pendingOrders"] >= 2

        with TestClient(app) as client_b:
            _login(client_b, other_user.email, password)
            dash_b = client_b.get("/api/seller/dashboard").json()
            assert dash_b["products"] == []
            assert dash_b["urgentRequests"] == []
            assert dash_b["badges"]["pendingOrders"] == 0
    finally:
        app.dependency_overrides.clear()


def test_seed_refuses_preexisting_non_seller_demo_email(
    db_session: Session, monkeypatch: pytest.MonkeyPatch
) -> None:
    hijacked_email = f"hijack-{uuid4().hex[:8]}@example.com"
    monkeypatch.setattr("app.seller.seed.DEMO_SELLER_EMAIL", hijacked_email)
    db_session.add(User(email=hijacked_email, display_name="선점 일반계정"))
    db_session.flush()

    with pytest.raises(RuntimeError, match="일반 계정"):
        ensure_seller_seed(db_session)


def test_dashboard_names_ingredient_and_size_checks(db_session: Session) -> None:
    ensure_seller_seed(db_session)
    config = db_session.scalar(select(SellerProductConfig).limit(1))
    assert config is not None
    checks = [
        SellerAiInspection(
            product_id=config.product_id,
            inspection_type="ai_extract",
            target_field=field,
            evidence_summary="시험",
            status="pending",
        )
        for field in ("raw_ingredients", "chest_cm")
    ]
    db_session.add_all(checks)
    db_session.flush()
    requests = get_seller_dashboard(db_session, config.store_id).urgent_requests
    titles = {request.request_id: request.title for request in requests}
    assert [titles[check.id] for check in checks] == [
        "원료 확인 요청",
        "[공통] 상세 치수 확인 요청 (chest_cm)",
    ]


def test_dashboard_image_url_request_id_and_today_new_orders(
    db_session: Session, monkeypatch: pytest.MonkeyPatch
) -> None:
    ensure_seller_seed(db_session)
    seeded_store = db_session.scalar(
        select(SellerStore).where(SellerStore.store_name == "이렇개딱맞냥 공식 스토어")
    )
    assert seeded_store is not None
    seeded_dash = get_seller_dashboard(db_session, seeded_store.id).model_dump(by_alias=True)
    assert seeded_dash["urgentRequests"]
    assert "requestId" in seeded_dash["urgentRequests"][0]
    assert "id" not in seeded_dash["urgentRequests"][0]

    monkeypatch.setattr(settings, "image_base_url", "https://cdn.example.com/")
    assert build_public_image_url("products/vest/main.png") == (
        "https://cdn.example.com/products/vest/main.png"
    )
    assert build_public_image_url("/products/vest/main.png") == (
        "https://cdn.example.com/products/vest/main.png"
    )

    owner = _create_user_with_email(db_session, f"Pw-{uuid4().hex}")
    buyer = _create_user_with_email(db_session, f"Pw-{uuid4().hex}")
    store = SellerStore(user_id=owner.id, store_name="검증 스토어")
    product = Product(
        name="테스트 베스트",
        brand="도그아이",
        category="clothes",
        price=34000,
        s3_key="products/vest/main.png",
        description=[{"type": "image", "s3_key": "products/vest/detail.png"}],
    )
    db_session.add_all([store, product])
    db_session.flush()
    db_session.add(SellerProductConfig(product_id=product.id, store_id=store.id))
    option = ProductOption(product_id=product.id, name="M", stock=5, sort_order=1)
    db_session.add(option)
    db_session.flush()

    now_utc = datetime.now(UTC)
    today_order = Order(
        user_id=buyer.id,
        created_at=now_utc,
        subtotal=34000,
        shipping=0,
        total=34000,
        recipient_name="오늘구매",
        phone="010-0000-0001",
        postal_code="01234",
        address="서울",
        payment_method="card",
    )
    yesterday_order = Order(
        user_id=buyer.id,
        created_at=now_utc - timedelta(days=1),
        subtotal=34000,
        shipping=0,
        total=34000,
        recipient_name="어제구매",
        phone="010-0000-0002",
        postal_code="01234",
        address="서울",
        payment_method="card",
    )
    db_session.add_all([today_order, yesterday_order])
    db_session.flush()
    db_session.add_all(
        [
            OrderItem(
                order_id=today_order.id,
                product_id=product.id,
                option_id=option.id,
                name="테스트 베스트",
                option="M",
                quantity=1,
                unit_price=34000,
                status="new",
            ),
            OrderItem(
                order_id=yesterday_order.id,
                product_id=product.id,
                option_id=option.id,
                name="테스트 베스트",
                option="M",
                quantity=1,
                unit_price=34000,
                status="new",
            ),
        ]
    )
    db_session.flush()

    dash = get_seller_dashboard(db_session, store.id)
    assert dash.products[0].image_url == "https://cdn.example.com/products/vest/main.png"
    assert dash.badges.pending_orders == 2
    assert dash.kpis.today_new_orders == 1


def test_seed_uses_s3_keys_in_description_blocks() -> None:
    from pathlib import Path

    seed_source = Path(__file__).resolve().parents[1] / "app" / "seller" / "seed.py"
    text = seed_source.read_text(encoding="utf-8")
    assert '"imageUrl"' not in text
    assert text.count('"s3_key": "products/') == 4


def test_dashboard_sale_status_preserves_pending_review_and_marks_empty_on_sale_sold_out(
    db_session: Session,
) -> None:
    ensure_seller_seed(db_session)
    owner = _create_user_with_email(db_session, f"Pw-{uuid4().hex}")
    store = SellerStore(user_id=owner.id, store_name="품절 검증 스토어")
    pending_prod = Product(
        name="검수 대기 상품",
        brand="테스트",
        category="clothes",
        price=20000,
        s3_key="products/pending/main.png",
        is_active=False,
    )
    empty_stock_on_sale = Product(
        name="재고 0 판매중 상품",
        brand="테스트",
        category="clothes",
        price=25000,
        s3_key="products/empty/main.png",
        is_active=True,
    )
    db_session.add_all([store, pending_prod, empty_stock_on_sale])
    db_session.flush()
    db_session.add_all(
        [
            SellerProductConfig(
                product_id=pending_prod.id,
                store_id=store.id,
                sale_status="pending_review",
            ),
            SellerProductConfig(
                product_id=empty_stock_on_sale.id,
                store_id=store.id,
                sale_status="on_sale",
            ),
        ]
    )
    db_session.flush()

    dash = get_seller_dashboard(db_session, store.id)
    by_id = {item.product_id: item for item in dash.products}
    assert by_id[pending_prod.id].sale_status == "pending_review"
    assert by_id[empty_stock_on_sale.id].sale_status == "sold_out"

    # 시드에서 pending_review 상품(vest)이 is_active=False로 유지되는지 정적 검증
    from pathlib import Path

    seed_source = Path(__file__).resolve().parents[1] / "app" / "seller" / "seed.py"
    vest_block = seed_source.read_text(encoding="utf-8").split("# 2. 하네스", 1)[0]
    assert 's3_key="products/vest/main.png"' in vest_block
    assert "is_active=False" in vest_block
