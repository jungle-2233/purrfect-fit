from fastapi import APIRouter, Depends, HTTPException, Request, Response, status
from fastapi.responses import JSONResponse

from app.auth.dependencies import (
    ACCESS_COOKIE_NAME,
    REFRESH_COOKIE_NAME,
    CurrentUserStrict,
    ensure_allowed_origin,
    get_current_claims,
)
from app.auth.rate_limit import login_limit, signup_limit
from app.auth.schemas import AuthUserResponse, LoginRequest, MessageResponse, SignupRequest
from app.auth.service import (
    IssuedAuthResult,
    RecentRefreshRotationError,
    authenticate_with_email,
    normalize_email,
    register_user_with_email,
    revoke_all_user_sessions,
    revoke_session_family_by_refresh_token,
    rotate_refresh_session,
)
from app.core.config import settings
from app.core.db import DbSession

router = APIRouter(prefix="/auth", tags=["auth"])


def _client_ip(request: Request) -> str:
    # 배포 서버에서는 Caddy가 적어 준 접속자의 주소다 (Dockerfile의 --forwarded-allow-ips)
    return request.client.host if request.client else ""


def _set_auth_cookies(response: Response, result: IssuedAuthResult) -> None:
    response.set_cookie(
        key=ACCESS_COOKIE_NAME,
        value=result.access_token,
        httponly=True,
        secure=settings.cookie_secure,
        samesite=settings.cookie_samesite,
        max_age=settings.access_token_expire_minutes * 60,
        path="/",
    )
    response.set_cookie(
        key=REFRESH_COOKIE_NAME,
        value=result.refresh_token,
        httponly=True,
        secure=settings.cookie_secure,
        samesite=settings.cookie_samesite,
        max_age=result.refresh_max_age_seconds,
        path="/api/auth",
    )


def _clear_auth_cookies(response: Response) -> None:
    response.delete_cookie(
        key=ACCESS_COOKIE_NAME,
        httponly=True,
        secure=settings.cookie_secure,
        samesite=settings.cookie_samesite,
        path="/",
    )
    response.delete_cookie(
        key=REFRESH_COOKIE_NAME,
        httponly=True,
        secure=settings.cookie_secure,
        samesite=settings.cookie_samesite,
        path="/api/auth",
    )


@router.post(
    "/signup",
    response_model=AuthUserResponse,
    status_code=status.HTTP_201_CREATED,
    dependencies=[Depends(ensure_allowed_origin)],
)
def signup(
    payload: SignupRequest, request: Request, response: Response, db: DbSession
) -> AuthUserResponse:
    signup_limit.take(_client_ip(request))
    result = register_user_with_email(db, payload)
    _set_auth_cookies(response, result)
    return result.user


@router.post(
    "/login",
    response_model=AuthUserResponse,
    dependencies=[Depends(ensure_allowed_origin)],
)
def login(
    payload: LoginRequest, request: Request, response: Response, db: DbSession
) -> AuthUserResponse:
    # 이메일만 보고 막으면 남이 일부러 틀려 주인을 막을 수 있어 주소와 함께 센다
    attempt = f"{_client_ip(request)} {normalize_email(payload.email)}"
    login_limit.take(attempt)
    result = authenticate_with_email(db, payload)
    login_limit.forget(attempt)
    _set_auth_cookies(response, result)
    return result.user


@router.post(
    "/refresh",
    response_model=AuthUserResponse,
    dependencies=[Depends(ensure_allowed_origin)],
)
def refresh(request: Request, response: Response, db: DbSession) -> AuthUserResponse | JSONResponse:
    raw_refresh_token = request.cookies.get(REFRESH_COOKIE_NAME)
    if not raw_refresh_token:
        error_response = JSONResponse(
            status_code=status.HTTP_401_UNAUTHORIZED,
            content={"detail": "로그인이 필요합니다."},
        )
        _clear_auth_cookies(error_response)
        return error_response

    try:
        result = rotate_refresh_session(db, raw_refresh_token)
    except RecentRefreshRotationError as error:
        # 다중 탭 동시 갱신에서 이미 저장된 최신 쿠키를 덮어쓰지 않도록 쿠키를 지우지 않는다.
        return JSONResponse(
            status_code=status.HTTP_401_UNAUTHORIZED,
            content={"detail": error.detail},
        )
    except HTTPException as error:
        error_response = JSONResponse(
            status_code=error.status_code,
            content={"detail": error.detail},
        )
        _clear_auth_cookies(error_response)
        return error_response

    _set_auth_cookies(response, result)
    return result.user


@router.post(
    "/logout",
    response_model=MessageResponse,
    dependencies=[Depends(ensure_allowed_origin)],
)
def logout(request: Request, response: Response, db: DbSession) -> MessageResponse:
    revoke_session_family_by_refresh_token(db, request.cookies.get(REFRESH_COOKIE_NAME))
    _clear_auth_cookies(response)
    return MessageResponse(detail="로그아웃되었습니다.")


@router.post(
    "/logout-all",
    response_model=MessageResponse,
    dependencies=[Depends(ensure_allowed_origin)],
)
def logout_all(
    response: Response,
    db: DbSession,
    current_user: CurrentUserStrict,
) -> MessageResponse:
    revoke_all_user_sessions(db, current_user.user_id)
    _clear_auth_cookies(response)
    return MessageResponse(detail="모든 기기에서 로그아웃되었습니다.")


@router.get(
    "/check",
    status_code=status.HTTP_204_NO_CONTENT,
    dependencies=[Depends(get_current_claims)],
)
def check_login() -> None:
    """로그인했으면 204, 아니면 401. 배포 서버의 Caddy가 3D 강아지 서버로 넘기기 전에 묻는다."""


@router.get("/me", response_model=AuthUserResponse)
def get_me(
    current_user: CurrentUserStrict,
) -> AuthUserResponse:
    return current_user
