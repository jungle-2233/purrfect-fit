from uuid import UUID

from fastapi import HTTPException
from sqlalchemy import func, select, tuple_
from sqlalchemy.orm import Session

from app.core.images import build_public_image_url
from app.orders.models import Order, OrderItem
from app.orders.schemas import (
    DeliveryRead,
    OrderHistory,
    OrderHistoryItem,
    OrderHistoryPage,
    ReceiptItem,
    ReceiptRead,
)
from app.orders.service import OrderCheckout
from app.products.models import Product
from app.reviews.models import Review

PAGE_SIZE = 10


def shipping_fee(subtotal: int) -> int:
    return 3000 if subtotal < 50000 else 0


def check_account(buyer: OrderCheckout, expected_user_id: UUID) -> None:
    if buyer.user_id != expected_user_id:
        raise HTTPException(409, "로그인 계정이 변경됐어요. 새로고침 후 다시 확인해 주세요.")


def receipt(buyer: OrderCheckout, order_id: UUID) -> ReceiptRead:
    order = buyer.db.scalar(
        select(Order).where(Order.id == order_id, Order.user_id == buyer.user_id)
    )
    if order is None:
        raise HTTPException(404, "주문을 찾을 수 없습니다.")
    rows = buyer.db.execute(
        select(OrderItem, Product.s3_key)
        .join(Product, Product.id == OrderItem.product_id)
        .where(OrderItem.order_id == order.id)
        .order_by(OrderItem.id)
    )
    return ReceiptRead(
        **DeliveryRead.model_validate(order).model_dump(),
        order_id=order.id,
        created_at=order.created_at,
        subtotal=order.subtotal,
        shipping=order.shipping,
        total=order.total,
        delivery_request=order.delivery_request,
        payment_method=order.payment_method,
        items=[_item(item, key) for item, key in rows],
    )


def _item(item: OrderItem, s3_key: str) -> ReceiptItem:
    return ReceiptItem(
        order_item_id=item.id,
        product_id=item.product_id,
        option_id=item.option_id,
        name=item.name,
        option=item.option,
        quantity=item.quantity,
        unit_price=item.unit_price,
        status=item.status,
        image_url=build_public_image_url(s3_key),
    )


def list_orders(db: Session, user_id: UUID, before: UUID | None) -> OrderHistoryPage:
    """내 주문을 최근 것부터 PAGE_SIZE건 준다. before가 있으면 그 주문보다 앞선 것부터 준다."""
    query = select(Order).where(Order.user_id == user_id)
    if before is not None:
        last = db.scalar(query.where(Order.id == before))
        if last is None:
            raise HTTPException(404, "주문을 찾을 수 없습니다.")
        query = query.where(tuple_(Order.created_at, Order.id) < tuple_(last.created_at, last.id))
    # 더 있는지 알려고 한 건을 더 읽는다
    orders = db.scalars(
        query.order_by(Order.created_at.desc(), Order.id.desc()).limit(PAGE_SIZE + 1)
    ).all()
    page = orders[:PAGE_SIZE]
    items: dict[UUID, list[OrderHistoryItem]] = {order.id: [] for order in page}
    rows = db.execute(
        select(OrderItem, Product.s3_key, Review.id)
        .join(Product, Product.id == OrderItem.product_id)
        .outerjoin(Review, Review.order_item_id == OrderItem.id)
        .where(OrderItem.order_id.in_(items))
        .order_by(OrderItem.id)
    )
    for item, key, review_id in rows:
        items[item.order_id].append(
            OrderHistoryItem(**_item(item, key).model_dump(), review_id=review_id)
        )
    return OrderHistoryPage(
        orders=[
            OrderHistory(
                order_id=order.id,
                created_at=order.created_at,
                subtotal=order.subtotal,
                shipping=order.shipping,
                total=order.total,
                items=items[order.id],
            )
            for order in page
        ],
        has_more=len(orders) > PAGE_SIZE,
    )


def recent_addresses(buyer: OrderCheckout) -> list[DeliveryRead]:
    fields = (
        Order.recipient_name,
        Order.phone,
        Order.postal_code,
        Order.address,
        Order.address_detail,
    )

    rows = buyer.db.execute(
        select(*fields)
        .where(Order.user_id == buyer.user_id)
        .group_by(*fields)
        .order_by(func.max(Order.created_at).desc(), *fields)
        .limit(5)
    )
    return [DeliveryRead.model_validate(row) for row in rows]
