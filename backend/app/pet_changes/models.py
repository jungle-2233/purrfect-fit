from datetime import date, datetime
from uuid import UUID, uuid4

from sqlalchemy import CheckConstraint, ForeignKey, func
from sqlalchemy.orm import Mapped, mapped_column

from app.core.db import Base


class PetChange(Base):
    """보호자가 대화에서 말한 변화 하나. saved_at이 null이면 그 대화의 판정에만 쓴다."""

    __tablename__ = "pet_changes"
    __table_args__ = (
        CheckConstraint(
            "kind IN ('allergy', 'neck_cm', 'chest_cm', 'back_cm', 'weight_kg',"
            " 'weight_loss', 'weight_gain')",
            name="kind",
        ),
        CheckConstraint("value > 0", name="value"),
    )

    id: Mapped[UUID] = mapped_column(primary_key=True, default=uuid4)
    pet_id: Mapped[UUID] = mapped_column(ForeignKey("pets.id", ondelete="CASCADE"), index=True)
    session_id: Mapped[UUID]  # 대화 번호. 대화 저장소는 다른 스키마라 외래 키를 걸지 않는다
    kind: Mapped[str]
    value: Mapped[float | None]  # 실측값
    name: Mapped[str | None]  # 알레르기 원료 이름
    quote: Mapped[str]  # 보호자가 한 말
    happened_on: Mapped[date | None]  # 잰 날이나 변화를 본 날. 모르면 null
    # now()는 트랜잭션마다 하나라, 함께 적은 줄도 순서를 알 수 있게 실제 시각을 쓴다
    created_at: Mapped[datetime] = mapped_column(server_default=func.clock_timestamp())
    saved_at: Mapped[datetime | None]  # 프로필에 저장한 시각
    voided_at: Mapped[datetime | None]  # 정정한 시각. 줄은 지우지 않는다
