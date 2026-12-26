from datetime import datetime
from typing import Protocol
from uuid import UUID

from sqlalchemy import select, update
from sqlalchemy.orm import Session

from app.users.models import AuthSession


class AuthSessionStore(Protocol):
    """Refresh 세션과 즉시 차단 상태 저장소 계약 (DB / Redis·ElastiCache 교체 경계)."""

    def create_session(
        self,
        *,
        user_id: UUID,
        family_id: UUID,
        token_hash: str,
        remember_me: bool,
        expires_at: datetime,
    ) -> AuthSession: ...

    def get_by_token_hash(
        self,
        token_hash: str,
        *,
        for_update: bool = False,
    ) -> AuthSession | None: ...

    def mark_replaced(
        self,
        session: AuthSession,
        *,
        revoked_at: datetime,
        replaced_by_id: UUID,
    ) -> None: ...

    def mark_revoked(self, session: AuthSession, *, revoked_at: datetime) -> None: ...

    def revoke_family(self, family_id: UUID, *, revoked_at: datetime) -> None: ...

    def revoke_all_for_user(self, user_id: UUID, *, revoked_at: datetime) -> None: ...

    def has_active_family(
        self,
        *,
        user_id: UUID,
        family_id: UUID,
        now: datetime,
    ) -> bool: ...


class PostgresAuthSessionStore:
    """PostgreSQL auth_sessions 테이블 기반 AuthSessionStore 구현."""

    def __init__(self, db: Session) -> None:
        self._db = db

    def create_session(
        self,
        *,
        user_id: UUID,
        family_id: UUID,
        token_hash: str,
        remember_me: bool,
        expires_at: datetime,
    ) -> AuthSession:
        auth_session = AuthSession(
            user_id=user_id,
            family_id=family_id,
            token_hash=token_hash,
            remember_me=remember_me,
            expires_at=expires_at,
        )
        self._db.add(auth_session)
        self._db.flush()
        return auth_session

    def get_by_token_hash(
        self,
        token_hash: str,
        *,
        for_update: bool = False,
    ) -> AuthSession | None:
        statement = select(AuthSession).where(AuthSession.token_hash == token_hash)
        if for_update:
            statement = statement.with_for_update()
        return self._db.scalar(statement)

    def mark_replaced(
        self,
        session: AuthSession,
        *,
        revoked_at: datetime,
        replaced_by_id: UUID,
    ) -> None:
        session.revoked_at = revoked_at
        session.replaced_by_id = replaced_by_id

    def mark_revoked(self, session: AuthSession, *, revoked_at: datetime) -> None:
        session.revoked_at = revoked_at

    def revoke_family(self, family_id: UUID, *, revoked_at: datetime) -> None:
        self._db.execute(
            update(AuthSession)
            .where(AuthSession.family_id == family_id, AuthSession.revoked_at.is_(None))
            .values(revoked_at=revoked_at)
        )

    def revoke_all_for_user(self, user_id: UUID, *, revoked_at: datetime) -> None:
        self._db.execute(
            update(AuthSession)
            .where(AuthSession.user_id == user_id, AuthSession.revoked_at.is_(None))
            .values(revoked_at=revoked_at)
        )

    def has_active_family(
        self,
        *,
        user_id: UUID,
        family_id: UUID,
        now: datetime,
    ) -> bool:
        active_id = self._db.scalar(
            select(AuthSession.id)
            .where(
                AuthSession.user_id == user_id,
                AuthSession.family_id == family_id,
                AuthSession.revoked_at.is_(None),
                AuthSession.expires_at > now,
            )
            .limit(1)
        )
        return active_id is not None
