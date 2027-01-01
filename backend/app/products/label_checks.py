"""원료를 저절로 읽을 상품을 고르고, 읽은 결과를 남긴다. AI는 부르지 않는다.

읽은 기록은 판매자센터의 AI 확인 표(seller_ai_inspections)에 상품마다 한 줄씩 남긴다.
- approved: 두 번 읽은 원료가 같아 저장했다
- pending: 사람이 확인해야 한다. 상품에는 저장하지 않아 알레르기 판정은 "확인 필요"로 남는다

확인할 상품 보기: uv run python -m app.products.label_checks
사진을 보고 고쳐 저장하기: uv run python -m app.products.read_photo --save <상품 번호> 사진.jpg
다시 저절로 읽게 하기: uv run python -m app.products.label_checks --again <상품 번호>
"""

import argparse
from collections.abc import Collection
from dataclasses import dataclass
from uuid import UUID

from sqlalchemy import delete, exists, func, or_, select
from sqlalchemy.orm import Session, defer

from app.core.db import engine
from app.products.ingredients import ReadIngredient, normalize_name, split_ingredients
from app.products.models import IngredientAlias, Product, ProductIngredient
from app.products.seed_example_ingredients import example_product_ids
from app.products.service import LABEL_FIELD, read_with_saved_aliases, save_label_ingredients
from app.seller.models import SellerAiInspection
from app.snack_verdicts.service import EDIBLE

IS_LABEL = (
    SellerAiInspection.inspection_type == "ai_extract",
    SellerAiInspection.target_field == LABEL_FIELD,
)
# 상품 이름에서 원료를 찾을 때 뺄 말. "오리지널"에는 "오리"가 들어 있다
NOT_IN_NAME = ("오리지널", "오리지날", "오리진", "오리젠")
READ_AT_ONCE = 10  # 상품을 찾을 때 DB에서 한 번에 가져올 수


@dataclass(frozen=True)
class Label:
    """원료를 읽을 상품. DB 세션을 닫은 뒤에 쓴다."""

    product_id: UUID
    name: str
    has_text: bool  # raw_ingredients에 이미 원료가 적혀 있는지
    photo_keys: list[str]  # 대표 사진, 상세 사진 순서. 사진을 읽을 수 없는 날에는 비어 있다
    named_codes: set[str]  # 상품 이름에 적힌 원료


def next_label(db: Session, skipped: Collection[UUID], per_day: int) -> Label | None:
    """원료를 읽을 상품 하나. 최근에 등록한 상품부터 읽는다. 없으면 None.

    상세 사진이 아직 없는 상품은 기다린다. per_day = 하루에 사진을 읽을 상품 수
    """
    can_read_photos = _read_today(db) < per_day
    readable = Product.raw_ingredients != ""
    if can_read_photos:
        readable = or_(readable, Product.description.contains([{"type": "image"}]))
    waiting = (
        select(Product)
        .where(
            readable,
            Product.category.in_(EDIBLE),
            Product.is_active,
            Product.id.not_in(skipped),
            ~exists().where(ProductIngredient.product_id == Product.id),
            ~exists().where(SellerAiInspection.product_id == Product.id, *IS_LABEL),
        )
        .order_by(Product.created_at.desc(), Product.id)
        .execution_options(yield_per=READ_AT_ONCE)
    )
    if not can_read_photos:
        waiting = waiting.options(defer(Product.description))
    with db.scalars(waiting) as products:
        for product in products:
            has_text = bool(split_ingredients(product.raw_ingredients or ""))
            keys = photo_keys(product) if can_read_photos else []
            # 시연용 예시 원료를 쓰는 상품은 화면에 "예시"라고 나오므로 실제 원료를 섞지 않는다
            if has_text or (keys and product.id not in example_product_ids()):
                break
        else:
            return None
    read_with_saved_aliases(db, "")  # 사전이 비어 있으면 AI를 부르기 전에 멈춘다
    return Label(product.id, product.name, has_text, keys, _codes_in_name(db, product.name))


def save_read(
    db: Session, product_id: UUID, text: str, rows: list[ReadIngredient]
) -> bool:
    """두 번 같게 읽은 원료를 저장한다. 그사이 누가 원료를 적었으면 그대로 두고 False."""
    product = db.get_one(Product, product_id, with_for_update=True, populate_existing=True)
    if split_ingredients(product.raw_ingredients or ""):
        return False
    db.add(
        SellerAiInspection(
            product_id=product_id,
            inspection_type="ai_extract",
            target_field=LABEL_FIELD,
            proposed_value=text,
            applied_value=text,
            evidence_summary="상품 사진의 원료를 AI가 두 번 똑같이 읽어 저장했어요.",
            status="approved",
            resolved_at=func.now(),
        )
    )
    save_label_ingredients(db, product_id, text, rows)
    return True


def save_needs_check(db: Session, product_id: UUID, reason: str, text: str | None) -> None:
    """사람이 확인할 목록에 남긴다. 상품의 원료는 비워 둔다."""
    db.get_one(Product, product_id)
    db.add(
        SellerAiInspection(
            product_id=product_id,
            inspection_type="ai_extract",
            target_field=LABEL_FIELD,
            proposed_value=text,
            evidence_summary=f"원료 확인이 필요해요. {reason}",
            status="pending",
        )
    )
    db.commit()


def list_checks(db: Session) -> list[str]:
    """확인할 상품을 한 줄씩 돌려준다."""
    rows = db.execute(
        select(Product.id, Product.name, SellerAiInspection)
        .join(SellerAiInspection, SellerAiInspection.product_id == Product.id)
        .where(*IS_LABEL, SellerAiInspection.status == "pending")
        .order_by(Product.name, Product.id)
    ).all()
    return [
        f"{product_id} {name}\n  {check.evidence_summary}"
        + (f"\n  읽은 글자: {check.proposed_value}" if check.proposed_value else "")
        for product_id, name, check in rows
    ]


def read_again(db: Session, product_id: UUID) -> bool:
    """확인할 목록에서 빼서 다시 저절로 읽게 한다. 목록에 없으면 False."""
    removed = db.execute(
        delete(SellerAiInspection)
        .where(
            SellerAiInspection.product_id == product_id,
            *IS_LABEL,
            SellerAiInspection.status == "pending",
        )
        .returning(SellerAiInspection.id)
    ).all()
    db.commit()
    return bool(removed)


def _read_today(db: Session) -> int:
    """지난 24시간에 사진을 읽은 상품 수. 서버를 다시 켜도 이어서 센다."""
    count = select(func.count(SellerAiInspection.id)).where(
        *IS_LABEL, SellerAiInspection.created_at > func.now() - func.make_interval(0, 0, 0, 1)
    )
    return db.scalar(count) or 0


def photo_keys(product: Product) -> list[str]:
    """대표 사진과 상세 사진. 상세 사진이 없으면 빈 목록"""
    details = [
        key
        for block in product.description or []
        if block.get("type") == "image" and isinstance(key := block.get("s3_key"), str) and key
    ]
    return [product.s3_key, *details] if details else []


def _codes_in_name(db: Session, name: str) -> set[str]:
    """상품 이름에 들어 있는 원료. "소프트"의 "소"처럼 우연히 겹치지 않게 두 글자부터 본다."""
    text = normalize_name(name)
    for word in NOT_IN_NAME:
        text = text.replace(word, "")
    aliases = db.execute(select(IngredientAlias.alias, IngredientAlias.ingredient_code))
    return {code for alias, code in aliases if (len(alias) > 1 or alias == "닭") and alias in text}


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--again", type=UUID, metavar="상품번호", help="이 상품을 다시 읽게 한다")
    args = parser.parse_args()
    with Session(engine) as session:
        if args.again:
            done = read_again(session, args.again)
            print("다시 읽을 차례에 넣었습니다." if done else "확인할 목록에 없는 상품입니다.")
        else:
            lines = list_checks(session)
            print("\n".join([*lines, f"확인할 상품 {len(lines)}개"]))
