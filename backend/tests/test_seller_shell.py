from collections.abc import Iterator
from uuid import uuid4

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.auth.security import hash_password
from app.core.db import engine, get_db
from app.main import app
from app.seller.models import SellerStore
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
