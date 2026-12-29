from uuid import uuid4

from app.orders.models import Order, OrderItem
from app.pets.models import Pet
from app.products.models import Product, ProductOption, ProductSize
from app.recommendations.basket import personal_evidence
from app.reviews.models import Review
from app.users.models import User


def test_only_direct_responses_for_same_owner_pet_product_and_delivered_size(db):
    user = User(email=f"{uuid4()}@example.com", display_name="보호자")
    product = Product(name="패딩", brand="테스트", category="clothes", price=10000, s3_key="a")
    db.add_all([user, product])
    db.flush()

    pet = Pet(user_id=user.id, name="콩이")
    size = ProductSize(product_id=product.id, size_label="M", sort_order=0)
    order = Order(
        user_id=user.id, subtotal=10000, shipping=0, total=10000, recipient_name="보호자",
        phone="01000000000", postal_code="00000", address="서울", payment_method="카드",
    )
    db.add_all([pet, size, order])
    db.flush()
    option = ProductOption(product_id=product.id, size_id=size.id, name="M", stock=1, sort_order=0)
    db.add(option)
    db.flush()
    item = OrderItem(
        order_id=order.id, product_id=product.id, option_id=option.id, quantity=1,
        unit_price=product.price, name=product.name, option=option.name, status="delivered",
    )
    db.add(item)
    db.flush()
    review = Review(
        user_id=user.id, pet_id=pet.id, order_item_id=item.id, product_id=product.id,
        source="form", answers={"size": "just_right", "comfort": "comfortable"},
    )
    db.add(review)
    db.flush()

    sizes = {product.id: size.id}
    assert personal_evidence(db, user.id, pet.id, sizes) == {
        product.id: {"size": ["just_right"], "comfort": ["comfortable"]},
    }
    assert not personal_evidence(db, uuid4(), pet.id, sizes)
    assert not personal_evidence(db, user.id, uuid4(), sizes)
    assert not personal_evidence(db, user.id, pet.id, {product.id: uuid4()})
    assert not personal_evidence(db, user.id, pet.id, {uuid4(): size.id})

    item.status = "new"
    assert not personal_evidence(db, user.id, pet.id, sizes)
    item.status = "delivered"
    db.delete(review)
    assert not personal_evidence(db, user.id, pet.id, sizes)
