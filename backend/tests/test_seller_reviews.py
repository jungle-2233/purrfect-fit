from collections.abc import Iterator
from datetime import UTC, datetime, timedelta
from uuid import uuid4

import pytest
from fastapi.testclient import TestClient
from sqlalchemy.orm import Session

from app.auth.security import hash_password
from app.codes.seed import sync_codes
from app.core.config import settings
from app.core.db import engine, get_db
from app.main import app
from app.products.aliases import sync_aliases
from app.products.models import Product
from app.reviews.models import Review, ReviewImage
from app.seller.models import SellerProductConfig, SellerStore
from app.users.models import AuthIdentity, User


@pytest.fixture()
def db_session() -> Iterator[Session]:
    connection = engine.connect()
    transaction = connection.begin()
    session = Session(bind=connection, join_transaction_mode="create_savepoint")
    try:
        yield session
    finally:
        session.close()
        transaction.rollback()
        connection.close()


def _create_user_with_email(db: Session, password: str) -> User:
    user = User(email=f"seller-review-{uuid4().hex[:8]}@example.com", display_name="테스트")
    db.add(user)
    db.flush()
    db.add(
        AuthIdentity(
            user_id=user.id,
            provider="email",
            password_hash=hash_password(password),
        )
    )
    db.flush()
    return user


def _login(client: TestClient, email: str, password: str) -> None:
    res = client.post(
        "/api/auth/login",
        json={"email": email, "password": password},
        headers={"Origin": "http://localhost:3000"},
    )
    assert res.status_code == 200


def test_seller_reviews_auth_isolation_and_atomic_reply(
    db_session: Session,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.setattr(settings, "image_base_url", "https://cdn.example.com")
    sync_codes(db_session)
    sync_aliases(db_session)

    password = f"Pw-{uuid4().hex}"
    buyer = _create_user_with_email(db_session, password)
    seller_a = _create_user_with_email(db_session, password)
    seller_b = _create_user_with_email(db_session, password)
    store_a = SellerStore(user_id=seller_a.id, store_name="스토어 A")
    store_b = SellerStore(user_id=seller_b.id, store_name="스토어 B")
    db_session.add_all([store_a, store_b])
    db_session.flush()

    prod_a = Product(
        name="겨울 패딩 조끼",
        brand="테스트브랜드",
        category="clothes",
        price=32000,
        s3_key="products/test-vest/main.png",
    )
    prod_b = Product(
        name="타 스토어 간식",
        brand="타브랜드",
        category="snack",
        price=12000,
        s3_key="products/other-snack/main.png",
    )
    db_session.add_all([prod_a, prod_b])
    db_session.flush()
    db_session.add_all(
        [
            SellerProductConfig(product_id=prod_a.id, store_id=store_a.id),
            SellerProductConfig(product_id=prod_b.id, store_id=store_b.id),
        ]
    )

    original_updated_at = datetime.now(UTC) - timedelta(days=2)
    r1 = Review(
        product_id=prod_a.id,
        source="form",
        answers={"size": "small"},
        rating=4,
        content="M이 조금 작았어요.",
        breed="maltipoo",
        weight_kg=4.2,
        chest_cm=36.0,
        size_label="M",
        created_at=original_updated_at,
        updated_at=original_updated_at,
    )
    r2 = Review(
        product_id=prod_a.id,
        source="collected",
        answers={"size": "large"},
        rating=3,
        content="조금 컸어요.",
        breed="poodle",
        size_label="L",
    )
    r3 = Review(
        product_id=prod_a.id,
        source="form",
        answers={"size": "just_right"},
        rating=5,
        content="딱 맞았어요.",
        breed="bichon",
        size_label="S",
    )
    r_other = Review(
        product_id=prod_b.id,
        source="form",
        answers={"appetite": "well"},
        rating=5,
        content="타 스토어 리뷰",
    )
    db_session.add_all([r1, r2, r3, r_other])
    db_session.flush()
    db_session.add(
        ReviewImage(review_id=r1.id, s3_key="reviews/r1/photo1.png", sort_order=1)
    )
    db_session.flush()

    def _override_get_db() -> Iterator[Session]:
        yield db_session

    app.dependency_overrides[get_db] = _override_get_db
    origin = {"Origin": "http://localhost:3000"}
    try:
        with TestClient(app) as anon_client:
            assert anon_client.get("/api/seller/reviews").status_code == 401

        with TestClient(app) as buyer_client:
            _login(buyer_client, buyer.email, password)
            assert buyer_client.get("/api/seller/reviews").status_code == 403

        with TestClient(app) as client_a:
            _login(client_a, seller_a.email, password)
            list_res = client_a.get("/api/seller/reviews")
            assert list_res.status_code == 200
            body = list_res.json()
            assert body["summary"]["totalCount"] == 3
            assert body["summary"]["unansweredCount"] == 3
            assert body["summary"]["fitIssueCount"] == 2
            assert body["summary"]["averageRating"] == 4.0
            assert len(body["repeatFitIssueProducts"]) == 1
            assert body["repeatFitIssueProducts"][0]["issueCount"] == 2

            r1_item = next(item for item in body["reviews"] if item["reviewId"] == str(r1.id))
            assert r1_item["productCategory"] == "clothes"
            assert r1_item["imageUrls"] == ["https://cdn.example.com/reviews/r1/photo1.png"]

            dash_before = client_a.get("/api/seller/dashboard").json()
            assert dash_before["kpis"]["unansweredReviews"] == 3
            assert dash_before["badges"]["unansweredReviews"] == 3

            # 빈 답글은 400
            bad_res = client_a.post(
                f"/api/seller/reviews/{r1.id}/reply",
                json={"sellerReply": "   "},
                headers=origin,
            )
            assert bad_res.status_code == 400

            # 2000자 초과 답글은 422
            too_long_res = client_a.post(
                f"/api/seller/reviews/{r1.id}/reply",
                json={"sellerReply": "가" * 2001},
                headers=origin,
            )
            assert too_long_res.status_code == 422

            # 타 스토어 리뷰 답글 시도는 404
            cross_res = client_a.post(
                f"/api/seller/reviews/{r_other.id}/reply",
                json={"sellerReply": "침범 답글"},
                headers=origin,
            )
            assert cross_res.status_code == 404

            # 최초 답글 등록
            reply_res = client_a.post(
                f"/api/seller/reviews/{r1.id}/reply",
                json={"sellerReply": "피드백 감사합니다!"},
                headers=origin,
            )
            assert reply_res.status_code == 200
            replied_body = reply_res.json()
            assert replied_body["sellerReply"] == "피드백 감사합니다!"
            assert replied_body["sellerRepliedAt"] is not None
            assert replied_body["sellerReplyUpdatedAt"] is None

            # 답글 수정 (ON CONFLICT DO UPDATE 경로)
            update_res = client_a.post(
                f"/api/seller/reviews/{r1.id}/reply",
                json={"sellerReply": "실측 검수 후 안내드리겠습니다."},
                headers=origin,
            )
            assert update_res.status_code == 200
            updated_body = update_res.json()
            assert updated_body["sellerReply"] == "실측 검수 후 안내드리겠습니다."
            assert updated_body["sellerReplyUpdatedAt"] is not None

            # 공용 reviews.updated_at이 변경되지 않았는지 확인
            db_session.expire_all()
            refreshed_r1 = db_session.get(Review, r1.id)
            assert refreshed_r1 is not None
            assert refreshed_r1.updated_at.replace(tzinfo=UTC) == original_updated_at

            dash_after = client_a.get("/api/seller/dashboard").json()
            assert dash_after["kpis"]["unansweredReviews"] == 2
            assert dash_after["badges"]["unansweredReviews"] == 2

        with TestClient(app) as client_b:
            _login(client_b, seller_b.email, password)
            b_res = client_b.get("/api/seller/reviews")
            assert b_res.status_code == 200
            assert b_res.json()["summary"]["totalCount"] == 1
            assert b_res.json()["summary"]["averageRating"] == 5.0
    finally:
        app.dependency_overrides.pop(get_db, None)


def test_unrated_only_reviews_return_none_average_rating(db_session: Session) -> None:
    password = f"Pw-{uuid4().hex}"
    seller = _create_user_with_email(db_session, password)
    store = SellerStore(user_id=seller.id, store_name="무별점 스토어")
    product = Product(
        name="무별점 상품",
        brand="테스트브랜드",
        category="clothes",
        price=15000,
        s3_key="products/unrated/main.png",
    )
    db_session.add_all([store, product])
    db_session.flush()
    db_session.add(SellerProductConfig(product_id=product.id, store_id=store.id))
    db_session.add(
        Review(
            product_id=product.id,
            source="form",
            answers={"size": "just_right"},
            rating=None,
            content="별점 없이 작성한 후기",
        )
    )
    db_session.flush()

    def _override_get_db() -> Iterator[Session]:
        yield db_session

    app.dependency_overrides[get_db] = _override_get_db
    try:
        with TestClient(app) as client:
            _login(client, seller.email, password)
            res = client.get("/api/seller/reviews")
            assert res.status_code == 200
            assert res.json()["summary"]["totalCount"] == 1
            assert res.json()["summary"]["averageRating"] is None
    finally:
        app.dependency_overrides.pop(get_db, None)
