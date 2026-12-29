from concurrent.futures import ThreadPoolExecutor
from dataclasses import replace
from datetime import UTC, datetime, timedelta
from queue import Queue
from threading import Barrier, Event
from time import monotonic, sleep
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
    list_purchases,
    validate_order,
    validate_price_and_stock,
)
from app.products.models import Product, ProductOption
from app.products.service import lock_products
from app.seller import link_demo_products as linker
from app.seller.models import SellerProductConfig, SellerStore
from app.seller.orders_service import get_seller_orders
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
        buyer.create(
            checkout,
            [valid, changed, replace(other, quantity=4)],
            idempotency_key=uuid4(),
            calculate_shipping=fee,
        )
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


@pytest.mark.parametrize("sale_status", ["sold_out", "pending_review"])
def test_seller_status_blocks_checkout_and_keeps_other_conflicts(
    db, buyer, selection, checkout, sale_status
):
    store = SellerStore(store_name="테스트")
    db.add(store)
    db.flush()
    db.add(
        SellerProductConfig(
            product_id=selection.product_id, store_id=store.id, sale_status=sale_status
        )
    )
    other = make_selection(db)
    valid = make_selection(db)
    db.commit()
    changed = replace(other, expected_unit_price=9000, quantity=3)

    with pytest.raises(HTTPException) as precheck:
        validate_order(db, checkout, [selection])
    assert precheck.value.status_code == 409
    assert precheck.value.detail == "구매할 수 없는 상품 또는 옵션입니다."

    fee = Mock()
    with pytest.raises(HTTPException) as failure:
        buyer.create(
            checkout, [valid, selection, changed], idempotency_key=uuid4(), calculate_shipping=fee
        )
    assert failure.value.status_code == 409
    assert failure.value.detail == (
        "구매할 수 없는 상품 또는 옵션입니다. "
        "선택한 옵션의 재고가 부족합니다. 상품 가격이 변경되었습니다. 다시 확인해 주세요."
    )
    fee.assert_not_called()
    assert all(db.get(ProductOption, s.option_id).stock == 2 for s in (selection, other, valid))
    assert db.scalar(select(Order.id).where(Order.user_id == buyer.user_id)) is None


def test_create_order_snapshots_and_totals(db, buyer, selection, checkout):
    other = make_selection(db)
    fee = Mock(return_value=3000)
    order_id = buyer.create(
        checkout, [selection, other, selection], idempotency_key=uuid4(), calculate_shipping=fee
    )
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
    other = make_selection(db)
    db.commit()
    inserted = []

    def fail_after_insert(mapper, connection, target):
        inserted.append(target.id)
        raise SQLAlchemyError("private database error")

    event.listen(model, "after_insert", fail_after_insert)
    try:
        with pytest.raises(HTTPException) as failure:
            buyer.create(
                checkout,
                [selection, other],
                idempotency_key=uuid4(),
                calculate_shipping=lambda _: 0,
            )
    finally:
        event.remove(model, "after_insert", fail_after_insert)
    assert inserted
    assert failure.value.status_code == 500
    assert "private" not in failure.value.detail
    assert not db.in_transaction()
    assert db.scalar(select(Order.id).where(Order.user_id == buyer.user_id)) is None
    for line in (selection, other):
        assert db.scalar(select(OrderItem.id).where(OrderItem.option_id == line.option_id)) is None
        assert db.get(ProductOption, line.option_id).stock == 2


@pytest.mark.parametrize("fee", [-1, True, None])
def test_invalid_shipping_rolls_back_stock(db, buyer, selection, checkout, fee):
    with pytest.raises(HTTPException) as failure:
        buyer.create(
            checkout, [selection], idempotency_key=uuid4(), calculate_shipping=lambda _: fee
        )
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


@pytest.mark.parametrize("state", ["guest", "expired", "revoked", "old_version", "active"])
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
            expires_at=now + timedelta(days=-1 if state == "expired" else 1),
            revoked_at=now if state == "revoked" else None,
        )
    )
    db.commit()
    app = FastAPI()
    app.dependency_overrides[get_db] = lambda: db

    @app.post("/test")
    def create(order: AuthenticatedCheckout):
        return order.create(
            checkout,
            [selection, selection],
            idempotency_key=uuid4(),
            calculate_shipping=lambda _: 0,
        )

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
        order = db.scalars(select(Order).filter_by(user_id=user.id)).one()
        assert response.json() == str(order.id)
    else:
        assert response.status_code == 401
    assert_checkout_result(db, replace(selection, quantity=2), user.id, ordered=state == "active")


@pytest.fixture(params=["sold_out", "pending_review"])
def blocked_config(db, selection, request):
    store = SellerStore(store_name="테스트")
    db.add(store)
    db.flush()
    config = SellerProductConfig(
        product_id=selection.product_id, store_id=store.id, sale_status=request.param
    )
    db.add(config)
    db.commit()
    return config


@pytest.mark.parametrize("stock", [0, 2])
def test_sale_resumes_only_with_stock(db, buyer, checkout, selection, blocked_config, stock):
    with pytest.raises(HTTPException) as blocked:
        validate_order(db, checkout, [selection])
    assert blocked.value.status_code == 409
    blocked_config.sale_status = "on_sale"
    db.get(ProductOption, selection.option_id).stock = stock
    db.commit()
    if stock:
        assert validate_order(db, checkout, [selection])[1] == 10500
        buyer.create(checkout, [selection], idempotency_key=uuid4(), calculate_shipping=lambda _: 0)
        assert db.get(ProductOption, selection.option_id).stock == stock - 1
    else:
        with pytest.raises(HTTPException) as precheck:
            validate_order(db, checkout, [selection])
        with pytest.raises(HTTPException) as create:
            buyer.create(
                checkout, [selection], idempotency_key=uuid4(), calculate_shipping=lambda _: 0
            )
        assert precheck.value.status_code == create.value.status_code == 409
        assert "재고" in create.value.detail
        assert db.get(ProductOption, selection.option_id).stock == 0
        assert db.scalar(select(Order.id).filter_by(user_id=buyer.user_id)) is None


def test_all_options_blocked(db, buyer, selection, checkout, blocked_config):
    option = ProductOption(
        product_id=selection.product_id, name="L", stock=2, extra_price=500, sort_order=2
    )
    db.add(option)
    valid = make_selection(db)
    second = replace(selection, option_id=option.id)
    db.commit()
    mixed = [valid, selection, second]
    for lines in ([selection], [second], [selection, second], mixed):
        with pytest.raises(HTTPException) as failure:
            buyer.create(checkout, lines, idempotency_key=uuid4(), calculate_shipping=lambda _: 0)
        assert failure.value.status_code == 409
        assert failure.value.detail == "구매할 수 없는 상품 또는 옵션입니다."
    assert all(db.get(ProductOption, item.option_id).stock == 2 for item in mixed)
    assert db.scalar(select(Order.id).filter_by(user_id=buyer.user_id)) is None


@pytest.fixture
def committed_checkout():
    # 독립된 DB 연결이 같은 상품과 구매자를 볼 수 있도록 이 테스트의 데이터만 커밋한다.
    with Session(engine) as db, db.begin():
        line = replace(make_selection(db), quantity=2)
        other = make_selection(db)
        user = User(email=f"{uuid4()}@example.com", display_name="구매자")
        store = SellerStore(store_name="테스트")
        db.add_all([user, store])
        db.flush()
        user_id, store_id = user.id, store.id
        cfg = SellerProductConfig(
            product_id=line.product_id, store_id=store_id, sale_status="on_sale"
        )
        db.add(cfg)
        db.flush()
        config_id = cfg.id
    try:
        yield line, user_id, config_id, other
    finally:
        with Session(engine) as db, db.begin():
            orders = select(Order.id).where(Order.user_id == user_id)
            db.execute(delete(OrderItem).where(OrderItem.order_id.in_(orders)))
            db.execute(delete(Order).where(Order.user_id == user_id))
            db.execute(delete(SellerProductConfig).where(SellerProductConfig.id == config_id))
            for item in (line, other):
                db.execute(delete(ProductOption).where(ProductOption.id == item.option_id))
                db.execute(delete(Product).where(Product.id == item.product_id))
            db.execute(delete(SellerStore).where(SellerStore.id == store_id))
            db.execute(delete(User).where(User.id == user_id))


def assert_checkout_result(db, line, user_id, *, ordered, stock=None):
    orders = db.scalars(select(Order.id).where(Order.user_id == user_id)).all()
    items = db.scalars(select(OrderItem).where(OrderItem.option_id == line.option_id)).all()
    assert len(orders) == len(items) == int(ordered)
    if stock is None:
        stock = 0 if ordered else 2
    assert db.get(ProductOption, line.option_id).stock == stock
    if ordered:
        assert (items[0].order_id, items[0].quantity) == (orders[0], line.quantity)
        assert items[0].unit_price == line.expected_unit_price


@pytest.mark.parametrize("multi_product", [False, True])
def test_concurrent_orders_cannot_both_buy_last_stock(checkout, committed_checkout, multi_product):
    line, user_id, _, other = committed_checkout
    lines = [line, other] if multi_product else [line]
    ready = Barrier(2, timeout=10)

    def buy(selections):
        with Session(engine) as session:
            session.execute(text("SET LOCAL lock_timeout = '5s'"))
            cached = session.get(ProductOption, line.option_id)
            assert cached.stock == 2
            ready.wait()
            try:
                OrderCheckout(session, Mock(user_id=user_id)).create(
                    checkout, selections, idempotency_key=uuid4(), calculate_shipping=lambda _: 0
                )
                return 200
            except HTTPException as exc:
                return exc.status_code

    with ThreadPoolExecutor(max_workers=2) as pool:
        results = [pool.submit(buy, lines), pool.submit(buy, lines[::-1])]
        assert sorted(f.result(timeout=15) for f in results) == [200, 409]
    with Session(engine) as db:
        assert_checkout_result(db, line, user_id, ordered=True)
        if multi_product:
            assert db.get(ProductOption, other.option_id).stock == 1
            items = db.scalars(
                select(OrderItem).where(OrderItem.option_id == other.option_id)
            ).all()
            assert len(items) == 1
            assert items[0].quantity == 1


def wait_for_product_lock(db, worker_pid):
    # 시작 신호만으로는 경쟁을 보장할 수 없어 PostgreSQL이 실제 대기를 감지할 때까지 기다린다.
    pid = worker_pid.get(timeout=5)
    deadline = monotonic() + 5
    while monotonic() < deadline:
        if db.scalar(text("SELECT pg_backend_pid() = ANY(pg_blocking_pids(:pid))"), {"pid": pid}):
            return
        sleep(0.01)
    pytest.fail("두 번째 트랜잭션이 첫 번째 트랜잭션의 잠금을 기다리지 않았습니다.")


def apply_change(db, line, config_id, change, *, ordered):
    if change == "link":
        assert linker.link_demo_products(db) == 17
        return
    if change == "stock":
        option = db.get(ProductOption, line.option_id, with_for_update=True)
        assert option.stock == (0 if ordered else 2)
        option.stock += 3 if ordered else -1
    elif change == "price":
        db.get(Product, line.product_id, with_for_update=True).price = 12000
    else:
        lock_products(db, {line.product_id})
        db.get(SellerProductConfig, config_id).sale_status = "sold_out"
    db.flush()


@pytest.fixture(params=["sold_out", "price", "stock", "link"])
def change(request, committed_checkout, monkeypatch):
    if request.param != "link":
        yield request.param
        return
    line, user_id, config_id, other = committed_checkout
    rows = [row.model_copy() for row in linker.load_products()]
    with Session(engine) as db, db.begin():
        cfg = db.get(SellerProductConfig, config_id)
        cfg.search_keywords = ["기존"]
        db.get(SellerStore, cfg.store_id).user_id = user_id
        monkeypatch.setattr(linker, "DEMO_SELLER_EMAIL", db.get(User, user_id).email)
        extras = [make_selection(db) for _ in rows[2:]]
        ids = [item.product_id for item in [line, other, *extras]]
        for row, pid in zip(rows, ids, strict=True):
            row.product_id = pid
        monkeypatch.setattr(linker, "load_products", lambda: rows)
    try:
        yield "link"
    finally:
        with Session(engine) as db, db.begin():
            db.execute(
                delete(SellerProductConfig).where(SellerProductConfig.product_id.in_(ids[1:]))
            )
            db.execute(delete(ProductOption).where(ProductOption.product_id.in_(ids[2:])))
            db.execute(delete(Product).where(Product.id.in_(ids[2:])))


def assert_change(db, change, config_id, line):
    cfg = db.get(SellerProductConfig, config_id)
    if change == "link":
        assert cfg.search_keywords == ["기존"]
        assert linker.link_demo_products(db) == 0
        configs = db.scalars(select(SellerProductConfig).filter_by(store_id=cfg.store_id)).all()
        assert len(configs) == 18
        assert all(item.sale_status == "on_sale" for item in configs)
    elif change == "price":
        assert db.get(Product, line.product_id).price == 12000
    elif change == "sold_out":
        assert cfg.sale_status == "sold_out"


def test_change_commits_before_checkout(checkout, committed_checkout, change):
    line, user_id, config_id, other = committed_checkout
    if change == "link":
        line = replace(other, quantity=2)
    worker_pid = Queue()

    def buy():
        with Session(engine) as db:
            db.execute(text("SET LOCAL lock_timeout = '10s'"))
            assert validate_order(db, checkout, [line])[1] == 21000
            worker_pid.put(db.scalar(text("SELECT pg_backend_pid()")))
            buyer = OrderCheckout(db, Mock(user_id=user_id))
            if change == "link":
                buyer.create(
                    checkout, [line], idempotency_key=uuid4(), calculate_shipping=lambda _: 0
                )
                return
            with pytest.raises(HTTPException) as failure:
                buyer.create(
                    checkout, [line], idempotency_key=uuid4(), calculate_shipping=lambda _: 0
                )
            assert failure.value.status_code == 409
            reason = {"sold_out": "구매할 수 없는", "stock": "재고", "price": "가격"}
            assert reason[change] in failure.value.detail

    with ThreadPoolExecutor(max_workers=1) as pool:
        with Session(engine) as db, db.begin():
            apply_change(db, line, config_id, change, ordered=False)
            result = pool.submit(buy)
            wait_for_product_lock(db, worker_pid)
        result.result(timeout=10)
    with Session(engine) as db:
        assert_checkout_result(
            db, line, user_id, ordered=change == "link", stock=1 if change == "stock" else None
        )
        assert_change(db, change, config_id, line)


@pytest.mark.parametrize("quantity", [1, 2])
def test_concurrent_retry_returns_one_order(checkout, committed_checkout, quantity):
    line, user_id, config_id, _ = committed_checkout
    line = replace(line, quantity=quantity)
    key = uuid4()
    ready = Barrier(2, timeout=10)

    def buy():
        with Session(engine) as db:
            db.execute(text("SET LOCAL lock_timeout = '5s'"))
            ready.wait()
            return OrderCheckout(db, Mock(user_id=user_id)).create(
                checkout, [line], idempotency_key=key, calculate_shipping=lambda _: 0
            )

    with ThreadPoolExecutor(max_workers=2) as pool:
        first, second = [pool.submit(buy) for _ in range(2)]
        assert first.result(timeout=15) == second.result(timeout=15)
    with Session(engine) as db:
        assert_checkout_result(db, line, user_id, ordered=True, stock=2 - quantity)
        assert len(list_purchases(db, user_id)) == 1
        store_id = db.get(SellerProductConfig, config_id).store_id
        result = get_seller_orders(db, store_id)
        assert [order.order_id for order in result.orders] == [first.result()]


def test_failed_order_does_not_reserve_key(db, buyer, checkout, selection):
    key = uuid4()
    with pytest.raises(HTTPException):
        buyer.create(checkout, [selection], idempotency_key=key, calculate_shipping=lambda _: -1)
    assert_checkout_result(db, selection, buyer.user_id, ordered=False)
    buyer.create(checkout, [selection], idempotency_key=key, calculate_shipping=lambda _: 0)
    assert_checkout_result(db, selection, buyer.user_id, ordered=True, stock=1)


def test_replay_uses_saved_order_before_price_and_stock(db, buyer, checkout, selection):
    key = uuid4()
    other = make_selection(db)
    fee = Mock(return_value=3000)
    order_id = buyer.create(
        checkout, [selection, other, selection], idempotency_key=key, calculate_shipping=fee
    )
    db.get(Product, selection.product_id).price += 500
    db.commit()
    retry = dict(checkout, phone="01012345678", addressDetail=None)
    assert (
        buyer.create(
            retry,
            [other, replace(selection, quantity=2)],
            idempotency_key=key,
            calculate_shipping=fee,
        )
        == order_id
    )
    fee.assert_called_once()
    assert db.get(ProductOption, selection.option_id).stock == 0
    assert db.get(ProductOption, other.option_id).stock == 1


@pytest.mark.parametrize(
    "change",
    [
        "product",
        "option",
        "quantity",
        "recipientName",
        "phone",
        "postalCode",
        "address",
        "addressDetail",
        "deliveryRequest",
        "paymentMethod",
    ],
)
def test_key_rejects_changed_order(db, buyer, checkout, selection, change):
    key = uuid4()
    fee = Mock(return_value=0)
    buyer.create(checkout, [selection], idempotency_key=key, calculate_shipping=fee)
    changed = {
        "product": replace(selection, product_id=uuid4()),
        "option": replace(selection, option_id=uuid4()),
        "quantity": replace(selection, quantity=2),
    }
    if change not in changed:
        checkout[change] = {
            "phone": "01098765432",
            "postalCode": "54321",
            "paymentMethod": "계좌이체",
            "address": "경기도 예시로 35",
        }.get(change, "다른 값")
    with pytest.raises(HTTPException, match="같은 요청 키") as error:
        buyer.create(
            checkout, [changed.get(change, selection)], idempotency_key=key, calculate_shipping=fee
        )
    assert error.value.status_code == 409
    assert_checkout_result(db, selection, buyer.user_id, ordered=True, stock=1)


def test_key_scoped_to_user_and_new_key_creates_new_order(db, buyer, checkout, selection):
    user = User(email=f"{uuid4()}@example.com", display_name="다른 구매자")
    db.add(user)
    db.get(ProductOption, selection.option_id).stock = 3
    db.commit()
    other = OrderCheckout(db, Mock(user_id=user.id))
    key = uuid4()
    ids = [
        owner.create(checkout, [selection], idempotency_key=attempt, calculate_shipping=lambda _: 0)
        for owner, attempt in [(buyer, key), (other, key), (buyer, uuid4())]
    ]
    assert len(set(ids)) == 3
    assert db.get(ProductOption, selection.option_id).stock == 0


def test_checkout_commits_before_change(checkout, committed_checkout, change):
    line, user_id, config_id, other = committed_checkout
    if change == "link":
        line = replace(other, quantity=2)
    worker_pid = Queue()
    order_locked = Event()

    def change_status():
        assert order_locked.wait(timeout=5)
        with Session(engine) as db, db.begin():
            db.execute(text("SET LOCAL lock_timeout = '10s'"))
            worker_pid.put(db.scalar(text("SELECT pg_backend_pid()")))
            apply_change(db, line, config_id, change, ordered=True)

    with ThreadPoolExecutor(max_workers=1) as pool:
        result = pool.submit(change_status)
        with Session(engine) as db:

            def calculate_shipping(_):
                order_locked.set()
                wait_for_product_lock(db, worker_pid)
                return 0

            OrderCheckout(db, Mock(user_id=user_id)).create(
                checkout, [line], idempotency_key=uuid4(), calculate_shipping=calculate_shipping
            )
        result.result(timeout=10)
    with Session(engine) as db:
        assert_checkout_result(
            db, line, user_id, ordered=True, stock=3 if change == "stock" else None
        )
        assert_change(db, change, config_id, line)


@pytest.fixture
def order_api(db, buyer, selection, checkout):
    from app.orders.router import router

    app = FastAPI()
    app.include_router(router, prefix="/api")
    app.dependency_overrides[get_db] = lambda: db
    family = uuid4()
    db.add(AuthSession(
        user_id=buyer.user_id, family_id=family, token_hash=uuid4().hex,
        expires_at=datetime.now(UTC) + timedelta(days=1),
    ))
    db.commit()
    body = {
        "expectedUserId": str(buyer.user_id),
        "idempotencyKey": str(uuid4()),
        "checkout": checkout,
        "items": [{
            "productId": str(selection.product_id), "optionId": str(selection.option_id),
            "quantity": 2, "expectedUnitPrice": selection.expected_unit_price,
        }],
    }
    with TestClient(app) as client:
        assert client.post("/api/orders", json=body).status_code == 401
        token = create_access_token(user_id=buyer.user_id, family_id=family, token_version=0)
        client.headers["Authorization"] = f"Bearer {token}"
        yield client, body


def test_order_api_receipt_and_recovery(order_api, db, selection):
    client, body = order_api
    attempt = {key: body[key] for key in ("expectedUserId", "idempotencyKey")}
    assert client.post("/api/orders/attempt", json=attempt).json() is None
    response = client.post("/api/orders", json=body)
    assert response.status_code == 200
    receipt = response.json()
    assert receipt["subtotal"] == 21000 and receipt["total"] == 24000
    assert receipt["phone"] == "01012345678"
    [listed] = client.get("/api/orders").json()["orders"]
    assert receipt["orderCode"] == listed["orderCode"]
    item = receipt["items"][0]
    assert item["status"] == "new" and item["imageUrl"] and item["quantity"] == 2
    assert client.post("/api/orders", json=body).json() == receipt
    assert client.post("/api/orders/attempt", json=attempt).json() == receipt
    assert db.get(ProductOption, selection.option_id).stock == 0
    purchases = client.get("/api/orders/me").json()
    assert [p["orderItemId"] for p in purchases] == [item["orderItemId"]]
    path = "/api/orders/recent-addresses"
    addresses = client.get(path, params={"expectedUserId": body["expectedUserId"]})
    assert addresses.json()[0]["address"] == receipt["address"]
    assert client.get(path, params={"expectedUserId": str(uuid4())}).status_code == 409
    body["items"][0]["quantity"] = 1
    assert client.post("/api/orders", json=body).status_code == 409


def test_order_api_conflicts(order_api, db, selection):
    client, body = order_api
    path = "/api/orders"
    assert client.post(path, json={**body, "expectedUserId": str(uuid4())}).status_code == 409
    assert client.post(path, json={**body, "total": 1}).status_code == 422
    body["items"][0].update(quantity=3, expectedUnitPrice=1)
    response = client.post(path, json=body)
    assert response.status_code == 409
    assert response.json()["issues"][0]["codes"] == ["out_of_stock", "price_changed"]
    assert db.get(ProductOption, selection.option_id).stock == 2
    assert not client.get("/api/orders/me").json()


def test_shipping_threshold():
    from app.orders.receipts import shipping_fee

    assert shipping_fee(49999) == 3000
    assert shipping_fee(50000) == 0


def test_color_options_keep_history_and_deduct_only_selected_stock(db, buyer, checkout):
    from app.products.backfill_colors import TARGETS, split_colors
    from app.products.seed import load_products, seed_products
    from app.products.service import get_product

    rows = [p for p in load_products() if p.source_product_id in TARGETS]
    assert len(rows) == 4
    for row in rows:
        row.product_id = uuid4()
        old = row.model_copy(deep=True)
        old.options = old.options[:3]
        for label, opt in zip("SML", old.options, strict=True):
            opt.name = label
            opt.stock = 10
        seed_products(db, [old])
        previous = get_product(db, row.product_id).options
        assert split_colors(db, row) == len(row.options)
        assert split_colors(db, row) == 0
        detail = get_product(db, row.product_id)
        assert [o.name for o in detail.options] == [o.name for o in row.options]
        for before in previous:
            assert not db.get(ProductOption, before.option_id).is_active
            group = [o for o in detail.options if o.name.endswith(" " + before.name)]
            assert sum(o.stock for o in group) == before.stock
            assert all(o.size_id == before.size_id for o in group)
        picked = detail.options[3]
        db.commit()
        buyer.create(
            checkout,
            [OrderSelection(row.product_id, picked.option_id, 1, row.price)],
            idempotency_key=uuid4(),
            calculate_shipping=lambda _: 0,
        )
        db.expire_all()
        assert (
            db.scalar(select(OrderItem.option).filter_by(option_id=picked.option_id)) == picked.name
        )
        for o in detail.options:
            assert db.get(ProductOption, o.option_id).stock == o.stock - int(
                o.option_id == picked.option_id
            )
