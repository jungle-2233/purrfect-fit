from datetime import datetime
from typing import Any
from uuid import UUID, uuid4

from sqlalchemy import CheckConstraint, ForeignKey, Index, UniqueConstraint, func, text
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import Mapped, mapped_column

from app.core.db import Base


class PenpalMember(Base):
    """개개팅에 참여한 보호자 한 명. 참여를 끄면 새 연결만 멈춘다."""

    __tablename__ = "penpal_members"

    id: Mapped[UUID] = mapped_column(primary_key=True, default=uuid4)
    user_id: Mapped[UUID] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), unique=True)
    is_on: Mapped[bool] = mapped_column(default=True, server_default="true")
    adult_confirmed_at: Mapped[datetime]  # 만 19세 이상이라고 직접 확인한 시각
    suspended_at: Mapped[datetime | None]  # 관리자가 정지한 시각. 풀면 비운다
    # 이번에 뽑은 강아지 번호를 차례로 담는다. 마지막이 지금 보이는 상대다.
    # 첫 편지를 보내거나 draw_started_at에서 하루가 지나면 둘 다 비운다
    drawn_pet_ids: Mapped[list[str]] = mapped_column(JSONB(none_as_null=True), default=list)
    draw_started_at: Mapped[datetime | None]
    created_at: Mapped[datetime] = mapped_column(server_default=func.now())


class Penpal(Base):
    """두 보호자의 연결 하나. 첫 편지를 보낼 때 생긴다."""

    __tablename__ = "penpals"
    __table_args__ = (
        CheckConstraint("status IN ('waiting', 'active', 'ended')", name="status"),
        CheckConstraint(
            "end_reason IN ('finished', 'no_reply', 'declined', 'blocked')", name="end_reason"
        ),
        CheckConstraint(
            "(status = 'ended') = (ended_at IS NOT NULL)"
            " AND (status = 'ended') = (end_reason IS NOT NULL)",
            name="ended",
        ),
        CheckConstraint("sender_user_id <> receiver_user_id", name="two_users"),
        # 누가 먼저 보냈든 같은 두 사람의 끝나지 않은 연결은 하나다
        Index(
            "uq_penpals_open_pair",
            text("LEAST(sender_user_id, receiver_user_id)"),
            text("GREATEST(sender_user_id, receiver_user_id)"),
            unique=True,
            postgresql_where=text("status <> 'ended'"),
        ),
    )

    id: Mapped[UUID] = mapped_column(primary_key=True, default=uuid4)
    sender_user_id: Mapped[UUID] = mapped_column(ForeignKey("users.id"), index=True)
    receiver_user_id: Mapped[UUID] = mapped_column(ForeignKey("users.id"), index=True)
    sender_pet_id: Mapped[UUID] = mapped_column(ForeignKey("pets.id"))
    receiver_pet_id: Mapped[UUID] = mapped_column(ForeignKey("pets.id"))
    status: Mapped[str] = mapped_column(default="waiting")
    end_reason: Mapped[str | None]  # 상대에게 보내지 않는다
    # 마치기, 거절, 차단한 사람. 답장 기한이 지나 끝나면 비운다
    ended_by_user_id: Mapped[UUID | None] = mapped_column(ForeignKey("users.id"))
    reply_due_at: Mapped[datetime]  # 보낼 때 정해, 설정을 바꿔도 이미 보낸 편지의 기한은 그대로다
    ended_at: Mapped[datetime | None]
    created_at: Mapped[datetime] = mapped_column(server_default=func.now())


class PenpalLetter(Base):
    """편지 한 통. id는 화면이 만들어, 다시 보내도 한 통만 저장된다."""

    __tablename__ = "penpal_letters"
    __table_args__ = (CheckConstraint("char_length(body) BETWEEN 1 AND 500", name="body"),)

    id: Mapped[UUID] = mapped_column(primary_key=True, default=uuid4)
    penpal_id: Mapped[UUID] = mapped_column(
        ForeignKey("penpals.id", ondelete="CASCADE"), index=True
    )
    sender_user_id: Mapped[UUID] = mapped_column(ForeignKey("users.id"))
    body: Mapped[str]
    read_at: Mapped[datetime | None]  # 받은 사람이 읽은 시각. 종 알림의 읽음과 따로 둔다
    created_at: Mapped[datetime] = mapped_column(server_default=func.now())


class UserBlock(Base):
    """차단 한 건. 누가 차단했든 두 사람은 다시 연결되지 않는다."""

    __tablename__ = "user_blocks"
    __table_args__ = (
        UniqueConstraint("blocker_user_id", "blocked_user_id"),
        CheckConstraint("blocker_user_id <> blocked_user_id", name="two_users"),
    )

    id: Mapped[UUID] = mapped_column(primary_key=True, default=uuid4)
    blocker_user_id: Mapped[UUID] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"))
    blocked_user_id: Mapped[UUID] = mapped_column(
        ForeignKey("users.id", ondelete="CASCADE"), index=True
    )
    created_at: Mapped[datetime] = mapped_column(server_default=func.now())


class PenpalReport(Base):
    """신고 한 건. 편지를 복사해 두어 펜팔을 지워도 팀이 확인할 수 있다."""

    __tablename__ = "penpal_reports"
    __table_args__ = (
        CheckConstraint("status IN ('received', 'handled')", name="status"),
        CheckConstraint("(status = 'handled') = (handled_at IS NOT NULL)", name="handled"),
        CheckConstraint("reporter_user_id <> reported_user_id", name="two_users"),
    )

    id: Mapped[UUID] = mapped_column(primary_key=True, default=uuid4)
    reporter_user_id: Mapped[UUID] = mapped_column(ForeignKey("users.id"))
    reported_user_id: Mapped[UUID] = mapped_column(ForeignKey("users.id"), index=True)
    reason: Mapped[str]
    # 신고할 때까지의 편지 전체. [{ letter_id, sender_user_id, body, created_at }]
    letters: Mapped[list[dict[str, Any]]] = mapped_column(JSONB(none_as_null=True))
    status: Mapped[str] = mapped_column(default="received")
    handled_by: Mapped[UUID | None] = mapped_column(ForeignKey("users.id"))
    handled_at: Mapped[datetime | None]  # 여기서 90일 뒤에 지운다
    created_at: Mapped[datetime] = mapped_column(server_default=func.now())
