from uuid import UUID, uuid4

from sqlalchemy import Index, text
from sqlalchemy.orm import Mapped, mapped_column

from app.core.db import Base, Timestamps


class User(Timestamps, Base):
    """보호자 한 명. 로그인에 필요한 칸은 로그인 방식을 정한 뒤 추가한다."""

    __tablename__ = "users"
    # 대소문자만 다른 이메일도 같은 이메일로 본다
    __table_args__ = (Index("uq_users_email_lower", text("lower(email)"), unique=True),)

    id: Mapped[UUID] = mapped_column(primary_key=True, default=uuid4)
    email: Mapped[str]
    display_name: Mapped[str]
