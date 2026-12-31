from datetime import datetime
from uuid import UUID, uuid4

from sqlalchemy import CheckConstraint, ForeignKey, UniqueConstraint, func, text
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import Mapped, mapped_column

from app.core.db import Base


class CommunityPost(Base):
    """사진 글 하나. id는 화면이 만들어, 다시 보내도 글이 한 번만 저장된다."""

    __tablename__ = "community_posts"
    __table_args__ = (
        CheckConstraint("weight_kg > 0", name="weight_kg"),
        CheckConstraint("char_length(content) <= 500", name="content"),
    )

    id: Mapped[UUID] = mapped_column(primary_key=True, default=uuid4)
    user_id: Mapped[UUID] = mapped_column(ForeignKey("users.id"), index=True)
    # 강아지를 지워도 글은 남긴다
    pet_id: Mapped[UUID | None] = mapped_column(
        ForeignKey("pets.id", ondelete="SET NULL"), index=True
    )
    # 이름, 견종, 체중은 글을 쓸 때의 값을 남긴다. 글쓴이는 "콩이 보호자"로 보여 준다
    pet_name: Mapped[str]
    breed: Mapped[str | None]
    weight_kg: Mapped[float | None]
    content: Mapped[str | None]
    # "#"을 뺀 말. 예: ["첫산책", "겨울패딩"]
    hashtags: Mapped[list[str]] = mapped_column(
        JSONB(none_as_null=True), default=list, server_default=text("'[]'::jsonb")
    )
    hidden_at: Mapped[datetime | None]  # 신고가 쌓여 모두에게 숨긴 시각
    # 글쓴이가 지웠지만 신고 확인 때문에 남긴 글. 모든 신고를 확인한 날부터 90일 뒤 지운다
    deleted_at: Mapped[datetime | None]
    created_at: Mapped[datetime] = mapped_column(server_default=func.now(), index=True)


class CommunityPostImage(Base):
    """글의 사진 한 장. 글 하나에 1장 이상 5장까지이고, 장수는 저장할 때 코드로 검사한다."""

    __tablename__ = "community_post_images"

    id: Mapped[UUID] = mapped_column(primary_key=True, default=uuid4)
    post_id: Mapped[UUID] = mapped_column(
        ForeignKey("community_posts.id", ondelete="CASCADE"), index=True
    )
    s3_key: Mapped[str]
    sort_order: Mapped[int]
    created_at: Mapped[datetime] = mapped_column(server_default=func.now())


class CommunityPostProduct(Base):
    """글에 태그한 상품 하나. 글쓴이가 사서 배송받은 상품인지는 저장할 때 코드로 검사한다."""

    __tablename__ = "community_post_products"
    __table_args__ = (UniqueConstraint("post_id", "product_id"),)

    id: Mapped[UUID] = mapped_column(primary_key=True, default=uuid4)
    post_id: Mapped[UUID] = mapped_column(ForeignKey("community_posts.id", ondelete="CASCADE"))
    product_id: Mapped[UUID] = mapped_column(ForeignKey("products.id"), index=True)
    order_item_id: Mapped[UUID] = mapped_column(ForeignKey("order_items.id"))  # 화면에 안 보낸다
    created_at: Mapped[datetime] = mapped_column(server_default=func.now())


class CommunityReaction(Base):
    """한 사람이 글 하나에 누른 좋아요 또는 저장. 취소하면 줄을 지운다."""

    __tablename__ = "community_reactions"
    __table_args__ = (
        UniqueConstraint("post_id", "user_id", "kind"),
        CheckConstraint("kind IN ('like', 'save')", name="kind"),
    )

    id: Mapped[UUID] = mapped_column(primary_key=True, default=uuid4)
    post_id: Mapped[UUID] = mapped_column(ForeignKey("community_posts.id", ondelete="CASCADE"))
    user_id: Mapped[UUID] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), index=True)
    kind: Mapped[str]
    created_at: Mapped[datetime] = mapped_column(server_default=func.now())


class CommunityReport(Base):
    """신고 한 건. 신고한 사람에게는 그 글을 바로 숨긴다."""

    __tablename__ = "community_reports"
    __table_args__ = (
        UniqueConstraint("post_id", "reporter_user_id"),
        CheckConstraint("handled_by IS NULL OR handled_at IS NOT NULL", name="handled"),
    )

    id: Mapped[UUID] = mapped_column(primary_key=True, default=uuid4)
    post_id: Mapped[UUID] = mapped_column(ForeignKey("community_posts.id", ondelete="CASCADE"))
    reporter_user_id: Mapped[UUID] = mapped_column(ForeignKey("users.id"), index=True)
    reason: Mapped[str]
    handled_by: Mapped[UUID | None] = mapped_column(ForeignKey("users.id"))
    handled_at: Mapped[datetime | None]  # null이면 아직 확인하지 않은 신고다
    created_at: Mapped[datetime] = mapped_column(server_default=func.now())
