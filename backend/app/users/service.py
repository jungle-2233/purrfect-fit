from asyncio import Semaphore
from datetime import UTC, datetime
from typing import Annotated
from uuid import UUID

from fastapi import Depends, HTTPException, Request
from fastapi.concurrency import run_in_threadpool
from sqlalchemy import select, update
from sqlalchemy.orm import Session

from app.auth.dependencies import check_session, get_current_claims
from app.auth.schemas import AccountType, AuthUserResponse
from app.auth.security import AccessTokenClaims, hash_password, verify_password
from app.auth.service import get_latest_marketing_opt_in
from app.core.config import settings
from app.users.models import AuthIdentity, AuthSession, User, UserConsent
from app.users.schemas import PasswordChange, UserUpdate

# 확인하는 요청이 스레드를 모두 차지한 채 DB 커넥션을 기다리면 서버가 멈춘다 (core/db.py의 _slots).
# DbSession이 이미 자리를 쥐었을 수 있어 _slots를 또 기다리지 않고 따로 센다
_checks = Semaphore(5)


async def get_current_user_id(
    request: Request, claims: Annotated[AccessTokenClaims, Depends(get_current_claims)]
) -> UUID:
    """지금 로그인한 회원의 번호를 돌려준다. 로그인하지 않았으면 401로 답한다.

    내용을 바꾸는 요청은 로그아웃한 기기를 바로 막는다.
    보기만 하는 요청은 토큰이 끝날 때까지 통과한다.
    """
    if request.method != "GET":
        async with _checks:
            await run_in_threadpool(check_session, claims)
    return claims.user_id


CurrentUserId = Annotated[UUID, Depends(get_current_user_id)]

WRONG_ACCOUNT = {
    "buyer": "판매자 계정으로는 주문과 반려견 등록을 할 수 없어요. 소비자 계정으로 이용해 주세요.",
    "seller": "소비자 계정으로는 가게를 만들 수 없어요. 판매자 계정으로 가입해 주세요.",
}


def require_account_type(db: Session, user_id: UUID, account_type: AccountType) -> None:
    """소비자와 판매자 계정을 나눈다. 다른 쪽 계정이면 403으로 답한다."""
    if db.scalar(select(User.account_type).where(User.id == user_id)) != account_type:
        raise HTTPException(403, WRONG_ACCOUNT[account_type])


def update_user(db: Session, user_id: UUID, data: UserUpdate) -> AuthUserResponse:
    # 동시에 두 번 저장해도 같은 동의가 두 줄 쌓이지 않게 회원 줄을 잠근다
    user = db.get_one(User, user_id, with_for_update=True)
    if "display_name" in data.model_fields_set:
        user.display_name = data.display_name
    marketing_opt_in = get_latest_marketing_opt_in(db, user_id)
    if "marketing_opt_in" in data.model_fields_set and data.marketing_opt_in != marketing_opt_in:
        marketing_opt_in = data.marketing_opt_in
        db.add(
            UserConsent(
                user_id=user_id,
                consent_type="marketing",
                version=settings.current_marketing_version,
                agreed=marketing_opt_in,
            )
        )
    result = AuthUserResponse(
        user_id=user.id,
        email=user.email,
        display_name=user.display_name,
        account_type=user.account_type,
        marketing_opt_in=marketing_opt_in,
    )
    db.commit()
    return result


def change_password(db: Session, user_id: UUID, family_id: UUID, data: PasswordChange) -> None:
    identity = db.scalar(
        select(AuthIdentity)
        .where(AuthIdentity.user_id == user_id, AuthIdentity.provider == "email")
        .with_for_update()
    )
    if identity is None or not verify_password(data.current_password, identity.password_hash or ""):
        # 401로 답하면 프론트가 로그인이 풀린 것으로 본다
        raise HTTPException(status_code=400, detail="지금 비밀번호가 맞지 않아요.")
    identity.password_hash = hash_password(data.new_password)
    db.execute(
        update(AuthSession)
        .where(
            AuthSession.user_id == user_id,
            AuthSession.family_id != family_id,
            AuthSession.revoked_at.is_(None),
        )
        .values(revoked_at=datetime.now(UTC))
    )
    db.commit()
