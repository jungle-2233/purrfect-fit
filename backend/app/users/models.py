from datetime import datetime
from uuid import UUID, uuid4

from sqlalchemy import CheckConstraint, ForeignKey, Index, String, UniqueConstraint, func, text
from sqlalchemy.orm import Mapped, mapped_column

from app.core.db import Base, Timestamps


class User(Timestamps, Base):
    """회원 한 명. 프로필, 소비자·판매자 구분, 현재 토큰 세대 번호만 둔다."""

    __tablename__ = "users"
    # 대소문자만 다른 이메일도 같은 이메일로 본다
    __table_args__ = (
        Index("uq_users_email_lower", text("lower(email)"), unique=True),
        CheckConstraint("account_type IN ('buyer', 'seller')", name="account_type"),
    )

    id: Mapped[UUID] = mapped_column(primary_key=True, default=uuid4)
    email: Mapped[str]
    display_name: Mapped[str]
    account_type: Mapped[str] = mapped_column(default="buyer", server_default="buyer")
    token_version: Mapped[int] = mapped_column(default=0, server_default="0")


class UserAddress(Timestamps, Base):
    """회원 배송지. 주문에 저장된 배송지와 독립적으로 관리한다."""

    __tablename__ = "user_addresses"
    __table_args__ = (
        Index(
            "uq_user_addresses_default", "user_id", unique=True, postgresql_where=text("is_default")
        ),
    )

    id: Mapped[UUID] = mapped_column(primary_key=True, default=uuid4)
    user_id: Mapped[UUID] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), index=True)
    label: Mapped[str | None] = mapped_column(String(30))
    recipient_name: Mapped[str]
    phone: Mapped[str]
    postal_code: Mapped[str] = mapped_column(String(5))
    address: Mapped[str]
    address_detail: Mapped[str | None]
    is_default: Mapped[bool] = mapped_column(default=False, server_default=text("false"))


class AuthIdentity(Base):
    """로그인 수단 하나. 이메일 계정은 provider_subject 없이 users.email을 기준으로 삼는다."""

    __tablename__ = "auth_identities"
    __table_args__ = (
        CheckConstraint(
            "provider IN ('email', 'kakao', 'naver', 'google')",
            name="provider",
        ),
        CheckConstraint(
            "(provider = 'email' AND provider_subject IS NULL AND password_hash IS NOT NULL) "
            "OR (provider <> 'email' AND provider_subject IS NOT NULL)",
            name="provider_credentials",
        ),
        UniqueConstraint("user_id", "provider"),
        Index(
            "uq_auth_identities_provider_subject",
            "provider",
            "provider_subject",
            unique=True,
            postgresql_where=text("provider_subject IS NOT NULL"),
        ),
    )

    id: Mapped[UUID] = mapped_column(primary_key=True, default=uuid4)
    user_id: Mapped[UUID] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), index=True)
    provider: Mapped[str]
    provider_subject: Mapped[str | None]
    password_hash: Mapped[str | None]
    created_at: Mapped[datetime] = mapped_column(server_default=func.now())


class UserConsent(Base):
    """약관·개인정보·마케팅 동의 이력 (추가 전용 append-only)."""

    __tablename__ = "user_consents"
    __table_args__ = (
        CheckConstraint(
            "consent_type IN ('terms', 'privacy', 'marketing')",
            name="consent_type",
        ),
        Index(
            "ix_user_consents_user_type_created_at",
            "user_id",
            "consent_type",
            text("created_at DESC"),
        ),
    )

    id: Mapped[UUID] = mapped_column(primary_key=True, default=uuid4)
    user_id: Mapped[UUID] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"))
    consent_type: Mapped[str]
    version: Mapped[str]
    agreed: Mapped[bool]
    created_at: Mapped[datetime] = mapped_column(server_default=func.now())


class AuthSession(Base):
    """기기별 Refresh 토큰 저장소 (원본 대신 SHA-256 해시만 저장)."""

    __tablename__ = "auth_sessions"

    id: Mapped[UUID] = mapped_column(primary_key=True, default=uuid4)
    user_id: Mapped[UUID] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), index=True)
    family_id: Mapped[UUID] = mapped_column(index=True)
    token_hash: Mapped[str] = mapped_column(unique=True)
    remember_me: Mapped[bool] = mapped_column(default=False, server_default="false")
    expires_at: Mapped[datetime] = mapped_column(index=True)
    revoked_at: Mapped[datetime | None]
    replaced_by_id: Mapped[UUID | None] = mapped_column(
        ForeignKey("auth_sessions.id", ondelete="SET NULL")
    )
    created_at: Mapped[datetime] = mapped_column(server_default=func.now())
