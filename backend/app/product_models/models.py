from typing import Any
from uuid import UUID, uuid4

from sqlalchemy import CheckConstraint, ForeignKey
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import Mapped, mapped_column

from app.core.db import Base, Timestamps


class ProductModel(Timestamps, Base):
    """옷 상품 하나의 3D 옷 정보. 색상마다 한 벌씩 clothes에 담는다.

    다시 만드는 동안과 실패했을 때는 이전 clothes를 지우지 않는다. 완성되면 새 값으로 바꾼다.
    """

    __tablename__ = "product_models"
    __table_args__ = (
        CheckConstraint("status IN ('processing', 'ready', 'failed')", name="status"),
    )

    id: Mapped[UUID] = mapped_column(primary_key=True, default=uuid4)
    product_id: Mapped[UUID] = mapped_column(
        ForeignKey("products.id", ondelete="CASCADE"), unique=True
    )
    # [{ color, hex, s3_key 무늬 그림, item 화면이 옷 모양을 계산할 값 }]
    clothes: Mapped[list[dict[str, Any]] | None] = mapped_column(JSONB(none_as_null=True))
    status: Mapped[str] = mapped_column(default="processing")
    failure_reason: Mapped[str | None]
