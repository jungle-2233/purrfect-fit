import hashlib
import secrets
from dataclasses import dataclass
from datetime import UTC, datetime, timedelta
from uuid import UUID

import jwt
from argon2 import PasswordHasher
from argon2.exceptions import InvalidHashError, VerificationError, VerifyMismatchError

from app.core.config import settings

_password_hasher = PasswordHasher()


@dataclass(frozen=True)
class AccessTokenClaims:
    """검증된 Access JWT의 최소 정보."""

    user_id: UUID
    family_id: UUID
    token_version: int


def hash_password(password: str) -> str:
    """Argon2id로 비밀번호를 해싱한다."""
    return _password_hasher.hash(password)


def verify_password(password: str, password_hash: str) -> bool:
    """저장된 Argon2 해시와 입력 비밀번호가 일치하는지 확인한다."""
    try:
        return _password_hasher.verify(password_hash, password)
    except (VerifyMismatchError, VerificationError, InvalidHashError):
        return False


def generate_refresh_token() -> str:
    """추측할 수 없는 랜덤 Refresh 토큰 원문을 만든다."""
    return secrets.token_urlsafe(32)


def hash_token(token: str) -> str:
    """DB에 원문을 저장하지 않도록 SHA-256 hex digest로 바꾼다."""
    return hashlib.sha256(token.encode("utf-8")).hexdigest()


def create_access_token(
    *,
    user_id: UUID,
    family_id: UUID,
    token_version: int,
    now: datetime | None = None,
) -> str:
    """짧은 수명의 Access JWT를 발급한다."""
    issued_at = now or datetime.now(UTC)
    expires_at = issued_at + timedelta(minutes=settings.access_token_expire_minutes)
    payload = {
        "sub": str(user_id),
        "sid": str(family_id),
        "ver": token_version,
        "iat": int(issued_at.timestamp()),
        "exp": int(expires_at.timestamp()),
    }
    return jwt.encode(
        payload,
        settings.jwt_secret_key.get_secret_value(),
        algorithm=settings.jwt_algorithm,
    )


def decode_access_token(token: str) -> AccessTokenClaims | None:
    """Access JWT의 서명과 만료를 검증하고 claims를 반환한다."""
    try:
        payload = jwt.decode(
            token,
            settings.jwt_secret_key.get_secret_value(),
            algorithms=[settings.jwt_algorithm],
            options={"require": ["sub", "sid", "ver", "exp"]},
        )
        return AccessTokenClaims(
            user_id=UUID(str(payload["sub"])),
            family_id=UUID(str(payload["sid"])),
            token_version=int(payload["ver"]),
        )
    except (jwt.PyJWTError, KeyError, TypeError, ValueError):
        return None
