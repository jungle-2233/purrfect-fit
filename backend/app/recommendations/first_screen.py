"""콩이 화면(/pet-agent)을 처음 열었을 때의 추천 상품. AI는 부르지 않는다."""

from collections import defaultdict
from collections.abc import Collection
from itertools import chain, zip_longest
from typing import Literal
from uuid import UUID

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.pets import service as pets
from app.pets.schemas import PetRead
from app.product_models.models import ProductModel
from app.products.schemas import ProductDetail
from app.recommendations.ports import (
    MIN_REVIEW_SAMPLE,
    PART_LABELS,
    ProductRecord,
    build_db_ports,
    is_shoe,
    load_visible_products,
    read_similar_reviews,
)
from app.recommendations.schemas import (
    EvaluatedProductView,
    FirstScreenProduct,
    FirstScreenView,
    ProductTab,
)
from app.recommendations.service import evaluate_products, has_disliked_feature
from app.reviews.models import Review
from app.size_verdicts.manual import is_shoe as is_shoe_product
from app.size_verdicts.manual import is_standalone_harness
from app.size_verdicts.service import judge_product
from app.snack_verdicts.service import EDIBLE

PER_TAB = 12  # 종류마다 보여 줄 상품 수
CLOTHES = 48  # 옷은 화살표로 넘겨 보며 입혀 볼 수 있어 더 많이 보낸다
# 탭에 나누어 담을 상품 종류. 장난감은 추천하지 않는다(docs/data-format/decisions.md 5번)
CATEGORIES = {"clothes", "outdoor", "food", "snack", "health", "hygiene", "living"}


def get_first_screen(
    db: Session, user_id: UUID, pet_id: UUID, *, dressable_ids: Collection[UUID] = ()
) -> FirstScreenView:
    """탭마다 PER_TAB개까지, 옷은 CLOTHES개까지 고른다. 옷은 3D가 있고 치수에 맞는 것만 보여 준다.

    dressable_ids = 화면이 3D 옷을 이미 갖고 있는 상품. DB에 3D 옷이 있는 상품은 여기서 찾는다
    """
    pet = pets.get_pet(db, user_id, pet_id)
    dislikes = {trait.strip() for trait in pet.preferences.dislike}
    products = [
        record
        for record in load_visible_products(db, category=CATEGORIES)
        if not has_disliked_feature(set(record.detail.tags), dislikes)
    ]
    reviews = read_similar_reviews(db, products, pet)
    result = evaluate_products(
        products=products,
        pet=pet,
        ports=build_db_ports(db, user_id, check_purchase_option=True, reviews=reviews),
    )

    tabs = {record.detail.product_id: _tab(record) for record in products}
    by_tab: dict[ProductTab, list[EvaluatedProductView]] = defaultdict(list)
    for item in [*result.recommended, *filter(_is_worth_checking, result.needs_check)]:
        by_tab[tabs[item.product_id]].append(item)

    dressable = {*dressable_ids, *_made_ids(db)}
    details = {record.detail.product_id: record.detail for record in products}
    by_tab["clothes"] = _pick_fitting(
        [item for item in by_tab["clothes"] if item.product_id in dressable], details, pet
    )
    counts = _review_counts(db, [item.product_id for item in by_tab["clothes"]])
    # 후기가 넉넉한 옷을 많은 순서로 앞에 둔다. 나머지는 위에서 정한 순서 그대로 뒤에 둔다
    by_tab["clothes"].sort(key=lambda item: -counts.get(item.product_id, 0))
    by_tab["gear"] = _mix_categories(by_tab["gear"])

    return FirstScreenView(
        pet_id=pet_id,
        products=[
            _view(item, tab)
            for tab, items in by_tab.items()
            for item in items[: CLOTHES if tab == "clothes" else PER_TAB]
        ],
    )


def _tab(record: ProductRecord) -> ProductTab:
    product = record.detail
    if product.category in ("food", "snack"):
        return product.category
    if product.category == "clothes" and not is_shoe(record):  # 신발은 입혀 볼 수 없다
        return "clothes"
    if is_standalone_harness(
        category=product.category, tags=product.tags, name=product.name,
        category_detail=record.category_detail,
    ):
        return "harness"
    return "gear"


def _pick_fitting(
    items: list[EvaluatedProductView], details: dict[UUID, ProductDetail], pet: PetRead
) -> list[EvaluatedProductView]:
    """맞는 옷만 남기고 목까지 맞는 옷을 앞에 둔다. 아이 치수가 비어 있으면 그대로 둔다."""
    if None in (pet.neck_cm, pet.chest_cm, pet.back_cm):
        return items
    fits = {item.product_id: _find_fit(details[item.product_id], pet) for item in items}
    return [item for fit in ("all", "no_neck") for item in items if fits[item.product_id] == fit]


def _review_counts(db: Session, product_ids: list[UUID]) -> dict[UUID, int]:
    """후기가 MIN_REVIEW_SAMPLE개 이상인 상품의 후기 수. 예시 후기는 세지 않는다."""
    count = func.count(Review.id)
    rows = db.execute(
        select(Review.product_id, count)
        .where(Review.product_id.in_(product_ids), Review.source != "example")
        .group_by(Review.product_id)
        .having(count >= MIN_REVIEW_SAMPLE)
    )
    return {product_id: total for product_id, total in rows}


def _find_fit(product: ProductDetail, pet: PetRead) -> Literal["all", "no_neck"] | None:
    """살 수 있는 사이즈 중에 맞는 것이 있는지. 목둘레가 사이즈표에 없는 옷은 가슴과 등만 본다.

    무엇을 잰 치수인지 모르는 옷은 옷을 잰 치수로 보고 계산한다. 첫 화면에서 고를 때만 쓰는
    가정이라 공식 판정(size)과 화면의 안내(check)는 "모름" 그대로 둔다.
    """
    if product.size_measure_type is None:
        product = _assume_garment(product)
    in_stock = {option.size_id for option in product.options if option.stock > 0}
    sold_out = {option.size_id for option in product.options} - in_stock
    neck_cm = {size.size_id: size.neck_cm for size in product.sizes}
    found = None
    for size in judge_product(pet, product).sizes:
        if size.size_id in sold_out or not size.chest.verdict == size.back.verdict == "fit":
            continue
        if size.neck.verdict == "fit":
            return "all"
        if neck_cm[size.size_id] is None:
            found = "no_neck"
    return found


def _assume_garment(product: ProductDetail) -> ProductDetail:
    # "30~32cm"는 조절되는 옷인지도 알 수 없어 작은 쪽 치수로 본다
    sizes = [
        size.model_copy(
            update={
                "neck_cm": size.neck_min_cm or size.neck_cm, "neck_min_cm": None,
                "chest_cm": size.chest_min_cm or size.chest_cm, "chest_min_cm": None,
                "back_cm": size.back_min_cm or size.back_cm, "back_min_cm": None,
            }
        )
        for size in product.sizes
    ]
    return product.model_copy(update={"size_measure_type": "garment", "sizes": sizes})


def _is_worth_checking(item: EvaluatedProductView) -> bool:
    """확인이 필요한 상품 중 보여 줄 것. 먹는 상품은 알레르기에 안전하다고 확인돼야 보여 준다."""
    return item.category not in EDIBLE


def _mix_categories(items: list[EvaluatedProductView]) -> list[EvaluatedProductView]:
    """이동가방 같은 한 종류가 용품 탭을 다 차지하지 않게 종류마다 하나씩 번갈아 놓는다."""
    by_category: dict[str, list[EvaluatedProductView]] = defaultdict(list)
    for item in items:
        by_category[item.category].append(item)
    rounds = zip_longest(*by_category.values())
    return [item for item in chain.from_iterable(rounds) if item is not None]


def _made_ids(db: Session) -> list[UUID]:
    # 다시 만드는 중이거나 실패했어도 전에 만든 옷이 있으면 입힐 수 있다
    return list(
        db.scalars(select(ProductModel.product_id).where(ProductModel.clothes.is_not(None)))
    )


def _view(item: EvaluatedProductView, tab: ProductTab) -> FirstScreenProduct:
    return FirstScreenProduct(
        product_id=item.product_id,
        name=item.name,
        brand=item.brand,
        tab=tab,
        price=item.price,
        image_url=item.image_url,
        tags=item.tags,
        is_shoes=is_shoe_product(
            category=item.category, name=item.name, category_detail=item.category_detail,
        ),
        check=_check(item),
        missing_dog_parts=_fixable_dog_parts(item),
    )


def _check(item: EvaluatedProductView) -> str | None:
    if item.bucket != "needs_check":
        return None
    if item.size.requires_manual_check:
        return item.needs_check_action
    if item.size.availability == "sold_out":
        return "맞는 사이즈 품절"
    if item.size.availability == "unlinked":
        return "구매 옵션 확인 필요"
    if item.size.status == "ambiguous":
        return "맞는 사이즈가 있는지 애매해요"
    if _fixable_dog_parts(item):
        return "우리 아이 치수가 필요해요"
    missing = item.size.missing_product_parts
    if len(missing) == len(PART_LABELS):
        return "상품 사이즈표가 아직 없어요"
    if missing:
        return f"상품에 {', '.join(PART_LABELS[part] for part in missing)} 치수가 없어요"
    return "상품 사이즈표가 확실하지 않아요"  # 옷 치수인지 모르거나 일부 사이즈의 치수가 빠졌다


def _fixable_dog_parts(item: EvaluatedProductView) -> list[str]:
    if item.size.status != "unknown" or item.size.missing_product_parts:
        return []
    return item.size.missing_dog_parts
