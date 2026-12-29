from datetime import UTC, datetime
from uuid import uuid4

import pytest
from fastapi import HTTPException
from fastapi.testclient import TestClient
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.auth.security import create_access_token
from app.codes.seed import sync_codes
from app.core import storage
from app.core.config import settings
from app.core.db import engine, get_db
from app.main import app
from app.orders.models import Order, OrderItem
from app.products.models import Product, ProductOption, ProductSize
from app.reviews.models import Review, ReviewImage
from app.reviews.service import review_stats
from app.seller import orders_service
from app.seller.models import SellerProductConfig, SellerStore
from app.seller.orders_schemas import ShipmentSelector
from app.users.models import User

CLOTHES_ANSWERS = {"size": "just_right", "comfort": "comfortable"}


@pytest.fixture
def db():
    # API가 commit해도 바깥 트랜잭션을 되돌려 내 DB에 테스트 값이 남지 않는다
    with engine.connect() as connection, connection.begin() as transaction:
        with Session(connection, join_transaction_mode="create_savepoint") as session:
            sync_codes(session)
            session.flush()
            yield session
        transaction.rollback()


def add_user(db):
    user = User(email=f"{uuid4()}@example.com", display_name="테스트 보호자")
    db.add(user)
    db.commit()
    return user


def login(user):
    token = create_access_token(user_id=user.id, family_id=uuid4(), token_version=0)
    return TestClient(app, headers={"Authorization": f"Bearer {token}"})


@pytest.fixture
def user(db):
    return add_user(db)


@pytest.fixture
def client(db, user):
    app.dependency_overrides[get_db] = lambda: db
    yield login(user)
    app.dependency_overrides.clear()


def buy(db, user, category="clothes", size_label="M", status="delivered"):
    """상품 하나를 만들고 그 보호자가 산 것으로 넣는다. 구매한 상품을 돌려준다."""
    product = Product(name="겨울 패딩", brand="테스트", category=category, price=10000, s3_key="a")
    db.add(product)
    db.flush()
    size_id = None
    if size_label:
        size = ProductSize(product_id=product.id, size_label=size_label, sort_order=1)
        db.add(size)
        db.flush()
        size_id = size.id
    name = size_label or "단일 상품"
    option = ProductOption(
        product_id=product.id, size_id=size_id, name=name, stock=1, sort_order=1
    )
    order = Order(
        user_id=user.id,
        subtotal=10000,
        shipping=0,
        total=10000,
        recipient_name="테스트",
        phone="01000000000",
        postal_code="01234",
        address="서울",
        payment_method="카드",
    )
    db.add_all([option, order])
    db.flush()
    item = OrderItem(
        order_id=order.id,
        product_id=product.id,
        option_id=option.id,
        name=product.name,
        option=option.name,
        quantity=1,
        unit_price=10000,
        status=status,
    )
    db.add(item)
    db.commit()
    return item


def add_pet(client, **values):
    response = client.post("/api/pets", json={"name": "콩이", **values})
    assert response.status_code == 201, response.text
    return response.json()["petId"]


def write(client, item, pet_id, **values):
    body = {
        "orderItemId": str(item.id),
        "petId": pet_id,
        "answers": CLOTHES_ANSWERS,
        "rating": 5,
        **values,
    }
    return client.post("/api/reviews", json=body)


def test_review_keeps_the_dog_as_it_was_when_written(client, db, user):
    item = buy(db, user)
    pet_id = add_pet(client, breed="maltese", weightKg=3.2, chestCm=35)

    response = write(client, item, pet_id, content=" 따뜻해요 ")
    assert response.status_code == 201, response.text
    review = response.json()
    assert review == {
        "reviewId": review["reviewId"],
        "productId": str(item.product_id),
        "source": "form",
        "createdAt": review["createdAt"],
        "petId": pet_id,
        "orderItemId": str(item.id),
        "answers": CLOTHES_ANSWERS,
        "rating": 5,
        "content": "따뜻해요",
        "breed": "maltese",
        "weightKg": 3.2,
        "chestCm": 35,
        "sizeLabel": "M",
        "aspects": None,
        "imageUrls": [],
        "imageIds": [],
    }

    # 강아지가 자라도 후기에는 쓸 때의 몸무게가 남는다
    client.patch(f"/api/pets/{pet_id}", json={"weightKg": 5})
    assert client.get("/api/reviews/me").json() == [review]


def test_product_reviews_are_public_and_newest_first_with_stats(client, db, user):
    item = buy(db, user)
    write(client, item, add_pet(client), rating=4)
    db.add(Review(product_id=item.product_id, source="collected", content="모아 온 후기"))
    db.commit()

    response = TestClient(app).get(f"/api/products/{item.product_id}/reviews?limit=1")
    assert response.status_code == 200, response.text
    page = response.json()
    assert page["totalCount"] == 2
    assert page["ratingAverage"] == 4  # 별점이 없는 후기는 평균에서 뺀다
    assert len(page["reviews"]) == 1

    assert review_stats(db, [item.product_id, user.id]) == {
        item.product_id: (2, 4.0),
        user.id: (0, None),  # 후기가 없는 상품
    }


def test_answers_must_match_the_product_questions(client, db, user):
    pet_id = add_pet(client)
    clothes = buy(db, user)
    snack = buy(db, user, category="snack", size_label=None)
    toy = buy(db, user, category="toy", size_label=None)

    assert write(client, clothes, pet_id, answers={"size": "just_right"}).status_code == 422
    wrong_value = {"size": "fit", "comfort": "comfortable"}
    assert write(client, clothes, pet_id, answers=wrong_value).status_code == 422
    assert write(client, snack, pet_id).status_code == 422

    eaten = {"appetite": "well", "after_eating": "fine"}
    assert write(client, snack, pet_id, answers=eaten).status_code == 422  # 알갱이 크기가 빠졌다
    wrong_name = {"appetite": "well", "afterEating": "fine", "kibble_size": "small"}
    assert write(client, snack, pet_id, answers=wrong_name).status_code == 422
    assert write(client, snack, pet_id, answers=eaten | {"kibble_size": "big"}).status_code == 422
    snack_answers = eaten | {"kibble_size": "just_right"}
    assert write(client, snack, pet_id, answers=snack_answers).status_code == 201

    # 영양제는 먹은 정도와 먹은 뒤만 묻는다
    health = buy(db, user, category="health", size_label=None)
    assert write(client, health, pet_id, answers=snack_answers).status_code == 422
    assert write(client, health, pet_id, answers=eaten).status_code == 201
    toy_answers = {"satisfaction": "good", "comfort": "awkward"}
    assert write(client, toy, pet_id, answers=toy_answers).json()["sizeLabel"] is None


def test_only_the_buyer_writes_once_with_their_own_dog(client, db, user):
    item = buy(db, user)
    pet_id = add_pet(client)
    other = add_user(db)
    others_item = buy(db, other)
    others_pet = add_pet(login(other))

    assert TestClient(app).post("/api/reviews", json={}).status_code == 401
    assert write(client, others_item, pet_id).status_code == 404
    assert write(client, item, others_pet).status_code == 404
    assert write(client, item, pet_id, rating=6).status_code == 422
    assert write(client, item, pet_id, source="example").status_code == 422
    assert write(client, item, pet_id, source="agent").status_code == 201
    assert write(client, item, pet_id).status_code == 409


def test_update_changes_only_sent_values_and_resets_aspects_when_text_changes(client, db, user):
    item = buy(db, user)
    review_id = write(client, item, add_pet(client), content="따뜻해요").json()["reviewId"]
    review = db.get(Review, review_id)
    review.aspects = []
    db.commit()
    url = f"/api/reviews/{review_id}"

    updated = client.patch(url, json={"rating": 3}).json()
    assert (updated["rating"], updated["content"], updated["aspects"]) == (3, "따뜻해요", [])

    updated = client.patch(url, json={"content": "가슴이 껴요"}).json()
    assert (updated["content"], updated["aspects"]) == ("가슴이 껴요", None)
    assert client.patch(url, json={"content": None}).json()["content"] is None

    assert client.patch(url, json={"rating": None}).status_code == 422
    assert client.patch(url, json={"answers": {"size": "small"}}).status_code == 422
    assert client.patch(url, json={"petId": str(uuid4())}).status_code == 422
    assert login(add_user(db)).patch(url, json={"rating": 1}).status_code == 404


def test_delete_removes_the_review_and_frees_the_purchase(client, db, user):
    item = buy(db, user)
    pet_id = add_pet(client)
    review_id = write(client, item, pet_id).json()["reviewId"]
    collected = Review(product_id=item.product_id, source="collected")
    db.add(collected)
    db.commit()

    assert login(add_user(db)).delete(f"/api/reviews/{review_id}").status_code == 404
    assert client.delete(f"/api/reviews/{collected.id}").status_code == 404  # 주인이 없는 후기
    assert client.delete(f"/api/reviews/{review_id}").status_code == 204
    assert client.get("/api/reviews/me").json() == []
    assert write(client, item, pet_id).status_code == 201


def test_my_purchases_show_which_ones_already_have_a_review(client, db, user, monkeypatch):
    monkeypatch.setattr(settings, "image_base_url", "https://cdn.example.com")
    item = buy(db, user)
    buy(db, add_user(db))  # 남의 구매는 보이지 않는다
    # 한국 시간으로는 12월 2일 0시 30분이다. 날짜는 보호자가 본 한국 날짜로 나와야 한다
    db.get(Order, item.order_id).created_at = datetime(2026, 12, 1, 15, 30, tzinfo=UTC)
    db.commit()
    assert TestClient(app).get("/api/orders/me").status_code == 401

    assert client.get("/api/orders/me").json() == [
        {
            "orderItemId": str(item.id),
            "productId": str(item.product_id),
            "name": "겨울 패딩",
            "option": "M",
            "imageUrl": "https://cdn.example.com/a",
            "purchasedOn": "2026-12-02",
            "status": "delivered",
            "reviewId": None,
            "questions": ["size", "comfort"],
        }
    ]

    review_id = write(client, item, add_pet(client)).json()["reviewId"]
    assert client.get("/api/orders/me").json()[0]["reviewId"] == review_id


def test_questions_from_my_purchases_are_what_the_review_accepts(client, db, user):
    pet_id = add_pet(client)
    values = {"appetite": "well", "after_eating": "fine", "satisfaction": "good"}
    values |= CLOTHES_ANSWERS | {"kibble_size": "large"}
    buy(db, user, category="snack", size_label=None)
    buy(db, user, category="health", size_label=None)
    buy(db, user, category="toy", size_label=None)
    buy(db, user)

    purchases = client.get("/api/orders/me").json()
    assert sorted(purchase["questions"] for purchase in purchases) == [
        ["appetite", "after_eating"],
        ["appetite", "after_eating", "kibble_size"],
        ["satisfaction", "comfort"],
        ["size", "comfort"],
    ]
    for purchase in purchases:  # 화면처럼 받은 질문 그대로 답해 저장한다
        body = {
            "orderItemId": purchase["orderItemId"],
            "petId": pet_id,
            "answers": {name: values[name] for name in purchase["questions"]},
            "rating": 5,
        }
        assert client.post("/api/reviews", json=body).status_code == 201, purchase


@pytest.mark.parametrize("status", ["new", "preparing", "shipping"])
def test_review_waits_until_the_item_is_delivered(client, db, user, status):
    item = buy(db, user, status=status)
    pet_id = add_pet(client)
    assert client.get("/api/orders/me").json()[0]["status"] == status

    response = write(client, item, pet_id)
    assert response.status_code == 409
    assert response.json() == {"detail": "배송이 끝난 상품에만 후기를 쓸 수 있습니다."}

    item.status = "delivered"
    db.commit()
    assert write(client, item, pet_id).status_code == 201


PNG = b"\x89PNG\r\n\x1a\n\x00\x00\x00\rIHDR" + b"png"


@pytest.fixture
def folder(tmp_path, monkeypatch):
    """사진을 내 컴퓨터의 임시 폴더에 저장하게 한다."""
    monkeypatch.setattr(storage, "UPLOAD_DIR", tmp_path)
    monkeypatch.setattr(settings, "s3_bucket", "")
    monkeypatch.setattr(settings, "cookie_secure", False)
    return tmp_path


def test_review_photos_are_shown_in_order_up_to_five_and_removed_with_the_review(
    client, db, user, folder
):
    item = buy(db, user)
    review_id = write(client, item, add_pet(client)).json()["reviewId"]
    url = f"/api/reviews/{review_id}/images"

    assert TestClient(app).post(url, files={"file": PNG}).status_code == 401
    assert login(add_user(db)).post(url, files={"file": PNG}).status_code == 404  # 남의 후기
    assert client.post(url, files={"file": b"not a photo"}).status_code == 415

    first = client.post(url, files={"file": PNG})
    assert first.status_code == 201, first.text
    for _ in range(4):
        urls = client.post(url, files={"file": PNG}).json()["imageUrls"]
    assert len(urls) == 5
    assert urls[0] == first.json()["imageUrls"][0]  # 올린 순서대로 보인다
    assert client.get(urls[0]).content == PNG
    assert client.post(url, files={"file": PNG}).status_code == 409  # 여섯 번째
    assert len(list(folder.rglob("*.png"))) == 5  # 거절한 사진은 파일도 남기지 않는다

    public = TestClient(app).get(f"/api/products/{item.product_id}/reviews").json()
    assert public["reviews"][0]["imageUrls"] == urls
    assert client.get("/api/reviews/me").json()[0]["imageUrls"] == urls

    assert client.delete(f"/api/reviews/{review_id}").status_code == 204
    assert list(folder.rglob("*.png")) == []


def test_one_photo_can_be_removed_and_new_ones_go_to_the_end(client, db, user, folder):
    item = buy(db, user)
    review_id = write(client, item, add_pet(client)).json()["reviewId"]
    url = f"/api/reviews/{review_id}/images"
    for _ in range(3):
        review = client.post(url, files={"file": PNG}).json()
    first, second, third = review["imageUrls"]
    _, second_id, _ = review["imageIds"]
    assert client.get("/api/reviews/me").json()[0]["imageIds"] == review["imageIds"]

    assert TestClient(app).delete(f"{url}/{second_id}").status_code == 401
    assert login(add_user(db)).delete(f"{url}/{second_id}").status_code == 404  # 남의 후기
    assert client.delete(f"{url}/{uuid4()}").status_code == 404  # 없는 사진
    assert client.delete(f"{url}/1").status_code == 422  # 자리로는 지울 수 없다

    assert client.delete(f"{url}/{second_id}").json()["imageUrls"] == [first, third]
    assert len(list(folder.rglob("*.png"))) == 2  # 파일도 지운다

    added = client.post(url, files={"file": PNG}).json()["imageUrls"]
    assert added[:2] == [first, third] and len(added) == 3  # 새 사진은 맨 뒤에 온다
    assert second not in added


def test_same_photo_delete_sent_twice_keeps_the_other_photos(client, db, user, folder):
    item = buy(db, user)
    review_id = write(client, item, add_pet(client)).json()["reviewId"]
    url = f"/api/reviews/{review_id}/images"
    for _ in range(3):
        review = client.post(url, files={"file": PNG}).json()
    a_id, b_id, c_id = review["imageIds"]
    a_url, _, c_url = review["imageUrls"]

    # 응답을 못 받아 다시 보냈거나 두 창에서 같은 사진을 지운 경우다
    assert client.delete(f"{url}/{b_id}").status_code == 200
    assert client.delete(f"{url}/{b_id}").status_code == 404

    rows = db.scalars(select(ReviewImage).where(ReviewImage.review_id == review_id)).all()
    assert {str(row.id) for row in rows} == {a_id, c_id}
    assert len(list(folder.rglob("*.png"))) == 2
    assert client.get(a_url).status_code == 200 and client.get(c_url).status_code == 200

    # 다른 후기의 사진 번호로는 지울 수 없다
    other = write(client, buy(db, user), add_pet(client, name="보리")).json()["reviewId"]
    assert client.delete(f"/api/reviews/{other}/images/{a_id}").status_code == 404
    assert len(list(folder.rglob("*.png"))) == 2



def test_buyer_confirms_receipt_only_while_shipping(client, db, user):
    item = buy(db, user, status="shipping")
    url = f"/api/orders/items/{item.id}/receive"
    pet_id = add_pet(client)
    assert write(client, item, pet_id).status_code == 409  # 아직 받지 않았다

    assert TestClient(app).post(url).status_code == 401
    assert login(add_user(db)).post(url).status_code == 404  # 남의 구매
    assert client.post(url, headers={"Origin": "https://evil.example"}).status_code == 403
    assert client.post(url).status_code == 204
    db.refresh(item)
    assert item.status == "delivered"
    delivered_at = item.delivered_at
    assert delivered_at is not None
    assert client.post(url).status_code == 204  # 두 번 눌러도 받은 시각은 그대로다
    db.refresh(item)
    assert item.delivered_at == delivered_at
    assert write(client, item, pet_id).status_code == 201


@pytest.mark.parametrize("status", ["new", "preparing"])
def test_items_not_sent_yet_cannot_be_received(client, db, user, status):
    item = buy(db, user, status=status)
    assert client.post(f"/api/orders/items/{item.id}/receive").status_code == 409
    db.refresh(item)
    assert item.status == status


def test_buyer_and_seller_completing_one_shipment_keep_each_first_time(client, db, user):
    """한 송장으로 보낸 두 상품 중 하나만 구매자가 확정해도 판매자는 나머지를 완료할 수 있다."""
    first = buy(db, user, status="shipping")
    second = buy(db, user, status="shipping")
    second.order_id = first.order_id
    store = SellerStore(user_id=add_user(db).id, store_name="테스트 스토어")
    db.add(store)
    db.flush()
    for item in (first, second):
        item.carrier, item.tracking_number = "CJ대한통운", "1234"
        db.add(SellerProductConfig(product_id=item.product_id, store_id=store.id))
    db.commit()
    shipment = ShipmentSelector(carrier="CJ대한통운", tracking_number="1234")

    assert client.post(f"/api/orders/items/{first.id}/receive").status_code == 204
    db.refresh(first)
    bought_at = first.delivered_at

    order = orders_service.deliver_order(db, first.order_id, shipment, store.id)
    db.refresh(first)
    db.refresh(second)
    assert (order.status, second.status) == ("delivered", "delivered")
    assert first.delivered_at == bought_at  # 구매자가 먼저 확정한 시각은 그대로다
    sold_at = second.delivered_at

    # 판매자가 먼저 완료한 상품을 구매자가 뒤늦게 확정해도 시각은 그대로다
    assert client.post(f"/api/orders/items/{second.id}/receive").status_code == 204
    with pytest.raises(HTTPException) as error:  # 다 끝난 배송 건은 판매자도 다시 완료하지 못한다
        orders_service.deliver_order(db, first.order_id, shipment, store.id)
    assert error.value.status_code == 409
    db.refresh(first)
    db.refresh(second)
    assert (first.delivered_at, second.delivered_at) == (bought_at, sold_at)


def test_order_history_is_mine_newest_first_and_continues_after_ten(client, db, user):
    same_time = datetime(2026, 12, 1, tzinfo=UTC)
    mine = set()
    for _ in range(12):
        item = buy(db, user, status="shipping")
        # 시각이 모두 같아도 이어 받을 때 겹치거나 빠지지 않아야 한다
        db.get(Order, item.order_id).created_at = same_time
        mine.add(str(item.order_id))
    newest = buy(db, user)
    other = buy(db, add_user(db))
    db.commit()
    assert TestClient(app).get("/api/orders").status_code == 401

    first = client.get("/api/orders").json()
    assert (len(first["orders"]), first["hasMore"]) == (10, True)
    assert first["orders"][0]["orderId"] == str(newest.order_id)
    last_id = first["orders"][-1]["orderId"]
    second = client.get(f"/api/orders?before={last_id}").json()
    assert (len(second["orders"]), second["hasMore"]) == (3, False)
    seen = [order["orderId"] for order in first["orders"] + second["orders"]]
    assert len(seen) == 13
    assert set(seen) == mine | {str(newest.order_id)}
    assert client.get(f"/api/orders?before={other.order_id}").status_code == 404


def test_order_history_shows_status_and_review_without_delivery_info(client, db, user):
    item = buy(db, user)
    review_id = write(client, item, add_pet(client)).json()["reviewId"]
    # 한국은 이미 28일이다. 번호의 날짜는 한국 날짜여야 한다
    db.get(Order, item.order_id).created_at = datetime(2026, 12, 27, 15, 30, tzinfo=UTC)
    db.commit()

    [order] = client.get("/api/orders").json()["orders"]
    assert order.keys() == {
        "orderId", "orderCode", "createdAt", "subtotal", "shipping", "total", "items"
    }
    assert order["orderCode"] == f"ORD-261228-{order['orderId'][:8].upper()}"
    [row] = order["items"]
    assert (row["orderItemId"], row["status"]) == (str(item.id), "delivered")
    assert row["reviewId"] == review_id


def test_order_history_tells_when_the_bought_option_cannot_be_bought_again(client, db, user):
    item = buy(db, user)
    product, option = db.get(Product, item.product_id), db.get(ProductOption, item.option_id)
    store = SellerStore(store_name="테스트")
    db.add(store)
    db.flush()
    config = SellerProductConfig(product_id=product.id, store_id=store.id, sale_status="on_sale")

    def is_sold_out():
        db.commit()
        return client.get("/api/orders").json()["orders"][0]["items"][0]["isSoldOut"]

    assert not is_sold_out()  # 판매자 설정이 없는 상품
    db.add(config)
    assert not is_sold_out()
    for row, field, blocked in [
        (option, "stock", 0),
        (option, "is_active", False),
        (product, "is_active", False),
        (config, "sale_status", "sold_out"),
        (config, "sale_status", "pending_review"),
    ]:
        before = getattr(row, field)
        setattr(row, field, blocked)
        assert is_sold_out(), (field, blocked)
        setattr(row, field, before)
    assert not is_sold_out()
