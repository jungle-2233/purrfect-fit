import asyncio
import json
from contextlib import contextmanager
from threading import Lock

import pytest
from fastapi.testclient import TestClient
from pydantic_ai.messages import ModelResponse, ToolCallPart
from pydantic_ai.models.function import FunctionModel
from sqlalchemy import select

from app.core.ai import AiCallError
from app.main import app
from app.products.models import Product, ProductSize
from app.reviews import ai
from app.reviews.models import Review, ReviewSummary
from app.reviews.seed import example_reviews
from app.users.models import User

MALTESE = {"name": "콩이", "breed": "maltese", "weightKg": 3.3, "chestCm": 32}
SUMMARY = {
    "pros": [{"text": "산책할 때 편해해요", "reviews": [1, 2]}],
    "cons": [{"text": "가슴이 껴요", "reviews": [1]}],
    "size_opinion": "가슴이 낀다는 후기가 있어요",
}


@pytest.fixture
def fake(monkeypatch, db):
    """AI 대신 정해 둔 답을 준다. calls에는 AI에게 넘긴 자료가 쌓인다."""
    lock = Lock()

    @contextmanager
    def session(_):
        # 실제로는 세션이 따로지만, 테스트는 하나를 같이 써서 한 번에 하나씩 쓰게 한다
        with lock:
            yield db

    monkeypatch.setattr(ai, "Session", session)

    class Fake:
        summary = SUMMARY
        aspects = staticmethod(lambda reviews: [])  # 후기 목록을 받아 뽑은 속성을 돌려준다
        calls: list[tuple[str, dict]] = []
        failures = 0

    fake = Fake()
    fake.calls = []

    def reply(messages, info):
        data = json.loads(messages[0].parts[0].content)
        kind = "aspects" if isinstance(data, dict) else "summary"
        fake.calls.append((kind, data))
        if fake.failures:
            fake.failures -= 1
            raise RuntimeError("AI 장애")
        tool = info.output_tools[0]
        answer = {"response": fake.aspects(data["reviews"])} if kind == "aspects" else fake.summary
        return ModelResponse(parts=[ToolCallPart(tool.name, answer)])

    monkeypatch.setattr(ai, "resolve_model", lambda: (FunctionModel(reply), "fake"))
    return fake


@pytest.fixture
def padding(db):
    product = Product(name="패딩", brand="테스트", category="clothes", price=10000, s3_key="a")
    db.add(product)
    db.flush()
    db.add(ProductSize(product_id=product.id, size_label="S", sort_order=0))
    db.add_all(Review(**row) for row in example_reviews(product.id, ["S", "M", "L"]))
    db.commit()
    return product.id


@pytest.fixture
def url(client, padding):
    pet_id = client.post("/api/pets", json=MALTESE).json()["petId"]
    return f"/api/products/{padding}/review-summary?petId={pet_id}"


def kinds(fake):
    return [kind for kind, _ in fake.calls]


def test_summary_is_written_once_and_shared(client, db, fake, url, padding):
    assert client.get(url).json()["pros"] is None  # 조회만으로는 AI를 부르지 않는다
    assert fake.calls == []

    made = client.post(url).json()
    assert made["pros"][0]["text"] == "산책할 때 편해해요"
    assert set(made["pros"][0]["reviewIds"]) <= set(made["sourceReviewIds"])
    assert made["sizeOpinion"] == "가슴이 낀다는 후기가 있어요"
    assert sorted(kinds(fake)) == ["aspects", "summary"]
    # 비슷한 아이의 후기 글만 넘기고, 강아지 이름이나 몸무게는 넘기지 않는다
    sent = json.dumps(fake.calls, ensure_ascii=False)
    assert "콩이" not in sent and "3.3" not in sent and "푸들" not in sent

    assert client.get(url).json() == made
    other = client.post("/api/pets", json=MALTESE).json()["petId"]  # 비슷한 다른 아이도 같이 쓴다
    shared = client.post(f"/api/products/{padding}/review-summary?petId={other}").json()
    assert shared["pros"] == made["pros"]
    assert len(fake.calls) == 2


def test_changed_reviews_get_a_new_summary(client, db, fake, url):
    first = client.post(url).json()
    review = db.get(Review, first["sourceReviewIds"][0])
    db.delete(review)
    db.commit()
    assert client.get(url).json()["pros"] is None  # 옛 글을 새 숫자와 함께 보여 주지 않는다
    assert client.post(url).json()["pros"] is not None
    assert kinds(fake).count("summary") == 2


def test_aspects_are_checked_and_do_not_reset_the_summary(client, db, fake, url, padding):
    def aspects(reviews):
        no = next(row["no"] for row in reviews if "편해해요" in row["text"])
        return [
            {"no": no, "aspect": "size", "value": "small", "quote": "가슴이 딱 맞고"},
            {"no": no, "aspect": "size", "value": "large", "quote": "산책할 때"},  # 같은 속성 두 번
            {"no": no, "aspect": "comfort", "value": "fit", "quote": "편해해요"},  # 없는 값
            {"no": no, "aspect": "color", "value": "red", "quote": "편해해요"},  # 없는 속성
            {"no": no, "aspect": "put_on", "value": "easy", "quote": "글에 없는 말"},
            {"no": no, "aspect": "other", "value": "산책용", "quote": "산책할 때"},
            {"no": 99, "aspect": "size", "value": "small", "quote": "가슴"},
        ]

    fake.aspects = aspects
    made = client.post(url).json()
    reviews = select(Review).where(Review.product_id == padding)
    review = db.scalar(reviews.where(Review.content.contains("산책할 때 편해해요")))
    assert review.aspects == [
        {"aspect": "size", "value": "small", "quote": "가슴이 딱 맞고"},
        {"aspect": "other", "value": "산책용", "quote": "산책할 때"},
    ]
    assert [conflict["quote"] for conflict in made["conflicts"]] == ["가슴이 딱 맞고"]
    # 속성을 채워도 수정 시각이 그대로라 방금 만든 요약이 계속 쓰인다
    assert client.get(url).json()["pros"] == made["pros"]
    # 뽑을 것이 없던 후기는 null이 아니라 빈 목록이다
    assert db.scalar(reviews.where(Review.content.startswith("입히기 쉽고"))).aspects == []


@pytest.mark.parametrize(("failures", "written"), [(1, True), (99, False)])
def test_ai_failure_is_retried_once_and_never_breaks_the_page(
    client, db, fake, url, padding, failures, written
):
    fake.failures = failures
    response = client.post(url)
    assert response.status_code == 200
    found = response.json()
    assert (found["pros"] is not None) == written
    assert found["counts"]["size"] == {"just_right": 4, "small": 1}  # 숫자는 그대로 보인다
    if not written:
        assert sorted(kinds(fake)) == ["aspects"] * 2 + ["summary"] * 2
        assert db.scalar(select(ReviewSummary).where(ReviewSummary.product_id == padding)) is None


def test_sentence_without_a_real_review_is_rejected(client, db, fake, url):
    fake.summary = {**SUMMARY, "pros": [{"text": "지어낸 말", "reviews": [77]}]}
    assert client.post(url).json()["pros"] is None


def test_no_ai_without_key_or_three_written_reviews(client, db, fake, url, monkeypatch):
    assert TestClient(app).post(url).status_code == 401
    lonely = client.post("/api/pets", json={"name": "초코", "weightKg": 20}).json()["petId"]
    assert client.post(url.split("petId=")[0] + f"petId={lonely}").json()["pros"] is None

    calls = []

    def unconfigured():
        calls.append(1)
        raise AiCallError("unconfigured", "키 없음")

    monkeypatch.setattr(ai, "resolve_model", unconfigured)
    assert client.post(url).json()["pros"] is None
    assert len(calls) == 2  # 요약과 속성 한 번씩. 키가 없으면 다시 부르지 않는다

    for review in db.scalars(select(Review).where(Review.breed == "maltese")).all()[2:]:
        review.content = None
    db.commit()
    assert client.post(url).json()["sampleCount"] == 5
    assert len(calls) == 2  # 글을 쓴 아이가 둘뿐이면 부르지 않는다


def test_late_extraction_does_not_overwrite_an_edited_review(db, fake, padding):
    review = db.scalar(select(Review).where(Review.product_id == padding).limit(1))

    def aspects(reviews):
        review.content = "그 사이에 고친 글"
        db.flush()
        return [{"no": 1, "aspect": "size", "value": "small", "quote": reviews[0]["text"][:3]}]

    fake.aspects = aspects
    asyncio.run(ai.extract_review(review.id))
    db.refresh(review)
    assert review.aspects is None


def test_aspects_are_read_after_a_review_is_saved_or_its_text_changes(client, db, fake, padding):
    user_id = db.scalar(select(User.id).order_by(User.created_at.desc()).limit(1))
    review = Review(
        product_id=padding,
        source="form",
        user_id=user_id,
        rating=5,
        answers={"satisfaction": "good", "comfort": "comfortable"},
    )
    db.add(review)
    db.commit()
    fake.aspects = lambda reviews: [
        {"no": 1, "aspect": "static", "value": "yes", "quote": "정전기가 나요"}
    ]
    url = f"/api/reviews/{review.id}"
    assert client.patch(url, json={"rating": 4}).status_code == 200
    assert fake.calls == []  # 글이 없으면 부르지 않는다
    saved = client.patch(url, json={"content": "겨울에 정전기가 나요"}).json()
    assert saved["aspects"] is None  # 응답은 AI를 기다리지 않는다
    db.refresh(review)
    assert review.aspects == [{"aspect": "static", "value": "yes", "quote": "정전기가 나요"}]
    client.patch(url, json={"rating": 5})
    assert len(fake.calls) == 1  # 글이 그대로면 다시 뽑지 않는다
