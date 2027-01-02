from typing import Annotated

from fastapi import Depends, HTTPException, Request, status
from sqlalchemy.orm import Session

from app.auth.schemas import AuthUserResponse
from app.auth.security import AccessTokenClaims, decode_access_token
from app.auth.service import load_verified_user_for_sensitive_action
from app.core.config import settings
from app.core.db import DbSession, engine

ACCESS_COOKIE_NAME = "purrfect_access"
REFRESH_COOKIE_NAME = "purrfect_refresh"


def ensure_allowed_origin(request: Request) -> None:
    """상태 변경 요청의 Origin 헤더가 허용된 프론트 출처인지 확인한다 (CSRF 방어)."""
    origin = request.headers.get("origin")
    if origin and origin not in settings.cors_origins:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="허용되지 않은 요청 출처입니다.",
        )


def _extract_access_token(request: Request) -> str | None:
    authorization = request.headers.get("authorization")
    if authorization and authorization.lower().startswith("bearer "):
        token = authorization[7:].strip()
        if token:
            return token

    return request.cookies.get(ACCESS_COOKIE_NAME)


def get_current_claims(request: Request) -> AccessTokenClaims:
    """일반 API용: Access JWT의 서명과 만료만 검증한다 (DB 무조회)."""
    raw_token = _extract_access_token(request)
    if not raw_token:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="로그인이 필요합니다.",
        )

    claims = decode_access_token(raw_token)
    if claims is None:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="인증 정보가 유효하지 않습니다.",
        )

    return claims


def get_current_user_strict(
    db: DbSession,
    claims: Annotated[AccessTokenClaims, Depends(get_current_claims)],
) -> AuthUserResponse:
    """민감 API용: token_version과 세션 패밀리(sid) 활성 여부를 DB에서 즉시 재검증한다."""
    return load_verified_user_for_sensitive_action(
        db,
        user_id=claims.user_id,
        family_id=claims.family_id,
        token_version=claims.token_version,
    )


def check_session(claims: AccessTokenClaims) -> None:
    """로그아웃한 기기면 401로 답한다. AI나 사진을 기다리는 동안 DB 연결을 잡지 않게 바로 닫는다."""
    with Session(engine) as db:
        get_current_user_strict(db, claims)


CurrentUserStrict = Annotated[AuthUserResponse, Depends(get_current_user_strict)]


def get_admin_user(user: CurrentUserStrict) -> AuthUserResponse:
    """관리자 API용. 관리자는 서버 설정(ADMIN_USER_IDS)으로만 정한다."""
    if user.user_id not in settings.admin_user_ids:
        raise HTTPException(status.HTTP_403_FORBIDDEN, "관리자만 볼 수 있어요.")
    return user


AdminUser = Annotated[AuthUserResponse, Depends(get_admin_user)]
