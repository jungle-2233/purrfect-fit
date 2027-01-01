from datetime import datetime
from typing import Any
from uuid import UUID, uuid4

from sqlalchemy import CheckConstraint, ForeignKey, Index, UniqueConstraint
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import Mapped, mapped_column

from app.core.db import Base, Timestamps


class PlaceSyncLog(Base):
    """공공데이터 비교 또는 반영을 한 번 시도한 기록."""

    __tablename__ = "place_sync_logs"
    __table_args__ = (
        CheckConstraint("mode IN ('dry_run', 'apply')", name="mode"),
        CheckConstraint(
            "status IN ('running', 'success', 'failed', 'pending_review')", name="status"
        ),
        CheckConstraint("finished_at >= started_at", name="period"),
    )

    id: Mapped[UUID] = mapped_column(primary_key=True, default=uuid4)
    mode: Mapped[str]
    status: Mapped[str]
    started_at: Mapped[datetime] = mapped_column(index=True)
    finished_at: Mapped[datetime | None]
    input_manifest: Mapped[dict[str, Any]] = mapped_column(JSONB(none_as_null=True), default=dict)
    counts: Mapped[dict[str, Any]] = mapped_column(JSONB(none_as_null=True), default=dict)
    report_key: Mapped[str | None]
    error_summary: Mapped[str | None]


class PlaceLicense(Timestamps, Base):
    """업체와 연결할 인허가의 현재 상태. 겸업 업체는 인허가마다 한 행을 둔다."""

    __tablename__ = "place_licenses"
    __table_args__ = (
        UniqueConstraint("source", "license_type", "management_no"),
        CheckConstraint("btrim(source) <> '' AND source = btrim(source)", name="source"),
        CheckConstraint(
            "management_no <> '' AND management_no = btrim(management_no)", name="management_no"
        ),
        CheckConstraint(
            "license_type IN ('grooming', 'boarding', 'hospital')", name="license_type"
        ),
        CheckConstraint("status IN ('active', 'suspended', 'closed', 'unknown')", name="status"),
        CheckConstraint("match_status IN ('matched', 'pending', 'excluded')", name="match_status"),
        CheckConstraint("match_status <> 'matched' OR place_id IS NOT NULL", name="matched_place"),
        Index("ix_place_licenses_match_status_status", "match_status", "status"),
    )

    id: Mapped[UUID] = mapped_column(primary_key=True, default=uuid4)
    place_id: Mapped[UUID | None] = mapped_column(
        ForeignKey("places.id", ondelete="RESTRICT"), index=True
    )
    source: Mapped[str]
    license_type: Mapped[str]
    management_no: Mapped[str]
    status: Mapped[str]
    raw_status: Mapped[str | None]
    match_status: Mapped[str]
    match_reason: Mapped[str | None]
    source_updated_at: Mapped[datetime | None]
    last_seen_at: Mapped[datetime]
    last_seen_run_id: Mapped[UUID] = mapped_column(ForeignKey("place_sync_logs.id"))
    payload_hash: Mapped[str]
