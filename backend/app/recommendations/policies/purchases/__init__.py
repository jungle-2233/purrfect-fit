"""주문 사실, 기존 옵션의 재사용 가능성, 같은 상품의 재추천 자격을 구분한다."""

import logging
from dataclasses import dataclass, field
from typing import TYPE_CHECKING, Literal
from uuid import UUID

from sqlalchemy import and_, or_, select
from sqlalchemy.exc import SQLAlchemyError
from sqlalchemy.orm import Session

from app.orders.models import Order, OrderItem
from app.pets.schemas import PetRead
from app.products.models import Product
from app.recommendations.ports import (
    CONSUMABLE_CATEGORIES,
    ProductRecord,
    PurchaseResult,
    load_visible_products,
    should_judge_size,
)
from app.recommendations.suitability.categories import clothing, registry
from app.size_verdicts.service import judge_product

if TYPE_CHECKING:
    from app.recommendations.policies.search_conditions.scope import SearchScope

PurchaseIntent = Literal["replace", "reuse", "history"]
logger = logging.getLogger(__name__)


@dataclass(frozen=True)
class Purchase:
    product_id: UUID
    option_id: UUID
    name: str
    option: str
    status: str
    category: str


def read_orders(
    db: Session, user_id: UUID, ids: frozenset[UUID], terms: tuple[str, ...], category: str | None,
) -> tuple[Purchase, ...]:
    # 판매 종료·예산 초과 등으로 현재 검색에서 빠진 주문도 당시 이름으로 찾는다.
    related = [OrderItem.product_id.in_(ids)]
    if terms:
        by_name = and_(*(OrderItem.name.icontains(t, autoescape=True) for t in terms))
        related.append(and_(Product.category == category, by_name) if category else by_name)
    elif category:
        related.append(Product.category == category)
    elif not ids:
        return ()

    query = (
        select(OrderItem.product_id, OrderItem.option_id, OrderItem.name, OrderItem.option,
               OrderItem.status, Product.category)
        .join(Order, Order.id == OrderItem.order_id)
        .join(Product, Product.id == OrderItem.product_id)
        .where(Order.user_id == user_id, or_(*related))
        .order_by(Order.created_at.desc(), OrderItem.id)
    )
    return tuple(dict.fromkeys(Purchase(*row) for row in db.execute(query)))


@dataclass
class OrderLookup:
    """한 요청 안에서만 주문 사실을 재사용한다. 현재 적합성은 매번 다시 판정한다."""

    batches: dict[
        tuple[UUID, tuple[str, ...], str | None, frozenset[UUID]], tuple[Purchase, ...] | None
    ] = field(default_factory=dict)

    def for_candidates(
        self, db: Session, user_id: UUID, ids: frozenset[UUID],
    ) -> tuple[Purchase, ...] | None:
        """표 복원은 기존 ID만 판정한다. 공개 한도로 빠진 상품 때문에 다시 조회하지 않는다."""
        for (owner, _, _, searched), orders in self.batches.items():
            if owner == user_id and ids <= searched:
                if orders is None:
                    return None
                return tuple(o for o in orders if o.product_id in ids)
        return self._lookup(db, user_id, ids, (), None)

    def related(
        self, db: Session, user_id: UUID, scope: "SearchScope", ids: frozenset[UUID],
    ) -> tuple[Purchase, ...] | None:
        terms = tuple((scope.query or scope.item_label or scope.exploration_query).split())
        return self._lookup(db, user_id, ids, terms, scope.category_filter)

    def _lookup(
        self, db: Session, user_id: UUID, ids: frozenset[UUID],
        terms: tuple[str, ...], category: str | None,
    ) -> tuple[Purchase, ...] | None:
        key = (user_id, terms, category, ids)
        if key not in self.batches:
            try:
                # 선택적 조회 오류가 상품·후기 조회 트랜잭션까지 무효화하지 않게 한다.
                with db.begin_nested():
                    self.batches[key] = read_orders(db, user_id, ids, terms, category)
            except SQLAlchemyError as error:
                logger.warning("purchase history unavailable: %s", type(error).__name__)
                self.batches[key] = None
        return self.batches[key]


@dataclass(frozen=True)
class RepurchasePolicy:
    purchased: frozenset[UUID]
    intent: PurchaseIntent | None
    selected: frozenset[UUID]
    unavailable: bool

    def evaluate(self, product: ProductRecord) -> PurchaseResult:
        detail = product.detail
        bought = detail.product_id in self.purchased
        label = "이전 주문" if bought else None
        return PurchaseResult(
            is_purchased=bought, is_consumable=detail.category in CONSUMABLE_CATEGORIES,
            label="구매 이력 미확인" if self.unavailable else label,
            allow_repeat=(detail.category == "clothes" or self.intent == "replace"
                          or detail.product_id in self.selected),
        )


def _current_fit(order: Purchase, record: ProductRecord | None, pet: PetRead) -> str:
    if not record or order.name != record.detail.name:
        return "unknown"
    option = next((o for o in record.detail.options if o.option_id == order.option_id), None)
    if not option or option.name != order.option:
        return "unknown"
    if not should_judge_size(record):
        if order.category == "clothes" or option.size_id:
            return "unknown"
        return "not_applicable"
    # judge_product가 하네스·목줄의 권장 몸 치수를 수동 확인보다 먼저 적용한다.
    sizes = judge_product(pet, record.detail, category_detail=record.category_detail).sizes
    size = next((s for s in sizes if s.size_id == option.size_id), None)
    return size.verdict if size else "unknown"


def _meets_reuse_traits(record: ProductRecord | None, traits: dict[str, bool]) -> bool:
    """이름으로 찾은 주문도 이번 필수 특징과 제외 조건을 확인해야 구매를 보류한다."""
    if record is None:
        return False
    if any(wanted and code not in record.detail.tags for code, wanted in traits.items()):
        return False

    excluded = [code for code, wanted in traits.items() if not wanted]
    if not excluded:
        return True

    # 현재 제외 조건은 의류만 지원한다. 미확인도 재사용을 권할 근거가 되지 않는다.
    if registry.policy_for(record) is not clothing.POLICY:
        return False
    checks, _ = clothing.preference_checks(record, excluded)
    return not checks


def purchase_guidance(
    db: Session, orders: tuple[Purchase, ...] | None, scope: "SearchScope",
    products: list[ProductRecord], pet: PetRead,
) -> dict:
    if scope.purchase == "reuse":
        return confirmed_reuse()
    if orders is None:
        return {"error": "주문 이력 조회 실패"}
    if not orders:
        return {"orders": []} if scope.purchase == "history" else {}

    records = {p.detail.product_id: p for p in products}
    relevant = [order for order in orders if order.category not in CONSUMABLE_CATEGORIES
                or scope.purchase == "history"]
    if not relevant:
        return {}
    missing = {order.product_id for order in relevant} - records.keys()
    if missing:
        records.update((p.detail.product_id, p) for p in load_visible_products(
            db, product_ids=missing,
        ))

    evidence = []
    for order in relevant:
        record = records.get(order.product_id)
        fit = _current_fit(order, record, pet)
        # 넓은 상품군 전체를 한 상품의 재사용 질문으로 막지 않는다.
        reusable = (scope.purchase is None and order.status == "delivered"
                    and bool(scope.query or scope.exploration_query or scope.item_label)
                    and fit in ("fit", "not_applicable") and order.category != "toy"
                    and _meets_reuse_traits(record, scope.traits))
        evidence.append({"product_id": str(order.product_id), "name": order.name,
                         "option": order.option, "status": order.status,
                         "current_fit": fit, "ask_reuse": reusable})
    evidence.sort(key=lambda row: not row["ask_reuse"])
    return {"orders": evidence[:3], "ask_reuse": evidence[0]["ask_reuse"],
            "more": len(evidence) > 3}


def confirmed_reuse() -> dict:
    return {"reuse_confirmed": True}


def should_ask_reuse(history: dict) -> bool:
    """재사용에 동의한 뒤에는 구매 권유만 멈추고 같은 질문을 반복하지 않는다."""
    return bool(history.get("ask_reuse"))


def hold_recommendation(history: dict) -> bool:
    return should_ask_reuse(history) or bool(history.get("reuse_confirmed"))
