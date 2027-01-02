import re
from dataclasses import dataclass
from datetime import UTC, datetime, timedelta
from uuid import UUID, uuid4

from fastapi import HTTPException, status
from sqlalchemy import desc, func, select, update
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.auth.schemas import AuthUserResponse, LoginRequest, SignupRequest
from app.auth.security import (
    create_access_token,
    generate_refresh_token,
    hash_password,
    hash_token,
    verify_password,
)
from app.auth.session_store import AuthSessionStore, PostgresAuthSessionStore
from app.core.config import settings
from app.users.models import AuthIdentity, AuthSession, User, UserConsent

EMAIL_PATTERN = re.compile(r"^[^\s@]+@[^\s@]+\.[^\s@]+$")
INVALID_CREDENTIALS_MESSAGE = "이메일 또는 비밀번호가 올바르지 않습니다."
# 없는 이메일 로그인 시에도 Argon2 검증 비용을 맞춰 응답 시간 차이를 줄인다.
_DUMMY_PASSWORD_HASH = hash_password("dummy-password-for-timing-protection")


class RecentRefreshRotationError(Exception):
    """교체 직후 유예 구간 내 중복 Refresh 요청 (새 쿠키를 지우면 안 됨)."""

    def __init__(self, detail: str = "이미 갱신된 세션입니다. 다시 시도해 주세요.") -> None:
        super().__init__(detail)
        self.detail = detail


@dataclass(frozen=True)
class IssuedAuthResult:
    user: AuthUserResponse
    access_token: str
    refresh_token: str
    remember_me: bool
    refresh_max_age_seconds: int


def normalize_email(email: str) -> str:
    return email.strip().lower()


def _resolve_session_store(
    db: Session,
    session_store: AuthSessionStore | None,
) -> AuthSessionStore:
    return session_store or PostgresAuthSessionStore(db)


def _refresh_lifetime(remember_me: bool) -> timedelta:
    if remember_me:
        return timedelta(days=settings.refresh_token_remember_days)
    return timedelta(hours=settings.refresh_token_expire_hours)


def _issue_session_tokens(
    db: Session,
    user: User,
    *,
    session_store: AuthSessionStore,
    remember_me: bool,
    family_id: UUID | None = None,
    now: datetime | None = None,
) -> tuple[AuthSession, IssuedAuthResult]:
    issued_at = now or datetime.now(UTC)
    resolved_family_id = family_id or uuid4()
    lifetime = _refresh_lifetime(remember_me)
    refresh_token = generate_refresh_token()

    auth_session = session_store.create_session(
        user_id=user.id,
        family_id=resolved_family_id,
        token_hash=hash_token(refresh_token),
        remember_me=remember_me,
        expires_at=issued_at + lifetime,
    )

    access_token = create_access_token(
        user_id=user.id,
        family_id=resolved_family_id,
        token_version=user.token_version,
        now=issued_at,
    )
    marketing_opt_in = get_latest_marketing_opt_in(db, user.id)
    result = IssuedAuthResult(
        user=AuthUserResponse(
            user_id=user.id,
            email=user.email,
            display_name=user.display_name,
            account_type=user.account_type,
            marketing_opt_in=marketing_opt_in,
        ),
        access_token=access_token,
        refresh_token=refresh_token,
        remember_me=remember_me,
        refresh_max_age_seconds=int(lifetime.total_seconds()),
    )
    return auth_session, result


def get_latest_marketing_opt_in(db: Session, user_id: UUID) -> bool:
    agreed = db.scalar(
        select(UserConsent.agreed)
        .where(UserConsent.user_id == user_id, UserConsent.consent_type == "marketing")
        .order_by(desc(UserConsent.created_at), desc(UserConsent.id))
        .limit(1)
    )
    return bool(agreed)


def register_user_with_email(
    db: Session,
    payload: SignupRequest,
    *,
    session_store: AuthSessionStore | None = None,
) -> IssuedAuthResult:
    display_name = payload.display_name.strip()
    normalized_email = normalize_email(payload.email)
    if not display_name:
        raise HTTPException(status_code=400, detail="이름(닉네임)을 입력해 주세요.")

    if not EMAIL_PATTERN.match(normalized_email):
        raise HTTPException(status_code=400, detail="이메일 형식을 확인해 주세요.")

    if not payload.agreed_terms or not payload.agreed_privacy:
        raise HTTPException(status_code=400, detail="필수 약관에 동의해 주세요.")

    existing = db.scalar(select(User.id).where(func.lower(User.email) == normalized_email))
    if existing is not None:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="이미 가입된 이메일입니다.",
        )

    user = User(
        email=normalized_email,
        display_name=display_name,
        account_type=payload.account_type,
    )
    db.add(user)
    try:
        db.flush()
    except IntegrityError as error:
        db.rollback()
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="이미 가입된 이메일입니다.",
        ) from error

    identity = AuthIdentity(
        user_id=user.id,
        provider="email",
        provider_subject=None,
        password_hash=hash_password(payload.password),
    )
    consents = [
        UserConsent(
            user_id=user.id,
            consent_type="terms",
            version=settings.current_terms_version,
            agreed=True,
        ),
        UserConsent(
            user_id=user.id,
            consent_type="privacy",
            version=settings.current_privacy_version,
            agreed=True,
        ),
        UserConsent(
            user_id=user.id,
            consent_type="marketing",
            version=settings.current_marketing_version,
            agreed=payload.marketing_opt_in,
        ),
    ]
    db.add(identity)
    db.add_all(consents)
    store = _resolve_session_store(db, session_store)
    _, result = _issue_session_tokens(
        db,
        user,
        session_store=store,
        remember_me=payload.remember_me,
    )
    db.commit()
    return result


def authenticate_with_email(
    db: Session,
    payload: LoginRequest,
    *,
    session_store: AuthSessionStore | None = None,
) -> IssuedAuthResult:
    normalized_email = normalize_email(payload.email)
    if not EMAIL_PATTERN.match(normalized_email):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail=INVALID_CREDENTIALS_MESSAGE,
        )

    row = db.execute(
        select(User, AuthIdentity.password_hash)
        .join(AuthIdentity, AuthIdentity.user_id == User.id)
        .where(func.lower(User.email) == normalized_email, AuthIdentity.provider == "email")
    ).first()
    if row is None or not row[1]:
        verify_password(payload.password, _DUMMY_PASSWORD_HASH)
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail=INVALID_CREDENTIALS_MESSAGE,
        )

    if not verify_password(payload.password, row[1]):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail=INVALID_CREDENTIALS_MESSAGE,
        )

    user: User = row[0]
    store = _resolve_session_store(db, session_store)
    _, result = _issue_session_tokens(
        db,
        user,
        session_store=store,
        remember_me=payload.remember_me,
    )
    db.commit()
    return result


def rotate_refresh_session(
    db: Session,
    raw_refresh_token: str,
    *,
    session_store: AuthSessionStore | None = None,
) -> IssuedAuthResult:
    now = datetime.now(UTC)
    store = _resolve_session_store(db, session_store)
    current = store.get_by_token_hash(hash_token(raw_refresh_token), for_update=True)
    if current is None:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="로그인이 필요합니다.",
        )

    # 교체 직후 유예 시간 내 재사용은 다중 탭 동시 요청으로 보고 family를 유지한다.
    if current.revoked_at is not None or current.replaced_by_id is not None:
        grace_window = timedelta(seconds=settings.refresh_reuse_grace_seconds)
        is_recent_rotation = (
            current.replaced_by_id is not None
            and current.revoked_at is not None
            and now - current.revoked_at <= grace_window
        )
        if is_recent_rotation:
            raise RecentRefreshRotationError()

        store.revoke_family(current.family_id, revoked_at=now)
        db.commit()
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="보안을 위해 다시 로그인해 주세요.",
        )

    if current.expires_at <= now:
        store.mark_revoked(current, revoked_at=now)
        db.commit()
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="로그인이 만료되었습니다. 다시 로그인해 주세요.",
        )

    user = db.get(User, current.user_id)
    if user is None:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="로그인이 필요합니다.",
        )

    next_session, result = _issue_session_tokens(
        db,
        user,
        session_store=store,
        remember_me=current.remember_me,
        family_id=current.family_id,
        now=now,
    )
    store.mark_replaced(current, revoked_at=now, replaced_by_id=next_session.id)
    db.commit()
    return result


def revoke_session_family_by_refresh_token(
    db: Session,
    raw_refresh_token: str | None,
    *,
    session_store: AuthSessionStore | None = None,
) -> None:
    if not raw_refresh_token:
        return

    store = _resolve_session_store(db, session_store)
    current = store.get_by_token_hash(hash_token(raw_refresh_token))
    if current is None:
        return

    store.revoke_family(current.family_id, revoked_at=datetime.now(UTC))
    db.commit()


def revoke_all_user_sessions(
    db: Session,
    user_id: UUID,
    *,
    session_store: AuthSessionStore | None = None,
) -> None:
    now = datetime.now(UTC)
    store = _resolve_session_store(db, session_store)
    db.execute(update(User).where(User.id == user_id).values(token_version=User.token_version + 1))
    store.revoke_all_for_user(user_id, revoked_at=now)
    db.commit()


def load_verified_user_for_sensitive_action(
    db: Session,
    *,
    user_id: UUID,
    family_id: UUID,
    token_version: int,
    session_store: AuthSessionStore | None = None,
) -> AuthUserResponse:
    user = db.get(User, user_id)
    if user is None or user.token_version != token_version:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="인증 정보가 만료되었습니다. 다시 로그인해 주세요.",
        )

    store = _resolve_session_store(db, session_store)
    if not store.has_active_family(user_id=user.id, family_id=family_id, now=datetime.now(UTC)):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="인증 정보가 만료되었습니다. 다시 로그인해 주세요.",
        )

    return AuthUserResponse(
        user_id=user.id,
        email=user.email,
        display_name=user.display_name,
        account_type=user.account_type,
        marketing_opt_in=get_latest_marketing_opt_in(db, user.id),
    )
