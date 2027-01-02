from datetime import datetime
from typing import Any
from uuid import UUID, uuid4

from sqlalchemy import CheckConstraint, ForeignKey, Index, func, text
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import Mapped, mapped_column

from app.core.db import Base, Timestamps


class Walk(Timestamps, Base):
    """산책 모임 하나. 끝났는지는 저장하지 않고 starts_at과 minutes로 계산한다."""

    __tablename__ = "walks"
    __table_args__ = (
        CheckConstraint("pace IN ('slow', 'normal', 'fast')", name="pace"),
        CheckConstraint("minutes IN (20, 40, 60, 90)", name="minutes"),
        CheckConstraint("capacity BETWEEN 2 AND 5", name="capacity"),
        CheckConstraint(
            "weight_limit IN ('any', 'up_to_5', 'up_to_10', 'from_10')", name="weight_limit"
        ),
    )

    id: Mapped[UUID] = mapped_column(primary_key=True, default=uuid4)
    host_user_id: Mapped[UUID] = mapped_column(ForeignKey("users.id"), index=True)
    starts_at: Mapped[datetime] = mapped_column(index=True)
    # 만남 위치 코드. 장소가 확정되지 않아 DB는 값을 검사하지 않는다. 저장할 때 코드로 검사한다
    meeting_spot: Mapped[str]
    pace: Mapped[str]
    minutes: Mapped[int]  # 90은 1시간 넘게
    capacity: Mapped[int]  # 모임장의 강아지를 포함한 마릿수
    weight_limit: Mapped[str] = mapped_column(default="any")  # up_to는 이하, from은 이상
    # 입질 경험이 있거나 달려드는 강아지를 받는지
    allows_reactive: Mapped[bool] = mapped_column(default=False, server_default="false")
    cancelled_at: Mapped[datetime | None]


class WalkMember(Base):
    """참가 한 건. 모임장도 한 줄이다. 취소한 줄은 남기고, 다시 신청하면 새 줄을 만든다."""

    __tablename__ = "walk_members"
    __table_args__ = (
        Index(
            "uq_walk_members_active",
            "walk_id",
            "user_id",
            unique=True,
            postgresql_where=text("cancelled_at IS NULL"),
        ),
    )

    id: Mapped[UUID] = mapped_column(primary_key=True, default=uuid4)
    walk_id: Mapped[UUID] = mapped_column(ForeignKey("walks.id", ondelete="CASCADE"), index=True)
    user_id: Mapped[UUID] = mapped_column(ForeignKey("users.id"), index=True)
    pet_id: Mapped[UUID] = mapped_column(ForeignKey("pets.id"))
    adult_confirmed_at: Mapped[datetime]  # 만 19세 이상이라고 직접 확인한 시각
    cancelled_at: Mapped[datetime | None]
    created_at: Mapped[datetime] = mapped_column(server_default=func.now())


class WalkNotice(Base):
    """모임장이 보낸 공지 한 건. 새로 보내도 앞의 공지는 남는다."""

    __tablename__ = "walk_notices"
    __table_args__ = (CheckConstraint("char_length(body) BETWEEN 1 AND 200", name="body"),)

    id: Mapped[UUID] = mapped_column(primary_key=True, default=uuid4)
    walk_id: Mapped[UUID] = mapped_column(ForeignKey("walks.id", ondelete="CASCADE"), index=True)
    body: Mapped[str]
    created_at: Mapped[datetime] = mapped_column(server_default=func.now())


class WalkReport(Base):
    """신고 한 건. 모임 내용을 복사해 두어 모임을 지워도 팀이 확인할 수 있다."""

    __tablename__ = "walk_reports"
    __table_args__ = (
        CheckConstraint("status IN ('received', 'handled')", name="status"),
        CheckConstraint("(status = 'handled') = (handled_at IS NOT NULL)", name="handled"),
        CheckConstraint("reporter_user_id <> reported_user_id", name="two_users"),
    )

    id: Mapped[UUID] = mapped_column(primary_key=True, default=uuid4)
    reporter_user_id: Mapped[UUID] = mapped_column(ForeignKey("users.id"))
    reported_user_id: Mapped[UUID] = mapped_column(ForeignKey("users.id"), index=True)
    reason: Mapped[str]
    # 신고할 때의 모임과 신고당한 사람의 강아지.
    # { walk_id, starts_at, meeting_spot, notices: [{ body, created_at }],
    #   reported: { is_host, pet_name, walk_greeting, walk_bite } }
    evidence: Mapped[dict[str, Any]] = mapped_column(JSONB(none_as_null=True))
    status: Mapped[str] = mapped_column(default="received")
    handled_by: Mapped[UUID | None] = mapped_column(ForeignKey("users.id"))
    handled_at: Mapped[datetime | None]  # 여기서 90일 뒤에 지운다
    created_at: Mapped[datetime] = mapped_column(server_default=func.now())
