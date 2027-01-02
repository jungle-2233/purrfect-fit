from collections.abc import Iterator
from datetime import UTC, datetime, timedelta
from uuid import uuid4

import pytest
from fastapi.testclient import TestClient
from sqlalchemy.orm import Session

from app.auth.security import hash_password
from app.core.db import engine, get_db
from app.main import app
from app.notifications.models import Notification
from app.orders.models import Order, OrderItem
from app.products.models import Product, ProductOption
from app.seller.models import SellerProductConfig, SellerStore
from app.seller.service import KST
from app.users.models import AuthIdentity, User

ORIGIN = {"Origin": "http://localhost:3000"}


@pytest.fixture()
def db_session() -> Iterator[Session]:
    connection = engine.connect()
    transaction = connection.begin()
    session = Session(bind=connection, join_transaction_mode="create_savepoint")
    try:
        yield session
    finally:
        session.close()
        transaction.rollback()
        connection.close()


def _create_user(db: Session, password: str, label: str = "테스트") -> User:
    user = User(email=f"seller-orders-{uuid4().hex[:8]}@example.com", display_name=label)
    db.add(user)
    db.flush()
    db.add(
        AuthIdentity(
            user_id=user.id,
            provider="email",
            password_hash=hash_password(password),
        )
    )
    db.flush()
    return user


def _login(client: TestClient, email: str, password: str) -> None:
    res = client.post(
        "/api/auth/login",
        json={"email": email, "password": password},
        headers=ORIGIN,
    )
    assert res.status_code == 200


def _create_store_product(
    db: Session, owner: User, store_name: str, product_name: str, price: int
) -> tuple[SellerStore, Product, ProductOption]:
    store = SellerStore(user_id=owner.id, store_name=store_name)
    product = Product(
        name=product_name,
        brand="도그아이",
        category="clothes",
        price=price,
        s3_key="products/vest/main.png",
    )
    db.add_all([store, product])
    db.flush()
    db.add(SellerProductConfig(product_id=product.id, store_id=store.id))
    option = ProductOption(product_id=product.id, name="M", stock=10, sort_order=1)
    db.add(option)
    db.flush()
    return store, product, option


def test_orders_auth_validation_and_store_isolation(db_session: Session) -> None:
    password = f"Pw-{uuid4().hex}"
    seller_a = _create_user(db_session, password, "판매자A")
    seller_b = _create_user(db_session, password, "판매자B")
    buyer = _create_user(db_session, password, "구매자")

    _, prod_a, opt_a = _create_store_product(db_session, seller_a, "스토어A", "상품A", 30000)
    _, prod_b, opt_b = _create_store_product(db_session, seller_b, "스토어B", "상품B", 20000)

    order_b = Order(
        user_id=buyer.id,
        subtotal=20000,
        shipping=3000,
        total=23000,
        recipient_name="타스토어고객",
        phone="010-1111-2222",
        postal_code="06236",
        address="서울",
        payment_method="card",
    )
    db_session.add(order_b)
    db_session.flush()
    db_session.add(
        OrderItem(
            order_id=order_b.id,
            product_id=prod_b.id,
            option_id=opt_b.id,
            name=prod_b.name,
            option=opt_b.name,
            quantity=1,
            unit_price=20000,
            status="new",
        )
    )
    db_session.flush()

    def _override_get_db() -> Iterator[Session]:
        yield db_session

    app.dependency_overrides[get_db] = _override_get_db
    try:
        with TestClient(app) as anon_client:
            assert anon_client.get("/api/seller/orders").status_code == 401

        with TestClient(app) as buyer_client:
            _login(buyer_client, buyer.email, password)
            assert buyer_client.get("/api/seller/orders").status_code == 403

        with TestClient(app) as client_a:
            _login(client_a, seller_a.email, password)
            bad_status = client_a.get("/api/seller/orders", params={"status": "cancelled"})
            assert bad_status.status_code == 400

            list_res = client_a.get("/api/seller/orders")
            assert list_res.status_code == 200
            assert list_res.json()["orders"] == []
            assert list_res.json()["counts"]["all"] == 0

            # 다른 스토어 주문은 존재 여부를 노출하지 않고 404를 반환한다.
            confirm_other = client_a.post(
                f"/api/seller/orders/{order_b.id}/confirm", headers=ORIGIN
            )
            assert confirm_other.status_code == 404
            ship_other = client_a.post(
                f"/api/seller/orders/{order_b.id}/ship",
                json={"carrier": "CJ대한통운", "trackingNumber": "1234567890"},
                headers=ORIGIN,
            )
            assert ship_other.status_code == 404
            tracking_other = client_a.patch(
                f"/api/seller/orders/{order_b.id}/tracking",
                json={
                    "carrier": "CJ대한통운",
                    "trackingNumber": "1234567890",
                    "shipment": {"carrier": "CJ대한통운", "trackingNumber": "11111111"},
                },
                headers=ORIGIN,
            )
            assert tracking_other.status_code == 404
            deliver_other = client_a.post(
                f"/api/seller/orders/{order_b.id}/deliver",
                json={"shipment": {"carrier": "CJ대한통운", "trackingNumber": "11111111"}},
                headers=ORIGIN,
            )
            assert deliver_other.status_code == 404
    finally:
        app.dependency_overrides.clear()

    assert prod_a.id != prod_b.id
    assert opt_a.id != opt_b.id


def test_order_lifecycle_multistore_isolation_and_partial_shipment(db_session: Session) -> None:
    password = f"Pw-{uuid4().hex}"
    seller_a = _create_user(db_session, password, "판매자A")
    seller_b = _create_user(db_session, password, "판매자B")
    buyer = _create_user(db_session, password, "구매자")

    _, prod_a1, opt_a1 = _create_store_product(db_session, seller_a, "스토어A", "겨울 패딩", 40000)
    prod_a2 = Product(
        name="방수 조끼",
        brand="도그아이",
        category="clothes",
        price=15000,
        s3_key="products/vest/main.png",
    )
    db_session.add(prod_a2)
    db_session.flush()
    store_a = db_session.query(SellerStore).filter_by(user_id=seller_a.id).one()
    db_session.add(SellerProductConfig(product_id=prod_a2.id, store_id=store_a.id))
    opt_a2 = ProductOption(product_id=prod_a2.id, name="L", stock=5, sort_order=1)
    db_session.add(opt_a2)
    _, prod_b, opt_b = _create_store_product(
        db_session, seller_b, "스토어B", "타스토어 간식", 25000
    )

    order = Order(
        user_id=buyer.id,
        created_at=datetime(2026, 12, 25, 23, 30, tzinfo=UTC),
        subtotal=80000,
        shipping=3000,
        total=83000,
        recipient_name="홍길동",
        phone="010-2222-3333",
        postal_code="06236",
        address="서울 강남구",
        payment_method="card",
    )
    db_session.add(order)
    db_session.flush()
    item_new = OrderItem(
        order_id=order.id,
        product_id=prod_a1.id,
        option_id=opt_a1.id,
        name=prod_a1.name,
        option=opt_a1.name,
        quantity=1,
        unit_price=40000,
        status="new",
    )
    item_shipping = OrderItem(
        order_id=order.id,
        product_id=prod_a2.id,
        option_id=opt_a2.id,
        name=prod_a2.name,
        option=opt_a2.name,
        quantity=1,
        unit_price=15000,
        status="shipping",
        carrier="한진택배",
        tracking_number="99887766",
    )
    item_other_store = OrderItem(
        order_id=order.id,
        product_id=prod_b.id,
        option_id=opt_b.id,
        name=prod_b.name,
        option=opt_b.name,
        quantity=1,
        unit_price=25000,
        status="new",
    )
    db_session.add_all([item_new, item_shipping, item_other_store])
    db_session.flush()

    def _override_get_db() -> Iterator[Session]:
        yield db_session

    app.dependency_overrides[get_db] = _override_get_db
    try:
        with TestClient(app) as client_a:
            _login(client_a, seller_a.email, password)

            res = client_a.get("/api/seller/orders")
            assert res.status_code == 200
            body = res.json()
            assert body["counts"] == {
                "all": 1,
                "new": 1,
                "preparing": 0,
                "shipping": 0,
                "delivered": 0,
            }
            order_data = body["orders"][0]
            assert order_data["isPartialStoreOrder"] is True
            assert order_data["subtotal"] == 55000
            assert order_data["shipping"] == 0
            assert order_data["total"] == 55000
            assert order_data["status"] == "new"
            assert {i["orderItemId"] for i in order_data["items"]} == {
                str(item_new.id),
                str(item_shipping.id),
            }
            assert {i["optionId"] for i in order_data["items"]} == {
                str(opt_a1.id),
                str(opt_a2.id),
            }
            assert order_data["orderCode"].startswith("ORD-261226-")
            # 구매자 화면에 보이는 번호 전체로 검색해도 그 주문만 나와야 한다.
            found = client_a.get("/api/seller/orders", params={"q": order_data["orderCode"]})
            assert [o["orderId"] for o in found.json()["orders"]] == [order_data["orderId"]]

            # 부분 발송 데드락 없이 shipping 품목을 먼저 배송 완료할 수 있다.
            deliver_res = client_a.post(
                f"/api/seller/orders/{order.id}/deliver",
                json={"shipment": {"carrier": "한진택배", "trackingNumber": "99887766"}},
                headers=ORIGIN,
            )
            assert deliver_res.status_code == 200
            assert deliver_res.json()["status"] == "new"

            # 남은 new 품목 발주 확인 -> 송장 발송 -> 배송 완료.
            confirm_res = client_a.post(f"/api/seller/orders/{order.id}/confirm", headers=ORIGIN)
            assert confirm_res.status_code == 200
            assert confirm_res.json()["status"] == "preparing"

            blank_ship = client_a.post(
                f"/api/seller/orders/{order.id}/ship",
                json={"carrier": "   ", "trackingNumber": "111"},
                headers=ORIGIN,
            )
            assert blank_ship.status_code == 400

            for bad_tracking in ("", "asdf1234", "1234567", "--------", "1" * 21, "1" * 101):
                bad_format_ship = client_a.post(
                    f"/api/seller/orders/{order.id}/ship",
                    json={"carrier": "CJ대한통운", "trackingNumber": bad_tracking},
                    headers=ORIGIN,
                )
                assert bad_format_ship.status_code == 400

            ship_res = client_a.post(
                f"/api/seller/orders/{order.id}/ship",
                json={"carrier": "CJ대한통운", "trackingNumber": "1234567890"},
                headers=ORIGIN,
            )
            assert ship_res.status_code == 200
            assert ship_res.json()["status"] == "shipping"
            original_shipped_at = ship_res.json()["shippedAt"]

            # 송장 오타 정정 시 shippedAt은 유지하고 택배사·송장번호만 바꾼다.
            tracking_res = client_a.patch(
                f"/api/seller/orders/{order.id}/tracking",
                json={
                    "carrier": "롯데택배",
                    "trackingNumber": "9876-5432-1098",
                    "shipment": {"carrier": "CJ대한통운", "trackingNumber": "1234567890"},
                },
                headers=ORIGIN,
            )
            assert tracking_res.status_code == 200
            tracking_body = tracking_res.json()
            assert tracking_body["carrier"] == "롯데택배"
            assert tracking_body["trackingNumber"] == "9876-5432-1098"
            assert tracking_body["shippedAt"] == original_shipped_at

            corrected_shipment = {"carrier": "롯데택배", "trackingNumber": "9876-5432-1098"}
            final_deliver = client_a.post(
                f"/api/seller/orders/{order.id}/deliver",
                json={"shipment": corrected_shipment},
                headers=ORIGIN,
            )
            assert final_deliver.status_code == 200
            assert final_deliver.json()["status"] == "delivered"

            # 배송 완료 후 같은 배송 건은 더 이상 수정할 수 없다.
            assert (
                client_a.patch(
                    f"/api/seller/orders/{order.id}/tracking",
                    json={
                        "carrier": "한진택배",
                        "trackingNumber": "111122223333",
                        "shipment": corrected_shipment,
                    },
                    headers=ORIGIN,
                ).status_code
                == 409
            )

            # 이미 모두 배송 완료된 주문에 중복 전이는 400이다.
            assert (
                client_a.post(f"/api/seller/orders/{order.id}/confirm", headers=ORIGIN).status_code
                == 400
            )
            # 타 스토어 품목은 영향받지 않아야 한다.
            db_session.refresh(item_other_store)
            assert item_other_store.status == "new"
    finally:
        app.dependency_overrides.clear()


@pytest.mark.parametrize("action", ["tracking", "deliver"])
def test_order_action_only_changes_selected_shipment(db_session: Session, action: str) -> None:
    password = f"Pw-{uuid4().hex}"
    seller = _create_user(db_session, password, "판매자")
    other_seller = _create_user(db_session, password, "다른 판매자")
    buyer = _create_user(db_session, password, "구매자")
    _, product, option = _create_store_product(db_session, seller, "스토어", "조끼", 10000)
    _, other_product, other_option = _create_store_product(
        db_session, other_seller, "다른 스토어", "패딩", 10000
    )
    order = Order(
        user_id=buyer.id,
        subtotal=40000,
        shipping=0,
        total=40000,
        recipient_name="구매자",
        phone="010-2222-3333",
        postal_code="06236",
        address="서울",
        payment_method="card",
    )
    db_session.add(order)
    db_session.flush()

    def shipping_item(product: Product, option: ProductOption, tracking: str) -> OrderItem:
        return OrderItem(
            order_id=order.id,
            product_id=product.id,
            option_id=option.id,
            name=product.name,
            option=option.name,
            quantity=1,
            unit_price=10000,
            status="shipping",
            carrier="CJ대한통운",
            tracking_number=tracking,
        )

    selected = [
        shipping_item(product, option, "11111111"),
        shipping_item(product, option, "11111111"),
    ]
    unselected = shipping_item(product, option, "22222222")
    other_store = shipping_item(other_product, other_option, "11111111")
    db_session.add_all([*selected, unselected, other_store])
    db_session.flush()

    def override_get_db() -> Iterator[Session]:
        yield db_session

    app.dependency_overrides[get_db] = override_get_db
    try:
        with TestClient(app) as client:
            _login(client, seller.email, password)
            url = f"/api/seller/orders/{order.id}/{action}"
            method = "PATCH" if action == "tracking" else "POST"
            target = {"carrier": "CJ대한통운", "trackingNumber": "11111111"}
            changes = (
                {"carrier": "롯데택배", "trackingNumber": "33333333"}
                if action == "tracking"
                else {}
            )
            assert client.request(method, url, json=changes, headers=ORIGIN).status_code == 422
            if action == "tracking":
                collision = client.patch(
                    url,
                    json={
                        "carrier": "CJ대한통운",
                        "trackingNumber": "22222222",
                        "shipment": target,
                    },
                    headers=ORIGIN,
                )
                assert collision.status_code == 409

            response = client.request(
                method, url, json={**changes, "shipment": target}, headers=ORIGIN
            )
            assert response.status_code == 200, response.text
            items = {item["orderItemId"]: item for item in response.json()["items"]}
            assert items[str(unselected.id)]["trackingNumber"] == "22222222"
            assert items[str(unselected.id)]["status"] == "shipping"
            assert str(other_store.id) not in items
            for item in selected:
                assert items[str(item.id)]["trackingNumber"] == (
                    "33333333" if action == "tracking" else "11111111"
                )
                assert items[str(item.id)]["status"] == (
                    "shipping" if action == "tracking" else "delivered"
                )

            # 목록에 남은 다른 배송 건으로 자동 전환하면 안 된다.
            assert (
                client.request(
                    method, url, json={**changes, "shipment": target}, headers=ORIGIN
                ).status_code
                == 409
            )
            db_session.refresh(other_store)
            assert (other_store.tracking_number, other_store.status) == ("11111111", "shipping")
    finally:
        app.dependency_overrides.clear()


def test_delay_notice_reaches_only_the_buyer(db_session: Session) -> None:
    password = f"Pw-{uuid4().hex}"
    seller = _create_user(db_session, password, "판매자")
    other = _create_user(db_session, password, "옆집 판매자")
    buyer = _create_user(db_session, password, "구매자")
    _, product, option = _create_store_product(db_session, seller, "가게", "누빔 조끼", 30000)
    _create_store_product(db_session, other, "옆집", "간식", 5000)
    order = Order(
        user_id=buyer.id,
        subtotal=30000,
        shipping=3000,
        total=33000,
        recipient_name="홍길동",
        phone="010-1111-2222",
        postal_code="06236",
        address="서울",
        payment_method="card",
    )
    db_session.add(order)
    db_session.flush()
    item = OrderItem(
        order_id=order.id,
        product_id=product.id,
        option_id=option.id,
        name=product.name,
        option=option.name,
        quantity=1,
        unit_price=30000,
        status="preparing",
    )
    db_session.add(item)
    db_session.flush()

    today = datetime.now(KST).date()
    first, later = today + timedelta(days=6), today + timedelta(days=9)
    app.dependency_overrides[get_db] = lambda: db_session
    client, neighbor = TestClient(app, headers=ORIGIN), TestClient(app, headers=ORIGIN)

    def send(ship_date, api=client, reason="restock"):
        body = {"shipDate": str(ship_date), "reason": reason}
        return api.post(f"/api/seller/orders/{order.id}/delay", json=body)

    try:
        _login(client, seller.email, password)
        _login(neighbor, other.email, password)
        assert send(first, neighbor).status_code == 404
        for wrong in (today - timedelta(days=1), today + timedelta(days=91)):
            assert send(wrong).status_code == 400
        assert send(first, reason="lazy").status_code == 422

        assert send(first).json()["delayedUntil"] == str(first)
        assert send(first).status_code == 409  # 두 번 눌러도 한 번만 간다
        assert send(later).status_code == 200
        assert send(first).status_code == 200  # 날짜를 되돌려도 다시 알린다
        listed = client.get("/api/seller/orders").json()["orders"][0]
        assert listed["delayedUntil"] == str(first)

        notices = db_session.query(Notification).filter_by(type="order_delay").all()
        notices = [notice for notice in notices if str(order.id) in notice.event_key]
        assert len(notices) == 3
        assert {notice.user_id for notice in notices} == {buyer.id}
        assert f"상품 입고가 미뤄져 '누빔 조끼' 발송이 늦어지고 있어요. {first.month}월 " in next(
            notice.message for notice in notices if str(first) in notice.event_key
        )

        assert send(later).status_code == 429  # 한 주문에 하루 3번까지
        for notice in notices:
            notice.created_at -= timedelta(days=1)
        db_session.flush()
        assert send(later).status_code == 200  # 다음 날에는 다시 보낼 수 있다

        item.status = "shipping"
        db_session.flush()
        assert send(first).status_code == 409
    finally:
        app.dependency_overrides.clear()


@pytest.mark.filterwarnings("error::sqlalchemy.exc.SADeprecationWarning")
def test_store_without_orders_gets_an_empty_list(db_session: Session) -> None:
    password = f"Pw-{uuid4().hex}"
    seller = _create_user(db_session, password, "판매자")
    _create_store_product(db_session, seller, "새 가게", "조끼", 30000)
    app.dependency_overrides[get_db] = lambda: db_session
    client = TestClient(app, headers=ORIGIN)
    try:
        _login(client, seller.email, password)
        assert client.get("/api/seller/orders").json()["orders"] == []
    finally:
        app.dependency_overrides.clear()


def test_order_search_kst_code_and_like_escape(db_session: Session) -> None:
    password = f"Pw-{uuid4().hex}"
    seller = _create_user(db_session, password, "판매자")
    buyer = _create_user(db_session, password, "구매자")
    _, prod, opt = _create_store_product(db_session, seller, "검색스토어", "100% 면티", 19000)

    utc_order = Order(
        user_id=buyer.id,
        created_at=datetime(2026, 12, 25, 23, 55, tzinfo=UTC),
        subtotal=19000,
        shipping=3000,
        total=22000,
        recipient_name="김철수",
        phone="010-5555-6666",
        postal_code="01234",
        address="서울",
        payment_method="card",
    )
    other_order = Order(
        user_id=buyer.id,
        created_at=datetime(2026, 12, 24, 12, 0, tzinfo=UTC),
        subtotal=19000,
        shipping=3000,
        total=22000,
        recipient_name="박영희",
        phone="010-7777-8888",
        postal_code="01234",
        address="서울",
        payment_method="card",
    )
    db_session.add_all([utc_order, other_order])
    db_session.flush()
    db_session.add_all(
        [
            OrderItem(
                order_id=utc_order.id,
                product_id=prod.id,
                option_id=opt.id,
                name="100% 면티",
                option="M",
                quantity=1,
                unit_price=19000,
                status="new",
            ),
            OrderItem(
                order_id=other_order.id,
                product_id=prod.id,
                option_id=opt.id,
                name="일반 조끼",
                option="M",
                quantity=1,
                unit_price=19000,
                status="new",
            ),
        ]
    )
    db_session.flush()

    def _override_get_db() -> Iterator[Session]:
        yield db_session

    app.dependency_overrides[get_db] = _override_get_db
    try:
        with TestClient(app) as client:
            _login(client, seller.email, password)
            # UTC 기준 12/25 23:55는 KST 기준 12/26 08:55이므로 ORD-261226으로 검색된다.
            kst_res = client.get("/api/seller/orders", params={"q": "ORD-261226"})
            assert kst_res.status_code == 200
            assert [o["orderId"] for o in kst_res.json()["orders"]] == [str(utc_order.id)]

            prev_day_res = client.get("/api/seller/orders", params={"q": "ORD-261225"})
            assert prev_day_res.status_code == 200
            assert prev_day_res.json()["orders"] == []

            # '%'가 와일드카드가 아닌 리터럴로 이스케이프되어 해당 상품만 매칭된다.
            pct_res = client.get("/api/seller/orders", params={"q": "100%"})
            assert pct_res.status_code == 200
            assert [o["orderId"] for o in pct_res.json()["orders"]] == [str(utc_order.id)]

            under_res = client.get("/api/seller/orders", params={"q": "_"})
            assert under_res.status_code == 200
            assert under_res.json()["orders"] == []
            assert under_res.json()["totalCount"] == 0

            # 페이지네이션 totalCount / limit / offset 확인
            paged_1 = client.get("/api/seller/orders", params={"limit": 1, "offset": 0})
            assert paged_1.status_code == 200
            assert paged_1.json()["totalCount"] == 2
            assert paged_1.json()["limit"] == 1
            assert len(paged_1.json()["orders"]) == 1

            paged_2 = client.get("/api/seller/orders", params={"limit": 1, "offset": 1})
            assert paged_2.status_code == 200
            assert paged_2.json()["totalCount"] == 2
            assert paged_2.json()["orders"][0]["orderId"] != paged_1.json()["orders"][0]["orderId"]
    finally:
        app.dependency_overrides.clear()


def test_dashboard_badges_match_derived_order_tab_counts(db_session: Session) -> None:
    password = f"Pw-{uuid4().hex}"
    seller = _create_user(db_session, password, "판매자")
    buyer = _create_user(db_session, password, "구매자")
    store, prod_1, opt_1 = _create_store_product(db_session, seller, "정합스토어", "상품1", 10000)
    prod_2 = Product(
        name="상품2",
        brand="도그아이",
        category="clothes",
        price=12000,
        s3_key="products/vest/main.png",
    )
    db_session.add(prod_2)
    db_session.flush()
    db_session.add(SellerProductConfig(product_id=prod_2.id, store_id=store.id))
    opt_2 = ProductOption(product_id=prod_2.id, name="L", stock=5, sort_order=1)
    db_session.add(opt_2)

    mixed_order = Order(
        user_id=buyer.id,
        subtotal=22000,
        shipping=3000,
        total=25000,
        recipient_name="혼합고객",
        phone="010-1234-5678",
        postal_code="01234",
        address="서울",
        payment_method="card",
    )
    db_session.add(mixed_order)
    db_session.flush()
    db_session.add_all(
        [
            OrderItem(
                order_id=mixed_order.id,
                product_id=prod_1.id,
                option_id=opt_1.id,
                name="상품1",
                option="M",
                quantity=1,
                unit_price=10000,
                status="new",
            ),
            OrderItem(
                order_id=mixed_order.id,
                product_id=prod_2.id,
                option_id=opt_2.id,
                name="상품2",
                option="L",
                quantity=1,
                unit_price=12000,
                status="preparing",
            ),
        ]
    )
    db_session.flush()

    def _override_get_db() -> Iterator[Session]:
        yield db_session

    app.dependency_overrides[get_db] = _override_get_db
    try:
        with TestClient(app) as client:
            _login(client, seller.email, password)
            orders_res = client.get("/api/seller/orders").json()
            dash_res = client.get("/api/seller/dashboard").json()
            assert orders_res["counts"]["new"] == 1
            assert orders_res["counts"]["preparing"] == 0
            assert dash_res["badges"]["pendingOrders"] == orders_res["counts"]["new"]
            assert dash_res["badges"]["preparingOrders"] == orders_res["counts"]["preparing"]
    finally:
        app.dependency_overrides.clear()
