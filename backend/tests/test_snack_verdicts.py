from uuid import uuid4

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.auth.security import create_access_token
from app.core.db import engine, get_db
from app.main import app
from app.pets.models import Pet, PetAllergy
from app.pets.schemas import PetRead
from app.products.aliases import list_aliases
from app.products.ingredients import normalize_name, read_ingredients
from app.products.models import Product, ProductIngredient
from app.products.service import get_product
from app.seller.models import SellerProductConfig, SellerStore
from app.seller.seed import ensure_seller_seed
from app.snack_verdicts.service import judge_allergy
from app.users.models import User

ALIASES = dict(list_aliases())


@pytest.fixture
def db():
    with engine.connect() as connection, connection.begin() as transaction:
        with Session(connection, join_transaction_mode="create_savepoint") as session:
            yield session
        transaction.rollback()


@pytest.fixture
def client(db):
    app.dependency_overrides[get_db] = lambda: db
    yield TestClient(app)
    app.dependency_overrides.clear()


@pytest.fixture
def judge(client, db):
    """강아지와 상품을 넣고 판정 API를 부른다. raw는 상품에 적힌 원료 글자다."""

    def call(raw, *allergies, status="has", login=True, **product_values):
        user = User(email=f"{uuid4()}@example.com", display_name="테스트 보호자")
        values = {"category": "snack", "raw_ingredients": raw, **product_values}
        product = Product(name="간식", brand="테스트", price=100, s3_key="a.jpg", **values)
        db.add_all([user, product])
        db.flush()
        pet = Pet(user_id=user.id, name="테스트견", allergy_status=status)
        db.add(pet)
        db.flush()
        for name in allergies:
            code = ALIASES.get(normalize_name(name))
            db.add(PetAllergy(pet_id=pet.id, raw_name=name, ingredient_code=code))
        for row in read_ingredients(raw or "", ALIASES):
            db.add(ProductIngredient(product_id=product.id, **row._asdict()))
        db.flush()
        user_id = user.id if login is True else login
        token = create_access_token(user_id=user_id, family_id=uuid4(), token_version=0)
        return client.get(
            f"/api/pets/{pet.id}/snack-verdicts/{product.id}",
            headers={"Authorization": f"Bearer {token}"},
        )

    return call


@pytest.mark.parametrize(
    ("raw", "allergies", "allergens"),
    [
        ("연어 70%, 치킨 30%", ["닭"], ["닭"]),  # 이름이 달라도 코드가 같다
        ("육류(쇠고기, 닭고기)", ["닭"], ["닭"]),
        ("닭고기, 가금류", ["닭"], ["닭"]),  # 모르는 원료가 있어도 들어 있는 것이 먼저다
        ("닭고기, 계란", ["닭"], ["닭"]),
        ("닭고기", ["닭", "산양유"], ["닭"]),  # 사전에 없는 알레르기가 있어도 마찬가지다
        ("닭고기, 연어, 감자", ["닭", "소", "연어"], ["닭", "연어"]),
        ("산양유 50%, 감자", ["산양유"], ["산양유"]),  # 사전에 없어도 이름이 똑같다
        ("혼합유(산 양 유 50%)", ["산양유"], ["산양유"]),
        ("닭새우", ["닭새우"], ["닭새우"]),
    ],
)
def test_allergen_is_found(judge, raw, allergies, allergens):
    result = judge(raw, *allergies).json()
    assert (result["verdict"], result["reason"]) == ("has", None)
    assert sorted(result["allergens"]) == sorted(allergens)


@pytest.mark.parametrize(
    ("raw", "allergies", "reason"),
    [
        (None, ["닭"], "no_ingredients"),
        ("상세페이지 참조", ["닭"], "no_ingredients"),
        ("연어, 가금류", ["닭"], "unread_ingredient"),
        ("닭새우", ["닭"], "unread_ingredient"),  # 닭이 아니지만 사전에도 없다
        ("육류(쇠고기, 가금류)", ["닭"], "unread_ingredient"),
        ("연어, 감자", ["닭", "산양유"], "unlisted_allergy"),
        ("염소젖", ["산양유"], "unlisted_allergy"),  # 이름이 다르면 같은 원료인지 모른다
        ("산양유", ["우유"], "unread_ingredient"),
        ("계란, 감자", ["닭"], "egg_with_chicken"),
    ],
)
def test_unsure_is_unknown(judge, raw, allergies, reason):
    result = judge(raw, *allergies).json()
    assert result["verdict"] == "unknown"
    assert result["reason"] == reason
    assert result["allergens"] == []


@pytest.mark.parametrize("raw", ["연어, 감자", None])
def test_pet_with_unknown_allergy_is_unknown(judge, raw):
    result = judge(raw, status="unknown").json()
    assert (result["verdict"], result["reason"]) == ("unknown", "pet_allergy_unknown")


@pytest.mark.parametrize("raw", ["닭고기, 가금류", "연어", None])
def test_pet_without_allergy_is_safe(judge, raw):
    result = judge(raw, status="none").json()
    assert (result["verdict"], result["reason"]) == ("safe", None)
    assert all(item["verdict"] == "safe" for item in result["ingredients"])


@pytest.mark.parametrize(
    ("raw", "allergies"),
    [
        ("연어 90%, 고구마 10%", ["닭", "소"]),
        ("닭고기, 감자", ["계란"]),  # 계란 알레르기와 닭고기는 팀이 정한 "모름"이 아니다
        ("계란, 감자", ["소"]),
    ],
)
def test_all_read_without_allergen_is_safe(judge, raw, allergies):
    result = judge(raw, *allergies).json()
    assert (result["verdict"], result["reason"], result["allergens"]) == ("safe", None, [])


def test_each_ingredient_has_verdict(judge):
    result = judge("육류(쇠고기, 닭고기) 50%, 가금류, 계란, 연어", "닭").json()
    # 여러 줄로 저장된 "육류(...)"도 한 번만 나온다
    assert len(result["ingredients"]) == 4
    assert {item["rawName"]: item["verdict"] for item in result["ingredients"]} == {
        "육류(쇠고기, 닭고기) 50%": "has",
        "가금류": "unknown",
        "계란": "unknown",
        "연어": "safe",
    }


def test_only_edible_products_are_judged(judge):
    for category in ("food", "snack", "health"):
        assert judge("닭고기", "닭", category=category).json()["verdict"] == "has"
    for category in ("clothes", "toy", "living", "hygiene", "outdoor"):
        # 알레르기가 없는 강아지에게도 옷을 "안전"이라고 하지 않는다
        assert judge(None, status="none", category=category).status_code == 422


def test_only_own_pet_and_visible_product(client, db, judge):
    other = User(email=f"{uuid4()}@example.com", display_name="다른 보호자")
    db.add(other)
    db.flush()
    assert judge("닭고기", "닭", login=other.id).status_code == 404
    assert judge("닭고기", "닭", is_active=False).status_code == 404
    assert client.get(f"/api/pets/{uuid4()}/snack-verdicts/{uuid4()}").status_code == 401


def test_seller_seed_saves_every_ingredient(db):
    """원문에 적힌 원료가 표에서 빠지면 알레르기가 있어도 "안전"으로 나온다."""
    if db.scalar(select(SellerStore.id).limit(1)):
        pytest.skip("판매자센터 시드를 이미 넣은 DB라 새로 넣은 결과를 볼 수 없다")
    ensure_seller_seed(db)

    def verdict(category, code, name):
        product_id = db.scalar(
            select(Product.id)
            .join(SellerProductConfig, SellerProductConfig.product_id == Product.id)
            .where(Product.category == category)
        )
        pet = PetRead(
            pet_id=uuid4(),
            name="테스트견",
            allergy_status="has",
            allergies=[{"code": code, "name": name}],
        )
        result = judge_allergy(pet, get_product(db, product_id))
        return result.verdict, result.reason

    assert verdict("food", "pea", "완두콩") == ("has", None)
    assert verdict("food", "salmon", "연어") == ("has", None)
    assert verdict("snack", "chicken", "닭") == ("has", None)
    # "유산균 발효물(원료 출처 확인중)"에 우유가 들었는지 모른다
    assert verdict("snack", "milk", "우유") == ("unknown", "unread_ingredient")
