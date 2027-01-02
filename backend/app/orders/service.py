from collections import Counter
from collections.abc import Callable
from dataclasses import dataclass
from datetime import UTC, datetime
from typing import Annotated
from uuid import UUID
from zoneinfo import ZoneInfo

from fastapi import Depends, HTTPException
from pydantic import ValidationError
from sqlalchemy import func, select
from sqlalchemy.exc import SQLAlchemyError
from sqlalchemy.orm import Session

from app.auth.dependencies import CurrentUserStrict
from app.core.db import DbSession
from app.core.images import build_public_image_url
from app.orders.models import Order, OrderItem
from app.orders.schemas import CheckoutInput, PurchaseRead
from app.products.models import Product, ProductOption
from app.products.service import lock_products
from app.reviews.models import Review
from app.reviews.service import questions_for
from app.seller.models import SellerProductConfig
from app.users.service import require_account_type

BLOCKED_SALE_STATUSES = {"sold_out", "pending_review"}  # 주문할 수 없는 판매 상태


def build_order_code(order: Order) -> str:
    """사람에게 보여 주는 짧은 주문 번호. 구매자와 판매자 화면이 함께 쓴다."""
    created_utc = (
        order.created_at.astimezone(UTC)
        if order.created_at.tzinfo is not None
        else order.created_at.replace(tzinfo=UTC)
    )
    created_kst = created_utc.astimezone(ZoneInfo("Asia/Seoul"))
    return f"ORD-{created_kst.strftime('%y%m%d')}-{str(order.id).split('-')[0].upper()}"


@dataclass(frozen=True)
class OrderSelection:
    product_id: UUID
    option_id: UUID
    quantity: int
    expected_unit_price: int


class OrderValidationError(ValueError):
    """선택한 상품 또는 옵션을 다시 확인해야 하는 경우."""


@dataclass(frozen=True)
class OrderIssue:
    selection: OrderSelection
    requested_quantity: int
    unit_price: int | None
    stock: int | None

    @property
    def reasons(self) -> list[str]:
        if self.stock is None:
            return ["구매할 수 없는 상품 또는 옵션입니다."]
        reasons = []
        if self.stock < self.requested_quantity:
            reasons.append("선택한 옵션의 재고가 부족합니다.")
        if self.unit_price != self.selection.expected_unit_price:
            reasons.append("상품 가격이 변경되었습니다. 다시 확인해 주세요.")
        return reasons


class OrderConflictError(OrderValidationError):
    def __init__(self, issues: list[OrderIssue]):
        self.issues = issues
        reasons = dict.fromkeys(reason for issue in issues for reason in issue.reasons)
        super().__init__(" ".join(reasons))


@dataclass(frozen=True)
class PreparedOrder:
    user_id: UUID
    checkout: CheckoutInput
    subtotal: int
    items: list[OrderItem]


class OrderCheckout:
    """FastAPI가 Depends(OrderCheckout)으로 인증한 주문자와 DB 세션을 주입한다."""

    def __init__(self, db: DbSession, current_user: CurrentUserStrict):
        self.db = db
        self.user_id = current_user.user_id

    def prepare(
        self, checkout: dict[str, object], selections: list[OrderSelection]
    ) -> PreparedOrder:
        """재고를 차감한다. 주문 저장까지 같은 트랜잭션에서 마친 뒤 호출자가 커밋한다."""
        try:
            data, subtotal, items = _validate_order(self.db, checkout, selections, deduct=True)
        except HTTPException as exc:
            if exc.status_code == 409:
                self.db.rollback()
            raise
        return PreparedOrder(self.user_id, data, subtotal, items)

    def create(
        self,
        checkout: dict[str, object],
        selections: list[OrderSelection],
        *,
        idempotency_key: UUID,
        calculate_shipping: Callable[[int], int],
    ) -> UUID:
        """서버 배송비 정책을 적용하고 재고와 주문 전체를 한 번에 확정한다."""
        try:
            if not isinstance(idempotency_key, UUID):
                raise HTTPException(status_code=422, detail="주문 요청 키를 확인해 주세요.")
            previous = self._replay(idempotency_key, checkout, selections)
            if previous is not None:
                self.db.commit()
                return previous
            require_account_type(self.db, self.user_id, "buyer")
            prepared = self.prepare(checkout, selections)
            shipping = calculate_shipping(prepared.subtotal)
            if type(shipping) is not int or shipping < 0:
                raise HTTPException(status_code=500, detail="배송비를 계산하지 못했습니다.")
            order = Order(
                idempotency_key=idempotency_key,
                user_id=prepared.user_id,
                subtotal=prepared.subtotal,
                shipping=shipping,
                total=prepared.subtotal + shipping,
                **prepared.checkout.model_dump(),
            )
            self.db.add(order)
            self.db.flush()
            order_id = order.id
            for item in prepared.items:
                item.order_id = order_id
            self.db.add_all(prepared.items)
            self.db.commit()
            return order_id
        except SQLAlchemyError as exc:
            self.db.rollback()
            raise HTTPException(status_code=500, detail="주문을 저장하지 못했습니다.") from exc
        except Exception:
            self.db.rollback()
            raise

    def find_attempt(self, key: UUID) -> Order | None:
        # 아직 주문 행이 없을 때도 동일 요청은 직렬화한다. 잠금 대기 후 별도 SELECT로
        # 먼저 커밋된 주문을 읽는다. 해시가 겹쳐도 실제 조회는 두 UUID를 모두 비교한다.
        lock_id = func.hashtextextended(f"orders:{self.user_id}:{key}", 0)
        self.db.execute(select(func.pg_advisory_xact_lock(lock_id)))
        return self.db.scalar(
            select(Order).where(Order.user_id == self.user_id, Order.idempotency_key == key)
        )

    def _replay(
        self,
        key: UUID,
        checkout: dict[str, object],
        selections: list[OrderSelection],
    ) -> UUID | None:
        order = self.find_attempt(key)
        if order is None:
            return None

        data = _validate_checkout(checkout)
        try:
            _validate_lines(selections)
        except OrderValidationError as exc:
            raise HTTPException(status_code=422, detail=str(exc)) from exc
        requested: Counter[tuple[UUID, UUID]] = Counter()
        for line in selections:
            requested[line.product_id, line.option_id] += line.quantity
        items = self.db.scalars(select(OrderItem).where(OrderItem.order_id == order.id))
        saved = {(item.product_id, item.option_id): item.quantity for item in items}
        if requested != saved or any(
            getattr(order, field) != value for field, value in data.model_dump().items()
        ):
            raise HTTPException(
                status_code=409, detail="같은 요청 키로 주문 내용을 변경할 수 없습니다."
            )
        return order.id


AuthenticatedCheckout = Annotated[OrderCheckout, Depends(OrderCheckout)]


def validate_order(
    db: Session, checkout: dict[str, object], selections: list[OrderSelection]
) -> tuple[CheckoutInput, int]:
    data, subtotal, _ = _validate_order(db, checkout, selections, deduct=False)
    return data, subtotal


def _validate_checkout(checkout: dict[str, object]) -> CheckoutInput:
    try:
        return CheckoutInput.model_validate(checkout)
    except ValidationError as exc:
        error = exc.errors(include_input=False)[0]
        reason = error.get("ctx", {}).get("error")
        detail = str(reason) if reason else "배송지와 결제 수단 입력값을 확인해 주세요."
        raise HTTPException(status_code=422, detail=detail) from None


def _validate_order(
    db: Session,
    checkout: dict[str, object],
    selections: list[OrderSelection],
    *,
    deduct: bool = False,
) -> tuple[CheckoutInput, int, list[OrderItem]]:
    """주문 저장 전 배송지·결제 수단과 상품을 확인한다."""
    validated = _validate_checkout(checkout)

    try:
        subtotal, items = _check_items(db, selections, deduct=deduct)
        return validated, subtotal, items
    except OrderConflictError as exc:
        raise HTTPException(status_code=409, detail=str(exc)) from exc
    except OrderValidationError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc
    except SQLAlchemyError as exc:
        db.rollback()
        raise HTTPException(status_code=500, detail="주문 정보를 확인하지 못했습니다.") from exc


def validate_price_and_stock(db: Session, selections: list[OrderSelection]) -> int:
    subtotal, _ = _check_items(db, selections, deduct=False)
    return subtotal


def _validate_lines(selections: list[OrderSelection]) -> Counter[UUID]:
    if not selections:
        raise OrderValidationError("주문할 상품을 선택해 주세요.")

    quantities: Counter[UUID] = Counter()
    for line in selections:
        if not isinstance(line.product_id, UUID) or not isinstance(line.option_id, UUID):
            raise OrderValidationError("상품과 옵션 ID를 확인해 주세요.")
        if type(line.quantity) is not int or line.quantity < 1:
            raise OrderValidationError("수량은 1개 이상의 정수여야 합니다.")
        if type(line.expected_unit_price) is not int or line.expected_unit_price < 0:
            raise OrderValidationError("상품 단가를 확인해 주세요.")
        quantities[line.option_id] += line.quantity
    return quantities


def _check_items(
    db: Session, selections: list[OrderSelection], *, deduct: bool
) -> tuple[int, list[OrderItem]]:
    """기본은 조회 전용이다. 차감 시 상품과 옵션을 잠근 뒤 최신 값으로 검증한다."""
    quantities = _validate_lines(selections)

    product_ids = {line.product_id for line in selections}
    if deduct:
        product_ids = lock_products(db, product_ids)
    query = (
        select(ProductOption, Product.price, Product.name, SellerProductConfig.sale_status)
        .join(Product, Product.id == ProductOption.product_id)
        .outerjoin(SellerProductConfig, SellerProductConfig.product_id == Product.id)
        .where(
            Product.id.in_(product_ids),
            ProductOption.id.in_(quantities),
            ProductOption.is_active,
            Product.is_active,
        )
    )
    if deduct:
        # 장바구니 순서가 달라도 같은 순서로 잠그고, 세션에 남은 이전 재고를 갱신한다.
        query = (
            query.order_by(Product.id, ProductOption.id)
            .with_for_update(of=ProductOption)
            .execution_options(populate_existing=True)
        )
    options = {
        option.id: (option, price, name)
        for option, price, name, sale_status in db.execute(query)
        if sale_status not in BLOCKED_SALE_STATUSES
    }
    subtotal = 0
    issues = []
    for line in selections:
        row = options.get(line.option_id)
        quantity = quantities[line.option_id]
        if row is None or row[0].product_id != line.product_id:
            issues.append(OrderIssue(line, quantity, None, None))
            continue
        option, price, _ = row
        unit_price = price + option.extra_price
        issue = OrderIssue(line, quantity, unit_price, option.stock)
        if issue.reasons:
            issues.append(issue)
        subtotal += unit_price * line.quantity
    if issues:
        raise OrderConflictError(issues)
    items = []
    if deduct:
        for option_id, quantity in quantities.items():
            option, price, name = options[option_id]
            option.stock -= quantity
            items.append(
                OrderItem(
                    product_id=option.product_id,
                    option_id=option.id,
                    name=name,
                    option=option.name,
                    quantity=quantity,
                    unit_price=price + option.extra_price,
                )
            )
        db.flush()
    return subtotal, items


def list_purchases(db: Session, user_id: UUID) -> list[PurchaseRead]:
    """내가 산 상품을 최근 것부터 준다. 후기 화면이 쓸 수 있는 후기를 고르는 데 쓴다."""
    rows = db.execute(
        select(
            OrderItem,
            Order.created_at,
            Review.id,
            Product.category,
            Product.s3_key,
            ProductOption.size_id,
        )
        .join(Order, Order.id == OrderItem.order_id)
        .join(Product, Product.id == OrderItem.product_id)
        .join(ProductOption, ProductOption.id == OrderItem.option_id)
        .outerjoin(Review, Review.order_item_id == OrderItem.id)
        .where(Order.user_id == user_id)
        .order_by(Order.created_at.desc(), OrderItem.id)
    )
    return [
        PurchaseRead(
            order_item_id=item.id,
            product_id=item.product_id,
            name=item.name,
            option=item.option,
            image_url=build_public_image_url(s3_key),
            # 자정 무렵 주문도 보호자가 본 날짜로 보이게 한국 시간으로 바꾼다
            purchased_on=created_at.astimezone(ZoneInfo("Asia/Seoul")).date(),
            status=item.status,
            review_id=review_id,
            questions=questions_for(category, size_id is not None),
        )
        for item, created_at, review_id, category, s3_key, size_id in rows
    ]


def receive_item(db: Session, user_id: UUID, order_item_id: UUID) -> None:
    """구매자가 배송 중인 상품을 받았다고 확인한다. 판매자의 배송 완료 처리와 같은 상태가 된다."""
    item = db.scalar(
        select(OrderItem)
        .join(Order, Order.id == OrderItem.order_id)
        .where(OrderItem.id == order_item_id, Order.user_id == user_id)
        .with_for_update(of=OrderItem)  # 판매자의 배송 완료 처리와 동시에 눌러도 한 번만 바뀐다
    )
    if item is None:  # 남의 구매도 있는지 알 수 없게 똑같이 404로 답한다
        raise HTTPException(404, "구매한 상품을 찾을 수 없습니다.")
    if item.status == "delivered":  # 두 번 눌렀거나 판매자가 먼저 처리했다
        return
    if item.status != "shipping":  # 보내지도 않은 상품을 받았다고 할 수 없다
        raise HTTPException(409, "배송 중인 상품만 구매확정할 수 있습니다.")
    item.status = "delivered"
    item.delivered_at = datetime.now(UTC)
    db.commit()
