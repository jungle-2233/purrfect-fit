from collections import defaultdict
from collections.abc import Callable
from dataclasses import dataclass, field, replace
from uuid import UUID

from sqlalchemy import or_, select
from sqlalchemy.orm import Session, load_only

from app.core.images import build_public_image_url
from app.orders.models import Order, OrderItem
from app.pets.schemas import PetRead
from app.products.ingredients import normalize_name
from app.products.models import (
    IngredientAlias,
    Product,
    ProductIngredient,
    ProductOption,
    ProductSize,
)
from app.products.schemas import Ingredient, Option, ProductDetail, Size
from app.recommendations.schemas import ReviewSummaryItem
from app.recommendations.suitability.categories import defaults
from app.recommendations.suitability.categories.registry import policy_for
from app.recommendations.suitability.checks.ingredients import (
    judge_recommendation_allergy,
    judge_shopping_allergy,
)
from app.recommendations.suitability.checks.profile import PART_LABELS as PART_LABELS
from app.recommendations.suitability.checks.profile import manual_check_for_product
from app.recommendations.suitability.contracts import (
    AllergyResult,
    ProductRecord,
    SizeOptions,
    SizeResult,
)
from app.reviews import summary
from app.reviews.models import Review
from app.seller.models import SellerProductConfig
from app.size_verdicts.manual import is_shoe as is_shoe_product
from app.snack_verdicts.service import EDIBLE

CONSUMABLE_CATEGORIES: frozenset[str] = frozenset({"food", "snack"})
MIN_REVIEW_SAMPLE = 3
BAYESIAN_PRIOR_MEAN = 0.70
BAYESIAN_PRIOR_WEIGHT = 10.0

_POSITIVE_ANSWERS: dict[str, frozenset[str]] = {
    "size": frozenset({"just_right"}),
    "appetite": frozenset({"well"}),
    "after_eating": frozenset({"fine"}),
    "satisfaction": frozenset({"good"}),
}
_NEGATIVE_ANSWERS: dict[str, frozenset[str]] = {
    "size": frozenset({"small", "large"}),
    "appetite": frozenset({"none"}),
    "after_eating": frozenset({"upset"}),
    "satisfaction": frozenset({"bad"}),
}


@dataclass(frozen=True)
class ReviewResult:
    sample_count: int
    good_count: int
    satisfaction_rate: float | None
    ranking_score: float | None
    is_insufficient: bool
    pros: list[ReviewSummaryItem] | None = None
    cons: list[ReviewSummaryItem] | None = None
    size_opinion: str | None = None
    source_review_ids: list[str] = field(default_factory=list)


@dataclass(frozen=True)
class PurchaseResult:
    is_purchased: bool
    is_consumable: bool
    label: str | None = None
    allow_repeat: bool = False

    @property
    def excludes_repeat(self) -> bool:
        return self.is_purchased and not (self.is_consumable or self.allow_repeat)


@dataclass(frozen=True)
class DomainPorts:
    """외부 도메인(알레르기 판정·후기 요약·주문)이 API로 분리되면 어댑터만 교체한다."""

    judge_size: Callable[[ProductRecord, PetRead | None], SizeResult]
    judge_allergy: Callable[[ProductRecord, PetRead | None, list[str]], AllergyResult]
    read_reviews: Callable[[ProductRecord, PetRead | None], ReviewResult]
    read_purchase: Callable[[ProductRecord], PurchaseResult]


def compute_bayesian_score(good_count: int, sample_count: int) -> float | None:
    """소표본 착시(3/3 > 27/30)를 막기 위해 카테고리 사전 평균으로 수축한 점수를 반환한다."""
    if sample_count < MIN_REVIEW_SAMPLE:
        return None
    numerator = good_count + BAYESIAN_PRIOR_WEIGHT * BAYESIAN_PRIOR_MEAN
    denominator = sample_count + BAYESIAN_PRIOR_WEIGHT
    return round(numerator / denominator, 4)


def is_shoe(record: ProductRecord) -> bool:
    return is_shoe_product(
        category=record.detail.category, tags=record.detail.tags,
        category_detail=record.category_detail,
    )


def should_judge_size(record: ProductRecord) -> bool:
    """치수 확인이 필요한 상품인지 판단한다. 공식으로 계산 가능한지는 별개다."""
    return bool(
        record.detail.sizes or policy_for(record).judge_size or manual_check_for_product(record)
    )


def judge_size_via_service(
    record: ProductRecord, pet: PetRead | None, *, check_purchase_option: bool = False,
    check_boundary_option: bool = False,
    previous_chest_cm: float | None = None,
) -> SizeResult:
    judge = policy_for(record).judge_size or defaults.judge_size
    return judge(record, pet, SizeOptions(
        check_purchase_option=check_purchase_option,
        check_boundary_option=check_boundary_option,
        previous_chest_cm=previous_chest_cm,
    ))


def _classify_review_sentiment(review: Review) -> bool | None:
    """공식 REVIEW_* 공통코드 기준으로 긍정/부정을 판단한다."""
    if review.answers:
        for aspect, positives in _POSITIVE_ANSWERS.items():
            value = review.answers.get(aspect)
            if value in _NEGATIVE_ANSWERS[aspect]:
                return False
            if value in positives:
                return True
    if review.rating is not None:
        if review.rating >= 4:
            return True
        if review.rating <= 2:
            return False
    return None


def _parse_summary_items(raw_items: object) -> list[ReviewSummaryItem]:
    if not isinstance(raw_items, list):
        return []
    items: list[ReviewSummaryItem] = []
    for entry in raw_items:
        if not isinstance(entry, dict):
            continue
        text = entry.get("text")
        review_ids = entry.get("reviewIds", [])
        if isinstance(text, str) and text.strip():
            valid_ids = [str(rid) for rid in review_ids] if isinstance(review_ids, list) else []
            items.append(ReviewSummaryItem(text=text.strip(), review_ids=valid_ids))
    return items


def _count_reviews(similar: list[Review]) -> ReviewResult:
    # sample_count는 서로 다른 강아지 수(pet_id 없는 수집 후기는 건수로 계산)
    seen_dogs: set[str] = set()
    good_dogs: set[str] = set()
    for review in similar:
        dog_key = f"pet:{review.pet_id}" if review.pet_id else f"review:{review.id}"
        seen_dogs.add(dog_key)
        if _classify_review_sentiment(review) is True:
            good_dogs.add(dog_key)

    sample_count = len(seen_dogs)
    good_count = len(good_dogs)
    return ReviewResult(
        sample_count=sample_count,
        good_count=good_count,
        satisfaction_rate=round(good_count / sample_count, 4) if sample_count > 0 else None,
        ranking_score=compute_bayesian_score(good_count, sample_count),
        is_insufficient=sample_count < MIN_REVIEW_SAMPLE,
        source_review_ids=[str(review.id) for review in similar],
    )


def read_similar_reviews(
    db: Session, products: list[ProductRecord], pet: PetRead
) -> dict[UUID, ReviewResult]:
    """여러 상품의 비슷한 아이 후기를 한 번에 센다. 후기가 있는 상품만 담고, 요약은 읽지 않는다."""
    if pet.weight_kg is None:
        return {}
    has_size = {record.detail.product_id: bool(record.detail.sizes) for record in products}
    reviews = db.scalars(
        select(Review)
        .options(
            load_only(
                Review.product_id,
                Review.pet_id,
                Review.breed,
                Review.weight_kg,
                Review.chest_cm,
                Review.answers,
                Review.rating,
            )
        )
        .where(Review.product_id.in_(has_size), summary.in_weight_bucket(pet.weight_kg))
    )
    by_product: dict[UUID, list[Review]] = defaultdict(list)
    for review in reviews:
        by_product[review.product_id].append(review)
    return {
        product_id: _count_reviews(summary.similar_reviews(found, pet, has_size[product_id])[1])
        for product_id, found in by_product.items()
    }


def _read_reviews_from_db(
    db: Session,
    record: ProductRecord,
    pet: PetRead | None,
) -> ReviewResult:
    """상품 상세와 같은 후기 묶음을 세고, 그 묶음의 저장된 요약만 붙인다. AI는 부르지 않는다."""
    if pet is None or pet.weight_kg is None:
        return _count_reviews([])

    product_id = record.detail.product_id
    reviews = db.scalars(
        select(Review).where(
            Review.product_id == product_id, summary.in_weight_bucket(pet.weight_kg)
        )
    ).all()
    stage, similar = summary.similar_reviews(reviews, pet, bool(record.detail.sizes))
    counted = _count_reviews(similar)
    text = summary.saved_text(db, product_id, similar) if stage else None
    if text is None:
        return counted
    return replace(
        counted,
        pros=_parse_summary_items(text.pros),
        cons=_parse_summary_items(text.cons),
        size_opinion=text.size_opinion,
    )


def load_alias_map(db: Session) -> dict[str, str]:
    rows = db.scalars(select(IngredientAlias)).all()
    return {
        normalize_name(row.alias): row.ingredient_code
        for row in rows
        if normalize_name(row.alias)
    }


def load_visible_products(
    db: Session,
    category: str | set[str] | None = None,
    *,
    product_ids: set[UUID] | None = None,
) -> list[ProductRecord]:
    """app.products.service._visible_products()와 같은 노출 기준으로 배치 조회한다."""
    stmt = (
        select(Product, SellerProductConfig)
        .outerjoin(SellerProductConfig, SellerProductConfig.product_id == Product.id)
        .where(
            Product.is_active,
            or_(
                SellerProductConfig.sale_status.is_(None),
                SellerProductConfig.sale_status != "pending_review",
            ),
        )
    )
    if isinstance(category, set):
        stmt = stmt.where(Product.category.in_(sorted(category)))
    elif category and category != "all":
        stmt = stmt.where(Product.category == category)
    if product_ids is not None:
        stmt = stmt.where(Product.id.in_(product_ids))
    rows = db.execute(stmt).all()
    if not rows:
        return []

    visible_ids = [product.id for product, _ in rows]

    sizes_by_product: dict[UUID, list[Size]] = defaultdict(list)
    for size in db.scalars(
        select(ProductSize)
        .where(ProductSize.product_id.in_(visible_ids))
        .order_by(ProductSize.sort_order, ProductSize.id)
    ).all():
        sizes_by_product[size.product_id].append(
            Size(
                size_id=size.id,
                size_label=size.size_label,
                neck_min_cm=size.neck_min_cm,
                neck_cm=size.neck_cm,
                chest_min_cm=size.chest_min_cm,
                chest_cm=size.chest_cm,
                back_min_cm=size.back_min_cm,
                back_cm=size.back_cm,
                sleeve_cm=size.sleeve_cm,
                width_cm=size.width_cm,
            )
        )

    options_by_product: dict[UUID, list[Option]] = defaultdict(list)
    for option in db.scalars(
        select(ProductOption)
        .where(ProductOption.product_id.in_(visible_ids), ProductOption.is_active)
        .order_by(ProductOption.sort_order, ProductOption.id)
    ).all():
        options_by_product[option.product_id].append(
            Option(
                option_id=option.id,
                size_id=option.size_id,
                name=option.name,
                extra_price=option.extra_price,
                stock=option.stock,
            )
        )

    ings_by_product: dict[UUID, list[Ingredient]] = defaultdict(list)
    for ing in db.scalars(
        select(ProductIngredient)
        .where(ProductIngredient.product_id.in_(visible_ids))
        .order_by(ProductIngredient.id)
    ).all():
        ings_by_product[ing.product_id].append(
            Ingredient(raw_name=ing.raw_name, ingredient_code=ing.ingredient_code)
        )

    records: list[ProductRecord] = []
    for product, seller_cfg in rows:
        options = options_by_product[product.id]
        has_stock = any(opt.stock > 0 for opt in options)
        sale_status = seller_cfg.sale_status if seller_cfg is not None else None
        is_sold_out = sale_status == "sold_out" or not has_stock
        detail = ProductDetail(
            product_id=product.id,
            name=product.name,
            brand=product.brand,
            category=product.category,
            price=product.price,
            image_url=build_public_image_url(product.s3_key),
            is_sold_out=is_sold_out,
            sizes=sizes_by_product[product.id],
            options=options,
            ingredients=ings_by_product[product.id],
            raw_ingredients=product.raw_ingredients,
            raw_materials=product.raw_materials,
            tags=product.tags if isinstance(product.tags, list) else [],
            description=None,
            is_stretchy=product.is_stretchy,
            size_measure_type=product.size_measure_type,
        )
        keywords = (
            tuple(seller_cfg.search_keywords)
            if seller_cfg and isinstance(seller_cfg.search_keywords, list)
            else ()
        )
        records.append(
            ProductRecord(
                detail=detail,
                category_detail=seller_cfg.category_detail if seller_cfg else None,
                search_keywords=keywords,
            )
        )
    return records


@dataclass
class ShoppingJudgmentCache:
    """한 요청에서만 사용하며, 같은 상품·프로필·판정 조건에서 나온 근거를 재사용한다."""

    sizes: dict[UUID, tuple[tuple[ProductRecord, PetRead | None, float | None], SizeResult]] = (
        field(default_factory=dict)
    )
    allergies: dict[
        tuple[UUID, tuple[str, ...]],
        tuple[tuple[ProductRecord, PetRead | None, dict[str, str]], AllergyResult],
    ] = field(default_factory=dict)

    def judge_size(
        self, record: ProductRecord, pet: PetRead | None, previous_chest_cm: float | None,
        evaluate: Callable[[], SizeResult],
    ) -> SizeResult:
        facts = (record, pet, previous_chest_cm)
        key = record.detail.product_id
        found = self.sizes.get(key)
        if found is not None and found[0] == facts:
            return found[1]
        result = evaluate()
        self.sizes[key] = facts, result
        return result

    def judge_allergy(
        self, record: ProductRecord, pet: PetRead | None, extra: list[str],
        get_aliases: Callable[[], dict[str, str]],
    ) -> AllergyResult:
        aliases = get_aliases() if record.detail.category in EDIBLE and extra else {}
        facts = (record, pet, aliases)
        key = (record.detail.product_id, tuple(extra))
        found = self.allergies.get(key)
        if found is not None and found[0] == facts:
            return found[1]
        result = judge_shopping_allergy(record, pet, extra, lambda: aliases)
        self.allergies[key] = facts, result
        return result


def build_shopping_ports(
    db: Session, *, previous_chest_cm: float | None = None,
    read_purchase: Callable[[ProductRecord], PurchaseResult] | None = None,
    judgments: ShoppingJudgmentCache | None = None,
) -> DomainPorts:
    """일반 대화는 품목별 재추천 정책을 주입한다. 품절 대체는 기존 판정을 유지한다."""
    aliases: dict[str, str] | None = None

    def get_aliases() -> dict[str, str]:
        nonlocal aliases
        if aliases is None:
            aliases = load_alias_map(db)
        return aliases

    def judge_size(record: ProductRecord, pet: PetRead | None) -> SizeResult:
        return judge_size_via_service(
            record, pet, check_purchase_option=True, check_boundary_option=True,
            previous_chest_cm=previous_chest_cm,
        )

    ports = DomainPorts(
        judge_size=judge_size,
        judge_allergy=lambda record, pet, extra: judge_shopping_allergy(
            record, pet, extra, get_aliases,
        ),
        read_reviews=lambda record, pet: ReviewResult(0, 0, None, None, True),
        read_purchase=read_purchase or (lambda record: PurchaseResult(
            is_purchased=False, is_consumable=record.detail.category in CONSUMABLE_CATEGORIES,
        )),
    )
    if judgments is None:
        return ports

    return replace(
        ports,
        judge_size=lambda record, pet: judgments.judge_size(
            record, pet, previous_chest_cm, lambda: judge_size(record, pet),
        ),
        judge_allergy=lambda record, pet, extra: judgments.judge_allergy(
            record, pet, extra, get_aliases,
        ),
    )


def build_db_ports(
    db: Session,
    user_id: UUID,
    *,
    check_purchase_option: bool = False,
    reviews: dict[UUID, ReviewResult] | None = None,
) -> DomainPorts:
    """reviews = 미리 한 번에 읽어 둔 후기. 주면 상품마다 DB를 부르지 않는다"""
    alias_map = load_alias_map(db)
    purchased_ids = set(
        db.scalars(
            select(OrderItem.product_id)
            .join(Order, Order.id == OrderItem.order_id)
            .where(Order.user_id == user_id)
        ).all()
    )

    def read_purchase(record: ProductRecord) -> PurchaseResult:
        is_consumable = record.detail.category in CONSUMABLE_CATEGORIES
        if record.detail.product_id not in purchased_ids:
            return PurchaseResult(is_purchased=False, is_consumable=is_consumable)
        label = "이전 구매" if is_consumable else "보유 중인 상품"
        return PurchaseResult(is_purchased=True, is_consumable=is_consumable, label=label)

    no_reviews = ReviewResult(0, 0, None, None, True)

    def read_reviews(record: ProductRecord, pet: PetRead | None) -> ReviewResult:
        if reviews is not None:
            return reviews.get(record.detail.product_id, no_reviews)
        return _read_reviews_from_db(db, record, pet)

    return DomainPorts(
        judge_size=lambda record, pet: judge_size_via_service(
            record, pet, check_purchase_option=check_purchase_option
        ),
        judge_allergy=lambda record, pet, extra: judge_recommendation_allergy(
            record, pet, extra, alias_map
        ),
        read_reviews=read_reviews,
        read_purchase=read_purchase,
    )
