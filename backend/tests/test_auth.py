# ruff: noqa: S105, S106, S107
from collections.abc import Iterator
from datetime import UTC, datetime, timedelta
from uuid import UUID

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import delete, select, update
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.auth.dependencies import ACCESS_COOKIE_NAME, REFRESH_COOKIE_NAME
from app.auth.security import hash_token
from app.core.config import Settings
from app.core.db import engine, get_db
from app.main import app
from app.users.models import AuthIdentity, AuthSession, User, UserConsent

ALLOWED_ORIGIN = "http://localhost:3000"


@pytest.fixture
def db_session() -> Iterator[Session]:
    with Session(engine) as session:
        yield session


@pytest.fixture(autouse=True)
def cleanup_auth_users(db_session: Session):
    yield
    db_session.rollback()
    db_session.execute(delete(User).where(User.email.like("%@auth.test")))
    db_session.commit()


@pytest.fixture
def client() -> Iterator[TestClient]:
    def override_get_db() -> Iterator[Session]:
        with Session(engine) as session:
            yield session

    app.dependency_overrides[get_db] = override_get_db
    try:
        with TestClient(app) as test_client:
            yield test_client
    finally:
        app.dependency_overrides.clear()


def _signup_payload(
    *,
    email: str = "kim@auth.test",
    password: str = "strongpass123",
    display_name: str = "김보호자",
    agreed_terms: bool = True,
    agreed_privacy: bool = True,
    marketing_opt_in: bool = True,
    remember_me: bool = False,
) -> dict[str, object]:
    return {
        "displayName": display_name,
        "email": email,
        "password": password,
        "agreedTerms": agreed_terms,
        "agreedPrivacy": agreed_privacy,
        "marketingOptIn": marketing_opt_in,
        "rememberMe": remember_me,
    }


def test_signup_creates_identity_consents_and_session(client: TestClient, db_session: Session):
    response = client.post(
        "/api/auth/signup",
        json=_signup_payload(),
        headers={"Origin": ALLOWED_ORIGIN},
    )
    assert response.status_code == 201
    body = response.json()
    assert body["email"] == "kim@auth.test"
    assert body["displayName"] == "김보호자"
    assert body["marketingOptIn"] is True
    assert ACCESS_COOKIE_NAME in response.cookies
    assert REFRESH_COOKIE_NAME in response.cookies

    user_id = UUID(body["userId"])
    identity = db_session.scalar(select(AuthIdentity).where(AuthIdentity.user_id == user_id))
    assert identity is not None
    assert identity.provider == "email"
    assert identity.provider_subject is None
    assert identity.password_hash is not None
    assert identity.password_hash != "strongpass123"

    consents = db_session.scalars(select(UserConsent).where(UserConsent.user_id == user_id)).all()
    assert {row.consent_type for row in consents} == {"terms", "privacy", "marketing"}
    assert len(consents) == 3

    auth_session = db_session.scalar(select(AuthSession).where(AuthSession.user_id == user_id))
    assert auth_session is not None
    assert auth_session.token_hash != response.cookies[REFRESH_COOKIE_NAME]


def test_signup_rejects_duplicate_email_ignoring_case(client: TestClient):
    first = client.post("/api/auth/signup", json=_signup_payload(email="dup@auth.test"))
    assert first.status_code == 201

    second = client.post("/api/auth/signup", json=_signup_payload(email="DUP@auth.test"))
    assert second.status_code == 409


def test_email_saved_with_capitals_is_still_found(client: TestClient, db_session: Session):
    client.post("/api/auth/signup", json=_signup_payload())
    # 가입 화면을 거치지 않고 넣은 회원은 대문자가 남아 있을 수 있다
    db_session.execute(
        update(User).where(User.email == "kim@auth.test").values(email="Kim@auth.test")
    )
    db_session.commit()

    login = {"email": " KIM@auth.test ", "password": "strongpass123", "rememberMe": False}
    assert client.post("/api/auth/login", json=login).status_code == 200
    assert client.post("/api/auth/signup", json=_signup_payload()).status_code == 409


def test_signup_validation_errors(client: TestClient):
    missing_terms = client.post("/api/auth/signup", json=_signup_payload(agreed_terms=False))
    assert missing_terms.status_code == 400

    short_pw = client.post("/api/auth/signup", json=_signup_payload(password="1234567"))
    assert short_pw.status_code == 422

    bad_email = client.post("/api/auth/signup", json=_signup_payload(email="not-an-email"))
    assert bad_email.status_code == 400


def test_login_and_me_flow(client: TestClient):
    client.post("/api/auth/signup", json=_signup_payload(email="login@auth.test"))
    client.post("/api/auth/logout")

    wrong_pw = client.post(
        "/api/auth/login",
        json={"email": "login@auth.test", "password": "wrongpassword"},
    )
    unknown_email = client.post(
        "/api/auth/login",
        json={"email": "nobody@auth.test", "password": "wrongpassword"},
    )
    assert wrong_pw.status_code == 401
    assert unknown_email.status_code == 401
    assert wrong_pw.json()["detail"] == unknown_email.json()["detail"]

    ok = client.post(
        "/api/auth/login",
        json={"email": "login@auth.test", "password": "strongpass123", "rememberMe": True},
    )
    assert ok.status_code == 200

    me = client.get("/api/auth/me")
    assert me.status_code == 200
    assert me.json()["email"] == "login@auth.test"


def test_refresh_rotation_and_reuse_detection(client: TestClient, db_session: Session):
    signup_res = client.post("/api/auth/signup", json=_signup_payload(email="rotate@auth.test"))
    assert signup_res.status_code == 201
    old_refresh = signup_res.cookies[REFRESH_COOKIE_NAME]

    rotated = client.post("/api/auth/refresh")
    assert rotated.status_code == 200
    new_refresh = rotated.cookies[REFRESH_COOKIE_NAME]
    assert new_refresh != old_refresh

    # 유예 구간(10초 이내) 재사용은 family와 최신 쿠키를 모두 유지한 채 401만 반환한다.
    client.cookies.clear()
    within_grace = client.post(
        "/api/auth/refresh",
        headers={"Cookie": f"{REFRESH_COOKIE_NAME}={old_refresh}"},
    )
    assert within_grace.status_code == 401
    assert within_grace.headers.get_list("set-cookie") == []

    still_valid = client.post(
        "/api/auth/refresh",
        headers={"Cookie": f"{REFRESH_COOKIE_NAME}={new_refresh}"},
    )
    assert still_valid.status_code == 200
    latest_refresh = still_valid.cookies[REFRESH_COOKIE_NAME]

    # 유예 구간이 지난 뒤 교체된 토큰 재사용은 탈취로 간주해 family 폐기 + 쿠키 삭제한다.
    old_session = db_session.scalar(
        select(AuthSession).where(AuthSession.token_hash == hash_token(old_refresh))
    )
    assert old_session is not None
    old_session.revoked_at = datetime.now(UTC) - timedelta(seconds=30)
    db_session.commit()

    client.cookies.clear()
    reused = client.post(
        "/api/auth/refresh",
        headers={"Cookie": f"{REFRESH_COOKIE_NAME}={old_refresh}"},
    )
    assert reused.status_code == 401
    set_cookie_headers = " ".join(reused.headers.get_list("set-cookie"))
    assert ACCESS_COOKIE_NAME in set_cookie_headers
    assert REFRESH_COOKIE_NAME in set_cookie_headers
    assert "Max-Age=0" in set_cookie_headers

    after_reuse = client.post(
        "/api/auth/refresh",
        headers={"Cookie": f"{REFRESH_COOKIE_NAME}={latest_refresh}"},
    )
    assert after_reuse.status_code == 401


def test_production_settings_reject_insecure_jwt_secret():
    with pytest.raises(ValueError, match="JWT_SECRET_KEY"):
        Settings(
            database_url="postgresql+psycopg://x:x@localhost:5432/x",
            cookie_secure=True,
        )

    with pytest.raises(ValueError, match="JWT_SECRET_KEY"):
        Settings(
            database_url="postgresql+psycopg://x:x@localhost:5432/x",
            cookie_secure=True,
            jwt_secret_key="too-short",
        )


def test_logout_all_invalidates_other_device_immediately(db_session: Session):
    def override_get_db() -> Iterator[Session]:
        with Session(engine) as session:
            yield session

    app.dependency_overrides[get_db] = override_get_db
    try:
        with TestClient(app) as device_a, TestClient(app) as device_b:
            device_a.post("/api/auth/signup", json=_signup_payload(email="multi@auth.test"))
            device_b.post(
                "/api/auth/login",
                json={"email": "multi@auth.test", "password": "strongpass123"},
            )
            assert device_a.get("/api/auth/me").status_code == 200
            assert device_b.get("/api/auth/me").status_code == 200

            assert device_a.post("/api/auth/logout-all").status_code == 200
            assert device_a.get("/api/auth/me").status_code == 401
            assert device_b.get("/api/auth/me").status_code == 401

            user = db_session.scalar(select(User).where(User.email == "multi@auth.test"))
            assert user is not None
            assert user.token_version == 1
    finally:
        app.dependency_overrides.clear()


@pytest.mark.parametrize("how", ["logout-all", "password"])
def test_closed_device_can_read_but_not_write(client: TestClient, real_session, how: str):
    signed_up = client.post("/api/auth/signup", json=_signup_payload())
    old = {"Authorization": f"Bearer {signed_up.cookies[ACCESS_COOKIE_NAME]}"}
    old_refresh = signed_up.cookies[REFRESH_COOKIE_NAME]
    empty: dict[str, str] = {}  # 통과하면 저장하기 전에 422로 끝나 반려견이 남지 않는다
    client.cookies.clear()
    assert client.post("/api/pets", json=empty, headers=old).status_code == 422

    login = {"email": "kim@auth.test", "password": "strongpass123"}
    token = client.post("/api/auth/login", json=login).cookies[ACCESS_COOKIE_NAME]
    client.cookies.clear()
    now = {"Authorization": f"Bearer {token}"}
    if how == "password":
        body = {"currentPassword": "strongpass123", "newPassword": "newstrongpass456"}
        assert client.post("/api/users/me/password", json=body, headers=now).status_code == 204
        assert client.post("/api/pets", json=empty, headers=now).status_code == 422
    else:
        assert client.post("/api/auth/logout-all", headers=now).status_code == 200

    assert client.post("/api/pets", json=empty, headers=old).status_code == 401
    assert client.get("/api/pets", headers=old).status_code == 200
    client.cookies.set(REFRESH_COOKIE_NAME, old_refresh)
    assert client.post("/api/auth/refresh").status_code == 401


def test_csrf_origin_check_blocks_unknown_origin(client: TestClient):
    res = client.post(
        "/api/auth/login",
        json={"email": "x@auth.test", "password": "password123"},
        headers={"Origin": "https://evil.example"},
    )
    assert res.status_code == 403


def test_check_needs_login(client: TestClient):
    """배포 서버의 Caddy는 이 답이 2xx일 때만 3D 강아지 서버로 넘긴다."""
    assert client.get("/api/auth/check").status_code == 401
    client.cookies.set("purrfect_access", "broken")
    assert client.get("/api/auth/check").status_code == 401
    client.cookies.clear()
    client.post("/api/auth/signup", json=_signup_payload())
    res = client.get("/api/auth/check")
    assert res.status_code == 204
    assert res.content == b""


def test_auth_identity_constraints(db_session: Session):
    user = User(email="constraint@auth.test", display_name="제약테스트")
    db_session.add(user)
    db_session.flush()

    with pytest.raises(IntegrityError):
        db_session.add(
            AuthIdentity(
                user_id=user.id,
                provider="email",
                provider_subject=None,
                password_hash=None,
            )
        )
        db_session.flush()
    db_session.rollback()

    user = User(email="constraint2@auth.test", display_name="제약테스트2")
    db_session.add(user)
    db_session.flush()

    with pytest.raises(IntegrityError):
        db_session.add(
            AuthIdentity(
                user_id=user.id,
                provider="kakao",
                provider_subject=None,
                password_hash=None,
            )
        )
        db_session.flush()
    db_session.rollback()
