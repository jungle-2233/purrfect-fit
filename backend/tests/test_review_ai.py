import asyncio
import json
from contextlib import contextmanager
from threading import Lock

import pytest
from pydantic_ai.messages import ModelResponse, ToolCallPart
from pydantic_ai.models.function import FunctionModel
from sqlalchemy import select

from app.core.ai import AiCallError
from app.products.models import Product, ProductSize
from app.reviews import ai
from app.reviews.models import Review
from app.reviews.seed import example_reviews
from app.users.models import User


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
        aspects = staticmethod(lambda reviews: [])  # 후기 목록을 받아 뽑은 속성을 돌려준다
        calls: list[dict] = []
        failures = 0

    fake = Fake()
    fake.calls = []

    def reply(messages, info):
        data = json.loads(messages[0].parts[0].content)
        fake.calls.append(data)
        if fake.failures:
            fake.failures -= 1
            raise RuntimeError("AI 장애")
        answer = {"response": fake.aspects(data["reviews"])}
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


@pytest.mark.parametrize(("failures", "filled", "calls"), [(1, True, 2), (99, False, 2)])
def test_ai_failure_is_retried_once_and_leaves_the_review_empty(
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
