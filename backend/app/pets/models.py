from datetime import date, datetime
from uuid import UUID, uuid4

from sqlalchemy import CheckConstraint, ForeignKey, func
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import Mapped, mapped_column

from app.core.db import Base, Timestamps


class Pet(Timestamps, Base):
    """강아지 한 마리. 한 보호자에 3마리까지이고, 저장할 때 service.py에서 검사한다."""

    __tablename__ = "pets"
    __table_args__ = (
        CheckConstraint("gender IN ('male', 'female', 'unknown')", name="gender"),
        CheckConstraint("neuter_status IN ('neutered', 'intact', 'unknown')", name="neuter_status"),
        CheckConstraint("allergy_status IN ('unknown', 'none', 'has')", name="allergy_status"),
        CheckConstraint("weight_kg > 0", name="weight_kg"),
        CheckConstraint("neck_cm > 0", name="neck_cm"),
        CheckConstraint("chest_cm > 0", name="chest_cm"),
        CheckConstraint("back_cm > 0", name="back_cm"),
        CheckConstraint(
            "walk_greeting IN ('friendly', 'shy', 'reactive', 'unknown')", name="walk_greeting"
        ),
        CheckConstraint("walk_bite IN ('no', 'yes', 'unknown')", name="walk_bite"),
        CheckConstraint("walk_pace IN ('slow', 'normal', 'fast')", name="walk_pace"),
        CheckConstraint("walk_minutes IN (20, 40, 60, 90)", name="walk_minutes"),
        # 산책 성향은 네 칸을 한 번에 채운다
        CheckConstraint(
            "num_nulls(walk_greeting, walk_bite, walk_pace, walk_minutes) IN (0, 4)",
            name="walk_temper",
        ),
    )

    id: Mapped[UUID] = mapped_column(primary_key=True, default=uuid4)
    user_id: Mapped[UUID] = mapped_column(ForeignKey("users.id"), index=True)
    name: Mapped[str]
    breed: Mapped[str | None]
    birth_date: Mapped[date | None]  # 나이는 저장하지 않고 계산한다
    is_birth_date_estimated: Mapped[bool] = mapped_column(default=False)
    gender: Mapped[str] = mapped_column(default="unknown")
    neuter_status: Mapped[str] = mapped_column(default="unknown")
    weight_kg: Mapped[float | None]
    neck_cm: Mapped[float | None]
    chest_cm: Mapped[float | None]
    back_cm: Mapped[float | None]
    allergy_status: Mapped[str] = mapped_column(default="unknown")
    # 좋아하는 것과 싫어하는 것. 예: {"like": ["부드러움"], "dislike": ["바스락거림"]}
    preferences: Mapped[dict[str, list[str]]] = mapped_column(
        JSONB(none_as_null=True), default=lambda: {"like": [], "dislike": []}
    )
    # 산책 성향. 산책 모임에서 받기 전에는 네 칸 모두 null이다
    walk_greeting: Mapped[str | None]  # 다른 개를 만났을 때. reactive는 짖거나 달려듦
    walk_bite: Mapped[str | None]  # 사람이나 개를 문 적
    walk_pace: Mapped[str | None]
    walk_minutes: Mapped[int | None]  # 90은 1시간 넘게


class PetAllergy(Base):
    """강아지의 알레르기 하나."""

    __tablename__ = "pet_allergies"

    id: Mapped[UUID] = mapped_column(primary_key=True, default=uuid4)
    pet_id: Mapped[UUID] = mapped_column(ForeignKey("pets.id", ondelete="CASCADE"), index=True)
    ingredient_code: Mapped[str | None]  # 공통코드 INGREDIENT. 목록에 없으면 null
    raw_name: Mapped[str]  # 보호자가 고르거나 적은 이름


class PetImage(Base):
    """강아지 사진 한 장."""

    __tablename__ = "pet_images"
    __table_args__ = (
        CheckConstraint(
            "angle IN ('front', 'left', 'right', 'back', 'belly', 'unknown')", name="angle"
        ),
    )

    id: Mapped[UUID] = mapped_column(primary_key=True, default=uuid4)
    pet_id: Mapped[UUID] = mapped_column(ForeignKey("pets.id", ondelete="CASCADE"), index=True)
    s3_key: Mapped[str]
    angle: Mapped[str] = mapped_column(default="unknown")
    is_main: Mapped[bool] = mapped_column(default=False)
    created_at: Mapped[datetime] = mapped_column(server_default=func.now())
