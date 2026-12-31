from asyncio import Semaphore
from collections.abc import AsyncIterator, Iterator
from datetime import datetime
from importlib import import_module
from pathlib import Path
from typing import Annotated

from fastapi import Depends
from sqlalchemy import DateTime, MetaData, Numeric, Text, create_engine, func
from sqlalchemy.orm import DeclarativeBase, Mapped, Session, mapped_column

from app.core.config import settings

engine = create_engine(
    settings.database_url.get_secret_value(),
    pool_pre_ping=True,
    pool_size=settings.db_pool_size,
    max_overflow=settings.db_max_overflow,
    connect_args={"connect_timeout": 5},
)


class Base(DeclarativeBase):
    # models.py의 Python 타입을 DB 타입으로 바꾸는 규칙
    type_annotation_map = {
        str: Text,
        float: Numeric(asdecimal=False),
        datetime: DateTime(timezone=True),
    }
    # 제약 조건 이름을 고정해야 나중에 마이그레이션에서 지우거나 바꿀 수 있다
    metadata = MetaData(
        naming_convention={
            "ix": "ix_%(column_0_label)s",
            "uq": "uq_%(table_name)s_%(column_0_name)s",
            "ck": "ck_%(table_name)s_%(constraint_name)s",
            "fk": "fk_%(table_name)s_%(column_0_name)s_%(referred_table_name)s",
            "pk": "pk_%(table_name)s",
        }
    )


class Timestamps:
    """만든 시각과 고친 시각이 필요한 테이블이 Base와 함께 상속한다."""

    created_at: Mapped[datetime] = mapped_column(server_default=func.now(), sort_order=100)
    updated_at: Mapped[datetime] = mapped_column(
        server_default=func.now(), onupdate=func.now(), sort_order=100
    )


def import_models() -> None:
    """app/<기능>/models.py를 모두 불러와 Base에 테이블을 등록한다."""
    for path in sorted(Path(__file__).parents[1].glob("*/models.py")):
        import_module(f"app.{path.parent.name}.models")


# 요청 스레드가 모두 커넥션을 기다리면, 커넥션을 쥔 요청이 응답을 만들 스레드가 없어 함께 멈춘다.
# 그래서 커넥션 수만큼만 들여보내고, 나머지는 스레드를 쓰지 않고 기다리게 한다
_slots = Semaphore(settings.db_pool_size + settings.db_max_overflow)


async def _db_slot() -> AsyncIterator[None]:
    async with _slots:
        yield


# scope="function": 응답을 보내고 백그라운드 작업(AI)을 하는 동안에는 커넥션과 자리를 쥐지 않는다
def get_db(_: Annotated[None, Depends(_db_slot, scope="function")]) -> Iterator[Session]:
    with Session(engine) as session:
        yield session


# 사진처럼 받는 데 오래 걸리는 것은 라우터 함수에서 DbSession보다 앞에 적는다
DbSession = Annotated[Session, Depends(get_db, scope="function")]
