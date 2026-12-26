from typing import Annotated
from uuid import UUID

from fastapi import Depends

from app.auth.dependencies import get_current_claims
from app.auth.security import AccessTokenClaims


def get_current_user_id(claims: Annotated[AccessTokenClaims, Depends(get_current_claims)]) -> UUID:
    """지금 로그인한 회원의 번호를 돌려준다. 로그인하지 않았으면 401로 답한다."""
    return claims.user_id


CurrentUserId = Annotated[UUID, Depends(get_current_user_id)]
