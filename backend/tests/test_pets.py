from datetime import date, datetime, timedelta
from uuid import UUID, uuid4

import pytest

from app.pet_changes.agent.profile import age_months
from app.pets.models import Pet
from app.pets.schemas import PetRead
from app.pets.service import KST
from app.users.models import User

CHICKEN = {"code": "chicken", "name": "닭"}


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
        "images": [],
        "photosLockedUntil": None,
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


@pytest.mark.parametrize(
    ("birth_date", "is_estimated"),
    [("2023-05-01", False), ("2023-05-01", True), (None, False)],
    ids=["생일을 앎", "나이만 앎", "모름"],
)
def test_birth_date_is_saved_and_kept(client, birth_date, is_estimated):
    sent = {"birthDate": birth_date, "isBirthDateEstimated": is_estimated}
    pet = create(client, **sent)
    url = f"/api/pets/{pet['petId']}"
    client.patch(url, json={"weightKg": 4.2})
    saved = client.get(url).json()
    assert saved.items() >= sent.items()
    # 펫 에이전트에 넘기는 나이
    months = age_months(PetRead.model_validate(saved | {"images": []}))
    assert months is None if birth_date is None else months > 0


def test_clearing_birth_date_clears_estimated(client):
    pet = create(client, birthDate="2023-05-01", isBirthDateEstimated=True)
    changed = client.patch(f"/api/pets/{pet['petId']}", json={"birthDate": None}).json()
    assert (changed["birthDate"], changed["isBirthDateEstimated"]) == (None, False)


def test_birth_date_can_be_today_but_not_tomorrow(client):
    today = datetime.now(KST).date()
    pet = create(client, birthDate=str(today))
    tomorrow = {"birthDate": str(today + timedelta(days=1))}
    assert client.post("/api/pets", json={"name": "보리", **tomorrow}).status_code == 422
    assert client.patch(f"/api/pets/{pet['petId']}", json=tomorrow).status_code == 422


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
