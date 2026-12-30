"""대화에서 말한 변화로 장바구니와 최근 구매를 다시 판정한다. 결과는 저장하지 않는다."""

from collections.abc import Iterable
from datetime import UTC, datetime, timedelta
from uuid import UUID

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.orders.models import Order, OrderItem
from app.pet_changes import service
from app.pet_changes.schemas import (
    RecheckBasis,
    RecheckInput,
    RecheckItem,
    RecheckRead,
    RecheckVerdict,
)
from app.pets.schemas import PetRead
from app.pets.service import KST
from app.products.models import Product, ProductOption
from app.recommendations.ports import (
    ProductRecord,
    judge_recommendation_allergy,
    load_visible_products,
    manual_check_for_product,
    should_judge_size,
)
from app.size_verdicts.schemas import SizeVerdict
from app.size_verdicts.service import body_range_required_part, judge_product
from app.snack_verdicts.service import EDIBLE

FOOD_DAYS = 90
FOOD_LIMIT = 20
CLOTHES_LIMIT = 10
PROBLEM_FIRST = {"has": 0, "unfit": 0, "ambiguous": 1, "unknown": 1}
Line = tuple[UUID, UUID, str | None, datetime | None]
PARTS = (("neck", "목"), ("chest", "가슴"), ("back", "등"))


def recheck(db: Session, user_id: UUID, pet_id: UUID, data: RecheckInput) -> RecheckRead:
    pet = service.effective_pet(db, user_id, pet_id, data.session_id)
    known = service.read_changes(db, user_id, pet_id, data.session_id)
    bought: list[tuple[OrderItem, datetime]] = []
    unchecked = 0
    if data.purchases is not None:
        bought, unchecked = _recent_purchases(db, user_id, is_food=data.purchases == "food")

    # 상품, 옵션, 살 때의 이름, 산 때. 장바구니 상품은 뒤의 둘이 없다
    lines: list[Line] = [
        (item.product_id, item.option_id, None, None) for item in data.items
    ] + [(item.product_id, item.option_id, item.name, bought_at) for item, bought_at in bought]
    records = {
        record.detail.product_id: record
        for record in load_visible_products(db, product_ids={line[0] for line in lines})
    }
    # 판매를 끝낸 옵션도 산 적이 있으니 찾는다
    options = {
        option.id: option
        for option in db.scalars(
            select(ProductOption).where(ProductOption.id.in_({line[1] for line in lines}))
        )
    }

    def judge(line: Line) -> RecheckItem:
        product_id, option_id, bought_name, bought_at = line
        record = records.get(product_id)
        verdict, reason = _judge(pet, product_id, record, options.get(option_id))
        return RecheckItem(
            product_id=product_id,
            option_id=option_id,
            name=bought_name or (record.detail.name if record else None),
            purchased_on=bought_at and bought_at.astimezone(KST).date(),
            verdict=verdict,
            reason=reason,
        )

    judged = [judge(line) for line in lines]
    return RecheckRead(
        items=judged[: len(data.items)],
        purchases=sorted(
            judged[len(data.items) :], key=lambda item: PROBLEM_FIRST.get(item.verdict, 2)
        ),
        unchecked_count=unchecked,
        basis=RecheckBasis(
            allergy_status=pet.allergy_status,
            allergies=[allergy.name for allergy in pet.allergies],
            neck_cm=pet.neck_cm,
            chest_cm=pet.chest_cm,
            back_cm=pet.back_cm,
            unsaved=[change.kind for change in known.changes if not change.is_saved],
            remeasure=known.remeasure,
        ),
    )


def _recent_purchases(
    db: Session, user_id: UUID, *, is_food: bool
) -> tuple[list[tuple[OrderItem, datetime]], int]:
    """최근에 산 것부터. 개수 제한 때문에 확인하지 않은 상품 수도 함께 준다."""
    query = (
        select(OrderItem, Order.created_at)
        .join(Order, Order.id == OrderItem.order_id)
        .join(Product, Product.id == OrderItem.product_id)
        .where(Order.user_id == user_id)
        .order_by(Order.created_at.desc(), OrderItem.id)
    )
    if is_food:
        since = datetime.now(UTC) - timedelta(days=FOOD_DAYS)
        query = query.where(Product.category.in_(EDIBLE), Order.created_at >= since)
    else:
        query = query.where(Product.category == "clothes")
    # 원료는 상품마다 같지만 치수는 산 사이즈마다 다르다
    found: dict[UUID, tuple[OrderItem, datetime]] = {}
    for item, bought_at in db.execute(query):
        found.setdefault(item.product_id if is_food else item.option_id, (item, bought_at))
    limit = FOOD_LIMIT if is_food else CLOTHES_LIMIT
    return list(found.values())[:limit], max(len(found) - limit, 0)


def _judge(
    pet: PetRead, product_id: UUID, record: ProductRecord | None, option: ProductOption | None
) -> tuple[RecheckVerdict, str]:
    if record is None:
        return "unknown", "지금 판매하지 않는 상품이라 확인하지 못했어요."
    if option is None or option.product_id != product_id:
        return "unknown", "고른 옵션을 확인하지 못했어요."
    if record.detail.category in EDIBLE:
        allergy = judge_recommendation_allergy(record, pet, [], {})
        return allergy.status, allergy.reason
    uses_body_ranges = body_range_required_part(
        record.detail, category_detail=record.category_detail,
    ) is not None
    if not uses_body_ranges and (check := manual_check_for_product(record)):
        return "unknown", check
    if not should_judge_size(record):
        return "not_applicable", "원료나 사이즈를 판정하지 않는 상품이에요."
    sizes = judge_product(pet, record.detail, category_detail=record.category_detail).sizes
    size = next((size for size in sizes if size.size_id == option.size_id), None)
    if size is None:
        return "unknown", "이 옵션의 사이즈 정보가 없어요."
    if uses_body_ranges:
        if size.verdict == "fit":
            return "fit", f"{size.size_label} 사이즈가 판매자 권장 몸 치수에 맞아요."
        if size.verdict == "unfit":
            return "unfit", f"{size.size_label} 사이즈가 판매자 권장 몸 치수에 맞지 않아요."
        return "unknown", "판매자 권장 몸 치수와 반려견 실측을 확인해 주세요."
    return size.verdict, f"{size.size_label} 사이즈: {', '.join(_slacks(size))}"


def _slacks(size: SizeVerdict) -> Iterable[str]:
    for key, label in PARTS:
        slack = getattr(size, key).slack_cm
        if slack is None:
            yield f"{label} 확인 못 함"
        else:
            yield f"{label} {abs(slack):g}cm {'작음' if slack < 0 else '여유'}"
