from collections import Counter
from dataclasses import dataclass
from uuid import UUID

from fastapi import HTTPException
from pydantic import ValidationError
from sqlalchemy import select
from sqlalchemy.exc import SQLAlchemyError
from sqlalchemy.orm import Session

from app.orders.schemas import CheckoutInput
from app.products.models import Product, ProductOption


@dataclass(frozen=True)
class OrderSelection:
    product_id: UUID
    option_id: UUID
    quantity: int
    expected_unit_price: int


class OrderValidationError(ValueError):
    """선택한 상품 또는 옵션을 다시 확인해야 하는 경우."""


class OrderConflictError(OrderValidationError):
    """상품 상태가 바뀌어 재확인이 필요한 경우."""


def validate_order(
    db: Session,
    checkout: dict[str, object],
    selections: list[OrderSelection],
) -> tuple[CheckoutInput, int]:
    """주문 저장 전 배송지·결제 수단과 상품을 확인한다."""
    try:
        validated = CheckoutInput.model_validate(checkout)
    except ValidationError as exc:
        error = exc.errors(include_input=False)[0]
        reason = error.get("ctx", {}).get("error")
        detail = str(reason) if reason else "배송지와 결제 수단 입력값을 확인해 주세요."
        raise HTTPException(status_code=422, detail=detail) from None

    try:
        return validated, validate_price_and_stock(db, selections)
    except OrderConflictError as exc:
        raise HTTPException(status_code=409, detail=str(exc)) from exc
    except OrderValidationError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc
    except SQLAlchemyError as exc:
        db.rollback()
        raise HTTPException(status_code=500, detail="주문 정보를 확인하지 못했습니다.") from exc


def validate_price_and_stock(db: Session, selections: list[OrderSelection]) -> int:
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

    query = (
        select(ProductOption, Product.price, Product.name)
        .join(Product, Product.id == ProductOption.product_id)
        .where(ProductOption.id.in_(quantities), ProductOption.is_active, Product.is_active)
    )
    options = {option.id: (option, price, name) for option, price, name in db.execute(query)}
    subtotal = 0
    for line in selections:
        row = options.get(line.option_id)
        if row is None or row[0].product_id != line.product_id:
            raise OrderConflictError("구매할 수 없는 상품 또는 옵션입니다.")
        option, price, _ = row
        if quantities[line.option_id] > option.stock:
            raise OrderConflictError("선택한 옵션의 재고가 부족합니다.")
        unit_price = price + option.extra_price
        if unit_price != line.expected_unit_price:
            raise OrderConflictError("상품 가격이 변경되었습니다. 다시 확인해 주세요.")
        subtotal += unit_price * line.quantity
    return subtotal
