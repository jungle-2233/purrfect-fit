"""콩이 화면(/pet-agent)을 처음 열었을 때의 추천 상품. AI는 부르지 않는다."""

from collections import defaultdict
from collections.abc import Collection
from itertools import chain, zip_longest
from uuid import UUID

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.pets import service as pets
from app.product_models.models import ProductModel
from app.recommendations.ports import (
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
from app.snack_verdicts.service import EDIBLE

PER_TAB = 12  # 종류마다 보여 줄 상품 수
CLOTHES = 48  # 옷은 화살표로 넘겨 보며 입혀 볼 수 있어 더 많이 보낸다
# 탭에 나누어 담을 상품 종류. 장난감은 추천하지 않는다(docs/data-format/decisions.md 5번)
CATEGORIES = {"clothes", "outdoor", "food", "snack", "health", "hygiene", "living"}


def get_first_screen(
    db: Session, user_id: UUID, pet_id: UUID, *, dressable_ids: Collection[UUID] = ()
) -> FirstScreenView:
    """탭마다 PER_TAB개까지, 옷은 CLOTHES개까지 고른다.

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
    # 입혀보기를 누르면 바로 입힐 수 있는 옷을 앞에 둔다
    by_tab["clothes"].sort(key=lambda item: item.product_id not in dressable)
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
    if product.category == "outdoor" and (
        "harness" in product.tags
        or any(name in f"{record.category_detail} {product.name}" for name in ("하네스", "가슴줄"))
    ):
        return "harness"
    return "gear"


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
        is_shoes=item.category == "clothes" and tab == "gear",
        check=_check(item),
        missing_dog_parts=_fixable_dog_parts(item),
    )


def _check(item: EvaluatedProductView) -> str | None:
    if item.bucket != "needs_check":
        return None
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
