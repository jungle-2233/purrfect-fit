"""빈 시연 DB에서만 실행: python -m scripts.trip_catalog"""
from datetime import UTC, datetime, timedelta
from getpass import getpass

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.auth.security import hash_password
from app.codes.seed import sync_codes
from app.core.db import engine, import_models
from app.orders.models import Order, OrderItem
from app.pets.models import Pet, PetAllergy
from app.products.models import Product, ProductIngredient, ProductOption, ProductSize
from app.recommendations.trip import CATALOG, DEMO_DB, DEMO_EMAIL
from app.reviews.models import Review
from app.users.models import AuthIdentity, User


def seed_trip(db, user_id):
    pet = Pet(user_id=user_id, name="콩이", weight_kg=5, neck_cm=26, chest_cm=42,
              back_cm=30, allergy_status="has")
    db.add(pet)
    db.flush()
    db.add(PetAllergy(pet_id=pet.id, ingredient_code="chicken", raw_name="닭"))

    purchased = []
    for key, spec in CATALOG.items():
        product = Product(name=spec.name, category=spec.category, price=spec.price,
                          brand="여행 시연", s3_key=key, raw_ingredients=spec.ingredient,
                          size_measure_type="garment" if spec.chest else None)
        db.add(product)
        db.flush()
        size = None
        if spec.chest:
            size = ProductSize(product_id=product.id, size_label="M", sort_order=0,
                               neck_cm=29, chest_cm=spec.chest, back_cm=32)
            db.add(size)
            db.flush()
        if spec.ingredient:
            db.add(ProductIngredient(product_id=product.id, raw_name=spec.ingredient,
                                     ingredient_code=spec.code))
        option = ProductOption(product_id=product.id, size_id=size.id if size else None,
                               name="M" if size else "기본", stock=10,
                               sort_order=0, extra_price=spec.extra)
        db.add(option)
        if spec.owned:
            purchased.append((product, option))

    subtotal = sum(p.price + o.extra_price for p, o in purchased)
    date = datetime.now(UTC) - timedelta(weeks=52)
    order = Order(user_id=user_id, created_at=date, subtotal=subtotal, shipping=0,
                  total=subtotal, recipient_name="시연", phone="01000000000",
                  postal_code="00000", address="시연", payment_method="테스트")
    db.add(order)
    db.flush()
    for product, option in purchased:
        item = OrderItem(order_id=order.id, product_id=product.id, option_id=option.id,
                         quantity=1, unit_price=product.price + option.extra_price,
                         name=product.name, option=option.name, status="delivered",
                         delivered_at=date + timedelta(days=2))
        db.add(item)
        db.flush()
        if product.category == "snack":
            db.add(Review(user_id=user_id, pet_id=pet.id, order_item_id=item.id,
                          product_id=product.id, source="form", answers={"appetite": "none"},
                          content="딱딱해서 뱉었어요.", created_at=date + timedelta(days=3)))
    db.flush()


if __name__ == "__main__":
    import_models()
    if engine.url.database != DEMO_DB:
        raise SystemExit("시연 DB를 지정해 주세요.")
    with Session(engine) as db:
        if db.scalar(select(User.id).limit(1)) or db.scalar(select(Product.id).limit(1)):
            raise SystemExit("빈 시연 DB에서만 실행하세요.")
        password = getpass("시연 계정 비밀번호 (12자 이상): ")
        if len(password) < 12:
            raise SystemExit("12자 이상 입력하세요.")
        sync_codes(db)
        user = User(email=DEMO_EMAIL, display_name="콩이 보호자")
        db.add(user)
        db.flush()
        db.add(AuthIdentity(user_id=user.id, provider="email",
                            password_hash=hash_password(password)))
        seed_trip(db, user.id)
        db.commit()
