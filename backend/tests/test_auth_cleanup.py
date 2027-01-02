import asyncio
from datetime import UTC, datetime, timedelta
from unittest.mock import AsyncMock, Mock
from uuid import uuid4

import pytest
from sqlalchemy import select
from sqlalchemy.exc import OperationalError

from app.auth import cleanup
from app.auth.cleanup import delete_expired
from app.users.models import AuthSession, User


def test_only_expired_sessions_are_deleted(db):
    now = datetime.now(UTC)
    user = User(email=f"{uuid4()}@example.com", display_name="보호자")
    db.add(user)
    db.flush()
    family = uuid4()

    def add(name, expires_in, **values):
        row = AuthSession(
            user_id=user.id,
            family_id=family,
            token_hash=f"{name}-{uuid4()}",
            expires_at=now + timedelta(hours=expires_in),
            **values,
        )
        db.add(row)
        db.flush()
        return row.id

    active = add("active", 1)
    replaced = add("replaced", 1, revoked_at=now, replaced_by_id=active)
    expired = add("expired", -1)
    add("expired-replaced", -1, revoked_at=now, replaced_by_id=active)
    # 먼저 만료된 세션을 가리키고 있어도 만료 전이면 남는다
    pointing = add("pointing", 1, revoked_at=now, replaced_by_id=expired)

    delete_expired(db)

    left = db.scalars(select(AuthSession.id).where(AuthSession.user_id == user.id))
    assert set(left) == {active, replaced, pointing}


def test_failed_cleanup_is_logged_and_tried_again(monkeypatch, caplog):
    once = Mock(side_effect=OperationalError("delete", {}, Exception()))
    monkeypatch.setattr(cleanup, "_clean_once", once)
    monkeypatch.setattr(
        cleanup.asyncio, "sleep", AsyncMock(side_effect=[None, asyncio.CancelledError])
    )
    with pytest.raises(asyncio.CancelledError):
        asyncio.run(cleanup.clean())
    assert once.call_count == 2
    assert "만료된 로그인 세션을 지우지 못했습니다: OperationalError" in caplog.text
