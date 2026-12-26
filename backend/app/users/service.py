from typing import Annotated
from uuid import UUID

from fastapi import Depends, HTTPException
from sqlalchemy import func, select
from sqlalchemy.dialects.postgresql import insert

from app.core.config import settings
from app.core.db import DbSession, engine
from app.users.models import User


def get_current_user_id(db: DbSession) -> UUID:
    """지금 로그인한 회원의 번호를 돌려준다.

    shortcut: 로그인 API가 없어 테스트 회원 한 명을 돌려준다. 로그인이 생기면 이 함수 안만 바꾼다.
    """
    email = settings.test_user_email
    # 서버에 설정이 잘못 올라가도 모두가 같은 회원이 되지 않게 DB 주소까지 확인한다
    if not email or engine.url.host not in ("localhost", "127.0.0.1"):
        raise HTTPException(status_code=401, detail="로그인이 필요합니다.")
    find = select(User.id).where(func.lower(User.email) == email.lower())
    user_id = db.scalar(find)
    if user_id is None:
        # 첫 요청 두 개가 동시에 와도 한 명만 만든다
        db.execute(
            insert(User).values(email=email, display_name="테스트 회원").on_conflict_do_nothing()
        )
        db.commit()
        user_id = db.scalars(find).one()
    return user_id


CurrentUserId = Annotated[UUID, Depends(get_current_user_id)]
