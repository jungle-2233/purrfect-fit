from uuid import UUID, uuid4

from sqlalchemy import ForeignKey
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import Mapped, mapped_column

from app.core.db import Base, Timestamps


class VisitRecord(Timestamps, Base):
    """이용을 마친 예약에 가게가 한 번 남기는 기록. 글자 수와 사진 수는 코드에서 검사한다."""

    __tablename__ = "visit_records"

    id: Mapped[UUID] = mapped_column(primary_key=True, default=uuid4)
    reservation_id: Mapped[UUID] = mapped_column(ForeignKey("reservations.id"), unique=True)
    checks: Mapped[list[str]] = mapped_column(JSONB(none_as_null=True), default=list)
    memo: Mapped[str | None]
    special_note: Mapped[str | None]  # 가게가 적은 원문. AI에 보내지 않는다
    image_keys: Mapped[list[str]] = mapped_column(JSONB(none_as_null=True), default=list)
