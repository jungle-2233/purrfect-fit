from datetime import datetime
from uuid import UUID, uuid4

from sqlalchemy import CheckConstraint, ForeignKey, UniqueConstraint, func
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import Mapped, mapped_column

from app.core.db import Base


class Review(Base):
    """후기 하나. 견종과 치수는 후기를 쓸 때의 값을 남긴다."""

    __tablename__ = "reviews"
    __table_args__ = (
        CheckConstraint("source IN ('form', 'agent', 'collected', 'example')", name="source"),
        CheckConstraint("rating BETWEEN 1 AND 5", name="rating"),
        CheckConstraint("weight_kg > 0", name="weight_kg"),
        CheckConstraint("chest_cm > 0", name="chest_cm"),
    )

    id: Mapped[UUID] = mapped_column(primary_key=True, default=uuid4)
    product_id: Mapped[UUID] = mapped_column(ForeignKey("products.id"), index=True)
    # 모아 온 후기는 강아지, 구매, 작성자가 없다. 강아지나 회원을 지워도 후기는 남긴다
    pet_id: Mapped[UUID | None] = mapped_column(
        ForeignKey("pets.id", ondelete="SET NULL"), index=True
    )
    order_item_id: Mapped[UUID | None] = mapped_column(ForeignKey("order_items.id"), unique=True)
    user_id: Mapped[UUID | None] = mapped_column(
        ForeignKey("users.id", ondelete="SET NULL"), index=True
    )
    source: Mapped[str]  # example은 화면에 "예시 데이터"로 표시한다
    # 모아 온 후기를 두 번 넣지 않기 위한 원본 번호. 예: "petfriends:12345"
    external_id: Mapped[str | None] = mapped_column(unique=True)
    # 보호자가 고른 답. 화면 문구가 아니라 공통코드로 저장한다. 예: {"size": "just_right"}
    answers: Mapped[dict[str, str] | None] = mapped_column(JSONB(none_as_null=True))
    # AI가 후기 글에서 뽑은 속성. null은 아직 안 뽑음, []는 뽑았는데 없음.
    # 글을 고치면 null로 되돌린다.
    # 예: [{"aspect": "size", "value": "small", "quote": "가슴이 꽉 껴요"}]
    aspects: Mapped[list[dict[str, str]] | None] = mapped_column(JSONB(none_as_null=True))
    rating: Mapped[int | None]
    content: Mapped[str | None]
    breed: Mapped[str | None]
    weight_kg: Mapped[float | None]
    chest_cm: Mapped[float | None]
    size_label: Mapped[str | None]
    seller_reply: Mapped[str | None]
    seller_replied_at: Mapped[datetime | None]
    seller_reply_updated_at: Mapped[datetime | None]
    created_at: Mapped[datetime] = mapped_column(server_default=func.now())
    updated_at: Mapped[datetime] = mapped_column(server_default=func.now(), onupdate=func.now())


class ReviewImage(Base):
    """후기 사진 한 장. 후기 하나에 5장까지이고, 장수와 용량은 service.py에서 검사한다."""

    __tablename__ = "review_images"

    id: Mapped[UUID] = mapped_column(primary_key=True, default=uuid4)
    review_id: Mapped[UUID] = mapped_column(
        ForeignKey("reviews.id", ondelete="CASCADE"), index=True
    )
    s3_key: Mapped[str]
    sort_order: Mapped[int]


class ReviewSummary(Base):
    """후기 묶음 하나를 요약한 것. 여러 강아지가 같이 쓰므로 강아지 정보를 넣지 않는다."""

    __tablename__ = "review_summaries"
    __table_args__ = (UniqueConstraint("product_id", "review_key"),)

    id: Mapped[UUID] = mapped_column(primary_key=True, default=uuid4)
    product_id: Mapped[UUID] = mapped_column(ForeignKey("products.id"))
    review_key: Mapped[str]  # 후기 번호와 수정 시각으로 만든 키
    source_review_ids: Mapped[list[str]] = mapped_column(JSONB(none_as_null=True))
    sample_count: Mapped[int]
    # 문장마다 근거 후기 번호를 붙인다. 예: [{"text": "따뜻해요", "reviewIds": ["..."]}]
    pros: Mapped[list[dict[str, str | list[str]]]] = mapped_column(JSONB(none_as_null=True))
    cons: Mapped[list[dict[str, str | list[str]]]] = mapped_column(JSONB(none_as_null=True))
    size_opinion: Mapped[str | None]
    created_at: Mapped[datetime] = mapped_column(server_default=func.now())
