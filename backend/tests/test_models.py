import pytest
from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.core.db import engine
from app.orders.models import Order, OrderItem
from app.pet_models.models import PetModel
from app.pets.models import Pet, PetAllergy
from app.products.models import Product, ProductOption, ProductSize
from app.reviews.models import Review
from app.users.models import User


@pytest.fixture
def db():
    with Session(engine) as session:  # commit하지 않으므로 끝나면 되돌아간다
        yield session


def add(db: Session, row):
    db.add(row)
    db.flush()
    return row


@pytest.fixture
def product(db):
    return add(
        db,
        Product(
            name="패딩", brand="테스트", category="clothes", price=1000, s3_key="products/a.png"
        ),
    )


@pytest.fixture
def pet(db):
    user = add(db, User(email="test@example.com", display_name="보호자"))
    return add(db, Pet(user_id=user.id, name="콩이"))


def test_collected_review_keeps_unknown_values_null(db, product):
    add(db, Review(product_id=product.id, source="collected", answers=None, weight_kg=3.2))
    review = db.scalars(
        select(Review).where(Review.product_id == product.id, Review.answers.is_(None))
    ).one()
    assert review.weight_kg == 3.2
    assert review.created_at.tzinfo is not None


@pytest.mark.parametrize("wrong", [{"source": "blog"}, {"source": "form", "rating": 6}])
def test_review_rejects_wrong_values(db, product, wrong):
    with pytest.raises(IntegrityError):
        add(db, Review(product_id=product.id, **wrong))


def test_one_review_per_order_item(db, product):
    user = add(db, User(email="test@example.com", display_name="보호자"))
    option = add(db, ProductOption(product_id=product.id, name="단일 상품", stock=1, sort_order=1))
    order = add(
        db,
        Order(
            user_id=user.id,
            subtotal=1000,
            shipping=0,
            total=1000,
            recipient_name="보호자",
            phone="010-0000-0000",
            postal_code="01234",
            address="주소",
            payment_method="카드",
        ),
    )
    item = add(
        db,
        OrderItem(
            order_id=order.id,
            product_id=product.id,
            option_id=option.id,
            name="패딩",
            option="단일 상품",
            quantity=1,
            unit_price=1000,
        ),
    )
    add(db, Review(product_id=product.id, order_item_id=item.id, source="form"))
    with pytest.raises(IntegrityError):
        add(db, Review(product_id=product.id, order_item_id=item.id, source="agent"))


def test_review_external_id_is_unique_and_aspects_keeps_empty_list(db, product):
    # external_id가 없는 후기는 여러 개여도 된다
    add(db, Review(product_id=product.id, source="form"))
    add(db, Review(product_id=product.id, source="form", aspects=[]))
    add(db, Review(product_id=product.id, source="collected", external_id="shop:1"))
    # null(아직 안 뽑음)과 [](뽑았는데 없음)는 DB에서 구분된다
    not_extracted = select(Review).where(Review.product_id == product.id, Review.aspects.is_(None))
    assert len(db.scalars(not_extracted).all()) == 2
    with pytest.raises(IntegrityError):
        add(db, Review(product_id=product.id, source="collected", external_id="shop:1"))


def test_deleting_pet_keeps_review_and_removes_allergies(db, product):
    user = add(db, User(email="test@example.com", display_name="보호자"))
    pet = add(db, Pet(user_id=user.id, name="콩이"))
    add(db, PetAllergy(pet_id=pet.id, ingredient_code="chicken", raw_name="닭"))
    review = add(db, Review(product_id=product.id, pet_id=pet.id, source="form"))
    assert pet.preferences == {"like": [], "dislike": []}

    pet_id = pet.id
    db.delete(pet)
    db.flush()
    db.expire_all()
    assert review.pet_id is None
    assert db.scalar(select(PetAllergy).where(PetAllergy.pet_id == pet_id)) is None


def test_email_is_unique_ignoring_case(db):
    add(db, User(email="test@example.com", display_name="보호자"))
    with pytest.raises(IntegrityError):
        add(db, User(email="Test@Example.com", display_name="다른 사람"))


def test_required_list_is_never_null(db):
    row = Product(name="a", brand="b", category="toy", price=0, s3_key="c", tags=None)
    product = add(db, row)
    db.refresh(product)
    assert product.tags == []  # 새로 저장할 때 None이면 기본값이 들어간다

    product.tags = None  # 고칠 때 None이면 JSON null로 저장되지 않고 거절된다
    with pytest.raises(IntegrityError):
        db.flush()


def test_stock_cannot_be_negative(db, product):
    with pytest.raises(IntegrityError):
        add(db, ProductOption(product_id=product.id, name="M", stock=-1, sort_order=1))


def test_one_pet_model_per_pet(db, pet):
    model = add(db, PetModel(pet_id=pet.id))
    assert model.status == "processing"
    with pytest.raises(IntegrityError, match="uq_pet_models_pet_id"):
        add(db, PetModel(pet_id=pet.id))


def test_pet_model_rejects_wrong_status(db, pet):
    with pytest.raises(IntegrityError, match="ck_pet_models_status"):
        add(db, PetModel(pet_id=pet.id, status="done"))


def test_deleting_pet_removes_pet_model(db, pet):
    model_id = add(db, PetModel(pet_id=pet.id, base_model="shiba", status="ready")).id
    db.delete(pet)
    db.flush()
    assert db.scalar(select(PetModel.id).where(PetModel.id == model_id)) is None


def test_pet_model_look_none_is_db_null(db, pet):
    model = add(db, PetModel(pet_id=pet.id, look=None))
    is_null = select(PetModel.id).where(PetModel.id == model.id, PetModel.look.is_(None))
    assert db.scalar(is_null) == model.id

    model.look = {"color": "cream"}
    db.flush()
    assert db.scalar(is_null) is None
    model.look = None  # 고칠 때도 JSON null이 아니라 DB null이 된다
    db.flush()
    assert db.scalar(is_null) == model.id


@pytest.mark.parametrize(
    "chest",
    [{"chest_min_cm": 28, "chest_cm": 32}, {"chest_cm": 32}, {}],
)
def test_size_accepts_range_single_value_and_unknown(db, product, chest):
    size = add(db, ProductSize(product_id=product.id, size_label="S", sort_order=1, **chest))
    assert (size.chest_min_cm, size.chest_cm) == (chest.get("chest_min_cm"), chest.get("chest_cm"))


@pytest.mark.parametrize("part", ["neck", "chest", "back"])
@pytest.mark.parametrize("smallest", [0, 33])
def test_size_rejects_wrong_min(db, product, part, smallest):
    values = {f"{part}_min_cm": smallest, f"{part}_cm": 32}
    with pytest.raises(IntegrityError, match=f"ck_product_sizes_{part}_min_cm"):
        add(db, ProductSize(product_id=product.id, size_label="S", sort_order=1, **values))
