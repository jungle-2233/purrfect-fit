# ruff: noqa: S105, S106, S107
from uuid import uuid4

import pytest
from fastapi.testclient import TestClient

from app.auth import rate_limit
from app.core.db import get_db
from app.main import app

PASSWORD = "strongpass123"


@pytest.fixture
def clock(monkeypatch):
    now = [1000.0]
    monkeypatch.setattr(rate_limit, "monotonic", lambda: now[0])
    return now


@pytest.fixture
def connect(db, monkeypatch):
    monkeypatch.setattr("app.core.config.settings.cookie_secure", False)
    app.dependency_overrides[get_db] = lambda: db
    yield lambda ip: TestClient(app, client=(ip, 1))
    app.dependency_overrides.clear()


def signup(api, email):
    return api.post(
        "/api/auth/signup",
        json={
            "displayName": "보호자",
            "email": email,
            "password": PASSWORD,
            "agreedTerms": True,
            "agreedPrivacy": True,
        },
    )


def login(api, email, password="wrongpass123"):
    return api.post("/api/auth/login", json={"email": email, "password": password})


def test_five_wrong_passwords_block_only_that_address_and_email(connect, clock):
    api, email = connect("1.1.1.1"), f"{uuid4()}@example.com"
    assert signup(api, email).status_code == 201
    assert [login(api, email).status_code for _ in range(5)] == [401] * 5

    clock[0] += 60
    blocked = login(api, f" {email.upper()} ", PASSWORD)
    assert blocked.status_code == 429
    assert blocked.headers["Retry-After"] == "540"
    assert "9분 뒤에" in blocked.json()["detail"]

    assert login(api, f"{uuid4()}@example.com").status_code == 401
    assert login(connect("2.2.2.2"), email, PASSWORD).status_code == 200

    clock[0] += 540
    assert login(api, email, PASSWORD).status_code == 200


def test_success_and_old_failures_are_not_counted(connect, clock):
    api, email = connect("1.1.1.1"), f"{uuid4()}@example.com"
    signup(api, email)
    for _ in range(2):
        assert [login(api, email).status_code for _ in range(4)] == [401] * 4
        assert login(api, email, PASSWORD).status_code == 200
    for _ in range(4):
        login(api, email)
    clock[0] += 600
    assert [login(api, email).status_code for _ in range(5)] == [401] * 5


def test_signup_is_limited_per_address(connect, clock):
    api, email = connect("1.1.1.1"), f"{uuid4()}@example.com"
    assert signup(api, email).status_code == 201
    assert [signup(api, email).status_code for _ in range(19)] == [409] * 19
    assert signup(api, email).status_code == 429
    assert signup(connect("2.2.2.2"), email).status_code == 409
    clock[0] += 600
    assert signup(api, email).status_code == 409


def test_old_keys_are_swept(clock, monkeypatch):
    monkeypatch.setattr(rate_limit, "SWEEP_SIZE", 2)
    limit = rate_limit.RateLimit(5, "")
    limit.take("a")
    limit.take("b")
    clock[0] += 600
    limit.take("c")
    assert list(limit._times) == ["c"]
