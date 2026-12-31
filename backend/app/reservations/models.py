from datetime import datetime
from typing import Any
from uuid import UUID, uuid4

from sqlalchemy import CheckConstraint, ForeignKey, Index
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import Mapped, mapped_column

from app.core.db import Base, Timestamps


class Reservation(Timestamps, Base):
    __tablename__ = "reservations"
    __table_args__ = (
        CheckConstraint("end_at > start_at", name="period"),
        CheckConstraint("total_price >= 0", name="total_price"),
        CheckConstraint("booking_mode IN ('auto', 'manual')", name="booking_mode"),
        CheckConstraint(
            "status IN ('pending', 'confirmed', 'rejected', 'canceled', 'completed', 'no_show')",
            name="status",
        ),
        CheckConstraint("canceled_by IN ('user', 'seller', 'system')", name="canceled_by"),
        CheckConstraint(
            "(booking_mode = 'auto' AND approval_expires_at IS NULL) OR "
            "(booking_mode = 'manual' AND approval_expires_at IS NOT NULL)",
            name="approval_expiry",
        ),
        Index("ix_reservations_service_period", "service_id", "start_at", "end_at"),
    )

    id: Mapped[UUID] = mapped_column(primary_key=True, default=uuid4)
    user_id: Mapped[UUID] = mapped_column(ForeignKey("users.id"), index=True)
    pet_id: Mapped[UUID] = mapped_column(ForeignKey("pets.id"), index=True)
    service_id: Mapped[UUID] = mapped_column(ForeignKey("place_services.id"))
    start_at: Mapped[datetime]
    end_at: Mapped[datetime]
    total_price: Mapped[int]
    status: Mapped[str]
    booking_mode: Mapped[str]
    decided_at: Mapped[datetime | None]
    request_note: Mapped[str | None]
    canceled_at: Mapped[datetime | None]
    completed_at: Mapped[datetime | None]
    quote_snapshot: Mapped[dict[str, Any]] = mapped_column(JSONB)
    selected_options: Mapped[list[dict[str, Any]]] = mapped_column(JSONB)
    approval_expires_at: Mapped[datetime | None]
    rejection_reason: Mapped[str | None]
    canceled_by: Mapped[str | None]
    cancellation_reason: Mapped[str | None]
    no_show_at: Mapped[datetime | None]
