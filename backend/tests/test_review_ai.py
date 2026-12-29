import asyncio
import json
from contextlib import contextmanager
from threading import Lock
from types import SimpleNamespace

import pytest
from fastapi.testclient import TestClient
from pydantic_ai.exceptions import (
    ModelHTTPError,
    ModelQuotaExceededError,
    ModelRequestRejectedError,
    UnexpectedModelBehavior,
)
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
    monkeypatch.setattr(ai, "WAIT_SECONDS", (0, 0))

    class Fake:
        summary = SUMMARY
        aspects = staticmethod(lambda reviews: [])  # 후기 목록을 받아 뽑은 속성을 돌려준다
        calls: list[dict | list] = []  # 속성은 dict, 요약은 list를 넘긴다
        failures = 0

    fake = Fake()
    fake.calls = []

    def reply(messages, info):
        data = json.loads(messages[0].parts[0].content)
        fake.calls.append(data)
        if fake.failures:
            fake.failures -= 1
            raise RuntimeError("AI 장애")
        if isinstance(data, dict):
            answer = {"response": fake.aspects(data["reviews"])}
        else:
            answer = fake.summary
        return ModelResponse(parts=[ToolCallPart(info.output_tools[0].name, answer)])

    monkeypatch.setattr(ai, "resolve_model", lambda: (FunctionModel(reply), "fake"))
    return fake


@pytest.fixture
def padding(db):
    # 다른 후기가 섞이지 않게, 속성이 비어 있는 옛 후기는 뽑은 것으로 해 둔다. 끝나면 되돌아간다
    for review in db.scalars(select(Review).where(Review.aspects.is_(None))):
        review.aspects = []
    product = Product(name="패딩", brand="테스트", category="clothes", price=10000, s3_key="a")
    db.add(product)
    db.flush()
    db.add(ProductSize(product_id=product.id, size_label="S", sort_order=0))
    db.add_all(Review(**row) for row in example_reviews(product.id, ["S", "M", "L"]))
    db.commit()
    return product.id


def test_aspects_are_checked_before_they_are_saved(db, fake, padding):
    def aspects(reviews):
        no = next(row["no"] for row in reviews if "편해해요" in row["text"])
        return [
            {"no": no, "aspect": "size", "value": "small", "quote": "가슴이 딱 맞고"},
            {"no": no, "aspect": "size", "value": "large", "quote": "산책할 때"},  # 같은 속성 두 번
            {"no": no, "aspect": "comfort", "value": "fit", "quote": "편해해요"},  # 없는 값
            {"no": no, "aspect": "color", "value": "red", "quote": "편해해요"},  # 없는 속성
            {"no": no, "aspect": "put_on", "value": "easy", "quote": "글에 없는 말"},
            {"no": no, "aspect": "other", "value": "산책용", "quote": "산책할 때"},
            {"no": no, "aspect": "other", "value": "가" * 31, "quote": "산책할 때"},  # 너무 긴 말
            {"no": 99, "aspect": "size", "value": "small", "quote": "가슴"},
        ]

    fake.aspects = aspects
    reviews = select(Review).where(Review.product_id == padding)
    review = db.scalar(reviews.where(Review.content.contains("산책할 때 편해해요")))
    updated_at = review.updated_at
    written = db.scalar(
        select(Review.id).where(Review.product_id == padding, Review.content.is_not(None)).limit(1)
    )
    assert written is not None

    assert asyncio.run(ai.fill_aspects()) > 0
    db.refresh(review)
    assert review.aspects == [
        {"aspect": "size", "value": "small", "quote": "가슴이 딱 맞고"},
        {"aspect": "other", "value": "산책용", "quote": "산책할 때"},
    ]
    # 수정 시각은 보호자가 고친 시각이다. 속성을 채워도 그대로 둔다
    assert review.updated_at == updated_at
    # 뽑을 것이 없던 후기는 null이 아니라 빈 목록이다
    assert db.scalar(reviews.where(Review.content.startswith("입히기 쉽고"))).aspects == []
    # AI에게는 후기 글만 넘긴다. 강아지나 보호자 정보는 넘기지 않는다
    assert {key for row in fake.calls[0]["reviews"] for key in row} == {"no", "text"}
    assert asyncio.run(ai.fill_aspects()) == 0  # 이미 뽑은 후기는 다시 뽑지 않는다


@pytest.mark.parametrize(
    ("failures", "filled", "calls"), [(1, True, 2), (2, True, 3), (99, False, 3)]
)
def test_ai_failure_is_retried_and_leaves_the_review_empty(
    db, fake, padding, failures, filled, calls
):
    review = db.scalar(
        select(Review).where(Review.product_id == padding, Review.content.is_not(None)).limit(1)
    )
    fake.failures = failures
    asyncio.run(ai.extract_review(review.id))
    db.refresh(review)
    assert (review.aspects is not None) is filled
    assert len(fake.calls) == calls


def test_no_ai_setting_is_not_retried(db, fake, padding, monkeypatch):
    def unconfigured():
        fake.calls.append({})
        raise AiCallError("unconfigured", "LLM_PROVIDER가 설정되지 않았습니다.")

    monkeypatch.setattr(ai, "resolve_model", unconfigured)
    review = db.scalar(
        select(Review).where(Review.product_id == padding, Review.content.is_not(None)).limit(1)
    )
    asyncio.run(ai.extract_review(review.id))
    db.refresh(review)
    assert review.aspects is None and len(fake.calls) == 1


@pytest.mark.parametrize(
    ("error", "seconds", "waits"),
    [
        (ModelHTTPError(503, "m"), 1, [2, 5]),  # 붐비면 쉬었다가 두 번 더 부른다
        (TimeoutError(), 25, [2]),  # 오래 걸렸으면 1분을 넘기지 않게 한 번만 더 부른다
        (UnexpectedModelBehavior("형식"), 1, [2]),  # 부를 때마다 돈이 든다
        (ModelRequestRejectedError(400, "m"), 1, []),  # 다시 불러도 같다
        (ModelQuotaExceededError(429, "m"), 1, []),  # 한도를 다 썼다
    ],
)
def test_waits_only_when_calling_again_can_help(monkeypatch, error, seconds, waits):
    clock, slept = [0.0], []

    def reply(messages, info):
        clock[0] += seconds
        raise error

    async def sleep(wait):
        slept.append(wait)
        clock[0] += wait

    monkeypatch.setattr(ai, "resolve_model", lambda: (FunctionModel(reply), "fake"))
    monkeypatch.setattr(ai, "time", SimpleNamespace(monotonic=lambda: clock[0]))
    monkeypatch.setattr(ai, "asyncio", SimpleNamespace(sleep=sleep))
    assert asyncio.run(ai._ask(ai.aspect_agent, {}, None, "test")) is None
    assert slept == waits
    assert clock[0] < 60


def test_database_is_released_before_the_ai_is_called(client, db, padding, monkeypatch):
    held = []

    async def extract(_):
        held.append(db.in_transaction())

    monkeypatch.setattr(ai, "extract_review", extract)
    user_id = db.scalar(select(User.id).order_by(User.created_at.desc()).limit(1))
    review = Review(product_id=padding, source="form", user_id=user_id, answers={"size": "small"})
    db.add(review)
    db.commit()
    assert client.patch(f"/api/reviews/{review.id}", json={"content": "작아요"}).status_code == 200
    assert held == [False]


def test_korean_names_are_saved_as_codes(db, fake, padding):
    """진짜 AI가 코드 대신 한글 이름으로 준 답이다."""
    review = db.scalar(
        select(Review).where(Review.product_id == padding, Review.content.startswith("입히기 쉽고"))
    )
    fake.aspects = lambda reviews: [
        {"no": 1, "aspect": "put_on", "value": "입히기 쉬워요", "quote": "입히기 쉽고"},
        {"no": 1, "aspect": "size", "value": "입히기 쉬워요", "quote": "입히기"},  # 다른 속성
        {"no": 1, "aspect": "comfort", "value": "없는 말", "quote": "입히기"},
    ]
    asyncio.run(ai.extract_review(review.id))
    db.refresh(review)
    assert review.aspects == [{"aspect": "put_on", "value": "easy", "quote": "입히기 쉽고"}]


def test_late_extraction_does_not_overwrite_an_edited_review(db, fake, padding):
    review = db.scalar(
        select(Review).where(Review.product_id == padding, Review.content.is_not(None)).limit(1)
    )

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
        answers={"size": "just_right", "comfort": "comfortable"},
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


# ---- 요약 글


@pytest.fixture
def url(client, padding):
    pet_id = client.post("/api/pets", json=MALTESE).json()["petId"]
    return f"/api/products/{padding}/review-summary?petId={pet_id}"


def kinds(fake):
    return ["aspects" if isinstance(data, dict) else "summary" for data in fake.calls]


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


def test_aspects_filled_with_the_summary_do_not_reset_it(client, fake, url):
    fake.aspects = lambda reviews: [
        {"no": row["no"], "aspect": "size", "value": "small", "quote": "가슴이 딱 맞고"}
        for row in reviews
        if "편해해요" in row["text"]
    ]
    made = client.post(url).json()
    assert [conflict["quote"] for conflict in made["conflicts"]] == ["가슴이 딱 맞고"]
    # 속성을 채워도 수정 시각이 그대로라 방금 만든 요약이 계속 쓰인다
    assert client.get(url).json()["pros"] == made["pros"]


@pytest.mark.parametrize(("failures", "written"), [(1, True), (99, False)])
def test_ai_failure_leaves_only_the_numbers_on_the_page(
    client, db, fake, url, padding, failures, written
):
    fake.failures = failures
    response = client.post(url)
    assert response.status_code == 200
    found = response.json()
    assert (found["pros"] is not None) == written
    assert found["counts"]["size"] == {"just_right": 4, "small": 1}  # 숫자는 그대로 보인다
    if not written:
        assert sorted(kinds(fake)) == ["aspects"] * 3 + ["summary"] * 3
        assert db.scalar(select(ReviewSummary).where(ReviewSummary.product_id == padding)) is None


def test_sentence_without_a_real_review_is_rejected(client, db, fake, url):
    fake.summary = {**SUMMARY, "pros": [{"text": "지어낸 말", "reviews": [77]}]}
    assert client.post(url).json()["pros"] is None


def test_no_summary_without_key_or_three_written_reviews(client, db, fake, url, monkeypatch):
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
