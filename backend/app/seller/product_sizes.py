"""판매자가 사진을 보고 사이즈를 적거나, AI가 확인을 부탁한 사이즈표를 승인한다.

AI가 두 번 똑같이 읽어 저절로 저장하는 일은 products/size_checks.py가 그대로 한다.
"""

import re
from collections import defaultdict
from collections.abc import Collection, Sequence
from decimal import Decimal
from uuid import UUID

from fastapi import HTTPException
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.core.config import settings
from app.core.images import build_public_image_url
from app.products.models import Product, ProductOption, ProductSize, ProductSizeFitCondition
from app.products.size_checks import CLOTHES, IS_SIZE
from app.products.size_table import (
    LEAST_CHEST,
    PARTS,
    POSSIBLE,
    SizeTableError,
    read_cell,
    size_in_option,
)
from app.seller.models import SellerAiInspection, SellerProductConfig, SellerStore
from app.seller.product_schemas import (
    MeasureType,
    SizeInput,
    SizeRead,
    SizeReview,
    SizeStatus,
    SizeTableInput,
)
from app.size_verdicts.manual import is_shoe

SHOES = "shoes"  # 공통코드 PRODUCT_TAG의 신발
# 신발 치수는 product_size_fit_conditions에 "<이름>_cm"으로 저장한다
FOOT_PARTS = ("foot_length", "foot_width")
_PART_NAMES = {
    "neck": "목둘레", "chest": "가슴둘레", "back": "등길이",
    "foot_length": "발길이", "foot_width": "발볼",
}  # fmt: skip
_FOOT_POSSIBLE = (1, 20)
# size_table.table_text가 적는 줄. 예: "S: 목 28, 가슴 34~36, 등 없음"
_LINE = re.compile(r"(.+): 목 (\S+), 가슴 (\S+), 등 (\S+)")

type Cell = tuple[float | None, float | None]


def size_statuses(
    db: Session, products: Sequence[Product]
) -> dict[UUID, tuple[SizeStatus, str | None]]:
    """옷마다 사이즈가 어디까지 됐는지와 그 까닭. 옷이 아닌 상품은 넣지 않는다."""
    clothes = [product for product in products if product.category == CLOTHES]
    ids = [product.id for product in clothes]
    if not ids:
        return {}
    saved = set(db.scalars(select(ProductSize.product_id).where(ProductSize.product_id.in_(ids))))
    pending = {
        row.product_id: row.evidence_summary
        for row in db.scalars(
            select(SellerAiInspection).where(
                SellerAiInspection.product_id.in_(ids),
                *IS_SIZE,
                SellerAiInspection.status == "pending",
            )
        )
    }
    shoes = _shoes(db, clothes)
    sized = {
        product_id
        for product_id, name in db.execute(
            select(ProductOption.product_id, ProductOption.name).where(
                ProductOption.product_id.in_(ids), ProductOption.is_active
            )
        )
        if size_in_option(name)
    }
    result: dict[UUID, tuple[SizeStatus, str | None]] = {}
    for product in clothes:
        if product.id in saved:
            result[product.id] = ("saved", None)
        elif product.id in shoes:
            result[product.id] = ("by_hand", "신발 사이즈표는 AI가 읽지 않아요.")
        elif product.id in pending:
            result[product.id] = ("needs_check", pending[product.id])
        elif not (settings.read_sizes_per_day and settings.dog_clothes_url):
            result[product.id] = ("by_hand", "지금은 AI가 사이즈표를 읽지 않아요.")
        elif not any(block.get("type") == "image" for block in product.description or []):
            result[product.id] = ("by_hand", "상세 사진이 없어서 AI가 읽을 수 없어요.")
        elif product.id not in sized:
            result[product.id] = ("by_hand", "옵션에 S, M 같은 사이즈가 없어요.")
        else:
            result[product.id] = ("reading", None)
    return result


def get_review(db: Session, user_id: UUID, product_id: UUID) -> SizeReview:
    product = _find(db, user_id, product_id)
    status, reason = size_statuses(db, [product])[product_id]
    for part, part_name in _PART_NAMES.items():
        reason = reason and re.sub(rf"\b{part}\b", part_name, reason)
    options = _options(db, product_id)
    is_shoes = product_id in _shoes(db, [product])
    check = None if is_shoes else _pending(db, product_id)
    read = _read_lines(check.proposed_value if check else None)
    measure_type: MeasureType | None = None
    if check and (check.proposed_value or "").startswith("[옷 치수"):
        measure_type = "garment"
    rows = [read.get(label, _read(label)) for label in _by_label(options)]
    if status == "saved":
        measure_type = product.size_measure_type
        feet = _saved_feet(db, product_id)
        rows = [
            _read(
                size.size_label,
                _show(size.neck_min_cm, size.neck_cm),
                _show(size.chest_min_cm, size.chest_cm),
                _show(size.back_min_cm, size.back_cm),
                *(_show(*feet.get((size.id, part), (None, None))) for part in FOOT_PARTS),
            )
            for size in db.scalars(
                select(ProductSize)
                .where(ProductSize.product_id == product_id)
                .order_by(ProductSize.sort_order)
            )
        ]
    photos = [product.s3_key, *(b.get("s3_key") for b in product.description or [])]
    return SizeReview(
        product_id=product_id,
        name=product.name,
        is_shoes=is_shoes,
        status=status,
        reason=reason,
        photos=[build_public_image_url(key) for key in photos if isinstance(key, str) and key],
        measure_type=measure_type,
        rows=rows,
    )


def approve_sizes(db: Session, user_id: UUID, product_id: UUID, table: SizeTableInput) -> None:
    """사이즈, 옵션 연결, 치수 기준, 확인 기록을 함께 저장한다. 하나라도 실패하면 모두 되돌린다."""
    product = _find(db, user_id, product_id, lock=True)
    options = _options(db, product_id)
    has_sizes = db.scalar(select(ProductSize.id).where(ProductSize.product_id == product_id))
    if has_sizes or any(option.size_id is not None for option in options):
        raise HTTPException(409, "이미 사이즈가 저장된 상품입니다.")
    add_sizes(db, product, options, table)
    if (check := _pending(db, product_id)) is not None:
        check.status = "approved"
        check.applied_value = _as_text(table)
        check.decision_note = "판매자가 사진을 보고 사이즈표를 확인했어요."
        check.resolved_at = func.now()
    db.commit()


def add_sizes(
    db: Session, product: Product, options: Sequence[ProductOption], table: SizeTableInput
) -> None:
    """사이즈를 넣고 옵션과 잇는다. 저장(commit)은 부르는 쪽이 한다."""
    by_label = _by_label(options)
    labels = [size_in_option(row.label) or row.label for row in table.rows]  # s → S
    if len(set(labels)) != len(labels) or set(labels) != set(by_label):
        raise HTTPException(422, "옵션에 있는 사이즈와 같은 사이즈만 적을 수 있습니다.")
    is_shoes = product.id in _shoes(db, [product])
    parts, others = (FOOT_PARTS, PARTS) if is_shoes else (PARTS, FOOT_PARTS)
    if any(getattr(row, part) for row in table.rows for part in others):
        raise HTTPException(422, "신발은 발길이와 발볼만, 다른 옷은 목·가슴·등만 적을 수 있습니다.")
    if not any(getattr(row, part) for row in table.rows for part in parts):
        raise HTTPException(422, "치수를 하나 이상 적어 주세요.")
    for order, (label, row) in enumerate(zip(labels, table.rows, strict=True)):
        neck, chest, back = (_cell(row, part, table.measure_type) for part in PARTS)
        if chest[1] is not None and back[1] is not None and chest[1] < back[1] * LEAST_CHEST:
            raise HTTPException(
                422,
                f"{row.label}: 가슴둘레가 등길이보다 너무 작습니다. "
                "펼쳐 놓고 잰 단면이면 2배로 적어 주세요.",
            )
        size = ProductSize(
            product_id=product.id,
            size_label=label,
            neck_min_cm=neck[0],
            neck_cm=neck[1],
            chest_min_cm=chest[0],
            chest_cm=chest[1],
            back_min_cm=back[0],
            back_cm=back[1],
            sort_order=order,
        )
        db.add(size)
        db.flush()
        for part in FOOT_PARTS:
            low, high = _cell(row, part, table.measure_type)
            if high is not None:
                # 하한이 없으면 "이하 모두"라는 뜻이 되므로, 숫자가 하나면 양쪽에 같은 값을 넣는다
                db.add(
                    ProductSizeFitCondition(
                        size_id=size.id,
                        condition_code=f"{part}_cm",
                        min_value=Decimal(str(high if low is None else low)),
                        max_value=Decimal(str(high)),
                        min_inclusive=True,
                        max_inclusive=True,
                    )
                )
        for option in by_label[label]:
            option.size_id = size.id
    product.size_measure_type = table.measure_type


def _cell(row: SizeInput, part: str, measure_type: str | None) -> Cell:
    text = getattr(row, part)
    name = f"{row.label} {_PART_NAMES[part]}"
    try:
        low, high = read_cell(text)
    except SizeTableError as error:
        raise HTTPException(422, f"{name} 칸은 34나 28~32처럼 적어 주세요.") from error
    least, most = _FOOT_POSSIBLE if part in FOOT_PARTS else POSSIBLE[part]
    if any(value is not None and not least <= value <= most for value in (low, high)):
        raise HTTPException(422, f"{name} 칸은 {least}~{most}cm 사이로 적어 주세요.")
    # 옷 치수의 범위는 작은 값만 쓴다. 까닭은 size_table._one_number에 있다
    return (None, low) if measure_type == "garment" and low is not None else (low, high)


def _find(db: Session, user_id: UUID, product_id: UUID, *, lock: bool = False) -> Product:
    query = (
        select(Product)
        .join(SellerProductConfig, SellerProductConfig.product_id == Product.id)
        .join(SellerStore, SellerStore.id == SellerProductConfig.store_id)
        .where(
            Product.id == product_id, Product.category == CLOTHES, SellerStore.user_id == user_id
        )
    )
    if lock:  # AI가 같은 상품을 저장하는 중이면 끝날 때까지 기다린다
        query = query.with_for_update(of=Product).execution_options(populate_existing=True)
    product = db.scalar(query)
    if product is None:
        raise HTTPException(404, "사이즈를 적을 상품을 찾을 수 없습니다.")
    return product


def _shoes(db: Session, products: Collection[Product]) -> set[UUID]:
    """신발인 상품. 사이즈 판정과 같은 기준으로 고른다."""
    ids = [product.id for product in products]
    found = db.execute(
        select(SellerProductConfig.product_id, SellerProductConfig.category_detail).where(
            SellerProductConfig.product_id.in_(ids)
        )
    )
    details = {product_id: detail for product_id, detail in found}
    return {
        product.id
        for product in products
        if is_shoe(
            category=product.category,
            tags=product.tags or [],
            category_detail=details.get(product.id),
        )
    }


def _saved_feet(db: Session, product_id: UUID) -> dict[tuple[UUID, str], Cell]:
    rows = db.scalars(
        select(ProductSizeFitCondition)
        .join(ProductSize, ProductSize.id == ProductSizeFitCondition.size_id)
        .where(
            ProductSize.product_id == product_id,
            ProductSizeFitCondition.condition_code.in_([f"{part}_cm" for part in FOOT_PARTS]),
        )
    )
    return {
        (row.size_id, row.condition_code.removesuffix("_cm")): (
            None if row.min_value is None else float(row.min_value),
            None if row.max_value is None else float(row.max_value),
        )
        for row in rows
    }


def _options(db: Session, product_id: UUID) -> list[ProductOption]:
    mine = select(ProductOption).where(
        ProductOption.product_id == product_id, ProductOption.is_active
    )
    return list(db.scalars(mine.order_by(ProductOption.sort_order, ProductOption.id)))


def _by_label(options: Sequence[ProductOption]) -> dict[str, list[ProductOption]]:
    """사이즈 이름마다 옵션. 옵션에 S, M 같은 말이 없으면 옵션 이름을 그대로 쓴다."""
    groups: dict[str, list[ProductOption]] = defaultdict(list)
    for option in options:
        groups[size_in_option(option.name) or option.name].append(option)
    return groups


def _pending(db: Session, product_id: UUID) -> SellerAiInspection | None:
    return db.scalar(
        select(SellerAiInspection)
        .where(
            SellerAiInspection.product_id == product_id,
            *IS_SIZE,
            SellerAiInspection.status == "pending",
        )
        .order_by(SellerAiInspection.created_at.desc())
    )


def _read_lines(text: str | None) -> dict[str, SizeRead]:
    found = [match.groups() for line in (text or "").splitlines() if (match := _LINE.match(line))]
    return {
        label: _read(label, *("" if value == "없음" else value for value in values))
        for label, *values in found
    }


def _read(
    label: str,
    neck: str = "",
    chest: str = "",
    back: str = "",
    foot_length: str = "",
    foot_width: str = "",
) -> SizeRead:
    return SizeRead(
        label=label,
        neck=neck,
        chest=chest,
        back=back,
        foot_length=foot_length,
        foot_width=foot_width,
    )


def _show(low: float | None, high: float | None) -> str:
    if high is None:
        return ""
    return f"{high:g}" if low is None or low == high else f"{low:g}~{high:g}"


def _as_text(table: SizeTableInput) -> str:
    kind = {"garment": "옷 치수", "body": "강아지 몸 치수"}.get(
        table.measure_type or "", "무엇을 잰 것인지 모름"
    )
    if any(row.foot_length or row.foot_width for row in table.rows):
        kind = {"garment": "신발 치수", "body": "강아지 발 치수"}.get(
            table.measure_type or "", "무엇을 잰 것인지 모름"
        )
        lines = [
            f"{row.label}: 발길이 {row.foot_length or '없음'}, 발볼 {row.foot_width or '없음'}"
            for row in table.rows
        ]
        return "\n".join([f"[{kind}, cm]", *lines])
    lines = [
        f"{row.label}: 목 {row.neck or '없음'}, 가슴 {row.chest or '없음'}, 등 {row.back or '없음'}"
        for row in table.rows
    ]
    return "\n".join([f"[{kind}, cm]", *lines])
