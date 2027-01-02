from contextlib import nullcontext
from unittest.mock import AsyncMock, Mock
from uuid import uuid4

import pytest
from fastapi.testclient import TestClient
from sqlalchemy.orm import Session

from app.auth.rate_limit import login_limit, signup_limit
from app.auth.security import create_access_token
from app.codes.seed import sync_codes
from app.core.ai import AiCallError
from app.core.config import settings
from app.core.db import engine, get_db
from app.main import app
from app.products.models import IngredientAlias
from app.users.models import User


@pytest.fixture(autouse=True)
def no_dog_clothes(monkeypatch):
    # 내 .env에 옷 만드는 서버가 적혀 있어도, 테스트가 진짜 상품을 만들거나 AI를 부르지 않는다
    monkeypatch.setattr(settings, "dog_clothes_url", "")
    monkeypatch.setattr(settings, "read_labels_per_day", 0)
    monkeypatch.setattr(settings, "read_sizes_per_day", 0)


@pytest.fixture(autouse=True)
def no_rate_limit_left():
    # 테스트는 모두 같은 주소로 요청해서, 앞 테스트가 센 횟수가 남으면 막힌다
    login_limit.clear()
    signup_limit.clear()


@pytest.fixture(autouse=True)
def no_consult_ai(monkeypatch):
    # 내 .env에 키가 있어도 상담 테스트가 진짜 AI를 부르지 않는다
    off = Mock(side_effect=AiCallError("unconfigured", "테스트"))
    monkeypatch.setattr("app.consults.reading.resolve_photo_model", off)


@pytest.fixture(autouse=True)
def no_penpal_cleanup(monkeypatch):
    # 테스트가 내 DB에 있던 지난 펜팔을 지우지 않는다
    monkeypatch.setattr("app.main.clean_penpals", AsyncMock())


@pytest.fixture(autouse=True)
def no_session_cleanup(monkeypatch):
    # 서버를 켜는 테스트가 내 DB의 만료된 세션을 지우지 않는다
    monkeypatch.setattr("app.main.clean_sessions", AsyncMock())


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


@pytest.fixture(autouse=True)
def no_session_check(request, monkeypatch):
    # 테스트는 로그인 기록 없이 토큰만 만들어 쓴다. 확인 자체는 test_auth가 real_session으로 본다
    if "real_session" not in request.fixturenames:
        monkeypatch.setattr("app.users.service.check_session", lambda claims: None)


@pytest.fixture
def real_session():
    """로그아웃한 기기인지 진짜로 확인한다."""


@pytest.fixture
def client(db, monkeypatch):
    user = User(email=f"{uuid4()}@example.com", display_name="테스트 보호자")
    db.add(user)
    db.commit()
    token = create_access_token(user_id=user.id, family_id=uuid4(), token_version=0)
    app.dependency_overrides[get_db] = lambda: db
    monkeypatch.setattr("app.consults.router.Session", lambda _: nullcontext(db))
    yield TestClient(app, headers={"Authorization": f"Bearer {token}"})
    app.dependency_overrides.clear()
