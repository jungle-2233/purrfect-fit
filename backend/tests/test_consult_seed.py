from contextlib import nullcontext
from uuid import uuid4

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import select

from app.consults import seed, service
from app.consults.models import VetLicense
from app.consults.seed import seed_vets
from app.main import app
from app.places.models import Place
from app.places.search import list_nearby
from app.places.seed import demo_id
from app.seller.models import SellerStore
from app.users.models import User

PASSWORD = uuid4().hex


@pytest.fixture
def vets(monkeypatch):
    """내 DB에 이미 넣은 예시 병원과 겹치지 않게 번호와 이메일을 새로 만든다."""
    vets = {
        f"{uuid4()}": (f"{uuid4()}@purrfect.test", name, vet_name)
        for _, name, vet_name in seed.VETS.values()
    }
    monkeypatch.setattr(seed, "VETS", vets)
    return vets


@pytest.fixture
def store(db):
    """판매자 예시 데이터가 이미 있는 상태"""
    row = SellerStore(store_name="예시 스토어")
    db.add(row)
    db.flush()
    return row


def sign_in(email):
    api = TestClient(app, base_url="https://testserver")
    body = {"email": email, "password": PASSWORD}
    reply = api.post("/api/auth/login", json=body)
    assert reply.status_code == 200, reply.text
    return api


def test_whole_consult_with_seeded_vets(client, db, store, vets, monkeypatch):
    # AI에게 물을 때는 직접 DB 연결을 연다. 테스트 것으로 바꾼다
    monkeypatch.setattr(service, "Session", lambda _: nullcontext(db))
    seed_vets(db, PASSWORD)
    key_a, key_b = vets
    listed = {vet["placeId"] for vet in client.get("/api/consults/vets").json()}
    assert {str(demo_id(key_a)), str(demo_id(key_b))} <= listed
    client.put("/api/consults/regular-vet", json={"placeId": str(demo_id(key_a))})
    pet_id = client.post("/api/pets", json={"name": "콩이"}).json()["petId"]
    consult_id = str(uuid4())
    body = {"consultId": consult_id, "petId": pet_id, "question": "간지러워해요"}
    client.post("/api/consults", json=body)
    client.post(f"/api/consults/{consult_id}/send")

    a, b = (sign_in(email) for email, *_ in vets.values())
    url = "/api/seller/consults"
    assert b.post(f"{url}/{consult_id}/claim").status_code == 404  # 단골인 A가 먼저다
    assert a.post(f"{url}/{consult_id}/claim").status_code == 200
    a.post(f"{url}/{consult_id}/answer", json={"answer": "지켜봐 주세요"})
    [read] = client.get("/api/consults").json()
    assert (read["status"], read["vetName"]) == ("answered", "예시 수의사 A")


def test_seed_can_run_again_and_restores_the_first_values(db, store, vets):
    seed_vets(db, PASSWORD)
    place = db.get(Place, demo_id(next(iter(vets))))
    license_ = db.scalar(select(VetLicense).where(VetLicense.place_id == place.id))
    place.is_active, license_.verified_at = False, None
    db.flush()
    seed_vets(db, None)  # 계정이 있으면 비밀번호가 없어도 된다
    assert place.is_active and license_.verified_at is not None


def test_seeded_hospitals_are_not_shown_nearby(db, store, vets):
    seed_vets(db, PASSWORD)
    ids = {demo_id(key) for key in vets}
    assert not ids & {place.place_id for place in list_nearby(db, 37.5665, 126.978, "hospital")}
    assert db.scalars(select(Place.latitude).where(Place.id.in_(ids))).all() == [None, None]


@pytest.mark.parametrize("password", [None, "", "short"])
def test_seed_needs_a_password(db, store, vets, password):
    with pytest.raises(ValueError, match="DEMO_VET_PASSWORD"):
        seed_vets(db, password)


def test_seed_refuses_an_email_someone_already_uses(db, store, vets):
    db.add(User(email=next(iter(vets.values()))[0], display_name="먼저 가입한 사람"))
    db.flush()
    with pytest.raises(ValueError, match="이미 다른 계정"):
        seed_vets(db, PASSWORD)
