from uuid import UUID, uuid4

from sqlalchemy.orm import Mapped, mapped_column

from app.core.db import Base


class User(Base):
    """보호자 한 명. 로그인에 필요한 칸은 로그인 방식을 정한 뒤 추가한다."""

    __tablename__ = "users"

    id: Mapped[UUID] = mapped_column(primary_key=True, default=uuid4)
    email: Mapped[str]
    display_name: Mapped[str]
