from concurrent.futures import ThreadPoolExecutor
from dataclasses import replace
from datetime import UTC, datetime, timedelta
from threading import Barrier
from unittest.mock import Mock
from uuid import uuid4

import pytest
from fastapi import FastAPI, HTTPException
from fastapi.testclient import TestClient
from sqlalchemy import delete, event, select, text
from sqlalchemy.exc import SQLAlchemyError
from sqlalchemy.orm import Session

from app.auth.schemas import AuthUserResponse
from app.auth.security import create_access_token
from app.core.db import engine, get_db
from app.orders.models import Order, OrderItem
from app.orders.service import (
    AuthenticatedCheckout,
    OrderCheckout,
    OrderConflictError,
    OrderSelection,
    OrderValidationError,
    validate_order,
    validate_price_and_stock,
)
from app.products.models import Product, ProductOption
from app.users.models import AuthSession, User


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


@pytest.fixture
def buyer(db, selection):
    user = User(email=f"{uuid4()}@example.com", display_name="구매자")
    db.add(user)
    db.commit()
    return OrderCheckout(
        db, AuthUserResponse(user_id=user.id, email=user.email, display_name=user.display_name)
    )


def test_all_changes_abort_before_deduction(db, buyer, selection, checkout):
    other = make_selection(db)
    valid = make_selection(db)
    db.commit()
    changed = replace(selection, expected_unit_price=9000, quantity=3)
    fee = Mock()
    with pytest.raises(HTTPException) as failure:
        buyer.create(checkout, [valid, changed, replace(other, quantity=4)], calculate_shipping=fee)
    assert failure.value.status_code == 409
    conflict = failure.value.__cause__
    assert isinstance(conflict, OrderConflictError)
    first, second = conflict.issues
    assert (first.selection, first.unit_price, first.stock) == (changed, 10500, 2)
    assert len(first.reasons) == 2
    assert second.selection.option_id == other.option_id
    assert second.requested_quantity == 4
    fee.assert_not_called()
    assert all(db.get(ProductOption, s.option_id).stock == 2 for s in (selection, other, valid))
    assert db.scalar(select(Order.id).where(Order.user_id == buyer.user_id)) is None


def test_create_order_snapshots_and_totals(db, buyer, selection, checkout):
    other = make_selection(db)
    fee = Mock(return_value=3000)
    order_id = buyer.create(checkout, [selection, other, selection], calculate_shipping=fee)
    fee.assert_called_once_with(31500)
    assert not db.in_transaction()
    order = db.get(Order, order_id)
    assert order.user_id == buyer.user_id
    assert (order.subtotal, order.shipping, order.total) == (31500, 3000, 34500)
    assert (order.recipient_name, order.postal_code, order.payment_method) == (
        "김콩이",
        "01234",
        "간편결제",
    )
    product = db.get(Product, selection.product_id)
    option = db.get(ProductOption, selection.option_id)
    assert option.stock == 0
    assert db.get(ProductOption, other.option_id).stock == 1
    product.name, product.price, option.name = "변경", 1, "L"
    db.flush()
    db.expire_all()
    items = db.scalars(select(OrderItem).where(OrderItem.order_id == order_id)).all()
    assert len(items) == 2
    item = next(i for i in items if i.option_id == selection.option_id)
    assert item.product_id == selection.product_id
    assert (item.name, item.option, item.unit_price, item.quantity, item.status) == (
        "테스트",
        "M",
        10500,
        2,
        "new",
    )


@pytest.mark.parametrize("model", [Order, OrderItem])
def test_insert_failure_restores_order_and_stock(db, buyer, selection, checkout, model):
    inserted = []

    def fail_after_insert(mapper, connection, target):
        inserted.append(target.id)
        raise SQLAlchemyError("private database error")

    event.listen(model, "after_insert", fail_after_insert)
    try:
        with pytest.raises(HTTPException) as failure:
            buyer.create(checkout, [selection], calculate_shipping=lambda _: 0)
    finally:
        event.remove(model, "after_insert", fail_after_insert)
    assert inserted
    assert failure.value.status_code == 500
    assert "private" not in failure.value.detail
    assert not db.in_transaction()
    assert db.scalar(select(Order.id).where(Order.user_id == buyer.user_id)) is None
    assert db.scalar(select(OrderItem.id).where(OrderItem.option_id == selection.option_id)) is None
    assert db.get(ProductOption, selection.option_id).stock == 2


@pytest.mark.parametrize("fee", [-1, True, None])
def test_invalid_shipping_rolls_back_stock(db, buyer, selection, checkout, fee):
    with pytest.raises(HTTPException) as failure:
        buyer.create(checkout, [selection], calculate_shipping=lambda _: fee)
    assert failure.value.status_code == 500
    assert not db.in_transaction()
    assert db.get(ProductOption, selection.option_id).stock == 2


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


@pytest.mark.parametrize("state", ["guest", "revoked", "old_version", "active"])
def test_checkout_authentication(db, selection, checkout, state):
    user = User(email=f"{uuid4()}@example.com", display_name="주문자")
    db.add(user)
    db.flush()
    now = datetime.now(UTC)
    family = uuid4()
    db.add(
        AuthSession(
            user_id=user.id,
            family_id=family,
            token_hash=uuid4().hex,
            expires_at=now + timedelta(days=1),
            revoked_at=now if state == "revoked" else None,
        )
    )
    db.commit()
    app = FastAPI()
    app.dependency_overrides[get_db] = lambda: db

    @app.post("/test")
    def prepare(order: AuthenticatedCheckout):
        return order.prepare(checkout, [selection, selection]).user_id

    with TestClient(app) as client:
        if state != "guest":
            client.cookies.set(
                "purrfect_access",
                create_access_token(
                    user_id=user.id,
                    family_id=family,
                    token_version=1 if state == "old_version" else 0,
                ),
            )
        response = client.post("/test")
    if state == "active":
        assert response.status_code == 200
        assert response.json() == str(user.id)
        assert db.get(ProductOption, selection.option_id).stock == 0
        db.rollback()
    else:
        assert response.status_code == 401
    assert db.get(ProductOption, selection.option_id).stock == 2


def test_concurrent_orders_cannot_both_buy_last_stock(checkout):
    # 독립된 DB 연결에서 같은 재고를 볼 수 있도록 이 테스트의 상품만 잠시 커밋한다.
    with Session(engine) as db:
        line = replace(make_selection(db), quantity=2)
        db.commit()
    ready = Barrier(2, timeout=10)

    def buy():
        with Session(engine) as session:
            session.execute(text("SET LOCAL lock_timeout = '5s'"))
            cached = session.get(ProductOption, line.option_id)
            assert cached.stock == 2
            ready.wait()
            try:
                OrderCheckout(session, Mock(user_id=uuid4())).prepare(checkout, [line])
                session.commit()
                return 200
            except HTTPException as exc:
                return exc.status_code

    try:
        with ThreadPoolExecutor(max_workers=2) as pool:
            results = [pool.submit(buy) for _ in range(2)]
            assert sorted(f.result() for f in results) == [200, 409]
        with Session(engine) as db:
            assert db.get(ProductOption, line.option_id).stock == 0
    finally:
        with Session(engine) as db:
            db.execute(delete(ProductOption).where(ProductOption.id == line.option_id))
            db.execute(delete(Product).where(Product.id == line.product_id))
            db.commit()
