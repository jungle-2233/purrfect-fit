from datetime import datetime
from uuid import UUID, uuid4

from sqlalchemy import CheckConstraint, ForeignKey, UniqueConstraint, func
from sqlalchemy.orm import Mapped, mapped_column

from app.core.db import Base


class Order(Base):
    """주문 한 번."""

    __tablename__ = "orders"
    __table_args__ = (
        UniqueConstraint("user_id", "idempotency_key", name="uq_orders_user_id_idempotency_key"),
        CheckConstraint("subtotal >= 0", name="subtotal"),
        CheckConstraint("shipping >= 0", name="shipping"),
        CheckConstraint("total >= 0", name="total"),
    )

    id: Mapped[UUID] = mapped_column(primary_key=True, default=uuid4)
    user_id: Mapped[UUID] = mapped_column(ForeignKey("users.id"), index=True)
    idempotency_key: Mapped[UUID | None]
    created_at: Mapped[datetime] = mapped_column(server_default=func.now(), index=True)
    subtotal: Mapped[int]
    shipping: Mapped[int]
    total: Mapped[int]
    recipient_name: Mapped[str]
    phone: Mapped[str]
    postal_code: Mapped[str]  # 0으로 시작할 수 있어 글자로 저장한다
    address: Mapped[str]
    address_detail: Mapped[str | None]
    delivery_request: Mapped[str | None]
    payment_method: Mapped[str]  # 결제 수단 이름. 카드 번호는 저장하지 않는다


class OrderItem(Base):
    """주문한 상품 하나. 이름과 가격은 주문할 때의 값을 남긴다."""

    __tablename__ = "order_items"
    __table_args__ = (
        CheckConstraint("quantity > 0", name="quantity"),
        CheckConstraint("unit_price >= 0", name="unit_price"),
        CheckConstraint(
            "status IN ('new', 'preparing', 'shipping', 'delivered')", name="status"
        ),
    )

    id: Mapped[UUID] = mapped_column(primary_key=True, default=uuid4)
    order_id: Mapped[UUID] = mapped_column(ForeignKey("orders.id"), index=True)
    product_id: Mapped[UUID] = mapped_column(ForeignKey("products.id"), index=True)
    option_id: Mapped[UUID] = mapped_column(ForeignKey("product_options.id"))
    name: Mapped[str]
    option: Mapped[str]
    quantity: Mapped[int]
    unit_price: Mapped[int]
    status: Mapped[str] = mapped_column(default="new", server_default="new", index=True)
    carrier: Mapped[str | None]
    tracking_number: Mapped[str | None]
    confirmed_at: Mapped[datetime | None]
    shipped_at: Mapped[datetime | None]
    delivered_at: Mapped[datetime | None]
