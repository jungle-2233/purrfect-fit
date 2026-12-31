from typing import Any
from uuid import UUID, uuid4

from sqlalchemy import CheckConstraint, ForeignKey
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import Mapped, mapped_column

from app.core.db import Base, Timestamps


class PetModel(Timestamps, Base):
    """강아지 한 마리의 3D 정보.

    다시 만드는 동안과 실패했을 때는 이전 base_model과 look을 지우지 않는다.
    완성되면 새 값으로 바꾼다.
    """

    __tablename__ = "pet_models"
    __table_args__ = (
        CheckConstraint("status IN ('processing', 'ready', 'failed')", name="status"),
    )

    id: Mapped[UUID] = mapped_column(primary_key=True, default=uuid4)
    pet_id: Mapped[UUID] = mapped_column(ForeignKey("pets.id", ondelete="CASCADE"), unique=True)
    base_model: Mapped[str | None]  # 기본 3D 이름. 예: shiba
    look: Mapped[dict[str, Any] | None] = mapped_column(
        JSONB(none_as_null=True)
    )  # 사진에서 읽은 털색, 귀 등
    status: Mapped[str] = mapped_column(default="processing")
    failure_reason: Mapped[str | None]
    # 사진으로 만든 이 강아지만의 3D. 다 만들어진 뒤에만 저장한다
    custom_model_id: Mapped[str | None]  # 3D 서버(tools/dog-model의 dog_maker)가 준 번호
    photo_key: Mapped[str | None]  # 그 3D를 만든 사진들을 알아보는 짧은 값. 계산은 photo_key.py
