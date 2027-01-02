import re
from collections import defaultdict
from collections.abc import Sequence
from datetime import UTC, date, datetime, time, timedelta
from uuid import UUID

from fastapi import HTTPException
from sqlalchemy import String, cast, func, or_, select
from sqlalchemy.orm import Session

from app.notifications.models import Notification
from app.notifications.service import create_notification
from app.orders.models import Order, OrderItem
from app.orders.service import build_order_code
from app.seller.orders_schemas import (
    DelayNoticeRequest,
    SellerOrderCountsSchema,
    SellerOrderItemSchema,
    SellerOrderListResponse,
    SellerOrderSchema,
    ShipmentSelector,
    ShipOrderRequest,
    UpdateOrderTrackingRequest,
)
from app.seller.service import KST, build_order_status_subquery, owned_product_ids_select

VALID_ORDER_STATUSES = frozenset({"new", "preparing", "shipping", "delivered"})
DELAY_TYPE = "order_delay"
MAX_DELAY_DAYS = 90
MAX_DELAY_NOTICES_PER_DAY = 3
# 화면의 미리 보기(frontend delayNotice.ts)와 같은 문구여야 한다
DELAY_REASONS = {
    "restock": "상품 입고가 미뤄져",
    "busy": "주문이 몰려",
    "carrier": "택배사 사정으로",
}
TRACKING_NUMBER_PATTERN = re.compile(r"^[0-9-]{8,20}$")


def _validate_tracking_fields(carrier: str, tracking_number: str) -> tuple[str, str]:
    trimmed_carrier = carrier.strip()
    trimmed_tracking = tracking_number.strip()
    if not trimmed_carrier or not trimmed_tracking:
        raise HTTPException(
            status_code=400,
            detail="택배사와 운송장 번호를 모두 입력해야 처리할 수 있습니다.",
        )
    if (
        not TRACKING_NUMBER_PATTERN.fullmatch(trimmed_tracking)
        or len(trimmed_tracking.replace("-", "")) < 8
    ):
        raise HTTPException(
            status_code=400,
            detail="송장번호는 숫자와 하이픈만 사용해 8~20자(숫자 8자리 이상)로 입력해 주세요.",
        )
    return trimmed_carrier, trimmed_tracking


def _escape_like_pattern(text: str) -> str:
    return text.replace("\\", "\\\\").replace("%", r"\%").replace("_", r"\_")


def _derive_order_status(items: list[OrderItem]) -> str:
    """처리해야 할 단계가 남은 쪽(new > preparing > shipping > delivered)을 대표 상태로 삼는다."""
    if not items:
        return "new"
    statuses = {item.status for item in items}
    if statuses == {"delivered"}:
        return "delivered"
    if "new" in statuses:
        return "new"
    if "preparing" in statuses:
        return "preparing"
    return "shipping"


def _is_partial_store_order(db: Session, order_id: UUID, owned_item_count: int) -> bool:
    total_count = (
        db.scalar(select(func.count(OrderItem.id)).where(OrderItem.order_id == order_id)) or 0
    )
    return total_count > owned_item_count


def _get_owned_order_and_items_for_update(
    db: Session, order_id: UUID, store_id: UUID
) -> tuple[Order, list[OrderItem]]:
    order = db.get(Order, order_id)
    if order is None:
        raise HTTPException(status_code=404, detail="주문을 찾을 수 없습니다.")

    owned_product_ids = owned_product_ids_select(store_id)
    items = db.scalars(
        select(OrderItem)
        .where(
            OrderItem.order_id == order.id,
            OrderItem.product_id.in_(owned_product_ids),
        )
        .order_by(OrderItem.id)
        .with_for_update()
    ).all()
    if not items:
        # 다른 스토어 주문 ID의 존재 여부를 노출하지 않는다.
        raise HTTPException(status_code=404, detail="주문을 찾을 수 없습니다.")
    return order, list(items)


def _to_order_schema(
    order: Order,
    items: list[OrderItem],
    is_partial_store_order: bool = False,
    delayed_until: date | None = None,
) -> SellerOrderSchema:
    derived_status = _derive_order_status(items)
    primary = (
        next((i for i in items if i.status == "shipping" and i.tracking_number), None)
        or next((i for i in items if i.tracking_number), None)
        or (items[0] if items else None)
    )

    if is_partial_store_order:
        # 멀티스토어 주문에서는 타 스토어 매출액이 노출되지 않도록 내 스토어 상품 금액만 계산한다.
        subtotal = sum(item.unit_price * item.quantity for item in items)
        shipping = 0
        total = subtotal
    else:
        subtotal = order.subtotal
        shipping = order.shipping
        total = order.total

    return SellerOrderSchema(
        order_id=order.id,
        order_code=build_order_code(order),
        created_at=order.created_at,
        status=derived_status,  # type: ignore[arg-type]
        is_partial_store_order=is_partial_store_order,
        recipient_name=order.recipient_name,
        phone=order.phone,
        postal_code=order.postal_code,
        address=order.address,
        address_detail=order.address_detail,
        delivery_request=order.delivery_request,
        payment_method=order.payment_method,
        subtotal=subtotal,
        shipping=shipping,
        total=total,
        carrier=primary.carrier if primary else None,
        tracking_number=primary.tracking_number if primary else None,
        confirmed_at=next((i.confirmed_at for i in items if i.confirmed_at), None),
        shipped_at=next((i.shipped_at for i in items if i.shipped_at), None),
        delivered_at=next((i.delivered_at for i in items if i.delivered_at), None),
        delayed_until=delayed_until,
        items=[
            SellerOrderItemSchema(
                order_item_id=item.id,
                product_id=item.product_id,
                option_id=item.option_id,
                name=item.name,
                option=item.option,
                quantity=item.quantity,
                unit_price=item.unit_price,
                status=item.status,  # type: ignore[arg-type]
                carrier=item.carrier,
                tracking_number=item.tracking_number,
                confirmed_at=item.confirmed_at,
                shipped_at=item.shipped_at,
                delivered_at=item.delivered_at,
            )
            for item in items
        ],
    )


def _delay_key(order_id: UUID, store_id: UUID) -> str:
    return f"order:{order_id}:delay:{store_id}:"


def _delay_dates(db: Session, orders: Sequence[Order], store_id: UUID) -> dict[UUID, list[date]]:
    """주문마다 구매자에게 알린 발송 예정일을 보낸 순서대로 돌려준다."""
    if not orders:
        return defaultdict(list)
    keys = db.scalars(
        select(Notification.event_key).where(
            Notification.user_id.in_({order.user_id for order in orders}),
            Notification.type == DELAY_TYPE,
            or_(
                *(
                    Notification.event_key.startswith(_delay_key(order.id, store_id))
                    for order in orders
                )
            ),
        )
    )
    dates: dict[UUID, list[date]] = defaultdict(list)
    # 키는 "order:<주문>:delay:<가게>:<몇 번째>:<날짜>"
    for parts in sorted((key.split(":") for key in keys), key=lambda parts: int(parts[4])):
        dates[UUID(parts[1])].append(date.fromisoformat(parts[5]))
    return dates


def _saved_order(
    db: Session, order: Order, items: list[OrderItem], store_id: UUID
) -> SellerOrderSchema:
    dates = _delay_dates(db, [order], store_id)[order.id]
    return _to_order_schema(
        order,
        items,
        is_partial_store_order=_is_partial_store_order(db, order.id, len(items)),
        delayed_until=dates[-1] if dates else None,
    )


def get_seller_orders(
    db: Session,
    store_id: UUID,
    order_status: str | None = None,
    q: str | None = None,
    limit: int = 20,
    offset: int = 0,
) -> SellerOrderListResponse:
    if order_status and order_status != "all" and order_status not in VALID_ORDER_STATUSES:
        raise HTTPException(
            status_code=400, detail=f"유효하지 않은 주문 상태 필터입니다: '{order_status}'"
        )

    owned_product_ids = owned_product_ids_select(store_id)
    order_status_subq = build_order_status_subquery(owned_product_ids)

    count_rows = db.execute(
        select(order_status_subq.c.derived_status, func.count()).group_by(
            order_status_subq.c.derived_status
        )
    ).all()
    count_map = {row[0]: int(row[1]) for row in count_rows}
    counts = SellerOrderCountsSchema(
        all=sum(count_map.values()),
        new=count_map.get("new", 0),
        preparing=count_map.get("preparing", 0),
        shipping=count_map.get("shipping", 0),
        delivered=count_map.get("delivered", 0),
    )

    orders_stmt = (
        select(Order)
        .join(order_status_subq, order_status_subq.c.order_id == Order.id)
        .order_by(Order.created_at.desc(), Order.id.desc())
    )
    if order_status and order_status != "all":
        orders_stmt = orders_stmt.where(order_status_subq.c.derived_status == order_status)

    query_text = q.strip() if q else ""
    if query_text:
        pattern = f"%{_escape_like_pattern(query_text)}%"
        # build_order_code와 같은 형식이어야 화면의 번호로 찾을 수 있다
        order_code_expr = func.upper(
            func.concat(
                "ORD-",
                func.to_char(func.timezone("Asia/Seoul", Order.created_at), "YYMMDD"),
                "-",
                func.split_part(cast(Order.id, String), "-", 1),
            )
        )
        matching_item_order_ids = select(OrderItem.order_id).where(
            OrderItem.product_id.in_(owned_product_ids),
            or_(
                OrderItem.name.ilike(pattern, escape="\\"),
                OrderItem.tracking_number.ilike(pattern, escape="\\"),
            ),
        )
        orders_stmt = orders_stmt.where(
            or_(
                order_code_expr.ilike(pattern, escape="\\"),
                Order.recipient_name.ilike(pattern, escape="\\"),
                Order.phone.ilike(pattern, escape="\\"),
                Order.id.in_(matching_item_order_ids),
            )
        )

    filtered_total = (
        db.scalar(select(func.count()).select_from(orders_stmt.order_by(None).subquery())) or 0
    )
    page_orders = db.scalars(orders_stmt.offset(offset).limit(limit)).all()
    if not page_orders:
        return SellerOrderListResponse(
            counts=counts,
            total_count=filtered_total,
            limit=limit,
            offset=offset,
            orders=[],
        )

    page_order_ids = [order.id for order in page_orders]
    page_items = db.scalars(
        select(OrderItem)
        .where(
            OrderItem.order_id.in_(page_order_ids),
            OrderItem.product_id.in_(owned_product_ids),
        )
        .order_by(OrderItem.id)
    ).all()
    items_by_order: dict[UUID, list[OrderItem]] = defaultdict(list)
    for item in page_items:
        items_by_order[item.order_id].append(item)

    total_item_counts = {
        row[0]: int(row[1])
        for row in db.execute(
            select(OrderItem.order_id, func.count(OrderItem.id))
            .where(OrderItem.order_id.in_(page_order_ids))
            .group_by(OrderItem.order_id)
        ).all()
    }

    delay_dates = _delay_dates(db, page_orders, store_id)

    return SellerOrderListResponse(
        counts=counts,
        total_count=filtered_total,
        limit=limit,
        offset=offset,
        orders=[
            _to_order_schema(
                order,
                owned := items_by_order.get(order.id, []),
                is_partial_store_order=total_item_counts.get(order.id, 0) > len(owned),
                delayed_until=next(reversed(delay_dates[order.id]), None),
            )
            for order in page_orders
        ],
    )


def confirm_order(db: Session, order_id: UUID, store_id: UUID) -> SellerOrderSchema:
    order, items = _get_owned_order_and_items_for_update(db, order_id, store_id)
    target_items = [item for item in items if item.status == "new"]
    if not target_items:
        raise HTTPException(
            status_code=400,
            detail="신규 주문(new) 상태의 상품이 없어 발주 확인할 수 없습니다.",
        )

    now = datetime.now(UTC)
    for item in target_items:
        item.status = "preparing"
        item.confirmed_at = now
    db.commit()

    return _saved_order(db, order, items, store_id)


def notify_delay(
    db: Session, order_id: UUID, payload: DelayNoticeRequest, store_id: UUID
) -> SellerOrderSchema:
    today = datetime.now(KST).date()
    ship_date = payload.ship_date
    if not today <= ship_date <= today + timedelta(days=MAX_DELAY_DAYS):
        raise HTTPException(400, f"발송 예정일은 오늘부터 {MAX_DELAY_DAYS}일 안에서 골라 주세요.")

    order, items = _get_owned_order_and_items_for_update(db, order_id, store_id)
    waiting = [item for item in items if item.status in ("new", "preparing")]
    if not waiting:
        raise HTTPException(409, "이미 모두 발송한 주문이에요.")
    sent = _delay_dates(db, [order], store_id)[order.id]
    if sent and sent[-1] == ship_date:
        raise HTTPException(409, "이미 같은 날짜로 알렸어요.")
    sent_today = db.scalar(
        select(func.count()).where(
            Notification.user_id == order.user_id,
            Notification.event_key.startswith(_delay_key(order.id, store_id)),
            Notification.created_at >= datetime.combine(today, time.min, KST),
        )
    )
    if sent_today >= MAX_DELAY_NOTICES_PER_DAY:
        raise HTTPException(
            429,
            f"한 주문에는 하루에 {MAX_DELAY_NOTICES_PER_DAY}번까지만 알릴 수 있어요. "
            "내일 다시 알려 주세요.",
        )

    name = waiting[0].name + (f" 외 {len(waiting) - 1}건" if len(waiting) > 1 else "")
    create_notification(
        db,
        user_id=order.user_id,
        # 날짜를 바꿨다가 되돌려도 다시 알릴 수 있게 몇 번째인지 함께 적는다
        event_key=f"{_delay_key(order.id, store_id)}{len(sent) + 1}:{ship_date}",
        type=DELAY_TYPE,
        message=(
            f"{DELAY_REASONS[payload.reason]} '{name}' 발송이 늦어지고 있어요. "
            f"{ship_date.month}월 {ship_date.day}일에 보낼 예정이에요. 기다리게 해서 죄송해요."
        ),
        link="/my-page/orders",
    )
    db.commit()
    return _saved_order(db, order, items, store_id)


def ship_order(
    db: Session, order_id: UUID, payload: ShipOrderRequest, store_id: UUID
) -> SellerOrderSchema:
    carrier, tracking_number = _validate_tracking_fields(payload.carrier, payload.tracking_number)

    order, items = _get_owned_order_and_items_for_update(db, order_id, store_id)
    target_items = [item for item in items if item.status == "preparing"]
    if not target_items:
        raise HTTPException(
            status_code=400,
            detail="배송 준비(preparing) 상태의 상품이 없어 송장 발송할 수 없습니다.",
        )

    now = datetime.now(UTC)
    for item in target_items:
        item.status = "shipping"
        item.carrier = carrier
        item.tracking_number = tracking_number
        item.shipped_at = now
    db.commit()

    return _saved_order(db, order, items, store_id)


def update_order_tracking(
    db: Session, order_id: UUID, payload: UpdateOrderTrackingRequest, store_id: UUID
) -> SellerOrderSchema:
    """배송 중(shipping) 품목의 택배사·송장번호 오기입을 정정한다."""
    carrier, tracking_number = _validate_tracking_fields(payload.carrier, payload.tracking_number)

    order, items = _get_owned_order_and_items_for_update(db, order_id, store_id)
    target_items = _select_shipping_items(items, payload.shipment)
    old_tracking = (payload.shipment.carrier, payload.shipment.tracking_number)
    new_tracking = (carrier, tracking_number)
    if new_tracking != old_tracking and any(
        item.status == "shipping" and (item.carrier, item.tracking_number) == new_tracking
        for item in items
    ):
        raise HTTPException(
            status_code=409,
            detail="같은 택배사와 송장번호를 쓰는 배송 건이 이미 있어요.",
        )

    for item in target_items:
        item.carrier = carrier
        item.tracking_number = tracking_number
    db.commit()

    return _saved_order(db, order, items, store_id)


def deliver_order(
    db: Session, order_id: UUID, shipment: ShipmentSelector, store_id: UUID
) -> SellerOrderSchema:
    order, items = _get_owned_order_and_items_for_update(db, order_id, store_id)
    target_items = _select_shipping_items(items, shipment)

    now = datetime.now(UTC)
    for item in target_items:
        item.status = "delivered"
        item.delivered_at = now
    db.commit()

    return _saved_order(db, order, items, store_id)


def _select_shipping_items(items: list[OrderItem], shipment: ShipmentSelector) -> list[OrderItem]:
    target_items = [
        item
        for item in items
        if item.status == "shipping"
        and item.carrier == shipment.carrier
        and item.tracking_number == shipment.tracking_number
    ]
    if not target_items:
        raise HTTPException(
            status_code=409,
            detail="선택한 배송 건이 변경됐어요. 주문 목록을 다시 불러와 주세요.",
        )
    return target_items
