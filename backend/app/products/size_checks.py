"""사이즈표를 저절로 읽을 옷을 고르고, 읽은 결과를 저장한다. AI는 부르지 않는다.

읽은 기록은 판매자센터의 AI 확인 표(seller_ai_inspections)에 상품마다 한 줄씩 남긴다.
- approved: 두 번 읽은 표가 같아 저장했다
- pending: 사람이 확인해야 한다. 사이즈는 비워 둔다

확인할 상품과 저장한 표 보기: uv run python -m app.products.size_checks
다시 저절로 읽게 하기: uv run python -m app.products.size_checks --again <상품 번호>
저절로 저장한 사이즈를 지우기: uv run python -m app.products.size_checks --undo <상품 번호>
"""

import argparse
from collections.abc import Collection
from dataclasses import dataclass
from typing import Literal
from uuid import UUID

from sqlalchemy import delete, exists, func, select, update
from sqlalchemy.orm import Session

from app.core.db import engine
from app.products.label_checks import photo_keys
from app.products.models import Product, ProductOption, ProductSize
from app.products.size_table import SizeTable, size_in_option, table_text
from app.seller.models import SellerAiInspection

CLOTHES = "clothes"  # 공통코드 CATEGORY의 의류·패션
SIZE_FIELD = "product_sizes"  # seller_ai_inspections.target_field에 적는 값
IS_SIZE = (
    SellerAiInspection.inspection_type == "ai_extract",
    SellerAiInspection.target_field == SIZE_FIELD,
)


@dataclass(frozen=True)
class Unsized:
    """사이즈표를 읽을 옷. DB 세션을 닫은 뒤에 쓴다."""

    product_id: UUID
    name: str
    photo_keys: list[str]  # 대표 사진, 상세 사진 순서
    sold: set[str]  # 옵션 이름에 있는 사이즈


def next_unsized(db: Session, skipped: Collection[UUID], per_day: int) -> Unsized | None:
    """사이즈표를 읽을 옷 하나. 최근에 등록한 옷부터 읽는다. 없으면 None.

    상세 사진이 아직 없는 옷은 기다린다. 옵션에 사이즈가 없는 모자나 케이프에는 AI를 쓰지 않는다.
    per_day = 하루에 읽을 옷의 수
    """
    if _read_today(db) >= per_day:
        return None
    products = db.scalars(
        select(Product)
        .where(
            Product.category == CLOTHES,
            Product.is_active,
            Product.id.not_in(skipped),
            ~exists().where(ProductSize.product_id == Product.id),
            ~exists().where(SellerAiInspection.product_id == Product.id, *IS_SIZE),
        )
        .order_by(Product.created_at.desc(), Product.id)
    )
    for product in products:
        keys, sold = photo_keys(product), _sold_sizes(_options(db, product.id))
        if keys and sold:
            return Unsized(product.id, product.name, keys, sold)
    return None


def save_table(
    db: Session, product_id: UUID, table: SizeTable, left_out: list[str]
) -> Literal["saved", "has_sizes", "needs_check"]:
    """두 번 같게 읽은 표를 저장하고 옵션과 잇는다. 그사이 누가 사이즈를 넣었으면 그대로 둔다.

    상품에 적혀 있던 기준(옷 치수, 몸 치수)과 다르면 저장하지 않고 확인할 목록에 남긴다.
    옵션의 가격과 재고는 건드리지 않는다.
    """
    product = db.get_one(Product, product_id, with_for_update=True, populate_existing=True)
    options = _options(db, product_id)
    has_sizes = db.scalar(select(exists().where(ProductSize.product_id == product_id)))
    if has_sizes or any(option.size_id is not None for option in options):
        return "has_sizes"
    if product.size_measure_type not in (None, table.measure_type):
        # 남겨 두지 않으면 같은 옷을 계속 다시 읽고, 하루에 읽을 수에도 안 잡힌다
        reason = "상품에 적힌 치수 기준과 사진에서 읽은 기준이 달라요."
        save_needs_check(db, product_id, reason, table_text(table))
        return "needs_check"
    sizes = {
        row.label: ProductSize(
            product_id=product_id,
            size_label=row.label,
            neck_min_cm=row.neck[0],
            neck_cm=row.neck[1],
            chest_min_cm=row.chest[0],
            chest_cm=row.chest[1],
            back_min_cm=row.back[0],
            back_cm=row.back[1],
            sort_order=number,
        )
        for number, row in enumerate(table.rows)
    }
    product.size_measure_type = table.measure_type
    db.add_all(sizes.values())
    db.flush()
    for option in options:
        size = sizes.get(size_in_option(option.name) or "")
        option.size_id = size.id if size else None
    text = table_text(table)
    note = f" 빼놓은 사이즈: {', '.join(left_out)}" if left_out else ""
    db.add(
        SellerAiInspection(
            product_id=product_id,
            inspection_type="ai_extract",
            target_field=SIZE_FIELD,
            proposed_value=text,
            applied_value=text,
            evidence_summary=f"상품 사진의 사이즈표를 AI가 두 번 똑같이 읽어 저장했어요.{note}",
            status="approved",
            resolved_at=func.now(),
        )
    )
    db.commit()
    return "saved"


def save_needs_check(db: Session, product_id: UUID, reason: str, text: str | None) -> None:
    """사람이 확인할 목록에 남긴다. 상품의 사이즈는 비워 둔다."""
    db.get_one(Product, product_id)
    db.add(
        SellerAiInspection(
            product_id=product_id,
            inspection_type="ai_extract",
            target_field=SIZE_FIELD,
            proposed_value=text,
            evidence_summary=f"사이즈표 확인이 필요해요. {reason}",
            status="pending",
        )
    )
    db.commit()


def list_checks(db: Session, status: str) -> list[str]:
    """pending이면 확인할 옷, approved면 저절로 저장한 옷을 한 줄씩 돌려준다."""
    rows = db.execute(
        select(Product.id, Product.name, SellerAiInspection)
        .join(SellerAiInspection, SellerAiInspection.product_id == Product.id)
        .where(*IS_SIZE, SellerAiInspection.status == status)
        .order_by(Product.name, Product.id)
    ).all()
    return [
        f"{product_id} {name}\n  {check.evidence_summary}"
        + (f"\n  {check.proposed_value}".replace("\n", "\n  ") if check.proposed_value else "")
        for product_id, name, check in rows
    ]


def read_again(db: Session, product_id: UUID) -> bool:
    """확인할 목록에서 빼서 다시 저절로 읽게 한다. 목록에 없으면 False."""
    removed = db.execute(
        delete(SellerAiInspection)
        .where(
            SellerAiInspection.product_id == product_id,
            *IS_SIZE,
            SellerAiInspection.status == "pending",
        )
        .returning(SellerAiInspection.id)
    ).all()
    db.commit()
    return bool(removed)


def undo(db: Session, product_id: UUID) -> bool:
    """저절로 저장한 사이즈를 지우고 확인할 목록으로 옮긴다. 사람이 넣은 사이즈면 False.

    이미 만들어진 3D 옷은 지우지 않는다.
    """
    product = db.get(Product, product_id, with_for_update=True)
    check = db.scalar(
        select(SellerAiInspection).where(
            SellerAiInspection.product_id == product_id,
            *IS_SIZE,
            SellerAiInspection.status == "approved",
        )
    )
    if product is None or check is None:
        return False
    db.execute(
        update(ProductOption).where(ProductOption.product_id == product_id).values(size_id=None)
    )
    db.execute(delete(ProductSize).where(ProductSize.product_id == product_id))
    product.size_measure_type = None
    check.status, check.applied_value, check.resolved_at = "pending", None, None
    check.evidence_summary = "사이즈표 확인이 필요해요. 저절로 저장한 값을 사람이 지웠어요."
    db.commit()
    return True


def _options(db: Session, product_id: UUID) -> list[ProductOption]:
    return list(
        db.scalars(
            select(ProductOption).where(
                ProductOption.product_id == product_id, ProductOption.is_active
            )
        )
    )


def _sold_sizes(options: list[ProductOption]) -> set[str]:
    return {size for option in options if (size := size_in_option(option.name))}


def _read_today(db: Session) -> int:
    """지난 24시간에 읽은 옷의 수. 서버를 다시 켜도 이어서 센다."""
    count = select(func.count(SellerAiInspection.id)).where(
        *IS_SIZE, SellerAiInspection.created_at > func.now() - func.make_interval(0, 0, 0, 1)
    )
    return db.scalar(count) or 0


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    choice = parser.add_mutually_exclusive_group()
    choice.add_argument("--again", type=UUID, metavar="상품번호", help="이 옷을 다시 읽게 한다")
    choice.add_argument("--undo", type=UUID, metavar="상품번호", help="저절로 저장한 값을 지운다")
    args = parser.parse_args()
    with Session(engine) as session:
        if args.again:
            done = read_again(session, args.again)
            print("다시 읽을 차례에 넣었습니다." if done else "확인할 목록에 없는 상품입니다.")
        elif args.undo:
            done = undo(session, args.undo)
            print("사이즈를 지웠습니다." if done else "저절로 저장한 사이즈가 없는 상품입니다.")
        else:
            for title, state in (("저장한 옷", "approved"), ("확인할 옷", "pending")):
                lines = list_checks(session, state)
                print("\n".join([f"== {title} {len(lines)}개", *lines]))
