from uuid import uuid4

import pytest
from fastapi.testclient import TestClient
from sqlalchemy.orm import Session

from app.auth.security import create_access_token
from app.core.db import engine, get_db
from app.main import app
from app.pets.models import Pet
from app.products.models import Product, ProductSize
from app.reviews.models import Review
from app.users.models import User

BODY = {"neck_cm": 24, "chest_cm": 38, "back_cm": 28}
FIT = {"neck_cm": 26, "chest_cm": 41, "back_cm": 30}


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
    """강아지와 상품을 넣고 판정 API를 부른다. sizes는 작은 사이즈부터 적는다."""

    def call(*sizes, body=BODY, login=True, reviews=(), **product_values):
        user = User(email=f"{uuid4()}@example.com", display_name="테스트 보호자")
        values = {"size_measure_type": "garment", "is_stretchy": False, **product_values}
        product = Product(
            name="옷", brand="테스트", category="clothes", price=100, s3_key="a.jpg", **values
        )
        db.add_all([user, product])
        db.flush()
        pet = Pet(user_id=user.id, name="테스트견", **body)
        db.add(pet)
        # 넣은 순서가 아니라 sort_order로 정렬되는지 보려고 거꾸로 넣는다
        for order, size in reversed(list(enumerate(sizes))):
            db.add(
                ProductSize(product_id=product.id, size_label=f"{order}", sort_order=order, **size)
            )
            db.flush()
        for size_label, answer in reviews:
            answers = {"size": answer} if answer else None
            db.add(
                Review(
                    product_id=product.id,
                    source="collected",
                    weight_kg=4.5,
                    size_label=size_label,
                    answers=answers,
                )
            )
        db.flush()
        user_id = user.id if login is True else login
        token = create_access_token(user_id=user_id, family_id=uuid4(), token_version=0)
        return client.get(
            f"/api/pets/{pet.id}/size-verdicts/{product.id}",
            headers={"Authorization": f"Bearer {token}"},
        )

    return call


def part(response, name):
    found = response.json()["sizes"][0][name]
    return found["verdict"], found["slackCm"]


@pytest.mark.parametrize(
    ("is_stretchy", "slack", "expected"),
    [
        (False, -0.1, "unfit"),
        (False, 0, "ambiguous"),
        (False, 1.9, "ambiguous"),
        (False, 2, "fit"),
        (False, 7.5, "fit"),
        (False, 7.6, "ambiguous"),
        (False, 10, "ambiguous"),
        (False, 10.1, "unfit"),
        (None, 1, "ambiguous"),  # 모르면 안 늘어나는 옷으로 본다
        (None, 7.5, "fit"),
        (True, -2.1, "unfit"),
        (True, -2, "ambiguous"),
        (True, 0, "fit"),
        (True, 5, "fit"),
        (True, 5.1, "ambiguous"),
        (True, 7, "ambiguous"),
        (True, 7.1, "unfit"),
    ],
)
def test_chest_limits(judge, is_stretchy, slack, expected):
    response = judge({**FIT, "chest_cm": round(38 + slack, 1)}, is_stretchy=is_stretchy)
    assert part(response, "chest") == (expected, slack)
    assert response.json()["verdict"] == expected


@pytest.mark.parametrize(
    ("name", "slack", "expected"),
    [
        ("neck", -0.1, "unfit"),  # 목은 조이면 위험해 조금만 작아도 안 맞는다
        ("neck", 0, "fit"),
        ("neck", 5, "fit"),
        ("neck", 5.1, "ambiguous"),
        ("neck", 14, "ambiguous"),
        ("back", -2.1, "unfit"),
        ("back", -2, "ambiguous"),
        ("back", -0.1, "ambiguous"),
        ("back", 0, "fit"),
        ("back", 5, "fit"),
        ("back", 5.1, "ambiguous"),
        ("back", 14, "ambiguous"),
    ],
)
def test_neck_and_back_limits(judge, name, slack, expected):
    key = f"{name}_cm"
    response = judge({**FIT, key: round(BODY[key] + slack, 1)}, is_stretchy=True)
    assert part(response, name) == (expected, slack)
    assert response.json()["verdict"] == expected


@pytest.mark.parametrize(
    ("low", "high", "slack", "expected"),
    [
        (36, 40, 0, "fit"),  # 몸 38cm가 범위 안
        (38, 42, 0, "fit"),
        (34, 38, 0, "fit"),
        (39, 43, 1, "fit"),  # 가장 조여도 1cm 남을 뿐이라 애매하지 않다
        (46, 50, 8, "ambiguous"),
        (49, 53, 11, "unfit"),
        (33, 37, -1, "unfit"),
    ],
)
def test_range_uses_nearest_end(judge, low, high, slack, expected):
    response = judge({**FIT, "chest_min_cm": low, "chest_cm": high})
    assert part(response, "chest") == (expected, slack)


@pytest.mark.parametrize("name", ["chest", "back"])
@pytest.mark.parametrize(("slack", "expected"), [(-1, "ambiguous"), (-3, "unfit")])
def test_range_smaller_than_body(judge, name, slack, expected):
    """늘어나는 옷의 가슴과 등은 범위로 적혀 있어도 2cm까지 작으면 애매하다"""
    high = BODY[f"{name}_cm"] + slack
    size = {**FIT, f"{name}_min_cm": high - 4, f"{name}_cm": high}
    assert part(judge(size, is_stretchy=True), name) == (expected, slack)


def test_smallest_fitting_size_is_recommended(judge):
    small = {**FIT, "chest_cm": 36}
    result = judge(small, FIT, {**FIT, "chest_cm": 42}).json()
    assert [size["verdict"] for size in result["sizes"]] == ["unfit", "fit", "fit"]
    assert result["verdict"] == "fit"
    assert result["recommendedSizeId"] == result["sizes"][1]["sizeId"]
    assert result["closestSizeId"] is None


def test_ambiguous_size_is_not_recommended(judge):
    result = judge({**FIT, "chest_cm": 36}, {**FIT, "chest_cm": 46}).json()
    assert (result["verdict"], result["recommendedSizeId"]) == ("ambiguous", None)
    assert result["closestSizeId"] == result["sizes"][1]["sizeId"]


@pytest.mark.parametrize(
    ("chests", "closest"),
    [
        ((30, 35, 50.5), 1),  # 맞음 기준(2~7.5cm)에서 10, 5, 5cm 벗어난다. 같으면 작은 사이즈다
        ((30, 49), 1),
        ((37, 53), 0),
    ],
)
def test_closest_size_is_least_off(judge, chests, closest):
    result = judge(*({**FIT, "chest_cm": chest} for chest in chests)).json()
    assert (result["verdict"], result["recommendedSizeId"]) == ("unfit", None)
    assert result["closestSizeId"] == result["sizes"][closest]["sizeId"]


def test_closest_prefers_ambiguous_over_slightly_unfit(judge):
    # 목이 0.1cm 작은 옷은 못 입지만, 가슴 여유가 2cm 모자란 옷은 애매하다
    result = judge({**FIT, "neck_cm": 23.9}, {**FIT, "chest_cm": 38}).json()
    assert result["closestSizeId"] == result["sizes"][1]["sizeId"]


def test_missing_measures_stay_unknown(judge):
    # 아는 부위가 맞거나 애매해도 모르는 부위가 있으면 모름이고, 아는 부위의 결과는 보낸다
    for chest, expected in ((41, ("fit", 3)), (39, ("ambiguous", 1))):
        response = judge({**FIT, "chest_cm": chest}, body={**BODY, "neck_cm": None})
        assert part(response, "neck") == ("unknown", None)
        assert part(response, "chest") == expected
        assert response.json()["verdict"] == "unknown"
        assert response.json()["closestSizeId"] is None

    # 치수가 빠진 사이즈가 맞을 수도 있어 "안 맞음"이라고 하지 않는다
    result = judge({**FIT, "chest_cm": 30}, {**FIT, "back_cm": None}).json()
    assert [size["verdict"] for size in result["sizes"]] == ["unfit", "unknown"]
    assert (result["verdict"], result["closestSizeId"]) == ("unknown", None)


def test_unfit_part_decides_even_if_another_is_unknown(judge):
    result = judge({**FIT, "chest_cm": 30}, body={**BODY, "neck_cm": None}).json()
    assert result["verdict"] == "unfit"
    assert result["closestSizeId"] == result["sizes"][0]["sizeId"]


@pytest.mark.parametrize("measure_type", ["body", None])
def test_only_garment_measures_are_judged(judge, measure_type):
    response = judge(FIT, size_measure_type=measure_type)
    assert part(response, "chest") == ("unknown", None)
    assert response.json()["verdict"] == "unknown"


def test_product_without_sizes_is_unknown(judge):
    assert judge().json() == {
        "verdict": "unknown",
        "recommendedSizeId": None,
        "closestSizeId": None,
        "sizes": [],
        "estimate": None,
    }


def test_only_own_pet_and_visible_product(client, db, judge):
    other = User(email=f"{uuid4()}@example.com", display_name="다른 보호자")
    db.add(other)
    db.flush()
    assert judge(FIT, login=other.id).status_code == 404
    assert judge(FIT, is_active=False).status_code == 404
    assert client.get(f"/api/pets/{uuid4()}/size-verdicts/{uuid4()}").status_code == 401


LIGHT = {"weight_kg": 4.2}  # 어림한 가슴둘레는 39~45cm
SIZES = [{**FIT, "chest_cm": chest} for chest in (35, 41, 46)]


def estimate(response):
    found = response.json()["estimate"]
    if found is None:
        return None
    labels = {size["sizeId"]: size["sizeLabel"] for size in response.json()["sizes"]}
    return found["basis"], [labels[size_id] for size_id in found["sizeIds"]]


def test_weight_gives_an_estimate_not_a_verdict(judge):
    response = judge(*SIZES, body=LIGHT)
    assert estimate(response) == ("weight", ["1", "2"])
    assert response.json()["verdict"] == "unknown"
    assert response.json()["recommendedSizeId"] is None


@pytest.mark.parametrize(
    ("sizes", "body", "product"),
    [
        (SIZES, BODY | LIGHT, {}),  # 가슴둘레를 알면 판정한다
        (SIZES, {}, {}),  # 몸무게도 모른다
        (SIZES, LIGHT, {"size_measure_type": None}),  # 옷을 잰 치수인지 모른다
        (SIZES, LIGHT, {"size_measure_type": "body"}),
        (SIZES, {"weight_kg": 40}, {}),  # 맞을 만한 사이즈가 없다
        ([{**FIT, "chest_cm": c} for c in (41, 44, 48)], LIGHT, {"is_stretchy": True}),  # 세 개
        (SIZES, {**LIGHT, "neck_cm": 30}, {}),  # 아는 목이 모두 안 맞는다
    ],
)
def test_no_estimate_without_grounds(judge, sizes, body, product):
    assert estimate(judge(*sizes, body=body, **product)) is None


def test_similar_dogs_come_before_weight(judge):
    reviews = [("1", "just_right"), ("1", None), ("1", "small"), ("2", None), ("없는 사이즈", None)]
    # 후기는 사이즈표의 기준을 몰라도 쓸 수 있다
    response = judge(*SIZES, body=LIGHT, reviews=reviews, size_measure_type=None)
    assert estimate(response) == ("reviews", ["1"])
    found = response.json()["estimate"]
    assert (found["stage"], found["dogCount"], found["sizeDogCount"]) == ("weight", 4, 3)
    assert (found["smallDogCount"], found["largeDogCount"]) == (1, 0)
    assert found["hasExample"] is False


@pytest.mark.parametrize(
    "reviews",
    [
        [("0", None)] * 2,  # 3마리가 안 된다
        [("0", None)] * 2 + [("1", None)] * 2,  # 절반을 넘지 않는다
        [("0", "small")] * 2 + [("0", None)] * 2,  # 고른 아이의 절반이 작았다
    ],
)
def test_weak_reviews_fall_back_to_weight(judge, reviews):
    assert estimate(judge(*SIZES, body=LIGHT, reviews=reviews)) == ("weight", ["1", "2"])
