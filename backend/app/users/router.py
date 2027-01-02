from typing import Annotated

from fastapi import APIRouter, Depends

from app.auth.dependencies import CurrentUserStrict, ensure_allowed_origin, get_current_claims
from app.auth.schemas import AuthUserResponse
from app.auth.security import AccessTokenClaims
from app.core.db import DbSession
from app.users import addresses, service
from app.users.schemas import PasswordChange, UserUpdate

router = APIRouter(prefix="/users", tags=["users"], dependencies=[Depends(ensure_allowed_origin)])
router.include_router(addresses.router)


@router.patch("/me")
def update_me(data: UserUpdate, db: DbSession, user: CurrentUserStrict) -> AuthUserResponse:
    """내 이름과 마케팅 수신 동의를 고친다. 지금 회원 정보는 GET /auth/me로 읽는다."""
    return service.update_user(db, user.user_id, data)


@router.post("/me/password", status_code=204)
def change_password(
    data: PasswordChange,
    db: DbSession,
    user: CurrentUserStrict,
    claims: Annotated[AccessTokenClaims, Depends(get_current_claims)],
) -> None:
    """비밀번호를 바꾼다. 이 기기는 로그인을 유지하고 다른 기기는 모두 로그아웃한다."""
    service.change_password(db, user.user_id, claims.family_id, data)
