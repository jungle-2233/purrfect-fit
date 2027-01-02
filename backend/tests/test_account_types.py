from uuid import uuid4

import pytest
from fastapi.testclient import TestClient

from app.core.db import get_db
from app.main import app


@pytest.fixture
def join(db):
    """가입하고 로그인한 브라우저를 만든다."""
    app.dependency_overrides[get_db] = lambda: db

    def signup(**values):
        api = TestClient(app, base_url="https://testserver")
        body = {
            "displayName": "회원",
            "email": f"{uuid4()}@example.com",
            "password": "password-1234",
            "agreedTerms": True,
            "agreedPrivacy": True,
        }
        reply = api.post("/api/auth/signup", json=body | values)
        api.headers["Authorization"] = f"Bearer {reply.cookies.get('purrfect_access')}"
        return api, reply

    yield signup
    app.dependency_overrides.clear()


def order():
    address = {"recipientName": "가", "phone": "01012345678", "postalCode": "12345"}
    item = {"productId": str(uuid4()), "optionId": str(uuid4()), "quantity": 1}
    return {
        "checkout": address | {"address": "서울 1", "paymentMethod": "간편결제"},
        "items": [item | {"expectedUnitPrice": 1000}],
        "idempotencyKey": str(uuid4()),
    }


def test_seller_resumes_store_after_login_and_cannot_buy(join):
    email = f"{uuid4()}@example.com"
    api, reply = join(email=email, accountType="seller")
    assert reply.json()["accountType"] == "seller"
    assert api.get("/api/seller/access").status_code == 403

    # 가게를 만들기 전에 나갔다가 다시 로그인해도 판매자다
    login = {"email": email, "password": "password-1234"}
    assert api.post("/api/auth/login", json=login).json()["accountType"] == "seller"
    me = api.get("/api/auth/me").json()
    assert me["accountType"] == "seller"
    renamed = api.patch("/api/users/me", json={"displayName": "새 이름"}).json()
    assert renamed["accountType"] == "seller"

    assert api.post("/api/pets", json={"name": "콩이"}).status_code == 403
    refused = api.post("/api/orders", json=order() | {"expectedUserId": me["userId"]})
    assert refused.status_code == 403, refused.text
    assert api.post("/api/seller/store", json={"name": "새 쇼핑몰"}).status_code == 204
    assert api.get("/api/seller/access").status_code == 200


def test_buyer_cannot_open_any_store(join):
    api, reply = join()
    assert reply.json()["accountType"] == "buyer"
    hospital = {"name": "병원", "vetName": "김수의", "licenseNumber": uuid4().hex[:20]}
    place = {"name": "살롱", "categories": ["grooming"]}
    assert api.post("/api/seller/store", json={"name": "가게"}).status_code == 403
    assert api.post("/api/seller/places", json=place).status_code == 403
    assert api.post("/api/seller/consults/hospital", json=hospital).status_code == 403
    assert api.post("/api/pets", json={"name": "콩이"}).status_code == 201


def test_signup_rejects_unknown_account_type(join):
    assert join(accountType="admin")[1].status_code == 422
