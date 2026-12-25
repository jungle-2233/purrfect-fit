from datetime import datetime
from uuid import UUID, uuid4

from sqlalchemy import ForeignKey, func
from sqlalchemy.orm import Mapped, mapped_column

from app.core.db import Base


class Order(Base):
    """주문 한 번."""

    __tablename__ = "orders"

    id: Mapped[UUID] = mapped_column(primary_key=True, default=uuid4)
    user_id: Mapped[UUID] = mapped_column(ForeignKey("users.id"), index=True)
    created_at: Mapped[datetime] = mapped_column(server_default=func.now())
    subtotal: Mapped[int]
    shipping: Mapped[int]
    total: Mapped[int]
    recipient_name: Mapped[str]
    phone: Mapped[str]
    address: Mapped[str]
    delivery_request: Mapped[str | None]
    payment_method: Mapped[str]  # 결제 수단 이름. 카드 번호는 저장하지 않는다


class OrderItem(Base):
    """주문한 상품 하나. 이름과 가격은 주문할 때의 값을 남긴다."""

    __tablename__ = "order_items"

    id: Mapped[UUID] = mapped_column(primary_key=True, default=uuid4)
    order_id: Mapped[UUID] = mapped_column(ForeignKey("orders.id"), index=True)
    product_id: Mapped[UUID] = mapped_column(ForeignKey("products.id"), index=True)
    option_id: Mapped[UUID] = mapped_column(ForeignKey("product_options.id"))
    name: Mapped[str]
    option: Mapped[str]
    quantity: Mapped[int]
    unit_price: Mapped[int]
