from collections.abc import Collection
from uuid import UUID

from sqlalchemy import Text, and_, case, column, delete, func, or_, select, update
from sqlalchemy.orm import Session, load_only

from app.codes.models import CommonCode
from app.core.images import build_public_image_url
from app.products.ingredients import ReadIngredient, read_ingredients, split_ingredients
from app.products.models import (
    IngredientAlias,
    Product,
    ProductIngredient,
    ProductOption,
    ProductSize,
)
from app.products.schemas import ImageBlock, ProductDetail, ProductPage, ProductSort, ProductSummary
from app.products.tags import SEARCH_ALIASES
from app.reviews.service import ReviewStats, review_stats
from app.seller.models import SellerAiInspection, SellerProductConfig

PAGE_SIZE = 20
LABEL_FIELD = "raw_ingredients"  # seller_ai_inspections.target_field에 적는 값


def _visible_products():
    in_stock = (
        select(ProductOption.id)
        .where(
            ProductOption.product_id == Product.id,
            ProductOption.is_active,
            ProductOption.stock > 0,
        )
        .exists()
    )
    status = SellerProductConfig.sale_status
    sold_out = or_(status.is_not_distinct_from("sold_out"), ~in_stock)
    return (
        select(Product, sold_out.label("is_sold_out"))
        .outerjoin(SellerProductConfig, SellerProductConfig.product_id == Product.id)
        .where(Product.is_active, or_(status.is_(None), status != "pending_review"))
    )


def search_candidate_products(
    db: Session,
    *,
    category: str | None,
    query: str = "",
    budget: int | None = None,
    required_tags: Collection[str] = (),
    exact_aliases: Collection[str] = (),
) -> list[UUID]:
    """검색어, 필수 태그 전체, 기본가 상한을 만족하는 모든 후보 ID를 조회한다."""
    stmt = _matching_products(query, exact_aliases=exact_aliases).with_only_columns(Product.id)
    if category is not None:
        stmt = stmt.where(Product.category == category)
    if budget is not None:
        stmt = stmt.where(Product.price <= budget)
    if required_tags:
        stmt = stmt.where(Product.tags.contains(list(required_tags)))
    return list(db.scalars(stmt))


def _summary(product: Product, is_sold_out: bool, stats: ReviewStats) -> ProductSummary:
    return ProductSummary(
        product_id=product.id,
        name=product.name,
        brand=product.brand,
        category=product.category,
        price=product.price,
        image_url=build_public_image_url(product.s3_key),
        is_sold_out=is_sold_out,
        review_count=stats.count,
        rating_average=stats.rating_average,
    )


def _matching_products(query: str, *, exact_aliases: Collection[str] = ()):
    stmt = _visible_products()
    terms = query.split()
    if not terms:
        return stmt

    # 각 단어가 상품명, 브랜드, 개별 태그 중 하나에 포함되어야 한다.
    # 배열 이외의 값도 상품명과 브랜드로는 검색할 수 있어야 한다.
    tag_array = case(
        (func.jsonb_typeof(Product.tags) == "array", Product.tags), else_=func.jsonb_build_array()
    )
    tags = func.jsonb_array_elements_text(tag_array).table_valued(column("value", Text))
    matching_terms = []
    for term in terms:
        matching_codes = select(CommonCode.code).where(
            CommonCode.group_code == "PRODUCT_TAG", CommonCode.name.icontains(term, autoescape=True)
        )
        tag_match = (
            select(1)
            .select_from(tags)
            .where(
                or_(
                    tags.c.value.in_(matching_codes),
                    # 전환 전 한글 태그도 조회하되 영문 코드 자체로는 검색하지 않는다.
                    tags.c.value.bool_op("~")("[가-힣]")
                    & tags.c.value.icontains(term, autoescape=True),
                )
            )
        )
        aliases = [
            SellerProductConfig.search_keywords.contains([name])
            for name in SEARCH_ALIASES
            if term in name
        ]
        matching_terms.append(
            or_(
                Product.name.icontains(term, autoescape=True),
                Product.brand.icontains(term, autoescape=True),
                tag_match.exists(),
                *aliases,
            )
        )
    phrase = " ".join(terms)
    if phrase in exact_aliases:
        return stmt.where(or_(
            and_(*matching_terms),
            SellerProductConfig.search_keywords.contains([phrase]),
        ))
    return stmt.where(*matching_terms)


def list_products(
    db: Session, page: int, query: str, category: str, sort: ProductSort
) -> ProductPage:
    stmt = _matching_products(query)
    if category:
        stmt = stmt.where(Product.category == category)
    total = db.scalar(stmt.with_only_columns(func.count(Product.id))) or 0
    order = {
        "latest": Product.created_at.desc(),
        "priceAsc": Product.price.asc(),
        "priceDesc": Product.price.desc(),
    }[sort]
    items = []
    offset = (page - 1) * PAGE_SIZE
    if offset < total:
        # 목록에서는 상세 설명과 원료 등 큰 필드를 읽지 않는다.
        fields = load_only(
            Product.id, Product.name, Product.brand, Product.category, Product.price, Product.s3_key
        )
        rows = db.execute(
            stmt.options(fields).order_by(order, Product.id).offset(offset).limit(PAGE_SIZE)
        ).all()
        # 카드마다 따로 세지 않게 이 페이지의 후기 개수와 평균 별점을 한 번에 센다
        stats = review_stats(db, [product.id for product, _ in rows])
        items = [_summary(product, sold_out, stats[product.id]) for product, sold_out in rows]
    return ProductPage(items=items, total=total, page=page, page_size=PAGE_SIZE)


def get_product(db: Session, product_id: UUID) -> ProductDetail | None:
    row = db.execute(_visible_products().where(Product.id == product_id)).one_or_none()
    if row is None:
        return None
    product, sold_out = row
    sizes = (
        db.execute(
            select(
                ProductSize.id.label("size_id"),
                ProductSize.size_label,
                ProductSize.neck_min_cm,
                ProductSize.neck_cm,
                ProductSize.chest_min_cm,
                ProductSize.chest_cm,
                ProductSize.back_min_cm,
                ProductSize.back_cm,
                ProductSize.sleeve_cm,
                ProductSize.width_cm,
            )
            .where(ProductSize.product_id == product_id)
            .order_by(ProductSize.sort_order, ProductSize.id)
        )
        .mappings()
        .all()
    )
    options = (
        db.execute(
            select(
                ProductOption.id.label("option_id"),
                ProductOption.size_id,
                ProductOption.name,
                ProductOption.extra_price,
                ProductOption.stock,
            )
            .where(ProductOption.product_id == product_id, ProductOption.is_active)
            .order_by(ProductOption.sort_order, ProductOption.id)
        )
        .mappings()
        .all()
    )
    ingredients = db.scalars(
        select(ProductIngredient)
        .where(ProductIngredient.product_id == product_id)
        .order_by(ProductIngredient.id)
    ).all()
    description = None
    if product.description is not None:
        description = []
        for block in product.description:
            if block["type"] != "image":
                description.append(block)
                continue
            # 객체 키가 잘못된 사진만 건너뛰고 나머지 설명은 순서대로 보여 준다.
            key = block.get("s3_key")
            if isinstance(key, str) and key.strip():
                description.append(ImageBlock(type="image", image_url=build_public_image_url(key)))
    return ProductDetail(
        **_summary(product, sold_out, review_stats(db, [product.id])[product.id]).model_dump(),
        sizes=sizes,
        options=options,
        ingredients=ingredients,
        description=description,
        tags=product.tags if isinstance(product.tags, list) else [],
        raw_ingredients=product.raw_ingredients,
        raw_materials=product.raw_materials,
        is_stretchy=product.is_stretchy,
        size_measure_type=product.size_measure_type,
    )


def lock_products(db: Session, product_ids: Collection[UUID]) -> set[UUID]:
    """주문 확정과 판매자 설정 쓰기는 상품 행을 ID 순서로 먼저 잠근다."""
    return set(
        db.scalars(
            select(Product.id)
            .where(Product.id.in_(product_ids))
            .order_by(Product.id)
            .with_for_update()
        )
    )


def check_ingredient_codes(db: Session, codes: Collection[str]) -> None:
    """공통코드 INGREDIENT에 없는 코드가 있으면 에러를 낸다.

    DB가 검사하지 않아 저장하기 전에 부른다.
    """
    known = db.scalars(select(CommonCode.code).where(CommonCode.group_code == "INGREDIENT"))
    if unknown := set(codes) - set(known):
        raise ValueError(
            f"공통코드에 없는 원료 코드: {', '.join(sorted(unknown))}. "
            "먼저 uv run python -m app.codes.seed 를 실행하세요."
        )


def read_with_saved_aliases(db: Session, raw_ingredients: str) -> list[ReadIngredient]:
    """DB의 원료 사전으로 원료를 읽는다. 저장하지 않는다."""
    aliases = {row.alias: row.ingredient_code for row in db.scalars(select(IngredientAlias))}
    if not aliases:  # 사전이 비면 모든 원료가 "모름"이 된다
        raise ValueError(
            "원료 사전이 비어 있습니다. 먼저 uv run python -m app.products.aliases 를 실행하세요."
        )
    return read_ingredients(raw_ingredients, aliases)


def save_ingredients(
    db: Session, product_id: UUID, confirmed: list[ReadIngredient] | None = None
) -> list[ReadIngredient]:
    """상품의 raw_ingredients를 읽어 product_ingredients를 새로 채운다. 예전 줄은 지운다.

    저장한 줄을 돌려준다. 빈 목록이면 상품에 원료가 적혀 있지 않은 것이다.
    confirmed는 사람이 확인한 결과다. 그 뒤에 사전이 바뀌어 결과가 달라졌으면 저장하지 않는다.
    """
    # 같은 상품을 동시에 읽어도 줄이 두 번 들어가지 않게 끝날 때까지 상품을 잠근다
    product = db.get_one(Product, product_id, with_for_update=True, populate_existing=True)
    rows = read_with_saved_aliases(db, product.raw_ingredients or "")
    if confirmed is not None and rows != confirmed:
        raise ValueError(
            "확인하는 동안 원료 사전이 바뀌어 저장하지 않았습니다. 다시 실행해 확인해 주세요."
        )
    check_ingredient_codes(db, {row.ingredient_code for row in rows if row.ingredient_code})

    db.execute(delete(ProductIngredient).where(ProductIngredient.product_id == product_id))
    db.add_all(ProductIngredient(product_id=product_id, **row._asdict()) for row in rows)
    db.commit()
    return rows


def save_label_ingredients(
    db: Session, product_id: UUID, raw_ingredients: str, confirmed: list[ReadIngredient]
) -> list[ReadIngredient]:
    """사람이 확인했거나 두 번 똑같이 읽은 사진 속 원료 글자와 원료를 상품에 저장한다.

    이미 원료가 적힌 상품은 덮어쓰지 않는다. "상세페이지 참조"처럼 안내만 적힌 글은 원료가 아니다.
    """
    product = db.get_one(Product, product_id, with_for_update=True, populate_existing=True)
    if split_ingredients(product.raw_ingredients or ""):
        raise ValueError("이미 원료가 적힌 상품이라 저장하지 않았습니다.")
    product.raw_ingredients = raw_ingredients
    # 저절로 읽다가 사람에게 확인을 부탁한 상품이면 확인이 끝난 것이다
    db.execute(
        update(SellerAiInspection)
        .where(
            SellerAiInspection.product_id == product_id,
            SellerAiInspection.inspection_type == "ai_extract",
            SellerAiInspection.target_field == LABEL_FIELD,
            SellerAiInspection.status == "pending",
        )
        .values(status="modified", applied_value=raw_ingredients, resolved_at=func.now())
    )
    db.flush()  # save_ingredients가 상품을 다시 읽으므로 먼저 보낸다
    return save_ingredients(db, product_id, confirmed)
