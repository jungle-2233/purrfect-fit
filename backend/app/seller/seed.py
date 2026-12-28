import os
from datetime import UTC, datetime, timedelta

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.auth.security import hash_password
from app.codes.seed import sync_codes
from app.core.db import engine, import_models
from app.orders.models import Order, OrderItem
from app.products.aliases import sync_aliases
from app.products.models import Product, ProductIngredient, ProductOption, ProductSize
from app.reviews.models import Review
from app.seller.models import (
    SellerAiInspection,
    SellerInquiry,
    SellerProductConfig,
    SellerReviewReply,
    SellerSpecCell,
    SellerStore,
)
from app.users.models import AuthIdentity, User

DEMO_SELLER_EMAIL = "seller@dogeye.co.kr"


def _ensure_demo_seller_identity(db: Session, seller_user: User) -> None:
    """환경변수 DEMO_SELLER_PASSWORD가 있을 때만 데모 판매자 로그인 수단을 멱등 생성한다."""
    demo_password = os.getenv("DEMO_SELLER_PASSWORD")
    if not demo_password:
        return
    existing = db.scalar(
        select(AuthIdentity.id).where(
            AuthIdentity.user_id == seller_user.id,
            AuthIdentity.provider == "email",
        )
    )
    if existing is None:
        db.add(
            AuthIdentity(
                user_id=seller_user.id,
                provider="email",
                provider_subject=None,
                password_hash=hash_password(demo_password),
            )
        )
        db.flush()


def _get_or_create_user(db: Session, email: str, display_name: str) -> User:
    existing = db.scalar(select(User).where(func.lower(User.email) == email.lower()))
    if existing is not None:
        return existing
    user = User(email=email, display_name=display_name)
    db.add(user)
    db.flush()
    return user


def _get_or_create_demo_seller_user(db: Session) -> tuple[User, SellerStore | None]:
    existing_user = db.scalar(
        select(User).where(func.lower(User.email) == DEMO_SELLER_EMAIL.lower())
    )
    if existing_user is not None:
        existing_store = db.scalar(
            select(SellerStore).where(SellerStore.user_id == existing_user.id)
        )
        if existing_store is None:
            raise RuntimeError(
                f"데모 이메일({DEMO_SELLER_EMAIL})이 이미 일반 계정으로 가입되어 있어 "
                "판매자 스토어를 연결할 수 없습니다."
            )
        return existing_user, existing_store

    user = User(email=DEMO_SELLER_EMAIL, display_name="이렇개딱맞냥 판매자")
    db.add(user)
    db.flush()
    return user, None


def ensure_seller_seed(db: Session) -> None:
    """판매자센터 데모용 초기 데이터를 멱등하게 적재한다."""
    # 단독 실행 시에도 후기의 외래 키가 참조하는 pets 등을 등록한다.
    import_models()
    sync_codes(db)
    sync_aliases(db)

    seller_user, existing_store = _get_or_create_demo_seller_user(db)
    if existing_store is not None:
        _ensure_demo_seller_identity(db, seller_user)
        db.flush()
        return

    _ensure_demo_seller_identity(db, seller_user)

    if db.scalar(select(SellerStore.id).limit(1)) is not None:
        db.flush()
        return

    now = datetime.now(UTC)

    buyer_1 = _get_or_create_user(db, "momo.mom@example.com", "모모 보호자")
    buyer_2 = _get_or_create_user(db, "bambi.dad@example.com", "밤비 보호자")
    buyer_3 = _get_or_create_user(db, "kong.family@example.com", "콩이 가족")

    store = SellerStore(user_id=seller_user.id, store_name="이렇개딱맞냥 공식 스토어")
    db.add(store)
    db.flush()

    default_shipping = {
        "shippingFee": 3000,
        "freeThreshold": 50000,
        "courier": "CJ대한통운",
        "returnFee": 3000,
        "exchangeFee": 6000,
        "returnNotice": (
            "상품 수령 후 7일 이내 단순변심 반품/교환이 가능합니다 "
            "(단, 착용/오염으로 상품 가치가 훼손된 경우 제외)."
        ),
    }

    # 1. 의류 (검수 대기 + AI 이상 셀 + 배 길이 누락)
    vest = Product(
        name="포근 누빔 플리스 베스트",
        brand="도그아이",
        category="clothes",
        price=34000,
        s3_key="products/vest/main.png",
        raw_ingredients=None,
        raw_materials="겉감 폴리에스터 100%, 안감 오가닉 코튼 100%",
        tags=[],
        description=[
            {"type": "text", "text": "가볍고 따뜻한 누빔 베스트입니다."},
            {"type": "image", "s3_key": "products/vest/detail.png"},
        ],
        is_stretchy=False,
        size_measure_type="garment",
        is_active=False,
    )
    # 2. 하네스 (정상 판매중)
    harness = Product(
        name="베일리 소프트 에어 하네스",
        brand="베일리펫",
        category="outdoor",
        price=29000,
        s3_key="products/baileypet/main.png",
        raw_ingredients=None,
        raw_materials="에어메쉬 폴리에스터, 3M 리플렉터 웨빙",
        tags=["walking", "breathable_mesh"],
        description=[
            {"type": "text", "text": "목 압박이 적은 H형 에어 하네스입니다."},
            {"type": "image", "s3_key": "products/baileypet/detail.png"},
        ],
        is_stretchy=True,
        size_measure_type="body",
        is_active=True,
    )
    # 3. 사료 (정상 판매중)
    food = Product(
        name="뽀시래기 연어&고구마 그레인프리 사료 1.5kg",
        brand="뽀시래기",
        category="food",
        price=42000,
        s3_key="products/pposiraegi/main.png",
        raw_ingredients="연어 45%, 고구마 28%, 완두콩, 연어오일, 비타민믹스",
        raw_materials=None,
        tags=["grain_free"],
        description=[
            {"type": "text", "text": "단일 동물성 단백질 연어 기반의 데일리 사료입니다."},
            {"type": "image", "s3_key": "products/pposiraegi/detail.png"},
        ],
        is_stretchy=None,
        size_measure_type=None,
        is_active=True,
    )
    # 4. 간식 (정상 판매중, 우유 원료 문의 존재)
    snack = Product(
        name="조공 닭가슴살 동결건조 트릿 120g",
        brand="조공",
        category="snack",
        price=18500,
        s3_key="products/jogong/main.png",
        raw_ingredients="국내산 닭가슴살 99%, 유산균 발효물(원료 출처 확인중)",
        raw_materials=None,
        tags=["freeze_dried", "high_protein", "training_treat"],
        description=[
            {"type": "text", "text": "신선한 국내산 닭가슴살을 그대로 동결건조했습니다."},
            {"type": "image", "s3_key": "products/jogong/detail.png"},
        ],
        is_stretchy=None,
        size_measure_type=None,
        is_active=True,
    )

    db.add_all([vest, harness, food, snack])
    db.flush()

    db.add_all(
        [
            SellerProductConfig(
                product_id=vest.id,
                store_id=store.id,
                sale_status="pending_review",
                category_detail="패딩/아우터",
                published_spec_version=1,
                ai_extract_status="needs_review",
                search_keywords=["강아지조끼", "누빔베스트", "겨울패딩", "가을겨울"],
                notice_info={
                    "material": "겉감 폴리에스터 100%, 안감 면 100%",
                    "origin": "대한민국",
                    "manufacturer": "(주)도그아이",
                    "careMethod": "미온수 손세탁 권장, 건조기 사용 금지",
                },
                shipping_policy=default_shipping,
            ),
            SellerProductConfig(
                product_id=harness.id,
                store_id=store.id,
                sale_status="on_sale",
                category_detail="H형 하네스",
                published_spec_version=2,
                ai_extract_status="verified",
                search_keywords=["강아지하네스", "에어메쉬", "목줄", "산책용", "숨쉬는메쉬"],
                notice_info={
                    "material": "에어메쉬 폴리에스터, POM 버클",
                    "origin": "대한민국",
                    "manufacturer": "베일리펫",
                    "careMethod": "중성세제 손세탁 후 그늘 건조",
                },
                shipping_policy=default_shipping,
            ),
            SellerProductConfig(
                product_id=food.id,
                store_id=store.id,
                sale_status="on_sale",
                category_detail="전연령 건식사료",
                published_spec_version=1,
                ai_extract_status="verified",
                search_keywords=["연어사료", "그레인프리", "피부사료"],
                notice_info={
                    "origin": "대한민국",
                    "manufacturer": "뽀시래기 펫푸드",
                    "expirationDate": "제조일로부터 18개월",
                    "storageMethod": "직사광선을 피하고 서늘한 곳에 밀봉 보관",
                },
                shipping_policy=default_shipping,
            ),
            SellerProductConfig(
                product_id=snack.id,
                store_id=store.id,
                sale_status="on_sale",
                category_detail="동결건조 간식",
                published_spec_version=1,
                ai_extract_status="verified",
                search_keywords=["닭가슴살트릿", "동결건조", "훈련간식"],
                notice_info={
                    "origin": "대한민국",
                    "manufacturer": "(주)조공",
                    "expirationDate": "제조일로부터 12개월",
                    "storageMethod": "개봉 후 지퍼백 밀봉, 실온 서늘한 곳 보관",
                },
                shipping_policy=default_shipping,
            ),
        ]
    )

    # 사이즈 & 옵션
    vest_s = ProductSize(
        product_id=vest.id,
        size_label="S",
        neck_cm=24.0,
        chest_cm=36.0,
        back_cm=25.0,
        sort_order=1,
    )
    vest_m = ProductSize(
        product_id=vest.id,
        size_label="M",
        neck_cm=27.0,
        chest_cm=38.0,
        back_cm=29.0,
        sort_order=2,
    )
    vest_l = ProductSize(
        product_id=vest.id,
        size_label="L",
        neck_cm=31.0,
        chest_cm=45.0,
        back_cm=34.0,
        sort_order=3,
    )

    harness_s = ProductSize(
        product_id=harness.id,
        size_label="S",
        neck_cm=23.0,
        chest_cm=35.0,
        back_cm=None,
        sort_order=1,
    )
    harness_m = ProductSize(
        product_id=harness.id,
        size_label="M",
        neck_cm=28.0,
        chest_cm=42.0,
        back_cm=None,
        sort_order=2,
    )
    db.add_all([vest_s, vest_m, vest_l, harness_s, harness_m])
    db.flush()

    vest_opt_s = ProductOption(
        product_id=vest.id,
        size_id=vest_s.id,
        name="오트밀 / S",
        extra_price=0,
        stock=18,
        sort_order=1,
    )
    vest_opt_m = ProductOption(
        product_id=vest.id,
        size_id=vest_m.id,
        name="오트밀 / M",
        extra_price=0,
        stock=12,
        sort_order=2,
    )
    vest_opt_l = ProductOption(
        product_id=vest.id,
        size_id=vest_l.id,
        name="오트밀 / L",
        extra_price=2000,
        stock=7,
        sort_order=3,
    )
    harness_opt_s = ProductOption(
        product_id=harness.id,
        size_id=harness_s.id,
        name="스카이블루 / S",
        extra_price=0,
        stock=25,
        sort_order=1,
    )
    harness_opt_m = ProductOption(
        product_id=harness.id,
        size_id=harness_m.id,
        name="스카이블루 / M",
        extra_price=0,
        stock=16,
        sort_order=2,
    )
    food_opt = ProductOption(
        product_id=food.id,
        size_id=None,
        name="1.5kg 단일 상품",
        extra_price=0,
        stock=40,
        sort_order=1,
    )
    snack_opt = ProductOption(
        product_id=snack.id,
        size_id=None,
        name="120g 단일 상품",
        extra_price=0,
        stock=52,
        sort_order=1,
    )
    db.add_all(
        [vest_opt_s, vest_opt_m, vest_opt_l, harness_opt_s, harness_opt_m, food_opt, snack_opt]
    )
    db.flush()

    # 원료
    db.add_all(
        [
            ProductIngredient(product_id=food.id, ingredient_code="salmon", raw_name="연어"),
            ProductIngredient(
                product_id=food.id, ingredient_code="sweet_potato", raw_name="고구마"
            ),
            ProductIngredient(product_id=snack.id, ingredient_code="chicken", raw_name="닭가슴살"),
        ]
    )

    # AI Draft Spec Cells
    db.add_all(
        [
            SellerSpecCell(
                product_id=vest.id,
                size_label="S",
                measure_key="chest_cm",
                extracted_value="36",
                confirmed_value="36",
                confidence=0.97,
                cell_status="verified",
                measure_basis="circumference",
                is_published_synced=True,
            ),
            SellerSpecCell(
                product_id=vest.id,
                size_label="M",
                measure_key="chest_cm",
                extracted_value="36",
                confirmed_value=None,
                confidence=0.81,
                cell_status="pending_anomaly",
                anomaly_reason="단면 18×2=36 ≠ 38 (공식 치수 38과 불일치)",
                crop_ref="/catalog/vest.png",
                measure_basis="single_x2",
                is_published_synced=False,
            ),
            SellerSpecCell(
                product_id=vest.id,
                size_label="M",
                measure_key="sleeve_cm",
                extracted_value=None,
                confirmed_value=None,
                confidence=0.38,
                cell_status="pending_low_confidence",
                anomaly_reason="소매 길이 수치 미기재(누락) — 판매자 확인 필요",
                crop_ref="/catalog/vest.png",
                measure_basis="unknown",
                is_published_synced=False,
            ),
            SellerSpecCell(
                product_id=vest.id,
                size_label="L",
                measure_key="chest_cm",
                extracted_value="45",
                confirmed_value="45",
                confidence=0.95,
                cell_status="verified",
                measure_basis="circumference",
                is_published_synced=True,
            ),
            SellerSpecCell(
                product_id=harness.id,
                size_label="S",
                measure_key="chest_cm",
                extracted_value="35",
                confirmed_value="35",
                confidence=0.98,
                cell_status="verified",
                measure_basis="circumference",
                is_published_synced=True,
            ),
            SellerSpecCell(
                product_id=harness.id,
                size_label="M",
                measure_key="chest_cm",
                extracted_value="42",
                confirmed_value="42",
                confidence=0.98,
                cell_status="verified",
                measure_basis="circumference",
                is_published_synced=True,
            ),
        ]
    )

    # 주문 (new / preparing / shipping / delivered)
    order_new_1 = Order(
        user_id=buyer_1.id,
        subtotal=34000,
        shipping=3000,
        total=37000,
        recipient_name="김모모",
        phone="010-2345-6789",
        postal_code="06236",
        address="서울 강남구 테헤란로 142",
        address_detail="101동 802호",
        delivery_request="문 앞에 놓아주세요",
        payment_method="카카오페이",
    )
    order_new_2 = Order(
        user_id=buyer_2.id,
        subtotal=42000,
        shipping=3000,
        total=45000,
        recipient_name="박밤비",
        phone="010-3456-7890",
        postal_code="04032",
        address="서울 마포구 양화로 81",
        address_detail="302호",
        delivery_request="배송 전 연락 부탁드려요",
        payment_method="신용카드",
    )
    order_prep = Order(
        user_id=buyer_3.id,
        subtotal=29000,
        shipping=3000,
        total=32000,
        recipient_name="이콩이",
        phone="010-4567-8901",
        postal_code="13494",
        address="경기 성남시 분당구 판교역로 235",
        address_detail="5층",
        delivery_request=None,
        payment_method="네이버페이",
    )
    order_ship = Order(
        user_id=buyer_1.id,
        subtotal=55500,
        shipping=0,
        total=55500,
        recipient_name="김모모",
        phone="010-2345-6789",
        postal_code="06236",
        address="서울 강남구 테헤란로 142",
        address_detail="101동 802호",
        delivery_request="경비실 보관",
        payment_method="카카오페이",
    )
    order_deliv = Order(
        user_id=buyer_2.id,
        subtotal=34000,
        shipping=3000,
        total=37000,
        recipient_name="박밤비",
        phone="010-3456-7890",
        postal_code="04032",
        address="서울 마포구 양화로 81",
        address_detail="302호",
        delivery_request=None,
        payment_method="토스페이",
    )
    db.add_all([order_new_1, order_new_2, order_prep, order_ship, order_deliv])
    db.flush()

    item_new_1 = OrderItem(
        order_id=order_new_1.id,
        product_id=vest.id,
        option_id=vest_opt_m.id,
        name=vest.name,
        option=vest_opt_m.name,
        quantity=1,
        unit_price=vest.price,
        status="new",
    )
    item_new_2 = OrderItem(
        order_id=order_new_2.id,
        product_id=food.id,
        option_id=food_opt.id,
        name=food.name,
        option=food_opt.name,
        quantity=1,
        unit_price=food.price,
        status="new",
    )
    item_prep = OrderItem(
        order_id=order_prep.id,
        product_id=harness.id,
        option_id=harness_opt_s.id,
        name=harness.name,
        option=harness_opt_s.name,
        quantity=1,
        unit_price=harness.price,
        status="preparing",
        confirmed_at=now - timedelta(hours=4),
    )
    item_ship_1 = OrderItem(
        order_id=order_ship.id,
        product_id=snack.id,
        option_id=snack_opt.id,
        name=snack.name,
        option=snack_opt.name,
        quantity=3,
        unit_price=snack.price,
        status="shipping",
        carrier="CJ대한통운",
        tracking_number="684512903412",
        confirmed_at=now - timedelta(days=1, hours=3),
        shipped_at=now - timedelta(hours=18),
    )
    item_deliv = OrderItem(
        order_id=order_deliv.id,
        product_id=vest.id,
        option_id=vest_opt_s.id,
        name=vest.name,
        option=vest_opt_s.name,
        quantity=1,
        unit_price=vest.price,
        status="delivered",
        carrier="한진택배",
        tracking_number="412908771234",
        confirmed_at=now - timedelta(days=3),
        shipped_at=now - timedelta(days=2, hours=12),
        delivered_at=now - timedelta(days=1),
    )
    db.add_all([item_new_1, item_new_2, item_prep, item_ship_1, item_deliv])
    db.flush()

    # Q&A 클러스터 및 AI 자동응답
    db.add_all(
        [
            SellerInquiry(
                product_id=vest.id,
                cluster_key="vest_m_sleeve_missing",
                inquiry_type="size_missing",
                target_field="sleeve_cm",
                size_label="M",
                question_text=(
                    "M사이즈 소매 길이가 사이즈표에 안 적혀 있는데 몇 cm인가요?"
                ),
                buyer_label="두부 보호자",
                status="pending_seller",
                waiting_pet_count=3,
            ),
            SellerInquiry(
                product_id=vest.id,
                cluster_key="vest_m_sleeve_missing",
                inquiry_type="size_missing",
                target_field="sleeve_cm",
                size_label="M",
                question_text="포근 누빔 베스트 M 암홀·소매 기장 실측 알 수 있을까요?",
                buyer_label="하루 엄마",
                status="pending_seller",
                waiting_pet_count=2,
            ),
            SellerInquiry(
                product_id=snack.id,
                cluster_key="snack_milk_allergy",
                inquiry_type="ingredient_source",
                target_field="milk",
                size_label=None,
                question_text=(
                    "우유 알레르기가 심한 아이인데, 유산균 발효물에 유당/우유 성분이 포함되나요?"
                ),
                buyer_label="초코 보호자",
                status="pending_seller",
                ingredient_confirm_status="pending_review",
                waiting_pet_count=4,
            ),
            SellerInquiry(
                product_id=snack.id,
                cluster_key="snack_milk_allergy",
                inquiry_type="ingredient_source",
                target_field="milk",
                size_label=None,
                question_text="락토프리 유산균인지 우유 유래인지 확인 부탁드립니다.",
                buyer_label="보리 아빠",
                status="pending_seller",
                ingredient_confirm_status="pending_review",
                waiting_pet_count=2,
            ),
            SellerInquiry(
                product_id=vest.id,
                cluster_key="vest_m_chest_basis",
                inquiry_type="measure_basis",
                target_field="chest_cm",
                size_label="M",
                question_text="M사이즈 가슴둘레 38cm가 옷을 편 단면×2 기준인가요, 실제 둘레인가요?",
                buyer_label="몽이 누나",
                status="pending_seller",
                waiting_pet_count=3,
            ),
            SellerInquiry(
                product_id=harness.id,
                cluster_key="harness_washing",
                inquiry_type="general",
                target_field=None,
                size_label=None,
                question_text="세탁기 돌려도 괜찮을까요?",
                buyer_label="루이 가족",
                status="ai_answered",
                ai_answer="상품 고시정보 기준 중성세제 손세탁 후 그늘 건조를 권장합니다.",
                evidence_source="상품 고시정보(careMethod) 및 상세설명",
                answered_at=now - timedelta(hours=3),
            ),
            SellerInquiry(
                product_id=food.id,
                cluster_key="food_grain_free",
                inquiry_type="ingredient_source",
                target_field="wheat",
                size_label=None,
                question_text="밀이나 옥수수 성분이 전혀 없는 그레인프리 사료가 맞나요?",
                buyer_label="코코 엄마",
                status="ai_answered",
                ai_answer=(
                    "네, 연어 45%와 고구마 28% 기반의 그레인프리 레시피로 "
                    "밀 성분은 포함되지 않습니다."
                ),
                evidence_source="등록 원재료표(raw_ingredients) 및 ProductIngredient 검증",
                ingredient_confirm_status="confirmed_excluded",
                answered_at=now - timedelta(hours=5),
            ),
        ]
    )

    # AI 검수 및 실착 치수 보정 제안
    db.add_all(
        [
            SellerAiInspection(
                product_id=vest.id,
                inspection_type="ai_extract",
                target_field="sleeve_cm",
                size_label="M",
                current_value=None,
                proposed_value="13.5",
                crop_ref="/catalog/vest.png",
                evidence_summary=(
                    "상세 이미지 하단 사이즈표 OCR 추출(신뢰도 64%) — "
                    "M 소매 길이 13.5cm 반영 전 확인"
                ),
                status="pending",
            ),
            SellerAiInspection(
                product_id=vest.id,
                inspection_type="fit_correction",
                target_field="chest_cm",
                size_label="M",
                current_value="38",
                proposed_value="36",
                crop_ref="/catalog/vest.png",
                evidence_summary=(
                    "M사이즈 구매 후기 3건 이상에서 '작음/타이트' 피드백 + "
                    "단면 18×2=36cm 대조"
                ),
                status="pending",
            ),
            SellerAiInspection(
                product_id=harness.id,
                inspection_type="fit_correction",
                target_field="neck_cm",
                size_label="S",
                current_value="23",
                proposed_value="24.5",
                crop_ref="/home/prod-baileypet.png",
                evidence_summary="S사이즈 착용 후기 기준 목둘레 여유가 1.5cm 더 넉넉하게 실측됨",
                status="pending",
            ),
        ]
    )

    # 리뷰 (포근 누빔 베스트 반복 핏 이슈 포함)
    replied_review = Review(
        product_id=vest.id,
        user_id=buyer_3.id,
        source="collected",
        answers={"size": "small"},
        rating=4,
        content="예쁘고 따뜻한데 M사이즈 표기(38cm)보다 실착이 작게 느껴집니다.",
        breed="poodle",
        weight_kg=4.5,
        chest_cm=36.5,
        size_label="M",
        created_at=now - timedelta(days=1),
        updated_at=now - timedelta(days=1),
    )
    db.add_all(
        [
            Review(
                product_id=vest.id,
                order_item_id=item_deliv.id,
                user_id=buyer_2.id,
                source="form",
                answers={"size": "small"},
                rating=4,
                content=(
                    "디자인은 예쁜데 가슴둘레 36cm인 아이에게 M이 생각보다 딱 맞아요. "
                    "한 치수 크게 추천합니다."
                ),
                breed="maltipoo",
                weight_kg=4.3,
                chest_cm=36.0,
                size_label="M",
            ),
            Review(
                product_id=vest.id,
                user_id=buyer_1.id,
                source="form",
                answers={"size": "small"},
                rating=3,
                content="가슴 부분이 살짝 타이트해서 벨크로 끝쪽에 겨우 채웠어요.",
                breed="bichon",
                weight_kg=4.8,
                chest_cm=37.0,
                size_label="M",
            ),
            replied_review,
            Review(
                product_id=harness.id,
                user_id=buyer_3.id,
                source="form",
                answers={"size": "just_right"},
                rating=5,
                content="메쉬가 부드럽고 목이 안 졸려서 산책할 때 훨씬 편해해요.",
                breed="pomeranian",
                weight_kg=3.1,
                chest_cm=33.0,
                size_label="S",
            ),
            Review(
                product_id=food.id,
                user_id=buyer_2.id,
                source="form",
                answers={"appetite": "well"},
                rating=5,
                content="연어 사료로 바꾸고 눈물 자국이 많이 줄었어요. 기호성도 좋습니다.",
                breed="maltese",
                weight_kg=3.4,
                chest_cm=32.0,
                size_label=None,
            ),
        ]
    )
    db.flush()
    db.add(
        SellerReviewReply(
            review_id=replied_review.id,
            reply="소중한 실착 피드백 감사합니다. M사이즈 가슴둘레 실측 재검수 중입니다!",
            created_at=now - timedelta(hours=10),
            updated_at=now - timedelta(hours=10),
        )
    )

    db.commit()


if __name__ == "__main__":
    with Session(engine) as session:
        ensure_seller_seed(session)
    print("판매자센터 시드 데이터를 반영했습니다.")
    if not os.getenv("DEMO_SELLER_PASSWORD"):
        print(
            "안내: DEMO_SELLER_PASSWORD가 비어 있어 데모 판매자 로그인 비밀번호는 "
            "생성/변경하지 않았습니다."
        )
