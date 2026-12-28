from uuid import uuid4

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import delete

from app.main import app
from app.products.models import Product, ProductSize
from app.reviews.models import Review
from app.reviews.seed import example_reviews, seed_reviews


def add_product(db, category="clothes", sizes=("S", "M", "L")):
    product = Product(name="겨울 패딩", brand="테스트", category=category, price=10000, s3_key="a")
    db.add(product)
    db.flush()
    for order, label in enumerate(sizes):
        db.add(ProductSize(product_id=product.id, size_label=label, sort_order=order))
    db.commit()
    return product.id


@pytest.fixture
def padding(db):
    """예시 후기 12개가 달린 옷. 말티즈 5마리, 푸들 4마리, 포메라니안 3마리다."""
    product_id = add_product(db)
    db.add_all(Review(**row) for row in example_reviews(product_id, ["S", "M", "L"]))
    db.commit()
    return product_id


def add_pet(client, **values):
    response = client.post("/api/pets", json={"name": "콩이", **values})
    assert response.status_code == 201, response.text
    return response.json()["petId"]


def summary(client, product_id, **pet):
    url = f"/api/products/{product_id}/review-summary"
    response = client.get(url, params={"petId": add_pet(client, **pet)})
    assert response.status_code == 200, response.text
    return response.json()


@pytest.mark.parametrize(
    ("pet", "stage", "dogs"),
    [
        ({"breed": "maltese", "weightKg": 3.3, "chestCm": 32}, "breed_weight_chest", 5),
        ({"breed": "maltese", "weightKg": 3.3, "chestCm": 36}, "breed_weight", 5),  # 가슴만 다름
        ({"breed": "maltese", "weightKg": 3.3}, "breed_weight", 5),  # 가슴둘레를 모름
        ({"breed": "maltese", "weightKg": 2.5, "chestCm": 28}, "weight", 3),  # 같은 견종이 없음
        ({"breed": "mix", "weightKg": 2.5, "chestCm": 28}, "weight", 3),  # 믹스는 견종으로 안 묶음
        ({"weightKg": 3.0}, "weight", 5),  # 경계에 걸린 3.0kg은 3~4kg 구간
        ({"breed": "poodle", "weightKg": 12}, None, 0),  # 비슷한 아이가 없음
        ({"breed": "maltese"}, None, 0),  # 몸무게를 모름
    ],
)
def test_narrowest_group_with_three_dogs_is_used(client, padding, pet, stage, dogs):
    found = summary(client, padding, **pet)
    assert (found["stage"], found["sampleCount"]) == (stage, dogs)
    assert len(found["sourceReviewIds"]) == dogs
    assert found["pros"] is None  # 요약 글은 아직 만들지 않는다


def test_counts_and_close_fit_come_from_the_reviews(client, padding):
    found = summary(client, padding, breed="maltese", weightKg=3.3, chestCm=32)
    assert found["counts"] == {
        "size": {"just_right": 4, "small": 1},
        "comfort": {"comfortable": 3, "awkward": 2},
    }
    assert found["overallCounts"]["size"] == {"just_right": 8, "small": 2, "large": 2}
    # 가슴둘레가 2cm 이내인 말티즈 5마리 중 4마리가 S를 샀고, 그중 3마리가 딱 맞았다
    assert found["closeFit"] == {
        "withinCm": 2,
        "dogCount": 5,
        "sizeLabel": "S",
        "sizeDogCount": 4,
        "justRightDogCount": 3,
        "smallDogCount": 1,
        "largeDogCount": 0,
    }
    missing = client.get(f"/api/products/{uuid4()}/review-summary", params={"petId": str(uuid4())})
    assert missing.status_code == 404  # 없는 강아지나 상품
    # 구간 경계(35cm) 너머의 푸들 36, 37cm도 가슴둘레가 가까우면 함께 센다
    assert summary(client, padding, weightKg=12, chestCm=35.5)["closeFit"]["dogCount"] == 4


def test_fewer_than_three_dogs_shows_no_numbers(client, db, padding):
    db.add(Review(product_id=padding, source="collected", breed="jindo", weight_kg=18))
    db.commit()
    found = summary(client, padding, breed="jindo", weightKg=18, chestCm=60)
    assert (found["stage"], found["sampleCount"], found["counts"]) == (None, 1, {})
    assert found["closeFit"] is None
    assert found["overallCounts"]["size"]["just_right"] == 8  # 전체 기준 숫자는 그대로 준다


def test_text_fills_in_for_missing_answers_and_disagreements_are_listed(client, db):
    snack = add_product(db, category="snack", sizes=())
    eaten = {"appetite": "well", "after_eating": "fine"}
    upset = [{"aspect": "after_eating", "value": "upset", "quote": "먹고 토했어요"}]

    def review(weight_kg, **values):
        return Review(product_id=snack, source="collected", weight_kg=weight_kg, **values)

    db.add_all(
        [
            review(3.1, answers=eaten, aspects=upset),  # 답은 괜찮았다인데 글에는 토했다고 썼다
            review(3.2, answers=eaten),
            review(3.3, aspects=upset),  # 고른 답이 없어 글에서 뽑은 값으로 센다
            review(3.4, breed="poodle"),
        ]
    )
    db.commit()

    # 먹는 것은 견종을 보지 않고 몸무게만 본다
    found = summary(client, snack, breed="maltese", weightKg=3.5, chestCm=32)
    assert (found["stage"], found["sampleCount"]) == ("weight", 4)
    assert found["counts"]["after_eating"] == {"fine": 2, "upset": 1}
    assert found["closeFit"] is None  # 사이즈가 없는 상품
    [conflict] = found["conflicts"]
    assert conflict | {"reviewId": ""} == {
        "reviewId": "",
        "aspect": "after_eating",
        "answer": "fine",
        "value": "upset",
        "quote": "먹고 토했어요",
    }


def test_reviews_of_the_same_pet_count_as_one_dog_and_my_own_are_left_out(client, db):
    snack = add_product(db, category="snack", sizes=())
    mine = add_pet(client, weightKg=3.2)
    other = add_pet(client, weightKg=3.3)
    eaten = {"appetite": "well", "after_eating": "fine"}
    for pet_id in (mine, other, other, other):
        db.add(Review(product_id=snack, source="form", pet_id=pet_id, weight_kg=3.2, answers=eaten))
    db.commit()
    found = client.get(f"/api/products/{snack}/review-summary", params={"petId": mine}).json()
    assert (found["stage"], found["sampleCount"]) == (None, 1)  # 다른 아이 한 마리뿐
    assert found["overallCounts"]["appetite"] == {"well": 2}  # 전체 기준에는 내 후기도 센다


def test_summary_and_close_order_need_the_owner(client, padding):
    pet_id = add_pet(client, breed="poodle", weightKg=5.0, chestCm=39)
    url = f"/api/products/{padding}/review-summary"
    assert TestClient(app).get(url, params={"petId": pet_id}).status_code == 401
    assert client.get(url).status_code == 422  # petId가 없음
    assert client.get(url, params={"petId": str(uuid4())}).status_code == 404  # 남의 강아지

    url = f"/api/products/{padding}/reviews"
    assert TestClient(app).get(url).status_code == 200  # 최신순은 로그인 없이 본다
    assert TestClient(app).get(url, params={"petId": pet_id}).status_code == 401
    close = client.get(url, params={"petId": pet_id, "limit": 3}).json()
    assert close["totalCount"] == 12
    assert [review["weightKg"] for review in close["reviews"]] == [5.2, 4.8, 4.6]


def test_example_reviews_are_added_once(db):
    # 예시 후기를 이미 넣은 DB에서도 통과하게 지우고 시작한다. 테스트가 끝나면 되돌아간다
    db.execute(delete(Review).where(Review.source == "example"))
    add_product(db)
    assert seed_reviews(db) >= 12
    assert seed_reviews(db) == 0
