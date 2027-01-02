import asyncio
from contextlib import nullcontext
from datetime import UTC, datetime, timedelta
from time import time
from uuid import UUID, uuid4

import pytest
from psycopg import OperationalError
from pydantic_ai.conversation_store import InMemoryConversationStore

from app.orders.models import Order, OrderItem
from app.pet_agent.runtime import conversation as chat_store
from app.pet_changes import recheck as service
from app.pets.models import Pet
from app.products.models import Product, ProductIngredient, ProductOption, ProductSize
from app.users.models import User


class Shop:
    """강아지 한 마리와 대화 하나, 그 보호자의 구매 이력"""

    def __init__(self, client, db):
        self.client, self.db = client, db
        body = {"name": "콩이", "neckCm": 24, "chestCm": 40, "backCm": 30, "allergyStatus": "none"}
        self.pet_id = client.post("/api/pets", json=body).json()["petId"]
        self.url = f"/api/pets/{self.pet_id}"
        self.user_id = db.get(Pet, UUID(self.pet_id)).user_id
        self.session_id = self.chat()

    def chat(self, pet_id=None):
        """답변이 하나 저장된 대화를 만든다."""

        async def answer():
            chat = await chat_store.load_chat(self.user_id, UUID(pet_id or self.pet_id), None)
            await chat_store.store_turn(chat, "안녕", "무엇을 찾으세요?", {})
            return str(chat.session_id)

        return asyncio.run(answer())

    def product(self, category="food", ingredient="닭고기", code="chicken", chest=None, **values):
        product = Product(
            name=f"{category} {ingredient}", brand="검증", category=category, price=1000,
            s3_key="a.png", size_measure_type="garment", **values,
        )
        self.db.add(product)
        self.db.flush()
        size = None
        if chest:
            size = ProductSize(product_id=product.id, size_label="L", neck_cm=26, chest_cm=chest,
                               back_cm=32, sort_order=0)
            self.db.add(size)
            self.db.flush()
        elif ingredient:
            self.db.add(ProductIngredient(product_id=product.id, raw_name=ingredient,
                                          ingredient_code=code))
        option = ProductOption(product_id=product.id, size_id=size and size.id, name="L", stock=1,
                               sort_order=0)
        self.db.add(option)
        self.db.flush()
        return product, option

    def buy(self, product, option, days_ago=1, user_id=None):
        order = Order(
            user_id=user_id or self.user_id,
            created_at=datetime.now(UTC) - timedelta(days=days_ago),
            subtotal=1000, shipping=0, total=1000, recipient_name="보호자", phone="0",
            postal_code="0", address="주소", payment_method="카드",
        )
        self.db.add(order)
        self.db.flush()
        self.db.add(OrderItem(order_id=order.id, product_id=product.id, option_id=option.id,
                              name=product.name, option=option.name, quantity=1, unit_price=1000))
        self.db.commit()

    def say(self, kind, **values):
        body = {"sessionId": self.session_id, "kind": kind, "quote": "말", **values}
        assert self.client.post(f"{self.url}/changes", json=body).status_code == 201

    def post(self, *items, session_id="this", **values):
        body = {
            "sessionId": self.session_id if session_id == "this" else session_id,
            "items": [{"productId": str(p.id), "optionId": str(o.id)} for p, o in items],
            **values,
        }
        return self.client.post(f"{self.url}/recheck", json=body)

    def recheck(self, *items, **values):
        response = self.post(*items, **values)
        assert response.status_code == 200, response.text
        return response.json()


@pytest.fixture
def shop(client, db, monkeypatch):
    # 대화 저장소는 다른 연결로 commit해 내 DB에 남으므로 메모리에 둔다
    store = InMemoryConversationStore()
    monkeypatch.setattr(chat_store, "_open_store", lambda **_: nullcontext(store))
    return Shop(client, db)


def verdicts(rows):
    return [row["verdict"] for row in rows]


def test_unsaved_allergy_reaches_the_cart_and_purchases(shop):
    chicken, beef = shop.product(), shop.product(ingredient="소", code="beef")
    shop.buy(*chicken)
    before = shop.recheck(chicken, beef, purchases="food")
    assert verdicts(before["items"]) == ["safe", "safe"]

    shop.say("allergy", name="닭")
    after = shop.recheck(beef, chicken, purchases="food")
    assert verdicts(after["items"]) == ["safe", "has"]  # 보낸 순서 그대로
    assert "닭" in after["items"][1]["reason"]
    assert verdicts(after["purchases"]) == ["has"]
    assert after["purchases"][0]["purchasedOn"]
    assert (after["basis"]["allergies"], after["basis"]["unsaved"]) == (["닭"], ["allergy"])

    # 다른 대화와 대화가 없는 화면은 저장한 프로필로 본다
    assert verdicts(shop.recheck(chicken, session_id=shop.chat())["items"]) == ["safe"]
    assert verdicts(shop.recheck(chicken, session_id=None)["items"]) == ["safe"]


def test_session_must_be_sent(shop):
    # 빠뜨린 것을 저장한 프로필로 답하면 방금 말한 알레르기를 놓친다
    assert shop.client.post(f"{shop.url}/recheck", json={"items": []}).status_code == 422


def test_unknown_chat_is_not_judged_with_the_saved_profile(shop):
    other_pet = shop.client.post("/api/pets", json={"name": "보리"}).json()["petId"]
    for session_id in (str(uuid4()), shop.chat(other_pet)):
        response = shop.post(shop.product(), session_id=session_id)
        assert response.status_code == 404
        assert response.json() == {"detail": "이어서 볼 대화를 찾을 수 없어요."}


def test_expired_chat_is_not_judged(shop, monkeypatch):
    chicken, now = shop.product(), time()
    monkeypatch.setattr(chat_store, "time", lambda: now + 29 * 60)
    assert shop.post(chicken).status_code == 200
    monkeypatch.setattr(chat_store, "time", lambda: now + 31 * 60)
    response = shop.post(chicken)
    assert response.status_code == 404
    assert response.json() == {"detail": "이어서 볼 대화가 만료됐어요."}
    assert shop.post(chicken, session_id=None).status_code == 200


def test_unreadable_chat_is_not_judged(shop, monkeypatch):
    def broken(**_):
        raise OperationalError("연결 끊김")

    monkeypatch.setattr(chat_store, "_open_store", broken)
    assert shop.post(shop.product()).status_code == 503


def test_new_chest_changes_the_bought_size_only(shop):
    worn = shop.product("clothes", chest=46)
    shop.buy(*worn, days_ago=400)
    assert verdicts(shop.recheck(purchases="clothes")["purchases"]) == ["fit"]

    shop.say("weight_loss")
    old = shop.recheck(purchases="clothes")
    assert (old["basis"]["chestCm"], old["basis"]["remeasure"]) == (40, ["chest_cm"])
    assert verdicts(old["purchases"]) == ["fit"]  # 체중으로 치수를 짐작하지 않는다

    shop.say("chest_cm", value=38, happenedOn=str(datetime.now(service.KST).date()))
    new = shop.recheck(purchases="clothes")
    assert (new["basis"]["chestCm"], new["basis"]["remeasure"]) == (38, [])
    assert verdicts(new["purchases"]) == ["ambiguous"]
    assert "가슴 8cm 여유" in new["purchases"][0]["reason"]


def test_food_limits_and_order(shop, db, monkeypatch):
    monkeypatch.setattr(service, "FOOD_LIMIT", 2)
    shop.say("allergy", name="닭")
    chicken, beef, old, hidden = (
        shop.product(), shop.product(ingredient="소", code="beef"), shop.product(), shop.product()
    )
    shop.buy(*old, days_ago=91)
    shop.buy(*hidden, days_ago=80)
    shop.buy(*chicken, days_ago=60)
    shop.buy(*chicken, days_ago=50)  # 두 번 사도 하나로 센다
    shop.buy(*beef, days_ago=2)
    shop.buy(*shop.product("clothes", chest=46))
    found = shop.recheck(purchases="food")
    assert [row["productId"] for row in found["purchases"]] == [
        str(chicken[0].id), str(beef[0].id)
    ]  # 문제가 있는 것부터
    assert found["uncheckedCount"] == 1


def test_what_cannot_be_read_is_never_safe(shop, db):
    gone, option = shop.product()
    shop.buy(gone, option)
    gone.is_active = False
    other = shop.product()
    toy = shop.product("toy", ingredient=None)
    no_size = shop.product("clothes", ingredient=None)
    db.commit()
    found = shop.recheck((gone, option), (other[0], option), toy, no_size, purchases="food")
    assert verdicts(found["items"]) == ["unknown", "unknown", "not_applicable", "unknown"]
    assert verdicts(found["purchases"]) == ["unknown"]
    assert found["purchases"][0]["name"] == gone.name


def test_cart_shows_the_new_name_and_purchases_the_old_one(shop, db):
    product, option = shop.product()
    old_name = product.name
    shop.buy(product, option)
    product.name = "바뀐 이름"
    db.commit()
    found = shop.recheck((product, option), purchases="food")
    assert found["items"][0]["name"] == "바뀐 이름"
    assert found["purchases"][0]["name"] == old_name


def test_ended_option_still_tells_the_bought_size(shop, db):
    product, option = shop.product("clothes", chest=46)
    shop.buy(product, option)
    option.is_active = False
    db.commit()
    assert verdicts(shop.recheck(purchases="clothes")["purchases"]) == ["fit"]


def test_other_people_are_not_visible(client, shop, db):
    stranger = User(email=f"{uuid4()}@example.com", display_name="다른 보호자")
    db.add(stranger)
    db.flush()
    shop.buy(*shop.product(), user_id=stranger.id)
    assert shop.recheck(purchases="food")["purchases"] == []
    db.get(Pet, UUID(shop.pet_id)).user_id = stranger.id
    db.commit()
    body = {"sessionId": None, "purchases": "food"}
    assert client.post(f"{shop.url}/recheck", json=body).status_code == 404
