"""실착 치수 보정 제안. 후기가 겹치면 제안을 남기고, 판매자가 정한 대로만 치수를 바꾼다.

후기에는 작았는지 컸는지만 있어 새 숫자를 계산할 수 없다. 그래서 만드는 제안에는 숫자가 없고,
판매자가 옷을 다시 재서 적는다.
"""

from collections import defaultdict
from uuid import UUID

from fastapi import HTTPException
from sqlalchemy import and_, func, or_, select, tuple_
from sqlalchemy.orm import Session

from app.products.models import Product, ProductOption, ProductSize
from app.products.size_checks import SIZE_FIELD
from app.products.size_table import PARTS, SizeTableError, read_cell
from app.reviews.models import Review
from app.reviews.summary import MIN_DOGS, answer_counts, count_dogs
from app.seller.models import SellerAiInspection, SellerStore
from app.seller.product_schemas import (
    FitCorrection,
    FitCorrectionList,
    FitIssue,
    ResolvedCorrection,
    SizeInput,
    SizeRead,
    SizeTableInput,
)
from app.seller.product_sizes import PART_NAMES, save_checked, saved_rows, shoe_ids
from app.seller.service import owned_product_ids_select

IS_FIT = SellerAiInspection.inspection_type == "fit_correction"
SHOWN_RESOLVED = 20


def suggest(db: Session, store_id: UUID) -> None:
    """같은 사이즈를 3마리 이상이 작다거나 크다고 했으면 숫자 없는 제안을 남긴다.

    판매자가 한 번 정한 사이즈는 그 뒤에 쓴 후기만 센다. 후기가 지워져 모자라면 제안도 지운다.
    """
    if not _changes(db, store_id):
        return  # 화면을 열 때마다 잠그거나 저장하지 않는다
    # 두 화면이 함께 불러도 제안이 두 번 생기지 않게 한 줄로 세우고 다시 본다
    db.execute(
        select(SellerStore.id).where(SellerStore.id == store_id).with_for_update(key_share=True)
    )
    for (product_id, size_label), row, evidence in _changes(db, store_id):
        if row is None:
            db.add(
                SellerAiInspection(
                    product_id=product_id,
                    inspection_type="fit_correction",
                    target_field=SIZE_FIELD,
                    size_label=size_label,
                    evidence_summary=evidence,
                )
            )
        elif evidence is None:
            db.delete(row)
        else:
            row.evidence_summary = evidence
    db.commit()


def _changes(
    db: Session, store_id: UUID
) -> list[tuple[tuple[UUID, str | None], SellerAiInspection | None, str | None]]:
    """새로 만들거나 고치거나 지울 제안. (상품과 사이즈, 지금 제안, 새 까닭)"""
    owned = owned_product_ids_select(store_id)
    decided = {}
    numbered: set[tuple[UUID, str | None]] = set()
    waiting: dict[tuple[UUID, str | None], SellerAiInspection] = {}
    for row in db.scalars(
        select(SellerAiInspection)
        .where(IS_FIT, _in(owned))
        .execution_options(populate_existing=True)  # 잠근 뒤에는 새로 읽는다
    ):
        key = (row.product_id, row.size_label)
        if row.status != "pending":
            if row.resolved_at and (key not in decided or decided[key] < row.resolved_at):
                decided[key] = row.resolved_at
        elif row.target_field == SIZE_FIELD:
            waiting[key] = row
        else:
            numbered.add(key)

    reviews: dict[tuple[UUID, str | None], list[Review]] = defaultdict(list)
    same_size = and_(
        ProductSize.product_id == Review.product_id,
        ProductSize.size_label == Review.size_label,
        # 이제 팔지 않는 사이즈는 뺀다
        ProductSize.id.in_(select(ProductOption.size_id).where(ProductOption.is_active)),
    )
    size = Review.answers["size"].astext
    # 작거나 컸다는 후기가 모자란 사이즈는 읽지 않는다
    enough = (
        select(Review.product_id, Review.size_label)
        .where(Review.product_id.in_(owned))
        .group_by(Review.product_id, Review.size_label)
        .having(
            or_(*(func.count().filter(size == value) >= MIN_DOGS for value in ("small", "large")))
        )
    )
    for review in db.scalars(
        select(Review)
        .join(ProductSize, same_size)
        .where(tuple_(Review.product_id, Review.size_label).in_(enough))
    ):
        key = (review.product_id, review.size_label)
        if key not in decided or review.created_at > decided[key]:
            reviews[key].append(review)

    changes = []
    for key in reviews.keys() | waiting.keys():
        evidence = None if key in numbered else _evidence(key[1], reviews.get(key, []))
        row = waiting.get(key)
        if evidence != (row.evidence_summary if row else None):
            changes.append((key, row, evidence))
    return changes


def list_corrections(db: Session, store_id: UUID) -> FitCorrectionList:
    owned = owned_product_ids_select(store_id)
    products = {row.id: row for row in db.scalars(select(Product).where(Product.id.in_(owned)))}
    shoes = shoe_ids(db, list(products.values()))
    mine = select(SellerAiInspection).where(IS_FIT, _in(owned))
    corrections = []
    sizes: dict[UUID, dict[str, SizeRead]] = {}
    for row in db.scalars(
        mine.where(SellerAiInspection.status == "pending").order_by(
            SellerAiInspection.created_at, SellerAiInspection.id
        )
    ):
        if row.product_id not in sizes:
            sizes[row.product_id] = {size.label: size for size in saved_rows(db, row.product_id)}
        saved = sizes[row.product_id]
        if row.size_label not in saved:
            continue  # 이제 팔지 않는 사이즈
        part = _part(row)
        corrections.append(
            FitCorrection(
                correction_id=row.id,
                product_id=row.product_id,
                product_name=products[row.product_id].name,
                is_shoes=row.product_id in shoes,
                evidence=row.evidence_summary,
                row=saved[row.size_label],
                part=part,
                proposed=row.proposed_value if part else None,
            )
        )
    resolved = db.scalars(
        mine.where(SellerAiInspection.status != "pending")
        .order_by(SellerAiInspection.resolved_at.desc().nulls_last())
        .limit(SHOWN_RESOLVED)
    )
    return FitCorrectionList(
        corrections=corrections,
        resolved=[
            ResolvedCorrection(
                correction_id=row.id,
                product_id=row.product_id,
                product_name=products[row.product_id].name,
                size_label=row.size_label,
                status=row.status,
                before=row.current_value,
                after=row.applied_value,
                resolved_at=row.resolved_at,
            )
            for row in resolved
        ],
        issues=_issues(db, store_id),
    )


def decide(db: Session, store_id: UUID, correction_id: UUID, row: SizeInput | None) -> None:
    """치수와 처리 기록을 함께 저장한다. row가 없으면 치수는 그대로 둔다."""
    correction = db.scalar(
        select(SellerAiInspection)
        .where(
            SellerAiInspection.id == correction_id, IS_FIT, _in(owned_product_ids_select(store_id))
        )
        .with_for_update()
    )
    if correction is None:
        raise HTTPException(404, "제안을 찾을 수 없습니다.")
    if correction.status != "pending":
        raise HTTPException(409, "이미 처리한 제안입니다.")
    if row is None:
        correction.status = "rejected"
        correction.decision_note = "판매자가 지금 치수를 그대로 두기로 했어요."
    else:
        _apply(db, correction, row)
    correction.resolved_at = func.now()
    db.commit()


def _apply(db: Session, correction: SellerAiInspection, row: SizeInput) -> None:
    product = db.get_one(
        Product, correction.product_id, with_for_update=True, populate_existing=True
    )
    saved = {size.label: size for size in saved_rows(db, product.id)}
    before = saved.get(correction.size_label or "")
    if before is None or row.label != before.label:
        raise HTTPException(422, "제안한 사이즈의 치수만 바꿀 수 있습니다.")
    changed = [part for part in PART_NAMES if getattr(row, part) != getattr(before, part)]
    if not changed:
        raise HTTPException(422, "바뀐 치수가 없어요. 바꿀 것이 없으면 그대로 두기를 눌러 주세요.")
    rows = [
        row if label == row.label else SizeInput(**size.model_dump())
        for label, size in saved.items()
    ]
    # 나머지 사이즈와 안 고친 칸은 save_sizes가 그대로 둔다
    measure_type = product.size_measure_type
    save_checked(db, product, SizeTableInput.model_construct(measure_type=measure_type, rows=rows))
    part = _part(correction)
    as_proposed = changed == [part] and _same(getattr(row, part), correction.proposed_value)
    correction.status = "approved" if as_proposed else "modified"
    correction.current_value = _text(before, changed)
    correction.applied_value = _text(row, changed)
    correction.decision_note = (
        "판매자가 제안대로 바꿨어요." if as_proposed else "판매자가 치수를 직접 고쳤어요."
    )


def _evidence(size_label: str | None, reviews: list[Review]) -> str | None:
    """제안하는 까닭. 작거나 컸다는 강아지가 3마리가 안 되면 None"""
    counts = answer_counts(reviews, ("size",)).get("size", {})
    said = [
        f"{counts[value]}마리가 '{name}'"
        for value, name in (("small", "작았어요"), ("large", "컸어요"))
        if value in counts
    ]
    if max(counts.get("small", 0), counts.get("large", 0)) < MIN_DOGS:
        return None
    text = f"{size_label} 후기 {count_dogs(reviews)}마리 중 {', '.join(said)}라고 했어요."
    if examples := sum(review.source == "example" for review in reviews):
        text += f" (예시 후기 {examples}건 포함)"
    return text


def _issues(db: Session, store_id: UUID) -> list[FitIssue]:
    size = Review.answers["size"].astext
    counts: dict[UUID, dict[str, int]] = defaultdict(dict)
    for product_id, value, count in db.execute(
        select(Review.product_id, size, func.count())
        .where(
            Review.product_id.in_(owned_product_ids_select(store_id)), size.in_(("small", "large"))
        )
        .group_by(Review.product_id, size)
    ):
        counts[product_id][value] = count
    return [
        FitIssue(product_id=key, small=value.get("small", 0), large=value.get("large", 0))
        for key, value in counts.items()
    ]


def _in(owned):
    return SellerAiInspection.product_id.in_(owned)


def _part(row: SellerAiInspection) -> str | None:
    part = row.target_field.removesuffix("_cm")
    return part if part in PARTS else None


def _same(text: str, proposed: str | None) -> bool:
    try:
        return read_cell(text) == read_cell(proposed)
    except SizeTableError:
        return False


def _text(row, parts: list[str]) -> str:
    return ", ".join(f"{PART_NAMES[part]} {getattr(row, part) or '없음'}" for part in parts)
