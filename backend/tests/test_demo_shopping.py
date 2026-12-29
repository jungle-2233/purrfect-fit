import sys
from datetime import datetime
from uuid import uuid4

import pytest
from sqlalchemy import select, text
from sqlalchemy.engine import make_url
from sqlalchemy.orm import Session
from sqlalchemy.schema import CreateSchema

from app.auth.schemas import AuthUserResponse
from app.core.db import Base, engine
from app.orders.models import Order
from app.orders.receipts import shipping_fee
from app.orders.service import OrderCheckout, OrderSelection
from app.pet_changes.models import PetChange
from app.pets.models import Pet, PetAllergy
from app.products.models import Product
from app.size_verdicts.service import get_size_verdict
from app.snack_verdicts.service import get_snack_verdict
from app.users.models import User
from scripts import demo_shopping as demo


@pytest.fixture
def db(tmp_path, monkeypatch):
    monkeypatch.setattr(demo, "STOCK_DIR", tmp_path)
    # 고정된 데모 UUID와 이메일을 그대로 검증하되 개발 DB의 기존 행은 읽거나 쓰지 않는다.
    # 바깥 트랜잭션을 롤백하면 스키마와 search_path 변경도 함께 사라진다.
    schema = f"demo_test_{uuid4().hex}"
    with engine.connect() as connection, connection.begin() as transaction:
        connection.execute(CreateSchema(schema))
        connection.execute(
            text("SELECT set_config('search_path', :schema, true)"), {"schema": schema}
        )
        Base.metadata.create_all(connection, checkfirst=False)
        with Session(connection, join_transaction_mode="create_savepoint") as session:
            demo.sync_codes(session)
            session.flush()
            yield session
        transaction.rollback()


@pytest.mark.parametrize(
    "target",
    ["db:55482/purrfect_demo", "127.0.0.1:55482/other", "127.0.0.1:55482/purrfect_demo?host=db"],
)
def test_block_other_databases(target, monkeypatch):
    monkeypatch.setattr(demo.settings, "cookie_secure", False)
    with pytest.raises(ValueError):
        demo.check_target(make_url("postgresql://" + target))


def test_demo_replay(db):
    now = datetime(2026, 1, 31, tzinfo=demo.KST)
    demo.seed(db, now)
    demo.seed(db, now)
    pet = demo.demo_pet(db)

    def dates():
        return sorted(
            d.astimezone(demo.KST).strftime("%Y-%m") for d in db.scalars(select(Order.created_at))
        )

    assert dates() == ["2025-01", "2025-12"]
    candidates = (demo.CHICKEN, demo.UNCLEAR, demo.SALMON)
    assert pet.allergy_status == "none"
    assert [get_snack_verdict(db, pet.user_id, pet.id, key).verdict for key in candidates] == [
        "safe",
        "safe",
        "safe",
    ]
    pet.allergy_status = "has"
    db.add(PetAllergy(pet_id=pet.id, ingredient_code="chicken", raw_name="닭고기"))
    db.commit()
    demo.sold_out(db, apply=True)
    assert demo.WISE not in candidates
    assert all(demo.option(db, key, "1kg").stock > 0 for key in candidates)
    assert [get_snack_verdict(db, pet.user_id, pet.id, key).verdict for key in candidates] == [
        "has",
        "unknown",
        "safe",
    ]
    for chest, expected in [(40, "ambiguous"), (38, "fit")]:
        pet.chest_cm = chest
        db.flush()
        for key in (demo.COAT, demo.VEST):
            result = get_size_verdict(db, pet.user_id, pet.id, key)
            assert next(s for s in result.sizes if s.size_label == "M").verdict == expected
    options, stocks = checkout(db, pet, demo.TEST_EMAIL)
    demo.reset(db)
    demo.reset(db)
    assert dates() == ["2025-01", "2025-12"]
    assert [o.stock for o in options] == stocks
    assert pet.chest_cm == 40 and pet.allergy_status == "none"
    assert not db.scalar(select(PetAllergy))
    db.scalar(select(Order)).idempotency_key = uuid4()
    db.flush()
    with pytest.raises(ValueError, match="구매 이력"):
        demo.reset(db)


def test_repeat_stock_replay(db):
    demo.seed(db, datetime.now(demo.KST))
    wise = demo.option(db, demo.WISE, "1.3kg")
    db.commit()
    demo.sold_out(db)
    assert not list(demo.STOCK_DIR.iterdir())
    db.rollback()
    for quantity in (7, 3):
        wise.stock = quantity
        db.commit()
        demo.sold_out(db, apply=True)
        db.commit()
        demo.sold_out(db, apply=True)
        assert wise.stock == 0
        assert demo.get_product(db, demo.WISE).is_sold_out
        demo.reset(db)
        db.commit()
        demo.reset(db)
        assert wise.stock == quantity
        assert not demo.get_product(db, demo.WISE).is_sold_out


def test_reset_preserves_external_stock(db):
    demo.seed(db, datetime.now(demo.KST))
    wise = demo.option(db, demo.WISE, "1.3kg")
    wise.stock = 0
    db.flush()
    with pytest.raises(ValueError, match="재고 기록"):
        demo.reset(db)
    wise.stock = 4
    db.flush()
    demo.sold_out(db, apply=True)
    wise.stock = 2
    db.flush()
    demo.reset(db)
    assert wise.stock == 2
    wise.stock = 0
    db.flush()
    with pytest.raises(ValueError, match="품절 기록"):
        demo.reset(db)


def test_reset_clears_only_demo_pet_changes(db):
    demo.seed(db, datetime.now(demo.KST))
    other_user = User(email=f"{uuid4().hex}@example.com", display_name="기존 사용자")
    db.add(other_user)
    db.flush()
    other_pet = Pet(user_id=other_user.id, name="보리", allergy_status="unknown")
    db.add(other_pet)
    db.flush()
    for pet_id in (demo.KONG, demo.KONG, other_pet.id):
        db.add(
            PetChange(pet_id=pet_id, session_id=uuid4(), kind="weight_loss", quote="살이 빠졌어")
        )
    db.flush()

    demo.reset(db)
    demo.reset(db)
    assert db.scalars(select(PetChange.pet_id)).all() == [other_pet.id]


def checkout(db, pet, email, *, reuse=False):
    user = AuthUserResponse(user_id=pet.user_id, email=email, display_name="테스트")
    selected = demo.resolve(shared=email == demo.SHARED_EMAIL, reuse=reuse)
    options = [
        demo.food_option(db, selected[demo.SALMON], "1kg"),
        demo.option(db, selected[demo.VEST], "M"),
    ]
    stocks = [o.stock for o in options]
    OrderCheckout(db, user).create(
        dict(
            recipientName="콩이",
            phone="01012345678",
            postalCode="01234",
            address="시연로 10",
            paymentMethod="간편결제",
        ),
        [
            OrderSelection(o.product_id, o.id, 1, price)
            for o, price in zip(options, [28000, 39000], strict=True)
        ],
        idempotency_key=uuid4(),
        calculate_shipping=shipping_fee,
    )
    assert 67000 in db.scalars(select(Order.total).where(Order.user_id == pet.user_id))
    assert [o.stock for o in options] == [s - 1 for s in stocks]
    return options, stocks


@pytest.mark.parametrize("existing", ["empty", "dog", "cat"])
def test_shared_replay_preserves_existing_rows(db, monkeypatch, existing):
    demo.sync_aliases(db)
    demo.seed_products(db, [p for p in demo.load_products() if p.product_id in demo.COPIES])
    original = {key: pid for pid, key in demo.COPIES.items()}
    if existing != "empty":
        wise = db.get_one(Product, original[demo.WISE])
        wise.raw_ingredients = "닭고기 45%, 고구마 55%"
        demo.save_ingredients(db, wise.id)
    if existing != "empty":
        for name, raw in [
            ("기존 연어 사료", "연어 70%, 고구마 30%"),
            ("기존 혼합 사료", "동물성 단백질, 당근"),
        ]:
            food = Product(
                name=("에미넌트 캣 " if existing == "cat" else "성견용 ") + name,
                price=28000,
                brand="기존",
                category="food",
                raw_ingredients=raw,
                s3_key="existing.png",
            )
            db.add(food)
            db.flush()
            db.add(demo.ProductOption(product_id=food.id, name="1kg", stock=4, sort_order=0))
            demo.save_ingredients(db, food.id)
    user = User(email=f"{uuid4().hex}@example.com", display_name="기존 사용자")
    db.add(user)
    db.flush()
    db.add(demo.Pet(user_id=user.id, name="콩이", chest_cm=35, allergy_status="unknown"))
    db.add(
        Order(
            user_id=user.id,
            idempotency_key=uuid4(),
            subtotal=67000,
            shipping=0,
            total=67000,
            payment_method="간편결제",
            recipient_name="일반",
            phone="01012345678",
            postal_code="00000",
            address="테스트",
        )
    )
    db.commit()

    def snapshot():
        return {
            table: {repr(tuple(row)) for row in db.execute(select(Base.metadata.tables[table]))}
            for table in (
                "users",
                "pets",
                "orders",
                "products",
                "product_options",
                "common_codes",
                "ingredient_aliases",
            )
        }

    before = snapshot()
    monkeypatch.setenv("SHOPPING_DEMO_PASSWORD", uuid4().hex + "A1!")
    now = datetime.now(demo.KST)
    demo.seed(db, now, shared=True)
    db.rollback()
    assert snapshot() == before
    demo.seed(db, now, shared=True)
    db.commit()
    demo.seed(db, now, shared=True)
    pet = demo.demo_pet(db, shared=True)
    demo.sold_out(db, shared=True, apply=True)
    pet.chest_cm = 38
    db.flush()
    demo.reset(db, shared=True)
    demo.reset(db, shared=True)
    assert pet.chest_cm == 40
    after = snapshot()
    for table, rows in before.items():
        assert rows <= after[table]
    for table in ("common_codes", "ingredient_aliases"):
        assert before[table] == after[table]
    assert len(after["products"] - before["products"]) == 4
    assert set(
        db.scalars(
            select(Product.id).where(Product.category == "food", Product.id.in_(demo.PRODUCTS))
        )
    ) == {demo.WISE, demo.CHICKEN, demo.SALMON, demo.UNCLEAR}
    assert (
        db.scalar(
            select(demo.OrderItem.product_id)
            .join(Order)
            .where(Order.idempotency_key == demo.HISTORY[demo.COAT])
        )
        == original[demo.COAT]
    )
    assert len(after["orders"] - before["orders"]) == 2
    options, stocks = checkout(db, pet, demo.SHARED_EMAIL)
    assert options[1].product_id == original[demo.VEST]
    assert options[0].product_id == demo.SALMON
    demo.reset(db, shared=True)
    demo.reset(db, shared=True)
    assert [o.stock for o in options] == stocks
    assert snapshot()["orders"] == after["orders"]


def test_shared_collision(db):
    db.add(User(email=demo.SHARED_EMAIL, display_name="기존"))
    db.flush()
    with pytest.raises(ValueError, match="충돌"):
        demo.seed(db, datetime.now(demo.KST), shared=True)


@pytest.mark.parametrize("wrong_target", [True, False])
def test_shared_cli_requires_matching_target_and_visibility_ack(monkeypatch, wrong_target, capsys):
    url = demo.engine.url
    target = "wrong" if wrong_target else f"{url.host}:{url.port or 5432}/{url.database}"
    monkeypatch.setattr(sys, "argv", ["demo", "seed", "--apply", "--shared-target", target])
    with pytest.raises(SystemExit) as error:
        demo.main()
    assert error.value.code == 2
    assert ("대상 불일치" if wrong_target else "일반 사용자") in capsys.readouterr().err


@pytest.mark.parametrize("marker", ["캣", "고양이용", "키튼", "CAT", "kitten"])
def test_exclude_cats(db, marker):
    demo.sync_aliases(db)
    selected = demo.resolve(shared=False)
    demo.add_products(db, selected)
    food = db.get_one(Product, demo.UNCLEAR)
    food.name = marker + " " + food.name
    db.flush()
    assert not demo.matches(db, demo.UNCLEAR, food.id)


def test_missing_outfit_stops_instead_of_copying(db):
    with pytest.raises(ValueError, match="기존 의류"):
        demo.add_products(db, demo.resolve(shared=True))
    assert not db.scalar(select(Product.id).where(Product.id.in_(demo.PRODUCTS)))


@pytest.mark.parametrize("seed_before_conversion", [False, True])
def test_coat_color_transition(db, monkeypatch, seed_before_conversion):
    demo.sync_aliases(db)
    monkeypatch.setenv("SHOPPING_DEMO_PASSWORD", uuid4().hex + "A1!")
    now = datetime.now(demo.KST)
    selected = demo.resolve(shared=True)
    coat = selected[demo.COAT]
    rows = [p for p in demo.load_products() if p.product_id in demo.COPIES]
    # 두 브랜치 모두 기존 단일 사이즈 옵션부터 시작한다.
    for row in rows:
        if row.product_id == coat:
            row.options = [
                next(o for o in row.options if o.size_label == label).model_copy(
                    update={"name": label, "stock": 10}
                )
                for label in ("S", "M", "L")
            ]
    demo.seed_products(db, rows)
    old_l = demo.option(db, coat, "L")
    if seed_before_conversion:
        demo.seed(db, now, shared=True)
    for label in ("S", "M", "L"):
        old = demo.option(db, coat, label)
        old.is_active = False
        old.stock = 0
        for i, color in enumerate(("베이지", "브라운", "핑크", "네이비")):
            db.add(
                demo.ProductOption(
                    product_id=coat,
                    size_id=old.size_id,
                    name=f"{color} {label}",
                    stock=0 if i == 0 else 2,
                    sort_order=i,
                )
            )
    db.flush()
    demo.seed(db, now, shared=True)
    demo.seed(db, now, shared=True)
    item = db.scalars(select(demo.OrderItem).where(demo.OrderItem.product_id == coat)).one()
    expected = old_l if seed_before_conversion else demo.option(db, coat, "브라운 L")
    assert (item.option_id, item.option) == (expected.id, expected.name)
    options, stocks = checkout(db, demo.demo_pet(db, shared=True), demo.SHARED_EMAIL)
    demo.reset(db, shared=True)
    assert [o.stock for o in options] == stocks
    assert (item.option_id, item.option) == (expected.id, expected.name)
    item.option_id = demo.option(db, coat, "브라운 M").id
    db.flush()
    with pytest.raises(ValueError, match="구매 이력"):
        demo.reset(db, shared=True)


@pytest.fixture
def reuse_products(db):
    from app.products.models import ProductOption

    b = demo.backup
    demo.sync_aliases(db)
    demo.seed_products(db, [p for p in demo.load_products() if p.product_id in demo.COPIES])
    for pid in (b.CHICKEN_ID, b.SALMON_ID, b.UNCLEAR_ID):
        db.add(
            Product(
                id=pid,
                name="기존 사료",
                brand="원본",
                category="food",
                price=6600,
                raw_ingredients="치킨 55%" if pid == b.CHICKEN_ID else "연어",
                s3_key="food.png",
            )
        )
        db.flush()
        db.add(ProductOption(product_id=pid, name="400g", stock=10, sort_order=0))
        demo.save_ingredients(db, pid)
    return b


def test_reuse_roundtrip(db, monkeypatch, tmp_path, reuse_products):
    b = reuse_products
    monkeypatch.setenv("SHOPPING_DEMO_PASSWORD", uuid4().hex + "A1!")
    path = tmp_path / "plan.json"
    before = b.snapshot(db)
    b.backup(db, "local", path)
    with pytest.raises(FileExistsError):
        b.backup(db, "local", path)
    assert b.transition(db, "local", path, "reuse") == "시연"
    demo.seed(db, datetime.now(demo.KST), shared=True, reuse=True)
    pet = demo.demo_pet(db, shared=True, reuse=True)
    options, stocks = checkout(db, pet, demo.SHARED_EMAIL, reuse=True)
    demo.reset(db, shared=True, reuse=True)
    assert [o.stock for o in options] == stocks
    options[0].stock -= 2
    options[0].name = "400g 새 옵션명"
    db.get_one(Product, b.UNCLEAR_ID).price += 100
    before[str(b.SALMON_ID)]["options"][0][1] = "400g 새 옵션명"
    before[str(b.UNCLEAR_ID)]["price"] += 100
    db.flush()
    assert b.transition(db, "local", path, "restore") == "원본"
    assert b.snapshot(db) == before
    assert options[0].stock == stocks[0] - 2
    assert b.transition(db, "local", path, "restore") == "원본"


def test_restore_independent_of_account(db, tmp_path, reuse_products):
    b = reuse_products
    path = tmp_path / "plan.json"
    before = b.snapshot(db)
    b.backup(db, "local", path)
    with pytest.raises(ValueError, match="대상"):
        b.transition(db, "other", path, "reuse")
    b.transition(db, "local", path, "reuse")
    assert b.transition(db, "local", path, "verify") == "시연"
    product = db.get_one(Product, b.SALMON_ID)
    product.price = 29000
    db.flush()
    with pytest.raises(ValueError, match="덮어쓰지"):
        b.transition(db, "local", path, "restore")
    assert product.price == 29000
    product.price = 28000
    db.flush()
    b.transition(db, "local", path, "restore")
    assert b.snapshot(db) == before
    path.write_text(path.read_text(encoding="utf8").replace("6600", "6601"), encoding="utf8")
    with pytest.raises(ValueError, match="체크섬"):
        b.transition(db, "local", path, "reuse")


def test_reuse_cli_requires_isolation(monkeypatch, capsys):
    args = ["demo", "reuse", "--snapshot", "take", "--shared-target", "local", "--apply"]
    monkeypatch.setattr(sys, "argv", args)
    with pytest.raises(SystemExit):
        demo.main()
    assert "--isolated" in capsys.readouterr().err


def test_restore_failure_rolls_back_all_products(db, tmp_path, monkeypatch, reuse_products):
    b = reuse_products
    path = tmp_path / "plan.json"
    b.backup(db, "local", path)
    b.transition(db, "local", path, "reuse")
    applied = b.snapshot(db)
    flush = db.flush

    def fail_on_second_product(*args, **kwargs):
        if any(isinstance(p, Product) and p.id == b.UNCLEAR_ID for p in db.dirty):
            raise RuntimeError("두 번째 상품 복구 실패")
        return flush(*args, **kwargs)

    with pytest.raises(RuntimeError, match="두 번째"), db.begin_nested():
        with monkeypatch.context() as patch:
            patch.setattr(db, "flush", fail_on_second_product)
            b.transition(db, "local", path, "restore")
    assert b.snapshot(db) == applied
