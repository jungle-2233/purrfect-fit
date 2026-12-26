from datetime import date, datetime
from typing import Any
from uuid import UUID, uuid4

from sqlalchemy import CheckConstraint, ForeignKey, UniqueConstraint
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import Mapped, mapped_column

from app.core.db import Base, Timestamps


class SellerStore(Timestamps, Base):
    """판매자 스토어."""

    __tablename__ = "seller_stores"

    id: Mapped[UUID] = mapped_column(primary_key=True, default=uuid4)
    user_id: Mapped[UUID | None] = mapped_column(ForeignKey("users.id"), unique=True)
    store_name: Mapped[str]


class SellerProductConfig(Timestamps, Base):
    """판매자센터 상품 설정, 고시정보, 배송정책 및 공식 스펙 버전 격리 관리."""

    __tablename__ = "seller_product_configs"
    __table_args__ = (
        CheckConstraint(
            "sale_status IN ('on_sale', 'sold_out', 'pending_review')",
            name="sale_status",
        ),
        CheckConstraint(
            "ai_extract_status IN ('idle', 'needs_review', 'verified', 'unconfirmed')",
            name="ai_extract_status",
        ),
        CheckConstraint("published_spec_version >= 1", name="published_spec_version"),
    )

    id: Mapped[UUID] = mapped_column(primary_key=True, default=uuid4)
    product_id: Mapped[UUID] = mapped_column(ForeignKey("products.id"), unique=True)
    store_id: Mapped[UUID] = mapped_column(ForeignKey("seller_stores.id"), index=True)
    sale_status: Mapped[str] = mapped_column(
        default="pending_review", server_default="pending_review"
    )
    category_detail: Mapped[str | None]
    published_spec_version: Mapped[int] = mapped_column(default=1, server_default="1")
    ai_extract_status: Mapped[str] = mapped_column(default="idle", server_default="idle")
    search_keywords: Mapped[list[str]] = mapped_column(JSONB(none_as_null=True), default=list)
    notice_info: Mapped[dict[str, str]] = mapped_column(JSONB(none_as_null=True), default=dict)
    shipping_policy: Mapped[dict[str, Any]] = mapped_column(JSONB(none_as_null=True), default=dict)


class SellerSpecCell(Timestamps, Base):
    """AI 예외 검수 게이트용 draft 치수 셀."""

    __tablename__ = "seller_spec_cells"
    __table_args__ = (
        UniqueConstraint("product_id", "size_label", "measure_key"),
        CheckConstraint(
            "cell_status IN ("
            "'verified', 'pending_anomaly', 'pending_low_confidence', "
            "'missing_fixed', 'approved', 'rejected'"
            ")",
            name="cell_status",
        ),
        CheckConstraint(
            "measure_basis IN ('single_x2', 'circumference', 'unknown')",
            name="measure_basis",
        ),
    )

    id: Mapped[UUID] = mapped_column(primary_key=True, default=uuid4)
    product_id: Mapped[UUID] = mapped_column(ForeignKey("products.id"), index=True)
    size_label: Mapped[str]
    measure_key: Mapped[str]
    extracted_value: Mapped[str | None]
    confirmed_value: Mapped[str | None]
    confidence: Mapped[float | None]
    cell_status: Mapped[str]
    anomaly_reason: Mapped[str | None]
    crop_ref: Mapped[str | None]
    measure_basis: Mapped[str] = mapped_column(default="unknown", server_default="unknown")
    is_published_synced: Mapped[bool] = mapped_column(default=False, server_default="false")


class SellerInquiry(Timestamps, Base):
    """상품 Q&A 및 누락 스펙 복구 루프 클러스터 항목."""

    __tablename__ = "seller_inquiries"
    __table_args__ = (
        CheckConstraint(
            "inquiry_type IN ('size_missing', 'ingredient_source', 'measure_basis', 'general')",
            name="inquiry_type",
        ),
        CheckConstraint(
            "status IN ('pending_seller', 'ai_answered', 'seller_resolved')",
            name="status",
        ),
        CheckConstraint(
            "ingredient_confirm_status IN ("
            "'unconfirmed', 'pending_review', 'confirmed_included', 'confirmed_excluded'"
            ")",
            name="ingredient_confirm_status",
        ),
        CheckConstraint("waiting_pet_count >= 0", name="waiting_pet_count"),
    )

    id: Mapped[UUID] = mapped_column(primary_key=True, default=uuid4)
    product_id: Mapped[UUID] = mapped_column(ForeignKey("products.id"), index=True)
    user_id: Mapped[UUID | None] = mapped_column(
        ForeignKey("users.id", ondelete="SET NULL"), index=True
    )
    cluster_key: Mapped[str] = mapped_column(index=True)
    inquiry_type: Mapped[str]
    target_field: Mapped[str | None]
    size_label: Mapped[str | None]
    question_text: Mapped[str]
    buyer_label: Mapped[str]
    status: Mapped[str] = mapped_column(default="pending_seller", server_default="pending_seller")
    ai_answer: Mapped[str | None]
    seller_answer: Mapped[str | None]
    evidence_source: Mapped[str | None]
    resolved_value: Mapped[str | None]
    ingredient_confirm_status: Mapped[str] = mapped_column(
        default="unconfirmed", server_default="unconfirmed"
    )
    waiting_pet_count: Mapped[int] = mapped_column(default=0, server_default="0")
    answered_at: Mapped[datetime | None]


class SellerAiInspection(Timestamps, Base):
    """AI 추출 확인 대기 및 실착 치수 보정 제안."""

    __tablename__ = "seller_ai_inspections"
    __table_args__ = (
        CheckConstraint(
            "inspection_type IN ('ai_extract', 'fit_correction')",
            name="inspection_type",
        ),
        CheckConstraint(
            "status IN ('pending', 'approved', 'modified', 'rejected')",
            name="status",
        ),
    )

    id: Mapped[UUID] = mapped_column(primary_key=True, default=uuid4)
    product_id: Mapped[UUID] = mapped_column(ForeignKey("products.id"), index=True)
    inspection_type: Mapped[str]
    target_field: Mapped[str]
    size_label: Mapped[str | None]
    current_value: Mapped[str | None]
    proposed_value: Mapped[str | None]
    applied_value: Mapped[str | None]
    crop_ref: Mapped[str | None]
    evidence_summary: Mapped[str]
    status: Mapped[str] = mapped_column(default="pending", server_default="pending")
    decision_note: Mapped[str | None]
    resolved_at: Mapped[datetime | None]


class SellerDailySale(Timestamps, Base):
    """대량 주문 환경을 위한 일별 매출·주문 집계 테이블."""

    __tablename__ = "seller_daily_sales"
    __table_args__ = (
        UniqueConstraint("store_id", "sales_date"),
        CheckConstraint("order_count >= 0", name="order_count"),
        CheckConstraint("revenue >= 0", name="revenue"),
        CheckConstraint("delivered_count >= 0", name="delivered_count"),
    )

    id: Mapped[UUID] = mapped_column(primary_key=True, default=uuid4)
    store_id: Mapped[UUID] = mapped_column(ForeignKey("seller_stores.id"), index=True)
    sales_date: Mapped[date]
    order_count: Mapped[int] = mapped_column(default=0, server_default="0")
    revenue: Mapped[int] = mapped_column(default=0, server_default="0")
    delivered_count: Mapped[int] = mapped_column(default=0, server_default="0")


class SellerReviewReply(Timestamps, Base):
    """판매자 리뷰 답글. 공용 reviews.updated_at(후기 요약 review_key)을 건드리지 않도록 분리."""

    __tablename__ = "seller_review_replies"

    id: Mapped[UUID] = mapped_column(primary_key=True, default=uuid4)
    review_id: Mapped[UUID] = mapped_column(
        ForeignKey("reviews.id", ondelete="CASCADE"), unique=True
    )
    reply: Mapped[str]
