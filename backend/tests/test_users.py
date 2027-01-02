# ruff: noqa: S105, S106
from collections.abc import Iterator
from concurrent.futures import ThreadPoolExecutor
from uuid import uuid4

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import delete, select
from sqlalchemy.orm import Session

from app.core.db import engine
from app.main import app
from app.users.models import User, UserAddress, UserConsent

URL = "/api/users/me"
EMAIL = "member@users.test"
PASSWORD = "strongpass123"
NEW_PASSWORD = "newpass456!"


def test_address_book(member):
    user_id = member.get("/api/auth/me").json()["userId"]
    path = URL + "/addresses"
    params = {"expectedUserId": user_id}
    data = {
        "recipientName": "테스트",
        "phone": "010-1234-5678",
        "postalCode": "01234",
        "address": "서울시 예시로 10",
        "addressDetail": "101호",
        "label": "집",
    }
    location = path + "/default/location"
    assert member.get(location, params=params).json() is None
    assert member.get(path, params={"expectedUserId": str(uuid4())}).status_code == 409
    assert member.post(path, params=params, json={**data, "phone": "123"}).status_code == 422
    first = member.post(path, params=params, json=data)
    assert first.status_code == 201
    assert first.json()["isDefault"] and first.json()["phone"] == "01012345678"
    assert member.get(location, params=params).json() == {"address": data["address"]}
    second = member.post(path, params=params, json={**data, "label": "회사"}).json()
    assert not second["isDefault"]
    second_path = path + "/" + second["addressId"]
    assert (
        member.patch(
            second_path, params=params, json={**data, "address": "서울시 예시로 20"}
        ).status_code
        == 204
    )
    assert member.patch(second_path + "/default", params=params).status_code == 204
    assert member.get(location, params=params).json() == {"address": "서울시 예시로 20"}
    rows = member.get(path, params=params)
    assert rows.headers["cache-control"] == "no-store"
    assert [row["isDefault"] for row in rows.json()] == [True, False]
    assert member.delete(second_path, params=params).status_code == 204
    assert member.get(location, params=params).json() == {"address": data["address"]}
    assert member.delete(path + "/" + first.json()["addressId"], params=params).status_code == 204
    assert member.get(location, params=params).json() is None


def test_address_isolation(member):
    path = URL + "/addresses"
    params = {"expectedUserId": member.get("/api/auth/me").json()["userId"]}
    data = {
        "recipientName": "테스트",
        "phone": "01012345678",
        "postalCode": "01234",
        "address": "서울시 예시로 10",
    }
    with Session(engine) as db:
        other = User(email=f"{uuid4()}@example.com", display_name="다른 회원")
        db.add(other)
        db.flush()
        row = UserAddress(
            user_id=other.id,
            recipient_name="다른 회원",
            phone="01012345678",
            postal_code="01234",
            address="서울시 예시로 11",
            is_default=True,
        )
        db.add(row)
        db.commit()
        try:
            target = path + "/" + str(row.id)
            assert member.get(path, params=params).json() == []
            assert member.get(path + "/default/location", params=params).json() is None
            assert member.patch(target, params=params, json=data).status_code == 404
            assert member.patch(target + "/default", params=params).status_code == 404
            assert member.delete(target, params=params).status_code == 404
        finally:
            db.delete(other)
            db.commit()


def test_address_limit(member):
    params = {"expectedUserId": member.get("/api/auth/me").json()["userId"]}
    path = URL + "/addresses"

    def register(index):
        data = {
            "recipientName": "테스트",
            "phone": "01012345678",
            "postalCode": "01234",
            "address": f"서울시 예시로 {index + 1}",
        }
        result = member.post(path, params=params, json=data)
        return result.status_code

    with ThreadPoolExecutor(max_workers=3) as pool:
        assert sorted(pool.map(register, range(11))) == [201] * 10 + [409]
    rows = member.get(path, params=params).json()
    assert len(rows) == 10
    assert sum(row["isDefault"] for row in rows) == 1


@pytest.fixture
def member() -> Iterator[TestClient]:
    """마케팅에 동의하지 않고 가입한 회원. 동의 시각이 서로 달라야 해서 실제로 저장하고 지운다."""
    with TestClient(app) as client:
        try:
            response = client.post(
                "/api/auth/signup",
                json={
                    "displayName": "처음 이름",
                    "email": EMAIL,
                    "password": PASSWORD,
                    "agreedTerms": True,
                    "agreedPrivacy": True,
                },
            )
            assert response.status_code == 201
            # COOKIE_SECURE 설정과 상관없이 http 테스트 주소에 로그인 쿠키를 보낸다
            token = response.cookies["purrfect_access"]
            client.headers["Authorization"] = f"Bearer {token}"
            yield client
        finally:
            with Session(engine) as db:
                db.execute(delete(User).where(User.email == EMAIL))
                db.commit()


def marketing_history() -> list[bool]:
    with Session(engine) as db:
        return list(
            db.scalars(
                select(UserConsent.agreed)
                .join(User)
                .where(User.email == EMAIL, UserConsent.consent_type == "marketing")
                .order_by(UserConsent.created_at)
            )
        )


def test_update_name_only(member: TestClient):
    body = member.patch(URL, json={"displayName": "  새 이름  "}).json()
    assert body["displayName"] == "새 이름"
    assert body["email"] == EMAIL
    assert member.get("/api/auth/me").json() == body
    assert marketing_history() == [False]


def test_marketing_change_adds_history_only_when_different(member: TestClient):
    for agreed in (False, True, True, False):
        body = member.patch(URL, json={"marketingOptIn": agreed}).json()
        assert body["marketingOptIn"] is agreed
        assert body["displayName"] == "처음 이름"
        assert member.get("/api/auth/me").json() == body
    assert marketing_history() == [False, True, False]


@pytest.mark.parametrize(
    "data",
    [
        {"displayName": ""},
        {"displayName": "   "},
        {"displayName": "가" * 61},
        {"displayName": None},
        {"marketingOptIn": None},
        {"displayName": "새 이름", "email": "new@users.test"},
    ],
)
def test_invalid_values_change_nothing(member: TestClient, data: dict[str, object]):
    assert member.patch(URL, json=data).status_code == 422
    assert member.get("/api/auth/me").json()["displayName"] == "처음 이름"


def test_name_of_60_letters_is_allowed(member: TestClient):
    assert member.patch(URL, json={"displayName": "가" * 60}).status_code == 200


def test_login_and_allowed_origin_are_required(member: TestClient):
    data = {"displayName": "새 이름"}
    origin = {"Origin": "https://evil.example"}
    assert member.patch(URL, json=data, headers=origin).status_code == 403
    assert TestClient(app).patch(URL, json=data).status_code == 401
    # 로그아웃한 뒤에는 아직 만료되지 않은 토큰으로도 고칠 수 없다
    assert member.post("/api/auth/logout-all").status_code == 200
    assert member.patch(URL, json=data).status_code == 401


def login(password: str):
    return TestClient(app).post("/api/auth/login", json={"email": EMAIL, "password": password})


def test_change_password_logs_out_only_other_devices(member: TestClient):
    other_token = login(PASSWORD).cookies["purrfect_access"]
    other = TestClient(app, headers={"Authorization": f"Bearer {other_token}"})
    assert other.get("/api/auth/me").status_code == 200

    data = {"currentPassword": PASSWORD, "newPassword": NEW_PASSWORD}
    assert member.post(f"{URL}/password", json=data).status_code == 204

    assert member.get("/api/auth/me").status_code == 200
    assert other.get("/api/auth/me").status_code == 401
    assert login(PASSWORD).status_code == 401
    assert login(NEW_PASSWORD).status_code == 200


@pytest.mark.parametrize(
    ("current", "new", "status"),
    [("wrongpass123", NEW_PASSWORD, 400), (PASSWORD, "short12", 422), (PASSWORD, "a" * 129, 422)],
)
def test_wrong_password_change_keeps_old_password(
    member: TestClient, current: str, new: str, status: int
):
    data = {"currentPassword": current, "newPassword": new}
    assert member.post(f"{URL}/password", json=data).status_code == status
    assert login(PASSWORD).status_code == 200


def test_password_change_requires_login_and_allowed_origin(member: TestClient):
    data = {"currentPassword": PASSWORD, "newPassword": NEW_PASSWORD}
    origin = {"Origin": "https://evil.example"}
    assert member.post(f"{URL}/password", json=data, headers=origin).status_code == 403
    assert TestClient(app).post(f"{URL}/password", json=data).status_code == 401
    assert login(PASSWORD).status_code == 200
