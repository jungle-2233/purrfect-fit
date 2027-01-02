"""판매자가 새 상품을 등록하고, 판매 상태와 재고를 고친다."""

from uuid import UUID

from fastapi import HTTPException
from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.codes.models import CommonCode
from app.core import storage
from app.core.images import Image
from app.products.label_checks import EDIBLE
from app.products.models import IngredientAlias, Product, ProductIngredient, ProductOption
from app.products.service import check_ingredient_codes, read_with_saved_aliases
from app.products.size_checks import CLOTHES
from app.seller.models import SellerProductConfig, SellerStore
from app.seller.product_features import check_features
from app.seller.product_photos import ProductForm
from app.seller.product_schemas import ProductCreate, ProductCreated, StockUpdate
from app.seller.product_sizes import SHOES, save_sizes, size_statuses


def create_product(db: Session, user_id: UUID, form: ProductForm) -> ProductCreated:
    data, cover, details = form
    store_id = _store_id(db, user_id)
    if (saved := _already_sent(db, store_id, data.product_id)) is not None:
        return saved
    _check(db, data)
    db.commit()  # 파일을 저장하는 동안 DB 연결을 붙잡지 않는다

    keys: list[str] = []
    try:
        for photo in (cover, *details):
            keys.append(_save_photo(data.product_id, photo))
        _add(db, store_id, data, keys)
        db.commit()
    except Exception as error:
        db.rollback()
        for key in keys:
            storage.delete_image(key)
        # 같은 상품이 동시에 두 번 온 경우. 먼저 저장된 상품을 돌려준다
        if isinstance(error, IntegrityError):
            saved = _already_sent(db, store_id, data.product_id)
            if saved is not None:
                return saved
        raise
    return _created(db, data.product_id)


def set_sale_status(db: Session, user_id: UUID, product_id: UUID, sale_status: str) -> None:
    config = db.scalar(
        select(SellerProductConfig).where(
            SellerProductConfig.product_id == product_id,
            SellerProductConfig.store_id == _store_id(db, user_id),
        )
    )
    if config is None:
        raise HTTPException(404, "상품을 찾을 수 없습니다.")
    config.sale_status = sale_status
    db.commit()


def set_stock(
    db: Session, user_id: UUID, product_id: UUID, option_id: UUID, data: StockUpdate
) -> None:
    option = db.scalar(
        select(ProductOption)
        .join(SellerProductConfig, SellerProductConfig.product_id == ProductOption.product_id)
        .where(
            ProductOption.id == option_id,
            ProductOption.product_id == product_id,
            ProductOption.is_active,
            SellerProductConfig.store_id == _store_id(db, user_id),
        )
        .with_for_update(of=ProductOption)  # 주문이 재고를 빼는 것과 겹치지 않게 한다
    )
    if option is None:
        raise HTTPException(404, "옵션을 찾을 수 없습니다.")
    if option.stock != data.seen_stock:
        raise HTTPException(
            409, f"그사이 재고가 {option.stock}개로 바뀌었어요. 확인하고 다시 저장해 주세요."
        )
    option.stock = data.stock
    db.commit()


def _add(db: Session, store_id: UUID, data: ProductCreate, keys: list[str]) -> None:
    product = Product(
        id=data.product_id,
        name=data.name,
        brand=data.brand,
        category=data.category,
        price=data.price,
        s3_key=keys[0],
        raw_ingredients=data.raw_ingredients or None,
        tags=[SHOES, *data.tags] if data.is_shoes else data.tags,
        is_stretchy=data.is_stretchy,
        description=[{"type": "image", "s3_key": key} for key in keys[1:]] or None,
    )
    db.add(product)
    db.flush()
    options = [
        ProductOption(product_id=product.id, name=row.name, stock=row.stock, sort_order=order)
        for order, row in enumerate(data.options)
    ]
    db.add_all(options)
    db.add(
        SellerProductConfig(
            product_id=product.id,
            store_id=store_id,
            sale_status=data.sale_status,
            search_keywords=list(dict.fromkeys(data.search_keywords)),
        )
    )
    db.flush()
    if data.sizes is not None:
        save_sizes(db, product, options, data.sizes)
    # 사전이 비어 있으면 모든 원료가 "모름"이 되므로 나누지 않는다. 원문은 남는다
    if data.raw_ingredients and db.scalar(select(IngredientAlias.alias).limit(1)):
        rows = read_with_saved_aliases(db, data.raw_ingredients)
        check_ingredient_codes(db, {row.ingredient_code for row in rows if row.ingredient_code})
        db.add_all(ProductIngredient(product_id=product.id, **row._asdict()) for row in rows)


def _check(db: Session, data: ProductCreate) -> None:
    if db.get(CommonCode, ("CATEGORY", data.category)) is None:
        raise HTTPException(422, "없는 카테고리입니다.")
    if data.sizes is not None and data.category != CLOTHES:
        raise HTTPException(422, "옷만 사이즈를 적을 수 있습니다.")
    if data.is_shoes and data.category != CLOTHES:
        raise HTTPException(422, "신발은 의류·패션으로만 등록할 수 있습니다.")
    if data.raw_ingredients and data.category not in EDIBLE:
        raise HTTPException(422, "먹는 상품만 원료를 적을 수 있습니다.")
    check_features(data)


def _save_photo(product_id: UUID, photo: Image) -> str:
    return storage.save_image(f"products/{product_id}", photo)


def _store_id(db: Session, user_id: UUID) -> UUID:
    store_id = db.scalar(select(SellerStore.id).where(SellerStore.user_id == user_id))
    if store_id is None:
        raise HTTPException(403, "판매자 권한이 필요한 페이지입니다.")
    return store_id


def _already_sent(db: Session, store_id: UUID, product_id: UUID) -> ProductCreated | None:
    if db.get(Product, product_id) is None:
        return None
    owner = select(SellerProductConfig.store_id).where(SellerProductConfig.product_id == product_id)
    if db.scalar(owner) != store_id:
        raise HTTPException(409, "이미 있는 상품 번호입니다.")
    return _created(db, product_id)


def _created(db: Session, product_id: UUID) -> ProductCreated:
    product = db.get_one(Product, product_id)
    status = size_statuses(db, [product]).get(product_id)
    return ProductCreated(product_id=product_id, size_status=status[0] if status else None)
