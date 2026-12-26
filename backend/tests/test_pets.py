from datetime import date, timedelta
from uuid import UUID, uuid4

import pytest
from fastapi.testclient import TestClient
from sqlalchemy.orm import Session

from app.auth.security import create_access_token
from app.codes.seed import sync_codes
from app.core.db import engine, get_db
from app.main import app
from app.pets.models import Pet
from app.products.models import IngredientAlias
from app.users.models import User

CHICKEN = {"code": "chicken", "name": "닭"}


@pytest.fixture
def db():
    # API가 commit해도 바깥 트랜잭션을 되돌려 내 DB에 테스트 값이 남지 않는다
    with engine.connect() as connection, connection.begin() as transaction:
        with Session(connection, join_transaction_mode="create_savepoint") as session:
            sync_codes(session)
            for alias, code in {
                "닭": "chicken",
                "닭고기": "chicken",
                "치킨": "chicken",
                "소": "beef",
            }.items():
                session.merge(IngredientAlias(alias=alias, ingredient_code=code))
            session.flush()
            yield session
        transaction.rollback()


@pytest.fixture
def client(db):
    user = User(email=f"{uuid4()}@example.com", display_name="테스트 보호자")
    db.add(user)
    db.commit()
    token = create_access_token(user_id=user.id, family_id=uuid4(), token_version=0)
    app.dependency_overrides[get_db] = lambda: db
    yield TestClient(app, headers={"Authorization": f"Bearer {token}"})
    app.dependency_overrides.clear()


def create(client, **values):
    response = client.post("/api/pets", json={"name": "콩이", **values})
    assert response.status_code == 201, response.text
    return response.json()


def test_unknown_values_stay_unknown(client):
    pet = create(client)
    assert pet == {
        "petId": pet["petId"],
        "name": "콩이",
        "breed": None,
        "birthDate": None,
        "isBirthDateEstimated": False,
        "gender": "unknown",
        "neuterStatus": "unknown",
        "weightKg": None,
        "neckCm": None,
        "chestCm": None,
        "backCm": None,
        "allergyStatus": "unknown",
        "allergies": [],
        "preferences": {"like": [], "dislike": []},
    }


def test_saved_pet_is_read_back(client):
    values = {
        "breed": "maltese",
        "birthDate": "2023-05-01",
        "isBirthDateEstimated": True,
        "chestCm": 38.5,
        "allergyStatus": "has",
        "allergies": [CHICKEN, {"code": None, "name": "캥거루"}],
        "preferences": {"like": ["부드러움"], "dislike": ["바스락거림"]},
    }
    pet = create(client, **values)
    assert pet.items() >= values.items()
    assert client.get(f"/api/pets/{pet['petId']}").json() == pet
    assert client.get("/api/pets").json() == [pet]


def test_patch_changes_only_sent_values(client):
    pet = create(client, chestCm=38, neckCm=24, allergyStatus="has", allergies=[CHICKEN])
    response = client.patch(f"/api/pets/{pet['petId']}", json={"chestCm": 40, "neckCm": None})
    assert response.json() == {**pet, "chestCm": 40, "neckCm": None}


def test_patch_replaces_and_clears_allergies(client):
    pet = create(client, allergyStatus="has", allergies=[CHICKEN])
    url = f"/api/pets/{pet['petId']}"
    beef = {"code": "beef", "name": "소"}
    assert client.patch(url, json={"allergies": [beef]}).json()["allergies"] == [beef]
    cleared = client.patch(url, json={"allergyStatus": "none", "allergies": []}).json()
    assert (cleared["allergyStatus"], cleared["allergies"]) == ("none", [])


@pytest.mark.parametrize("status", ["none", "unknown"])
def test_status_alone_does_not_erase_allergies(client, db, status):
    pet = create(client, allergyStatus="has", allergies=[CHICKEN])
    url = f"/api/pets/{pet['petId']}"
    response = client.patch(url, json={"allergyStatus": status})
    assert response.status_code == 422
    assert "닭" in response.json()["detail"]
    db.rollback()  # 실제 요청이 끝날 때처럼 저장하지 않은 값을 버린다
    assert client.get(url).json() == pet


def test_add_allergy_keeps_saved_ones(client):
    pet = create(client)
    url = f"/api/pets/{pet['petId']}/allergies"
    first = client.post(url, json={"name": "닭고기"})
    assert first.status_code == 201
    assert first.json()["allergyStatus"] == "has"
    client.post(url, json={"name": "소"})
    again = client.post(url, json={"code": "chicken", "name": "치킨"}).json()
    assert sorted(again["allergies"], key=lambda item: item["name"]) == [
        {"code": "chicken", "name": "닭고기"},
        {"code": "beef", "name": "소"},
    ]


def test_patch_finds_codes_by_name_and_merges_same_ingredients(client):
    pet = create(client)
    sent = [{"name": "캥거루"}, {"name": "닭 고기 30%"}, {"name": "치킨"}, {"name": "캥거 루"}]
    response = client.patch(
        f"/api/pets/{pet['petId']}", json={"allergyStatus": "has", "allergies": sent}
    )
    assert sorted(response.json()["allergies"], key=lambda item: item["name"]) == [
        {"code": "chicken", "name": "닭 고기 30%"},
        {"code": None, "name": "캥거루"},
    ]


def test_patch_keeps_the_other_preference(client, db):
    pet = create(client, preferences={"like": ["a"], "dislike": ["b"]})
    client.patch(f"/api/pets/{pet['petId']}", json={"preferences": {"like": ["c"]}})
    assert db.get(Pet, UUID(pet["petId"])).preferences == {"like": ["c"], "dislike": ["b"]}


@pytest.mark.parametrize(
    "wrong",
    [
        {"name": " "},
        {"name": None},
        {"chestCm": 0},
        {"gender": "boy"},
        {"breed": "말티즈"},
        {"birthDate": str(date.today() + timedelta(days=2))},
        {"allergyStatus": "has"},
        {"allergies": [CHICKEN]},
        {"allergyStatus": "has", "allergies": [{"code": "닭", "name": "닭"}]},
        {"allergyStatus": "has", "allergies": [{"code": "chicken", "name": "소"}]},
        {"backLengthCm": 27},
    ],
)
def test_wrong_values_are_rejected(client, wrong):
    pet = create(client)
    url = f"/api/pets/{pet['petId']}"
    assert client.post("/api/pets", json={"name": "보리", **wrong}).status_code == 422
    assert client.patch(url, json=wrong).status_code == 422


def test_only_three_pets(client):
    for _ in range(3):
        create(client)
    assert client.post("/api/pets", json={"name": "넷째"}).status_code == 409


def test_cannot_see_or_change_other_users_pet(client, db):
    other = User(email=f"{uuid4()}@example.com", display_name="다른 보호자")
    db.add(other)
    db.flush()
    pet = Pet(user_id=other.id, name="남의 강아지")
    db.add(pet)
    db.flush()
    assert client.get("/api/pets").json() == []
    assert client.get(f"/api/pets/{pet.id}").status_code == 404
    assert client.patch(f"/api/pets/{pet.id}", json={"name": "바꿈"}).status_code == 404
    assert client.post(f"/api/pets/{pet.id}/allergies", json=CHICKEN).status_code == 404
    assert pet.name == "남의 강아지"


def test_login_and_allowed_origin_are_required(client):
    url = "/api/pets"
    evil = {"Origin": "https://evil.example.com"}
    assert client.post(url, json={"name": "콩이"}, headers=evil).status_code == 403
    del client.headers["Authorization"]
    assert client.get(url).status_code == 401
    assert client.post(url, json={"name": "콩이"}).status_code == 401
