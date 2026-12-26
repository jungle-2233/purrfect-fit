from dataclasses import replace
from unittest.mock import Mock
from uuid import uuid4

import pytest
from fastapi import HTTPException
from sqlalchemy.exc import SQLAlchemyError

from app.orders.service import (
    OrderSelection,
    OrderValidationError,
    validate_order,
    validate_price_and_stock,
)
from app.products.models import Product, ProductOption


@pytest.fixture
def selection(db):
    return make_selection(db)


def make_selection(db):
    product = Product(name="테스트", brand="테스트", category="clothes", price=10000, s3_key="a")
    db.add(product)
    db.flush()
    option = ProductOption(product_id=product.id, name="M", extra_price=500, stock=2, sort_order=1)
    db.add(option)
    db.flush()
    return OrderSelection(product.id, option.id, 1, 10500)


def test_subtotal_includes_extra_price_without_deducting_stock(db, selection):
    assert validate_price_and_stock(db, [selection, selection]) == 21000
    db.expire_all()
    assert db.get(ProductOption, selection.option_id).stock == 2


def test_combined_quantity_cannot_exceed_stock(db, selection):
    with pytest.raises(OrderValidationError, match="재고"):
        validate_price_and_stock(db, [selection, replace(selection, quantity=2)])


def test_same_total_does_not_hide_changed_unit_prices(db, selection):
    other = ProductOption(
        product_id=selection.product_id, name="M", extra_price=0, stock=1, sort_order=2
    )
    db.add(other)
    db.flush()
    with pytest.raises(OrderValidationError, match="가격"):
        validate_price_and_stock(
            db,
            [
                replace(selection, expected_unit_price=10000),
                replace(selection, option_id=other.id),
            ],
        )


@pytest.mark.parametrize("field", ["product_id", "option_id"])
def test_invalid_product_option_pair(db, selection, field):
    with pytest.raises(OrderValidationError, match="옵션"):
        validate_price_and_stock(db, [replace(selection, **{field: uuid4()})])


@pytest.mark.parametrize("model", [Product, ProductOption])
def test_inactive_item(db, selection, model):
    key = selection.product_id if model is Product else selection.option_id
    db.get(model, key).is_active = False
    db.flush()
    with pytest.raises(OrderValidationError, match="구매"):
        validate_price_and_stock(db, [selection])


@pytest.mark.parametrize("quantity", [0, -1, True, 1.5])
def test_invalid_quantity(db, selection, quantity):
    with pytest.raises(OrderValidationError, match="수량"):
        validate_price_and_stock(db, [replace(selection, quantity=quantity)])


def test_empty_order(db):
    with pytest.raises(OrderValidationError, match="선택"):
        validate_price_and_stock(db, [])


@pytest.fixture
def checkout():
    return dict(
        recipientName=" 김콩이 ",
        phone="010-1234-5678",
        postalCode="01234",
        address=" 서울시 예시로 10 ",
        addressDetail="  ",
        deliveryRequest=" 문 앞 ",
        paymentMethod="간편결제",
    )


@pytest.mark.parametrize("payment", ["신용·체크카드", "간편결제", "계좌이체"])
def test_checkout_normalization(db, selection, checkout, payment):
    checkout["paymentMethod"] = f" {payment} "
    data, subtotal = validate_order(db, checkout, [selection])
    assert subtotal == 10500
    assert data.recipient_name == "김콩이"
    assert data.phone == "01012345678"
    assert data.postal_code == "01234"
    assert data.address == "서울시 예시로 10"
    assert data.address_detail is None
    assert data.delivery_request == "문 앞"
    assert data.payment_method == payment


@pytest.mark.parametrize(
    "field,value",
    [
        ("recipientName", "  "),
        ("recipientName", "123"),
        ("phone", "010-123-4567"),
        ("phone", "01212345678"),
        ("postalCode", 12345),
        ("postalCode", "１２３４５"),
        ("address", "서울시"),
        ("address", "123"),
        ("deliveryRequest", "\x00"),
        ("paymentMethod", "현금"),
        ("paymentMethod", None),
        ("cardNumber", "secret"),
    ],
)
def test_invalid_checkout_skips_db(checkout, field, value):
    db = Mock()
    checkout[field] = value
    with pytest.raises(HTTPException) as failure:
        validate_order(db, checkout, [])
    assert failure.value.status_code == 422
    assert "secret" not in failure.value.detail
    db.execute.assert_not_called()


@pytest.mark.parametrize(
    "change,status",
    [
        (dict(quantity=0), 422),
        (dict(expected_unit_price=-1), 422),
        (dict(option_id="bad"), 422),
        (dict(quantity=3), 409),
        (dict(expected_unit_price=1), 409),
        (dict(option_id=uuid4()), 409),
    ],
)
def test_order_failure(db, selection, checkout, change, status):
    with pytest.raises(HTTPException) as failure:
        validate_order(db, checkout, [replace(selection, **change)])
    assert failure.value.status_code == status
    assert db.get(ProductOption, selection.option_id).stock == 2


def test_db_error_rolls_back_and_hides_details(checkout, selection):
    db = Mock()
    db.execute.side_effect = SQLAlchemyError("secret")
    with pytest.raises(HTTPException) as failure:
        validate_order(db, checkout, [selection])
    assert failure.value.status_code == 500
    assert "secret" not in failure.value.detail
    db.rollback.assert_called_once_with()
