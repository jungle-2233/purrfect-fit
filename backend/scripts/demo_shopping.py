"""쇼핑 시연 데이터 관리. 실행 전 demo_shopping.md 참조."""

import argparse
import json
import os
import re
from datetime import datetime, timedelta, timezone
from pathlib import Path
from uuid import UUID

from sqlalchemy import func, inspect, select, text
from sqlalchemy.engine import URL
from sqlalchemy.orm import Session

from app.auth.schemas import SignupRequest
from app.auth.seed import TEST_EMAIL, seed_test_user
from app.auth.service import register_user_with_email
from app.codes.seed import sync_codes
from app.core.config import settings
from app.core.db import engine, import_models
from app.orders.models import Order, OrderItem
from app.orders.receipts import shipping_fee
from app.pets.models import Pet, PetAllergy
from app.pets.schemas import Allergy, PetRead
from app.products.aliases import sync_aliases
from app.products.models import Product, ProductOption, ProductSize
from app.products.seed import DATA, load_products, seed_products
from app.products.service import get_product, save_ingredients
from app.size_verdicts.service import judge_product
from app.snack_verdicts.service import judge_allergy
from app.users.models import User
from scripts import demo_product_backup as backup

KST = timezone(timedelta(hours=9))
WISE = UUID("5b4e1281-9a46-4875-a379-c5d4f50f1d32")
COAT = UUID("dc649206-ff08-444f-b4e7-a23091e6b809")
VEST = UUID("346ba003-5e4d-442b-8106-35aca50c8913")
COPIES = {
    UUID("196f2992-c674-406e-88fe-27974e82c5f3"): WISE,
    UUID("39644be5-8709-4bcc-a28e-57fd3902bf53"): COAT,
    UUID("310964d8-623b-406e-8e6c-61180748e307"): VEST,
}
SHARED_EMAIL = "kong-shopping-demo@purrfect.test"
SALMON = UUID("78053124-716c-4225-b213-6edc4ff471b8")
UNCLEAR = UUID("77f84592-62d9-4678-b651-f348caf07544")
CHICKEN = UUID("f40de97e-e7a1-4491-b390-3e97d7e69df7")
PRODUCTS = {WISE, COAT, VEST, SALMON, UNCLEAR, CHICKEN}
KONG = UUID("033246b7-de3d-498c-826e-1432ad603e90")
HISTORY = {
    WISE: UUID("900577c7-1979-44c5-9a95-037eebaf8a10"),
    COAT: UUID("494d2c15-d783-4177-8240-c12549a5c34b"),
}


def check_target(url: URL) -> None:
    if (
        url.host != "127.0.0.1"
        or url.port != 55482
        or url.database != "purrfect_demo"
        or url.query
        or settings.cookie_secure
        or os.getenv("PGHOSTADDR")
        or os.getenv("PGSERVICE")
    ):
        raise ValueError("127.0.0.1:55482/purrfect_demo 전용입니다. 실행 안내를 확인하세요.")


def option(db: Session, product_id: UUID, name: str) -> ProductOption:
    return db.scalars(
        select(ProductOption)
        .where(
            ProductOption.product_id == product_id,
            ProductOption.name == name,
            ProductOption.is_active,
        )
        .with_for_update()
    ).one()


def coat_options(product_id: UUID, label: str):
    # 색상 전환 후에도 같은 사이즈의 옵션은 하나의 치수표를 공유한다.
    return (
        select(ProductOption)
        .join(ProductSize, ProductSize.id == ProductOption.size_id)
        .where(
            ProductOption.product_id == product_id,
            ProductSize.product_id == product_id,
            ProductSize.size_label == label,
        )
        .order_by((ProductOption.stock > 0).desc(), ProductOption.sort_order, ProductOption.id)
    )


def matches(db: Session, key: UUID, product_id: UUID, *, allow_empty: bool = False) -> bool:
    product = get_product(db, product_id)
    if not product:
        return False
    label = " ".join([product.name, product.brand, *(product.tags or [])])
    if re.search(r"고양이|냥이|캣|키튼|키텐|feline|kitten|(?<![a-z])cats?(?![a-z])", label, re.I):
        return False
    if (
        key in (WISE, SALMON, UNCLEAR, CHICKEN)
        and product_id not in backup.FOODS
        and "성견용" not in product.name
    ):
        return False
    pet = PetRead(
        pet_id=KONG,
        name="콩이",
        neck_cm=24,
        chest_cm=40,
        back_cm=30,
        weight_kg=5,
        allergy_status="has",
        allergies=[Allergy(code="chicken", name="닭")],
    )
    labels = {WISE: "1.3kg", COAT: "M", VEST: "M", SALMON: "1kg", CHICKEN: "1kg"}
    if key == COAT:
        options = db.scalars(
            coat_options(product_id, "M").where(
                ProductOption.is_active, ProductOption.extra_price == 0
            )
        ).all()
    else:
        options = [
            o
            for o in product.options
            if product_id in backup.FOODS or key == UNCLEAR or o.name == labels[key]
        ]
    if not options or (key not in (UNCLEAR, COAT) and len(options) != 1):
        return False
    if not allow_empty and not any(o.stock > 0 for o in options):
        return False
    chosen = options[0]
    price = {COAT: 16900, VEST: 39000, SALMON: 28000}.get(key)
    if price and (product.price != price or chosen.extra_price):
        return False
    if key in (COAT, VEST):
        if product.category != "clothes":
            return False
        for chest, expected in ((40, "ambiguous"), (38, "fit")):
            result = judge_product(pet.model_copy(update={"chest_cm": chest}), product)
            sizes = {s.size_label: s for s in result.sizes}
            if (
                "M" not in sizes
                or sizes["M"].size_id != chosen.size_id
                or sizes["M"].verdict != expected
                or sizes["M"].chest.slack_cm != 41 - chest
            ):
                return False
        return key == VEST or (
            "L" in sizes
            and sizes["L"].chest.slack_cm == 8
            and any(o.size_id == sizes["L"].size_id for o in product.options)
        )
    if product.category != "food":
        return False
    verdict = judge_allergy(pet, product).verdict
    raw = re.sub(r"\s+", "", product.raw_ingredients or "")
    if key == WISE:
        return verdict == "has" and bool(re.search(r"닭고기45%", raw))
    if key == CHICKEN:
        return verdict == "has" and (
            "닭고기" in raw or (product_id == backup.CHICKEN_ID and "치킨" in raw)
        )
    if key == SALMON:
        return verdict == "safe" and "연어" in product.name and "연어" in raw and "닭" not in raw
    return verdict == "unknown" and "동물성단백질" in raw and "닭" not in raw


def food_option(db: Session, pid: UUID, label: str) -> ProductOption:
    if pid not in backup.FOODS:
        return option(db, pid, label)
    return db.scalars(
        select(ProductOption).filter_by(product_id=pid, is_active=True).with_for_update()
    ).one()


def resolve(*, shared: bool, reuse: bool = False) -> dict[UUID, UUID]:
    # 공유 DB는 지정된 두 의류만 재사용한다. 품절이나 누락 시 대체 상품을 만들지 않는다.
    selected = {key: key for key in PRODUCTS}
    if shared:
        selected.update({key: original for original, key in COPIES.items() if key in (COAT, VEST)})
    if reuse:
        if not shared:
            raise ValueError("기존 사료는 명시한 공유 대상에서만 재사용합니다.")
        selected.update(
            {
                WISE: backup.WISE_ID,
                CHICKEN: backup.CHICKEN_ID,
                SALMON: backup.SALMON_ID,
                UNCLEAR: backup.UNCLEAR_ID,
            }
        )
    return selected


def add_products(db: Session, selected: dict[UUID, UUID]) -> None:
    missing = {key for key, pid in selected.items() if key == pid}
    sources = {COPIES[p.product_id]: p for p in load_products() if p.product_id in COPIES}
    for key, pid in selected.items():
        if key != pid and not matches(db, key, pid):
            raise ValueError(f"기존 의류 누락 또는 조건 불일치 {pid}")
    if not missing:
        return
    rows = [
        p.model_copy(update={"product_id": key}) for key, p in sources.items() if key in missing
    ]
    if seed_products(db, rows) != len(rows):
        raise ValueError("기본 시연 상품을 준비하지 못했습니다.")
    examples = json.loads(DATA.with_name("example_ingredients.json").read_text(encoding="utf-8"))
    if WISE in missing:
        wise = db.get_one(Product, WISE)
        wise.name = "와이즈테일 오븐베이크 치킨 성견용 사료 1.3kg"
        wise.raw_ingredients = examples["prod-wisetail-food"]
    for key, source in sources.items():
        if key in missing:
            db.get_one(Product, key).s3_key = source.main_image_key
    for key, title, price, raw in (
        (CHICKEN, "치킨과 현미 성견용 사료", 27000, "닭고기 50%, 현미 30%, 당근 20%"),
        (SALMON, "연어와 고구마 성견용 사료", 28000, "연어 70%, 고구마 20%, 당근 10%"),
        (UNCLEAR, "데일리 프로틴 성견용 사료", 25000, "동물성 단백질, 고구마, 완두콩"),
    ):
        if key not in missing:
            continue
        product = Product(
            id=key,
            name=title,
            brand="콩이네 키친",
            category="food",
            price=price,
            raw_ingredients=raw,
            tags=["food"],
            s3_key="home/prod-pposiraegi.png" if key == SALMON else "home/prod-jogong.png",
            description=[{"type": "text", "text": "시연용 예시 상품입니다."}],
        )
        db.add(product)
        db.flush()
        db.add(ProductOption(product_id=key, name="1kg", stock=10, sort_order=0))
    db.flush()
    # 원료 저장 서비스의 commit도 외부 트랜잭션을 끝내지 못하게 한다.
    with Session(db.connection(), join_transaction_mode="create_savepoint") as nested:
        for key in missing & {WISE, SALMON, UNCLEAR, CHICKEN}:
            save_ingredients(nested, key)
    for key, pid in selected.items():
        if not matches(db, key, pid):
            raise ValueError(f"시연 조건 불일치 {pid} 원료 사전·옵션·치수를 확인하세요.")
        print("신규" if key in missing else "재사용", db.get_one(Product, pid).name, pid)


def add_history(db: Session, user: User, now: datetime, selected: dict[UUID, UUID]) -> None:
    # 월말, 윤년에도 각각 지난달과 작년의 1일로 고정한다.
    first = now.astimezone(KST).replace(day=1, hour=12, minute=0, second=0, microsecond=0)
    last_month = (first - timedelta(days=1)).replace(day=1)
    for key, label, when in (
        (WISE, "1.3kg", last_month),
        (COAT, "L", first.replace(year=first.year - 1)),
    ):
        product = db.get_one(Product, selected[key])
        if key == COAT:
            chosen = db.scalars(
                coat_options(product.id, label)
                .where(ProductOption.is_active)
                .limit(1)
                .with_for_update(of=ProductOption)
            ).one()
        else:
            chosen = food_option(db, selected[key], label)
        price = product.price + chosen.extra_price
        fee = shipping_fee(price)
        # 과거 주문은 시연 시작 재고에 이미 반영된 것으로 취급한다.
        order = Order(
            user_id=user.id,
            idempotency_key=HISTORY[key],
            created_at=when,
            subtotal=price,
            shipping=fee,
            total=price + fee,
            payment_method="신용·체크카드",
            recipient_name="시연용",
            phone="01000000000",
            postal_code="00000",
            address="시연 주소",
        )
        db.add(order)
        db.flush()
        db.add(
            OrderItem(
                order_id=order.id,
                product_id=selected[key],
                option_id=chosen.id,
                name=product.name,
                option=chosen.name,
                quantity=1,
                unit_price=price,
                status="delivered",
                confirmed_at=when,
                shipped_at=when + timedelta(hours=1),
                delivered_at=when + timedelta(hours=5),
            )
        )


def seed(db: Session, now: datetime, *, shared: bool = False, reuse: bool = False) -> None:
    email = SHARED_EMAIL if shared else TEST_EMAIL
    if db.get(Pet, KONG):
        demo_pet(db, shared=shared, reuse=reuse)
        print("이미 적재됨. 시연을 다시 시작하려면 reset을 사용하세요.")
        return
    if db.scalar(select(User.id).where(User.email == email)) or db.scalar(
        select(Product.id).where(Product.id.in_(PRODUCTS))
    ):
        raise ValueError("기존 계정 또는 상품과 충돌합니다.")
    if not shared:
        if any(db.scalar(select(model.id).limit(1)) for model in (User, Product, Order)):
            raise ValueError("로컬 전용 DB가 비어 있지 않습니다.")
        sync_codes(db)
        sync_aliases(db)
    # 가입 서비스 내부 commit은 SAVEPOINT 안에서만 적용한다.
    with Session(db.connection(), join_transaction_mode="create_savepoint") as nested:
        if shared:
            password = os.getenv("SHOPPING_DEMO_PASSWORD", "")
            if not 16 <= len(password) <= 128:
                raise ValueError("SHOPPING_DEMO_PASSWORD에 16~128자의 별도 비밀번호를 설정하세요.")
            register_user_with_email(
                nested,
                SignupRequest(
                    display_name="콩이 시연",
                    email=email,
                    password=password,
                    agreed_terms=True,
                    agreed_privacy=True,
                ),
            )
        elif not seed_test_user(nested):
            raise ValueError("시연 계정 생성 실패")
    user = db.scalars(select(User).where(User.email == email)).one()
    db.add(
        Pet(
            id=KONG,
            user_id=user.id,
            name="콩이",
            neck_cm=24,
            chest_cm=40,
            back_cm=30,
            weight_kg=5,
            allergy_status="none",
        )
    )
    selected = resolve(shared=shared, reuse=reuse)
    add_products(db, selected)
    add_history(db, user, now, selected)
    db.flush()


def demo_pet(db: Session, *, shared: bool = False, reuse: bool = False) -> Pet:
    email = SHARED_EMAIL if shared else TEST_EMAIL
    pet = db.get(Pet, KONG, with_for_update=True)
    if not pet or pet.name != "콩이" or db.get_one(User, pet.user_id).email != email:
        raise ValueError("이 스크립트로 만든 전용 시연 계정과 콩이가 필요합니다.")
    selected = resolve(shared=shared, reuse=reuse)
    if not all(matches(db, key, pid, allow_empty=True) for key, pid in selected.items()):
        raise ValueError("시연 상품이 누락됐거나 변경됐습니다.")
    if set(db.scalars(select(Pet.id).where(Pet.user_id == pet.user_id))) != {KONG}:
        raise ValueError("시연 외 반려동물이 있어 중단합니다.")
    # 전환 전 L 옵션은 비활성화돼도 과거 주문 ID와 당시 표시명을 유지한다.
    coat_history = {
        (HISTORY[COAT], selected[COAT], opt.id, opt.name, "delivered")
        for opt in db.scalars(coat_options(selected[COAT], "L"))
    }
    history = db.execute(
        select(
            Order.idempotency_key,
            OrderItem.product_id,
            OrderItem.option_id,
            OrderItem.option,
            OrderItem.status,
        )
        .join(OrderItem, OrderItem.order_id == Order.id)
        .where(Order.user_id == pet.user_id, Order.idempotency_key.in_(HISTORY.values()))
    ).all()
    wise = food_option(db, selected[WISE], "1.3kg")
    food_history = (HISTORY[WISE], selected[WISE], wise.id, wise.name, "delivered")
    if len(history) != 2 or food_history not in history or not coat_history.intersection(history):
        raise ValueError("시연 구매 이력이 누락됐거나 변경됐습니다.")
    return pet


STOCK_DIR = Path.home() / ".purrfect-fit" / "demo-stock"


def sold_out(db: Session, *, shared: bool = False, apply: bool = False) -> None:
    demo_pet(db, shared=shared)
    wise = option(db, WISE, "1.3kg")
    if wise.stock == 0:
        print("와이즈테일 1.3kg은 이미 품절입니다.")
        return
    previous = wise.stock
    wise.stock = 0
    # 같은 트랜잭션에서 반복하더라도 품절 전환 시각을 구별한다.
    wise.updated_at = db.scalar(select(func.clock_timestamp()))
    db.flush()
    if apply:
        # DB 커밋 전에 기록한다. 롤백된 기록은 변경 시각이 달라 복원되지 않는다.
        path = STOCK_DIR / f"{wise.id}.json"
        path.parent.mkdir(parents=True, exist_ok=True)
        temporary = path.with_suffix(".tmp")
        temporary.write_text(
            json.dumps(
                {
                    "stock": previous,
                    "updated_at": wise.updated_at.astimezone(timezone.utc).isoformat(),
                }
            ),
            encoding="utf8",
        )
        temporary.replace(path)
    print(f"시연 와이즈테일 1.3kg 재고 {previous} → 0")


def restore_stock(db: Session) -> None:
    wise = option(db, WISE, "1.3kg")
    if wise.stock:
        return
    path = STOCK_DIR / f"{wise.id}.json"
    if not path.is_file():
        raise ValueError("품절 전 재고 기록이 없습니다. sold-out을 실행한 환경에서 복원하세요.")
    record = json.loads(path.read_text(encoding="utf8"))
    stock = record["stock"]
    changed_at = wise.updated_at.astimezone(timezone.utc).isoformat()
    if type(stock) is not int or stock <= 0 or record["updated_at"] != changed_at:
        raise ValueError("품절 기록과 현재 옵션이 일치하지 않아 복원을 중단합니다.")
    wise.stock = stock
    print(f"시연 와이즈테일 1.3kg 재고 0 → {stock}")


def reset(db: Session, *, shared: bool = False, reuse: bool = False) -> None:
    pet = demo_pet(db, shared=shared, reuse=reuse)
    orders = db.scalars(select(Order).where(Order.user_id == pet.user_id).with_for_update()).all()
    # 대본 마지막 주문과 정확히 일치하는 경우만 되돌린다.
    selected = resolve(shared=shared, reuse=reuse)
    salmon = food_option(db, selected[SALMON], "1kg")
    vest = option(db, selected[VEST], "M")
    expected = {(salmon.product_id, salmon.id, 1, 28000), (vest.product_id, vest.id, 1, 39000)}
    for order in orders:
        if order.idempotency_key in HISTORY.values():
            continue
        lines = db.scalars(
            select(OrderItem).where(OrderItem.order_id == order.id).with_for_update()
        ).all()
        actual = {(i.product_id, i.option_id, i.quantity, i.unit_price) for i in lines}
        if (
            len(lines) != 2
            or actual != expected
            or order.total != 67000
            or any(i.status != "new" for i in lines)
        ):
            raise ValueError("시연 외 주문 또는 처리 중인 주문이 있어 초기화를 중단합니다.")
        for line in lines:
            db.delete(line)
        db.flush()
        db.delete(order)
        salmon.stock += 1
        vest.stock += 1
    for allergy in db.scalars(select(PetAllergy).where(PetAllergy.pet_id == KONG)):
        if allergy.ingredient_code != "chicken" and not (
            allergy.ingredient_code is None and allergy.raw_name in ("닭", "닭고기")
        ):
            raise ValueError("시연 외 알레르기가 있어 초기화를 중단합니다.")
        db.delete(allergy)
    if not reuse:
        restore_stock(db)
    pet.chest_cm = 40
    pet.allergy_status = "none"
    # 프로필 변화 기능이 배포된 DB에서만 시연 기록을 정리한다.
    if inspect(db.connection()).has_table("pet_changes"):
        db.execute(
            text("DELETE FROM pet_changes WHERE pet_id = :pet_id"),
            {"pet_id": pet.id},
        )
    db.flush()


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument(
        "action", choices=("seed", "sold-out", "reset", "backup", "reuse", "restore", "verify")
    )
    parser.add_argument("--apply", action="store_true", help="생략하면 검증 후 롤백")
    parser.add_argument("--shared-target", help="공유 DB 호스트:포트/DB명")
    parser.add_argument("--allow-visible-products", action="store_true")
    parser.add_argument("--snapshot", help="홈 디렉터리에 보관하는 백업 이름")
    parser.add_argument("--isolated", action="store_true", help="일반 사용자의 접근 차단 확인")
    args = parser.parse_args()
    if args.action in ("backup", "reuse", "restore", "verify") and not args.snapshot:
        parser.error("--snapshot 백업 이름이 필요합니다.")
    if args.snapshot is not None:
        if not re.fullmatch(r"[a-zA-Z0-9_-]{1,64}", args.snapshot) or not args.shared_target:
            parser.error("백업 이름과 --shared-target을 확인하세요.")
        if args.action in ("seed", "sold-out"):
            parser.error("기존 상품 모드에서 seed와 sold-out은 지원하지 않습니다.")
        if args.action == "reuse" and args.apply and not args.isolated:
            parser.error("일반 사용자 접근 차단을 확인한 뒤 --isolated를 지정하세요.")
        path = backup.DIRECTORY / f"{args.snapshot}.json"
    shared = args.shared_target is not None
    if shared:
        url = engine.url
        if (
            not url.host
            or not url.database
            or args.shared_target != f"{url.host}:{url.port or 5432}/{url.database}"
            or set(url.query) - {"sslmode", "sslrootcert"}
            or os.getenv("PGHOSTADDR")
            or os.getenv("PGSERVICE")
        ):
            parser.error("공유 DB 대상 불일치 또는 지원하지 않는 연결 설정입니다.")
        if args.apply and args.action == "seed" and not args.allow_visible_products:
            parser.error("일반 사용자에게도 시연 상품이 노출됩니다. --allow-visible-products 필요")
    else:
        check_target(engine.url)
    import_models()
    with Session(engine) as db:
        if db.scalar(text("select current_database()")) != engine.url.database:
            raise ValueError("전용 DB가 아닙니다.")
        db.execute(text("SET LOCAL lock_timeout = '5s'"))
        db.execute(text("SELECT pg_advisory_xact_lock(55482, 371)"))
        if args.action == "backup":
            backup.backup(db, args.shared_target, path)
            print("원본 및 변경 계획 저장", path)
            return
        reuse = bool(args.snapshot)
        if reuse:
            state = backup.transition(db, args.shared_target, path, args.action)
            print("상품 상태", state)
            if args.action in ("verify", "restore"):
                if args.action == "restore":
                    if args.apply:
                        db.commit()
                        print("상품 원본 복구 완료")
                    else:
                        print("복구 모의 실행 완료. 저장하지 않았습니다.")
                return
        if args.action in ("seed", "reuse"):
            seed(db, datetime.now(KST), shared=shared, reuse=reuse)
        elif args.action == "sold-out":
            sold_out(db, shared=shared, apply=args.apply)
        else:
            reset(db, shared=shared, reuse=reuse)
        pet = demo_pet(db, shared=shared, reuse=reuse)
        print(f"콩이 {pet.chest_cm}cm / 알레르기 {pet.allergy_status}")
        for order in db.scalars(select(Order).where(Order.user_id == pet.user_id)):
            print(order.created_at, order.total, order.id)
        if args.apply:
            db.commit()
            print("시연 데이터 저장 완료")
        else:
            db.rollback()
            print("모의 실행 완료. 저장하지 않았습니다.")


if __name__ == "__main__":
    main()
