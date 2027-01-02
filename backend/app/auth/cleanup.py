"""만료된 로그인 세션을 지운다. 서버가 켜져 있는 동안 main.py가 뒤에서 돌린다."""

import asyncio
import logging
from datetime import UTC, datetime

from sqlalchemy import delete
from sqlalchemy.exc import SQLAlchemyError
from sqlalchemy.orm import Session

from app.core.db import engine
from app.users.models import AuthSession

EVERY_SECONDS = 60 * 60

logger = logging.getLogger(__name__)


async def clean() -> None:
    while True:
        try:
            await asyncio.to_thread(_clean_once)
        except SQLAlchemyError as error:
            logger.error("만료된 로그인 세션을 지우지 못했습니다: %s", type(error).__name__)
        await asyncio.sleep(EVERY_SECONDS)


def _clean_once() -> None:
    with Session(engine) as db:
        delete_expired(db)


def delete_expired(db: Session) -> None:
    """폐기했어도 만료 전이면 남긴다. 이미 쓴 갱신 토큰이 다시 들어온 것을 알아채는 데 쓴다."""
    db.execute(delete(AuthSession).where(AuthSession.expires_at <= datetime.now(UTC)))
    db.commit()
