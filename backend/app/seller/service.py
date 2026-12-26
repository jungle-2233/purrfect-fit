import re
from collections import defaultdict
from datetime import UTC, datetime
from typing import Any
from uuid import UUID

from fastapi import HTTPException
from sqlalchemy import delete, func, select
from sqlalchemy.orm import Session

from app.codes.models import CommonCode
from app.orders.models import Order, OrderItem
from app.products.models import Product, ProductIngredient, ProductOption, ProductSize
from app.reviews.models import Review, ReviewImage
from app.seller.models import (
    SellerAiInspection,
    SellerInquiry,
    SellerProductConfig,
    SellerReviewReply,
    SellerSpecCell,
    SellerStore,
)
from app.seller.schemas import (
    DashboardProductItemSchema,
    DecideInspectionRequest,
    RepeatFitIssueProductSchema,
    ReplyReviewRequest,
    ResolveQnaRequest,
    ResolveQnaResponse,
    SellerAiAnsweredSchema,
    SellerDashboardBadgesSchema,
    SellerDashboardKpisSchema,
    SellerDashboardResponse,
    SellerInspectionItemSchema,
    SellerInspectionListResponse,
    SellerOrderCountsSchema,
    SellerOrderItemSchema,
    SellerOrderListResponse,
    SellerOrderSchema,
    SellerProductDetailResponse,
    SellerProductOptionSchema,
    SellerProductSizeSchema,
    SellerProductUpsertRequest,
    SellerQnaClusterItemSchema,
    SellerQnaClusterSchema,
    SellerQnaResponse,
    SellerQnaSummarySchema,
    SellerReviewItemSchema,
    SellerReviewListResponse,
    SellerReviewSummarySchema,
    SellerSpecCellInputSchema,
    SellerSpecCellSchema,
    SellerStoreSchema,
    ShipOrderRequest,
    ShippingPolicySchema,
    UrgentRequestSchema,
)
from app.seller.seed import ensure_seller_seed

SIZE_MEASURE_KEYS = ("neck_cm", "chest_cm", "back_cm", "sleeve_cm", "width_cm")
MEASURE_KEY_ALIASES: dict[str, str] = {
    "neck_cm": "neck_cm",
    "neckCm": "neck_cm",
    "chest_cm": "chest_cm",
    "chestCm": "chest_cm",
    "back_cm": "back_cm",
    "backCm": "back_cm",
    "sleeve_cm": "sleeve_cm",
    "sleeveCm": "sleeve_cm",
    "width_cm": "width_cm",
    "widthCm": "width_cm",
}

ILLEGAL_RETURN_PHRASES = (
    "단순변심 반품 불가",
    "개봉 후 무조건 반품 불가",
    "전액 구매자 부담",
)

REQUIRED_NOTICE_KEYS_BY_CATEGORY: dict[str, tuple[str, ...]] = {
    "clothes": ("material", "origin", "manufacturer", "careMethod"),
    "outdoor": ("material", "origin", "manufacturer", "careMethod"),
    "hygiene": ("material", "origin", "manufacturer", "careMethod"),
    "living": ("material", "origin", "manufacturer", "careMethod"),
    "toy": ("material", "origin", "manufacturer", "careMethod"),
    "food": ("origin", "manufacturer", "expirationDate", "storageMethod"),
    "snack": ("origin", "manufacturer", "expirationDate", "storageMethod"),
    "health": ("origin", "manufacturer", "expirationDate", "storageMethod"),
}

FIT_ISSUE_SIZE_ANSWERS = {"small", "tight", "large", "loose"}


def _normalize_measure_key(raw_key: str) -> str:
    return MEASURE_KEY_ALIASES.get(raw_key, raw_key)


def _parse_positive_float(raw_value: str | None, field_label: str) -> float | None:
    if raw_value is None:
        return None
    cleaned = raw_value.strip()
    if not cleaned or cleaned in {"-", "미기재", "확인필요", "unconfirmed"}:
        return None
    try:
        parsed = float(cleaned)
    except ValueError as err:
        raise HTTPException(
            status_code=400,
            detail=f"{field_label} 값은 올바른 숫자여야 합니다: '{raw_value}'",
        ) from err
    if parsed <= 0:
        raise HTTPException(
            status_code=400,
            detail=f"{field_label} 값은 0보다 커야 합니다.",
        )
    return parsed


def _validate_common_code(db: Session, group_code: str, code: str, label: str) -> None:
    exists = db.scalar(
        select(CommonCode.code).where(
            CommonCode.group_code == group_code,
            CommonCode.code == code,
        )
    )
    if exists is None:
        raise HTTPException(
            status_code=400,
            detail=f"유효하지 않은 {label} 코드입니다: '{code}'",
        )


def _get_default_store(db: Session) -> SellerStore:
    store = db.scalar(select(SellerStore).limit(1))
    if store is None:
        raise HTTPException(status_code=404, detail="판매자 스토어를 찾을 수 없습니다.")
    return store


def _ensure_product_config(
    db: Session, product: Product, store: SellerStore
) -> SellerProductConfig:
    config = db.scalar(
        select(SellerProductConfig).where(SellerProductConfig.product_id == product.id)
    )
    if config is None:
        config = SellerProductConfig(
            product_id=product.id,
            store_id=store.id,
            sale_status="on_sale" if product.is_active else "pending_review",
            published_spec_version=1,
            ai_extract_status="idle",
            search_keywords=[],
            notice_info={},
            shipping_policy=ShippingPolicySchema().model_dump(by_alias=True),
        )
        db.add(config)
        db.flush()
    return config


def _build_shipping_policy(raw_policy: dict[str, Any] | None) -> ShippingPolicySchema:
    if not raw_policy:
        return ShippingPolicySchema()
    return ShippingPolicySchema.model_validate(raw_policy)


def _build_product_detail(
    db: Session, product: Product, config: SellerProductConfig
) -> SellerProductDetailResponse:
    sizes = db.scalars(
        select(ProductSize)
        .where(ProductSize.product_id == product.id)
        .order_by(ProductSize.sort_order, ProductSize.size_label)
    ).all()
    size_label_by_id = {s.id: s.size_label for s in sizes}

    options = db.scalars(
        select(ProductOption)
        .where(ProductOption.product_id == product.id)
        .order_by(ProductOption.sort_order, ProductOption.name)
    ).all()

    cells = db.scalars(
        select(SellerSpecCell)
        .where(SellerSpecCell.product_id == product.id)
        .order_by(SellerSpecCell.size_label, SellerSpecCell.measure_key)
    ).all()

    return SellerProductDetailResponse(
        product_id=product.id,
        name=product.name,
        brand=product.brand,
        category=product.category,
        category_detail=config.category_detail,
        price=product.price,
        image_url=product.s3_key,
        sale_status=config.sale_status,  # type: ignore[arg-type]
        is_stretchy=product.is_stretchy,
        size_measure_type=product.size_measure_type,  # type: ignore[arg-type]
        raw_ingredients=product.raw_ingredients,
        raw_materials=product.raw_materials,
        tags=list(product.tags or []),
        description=list(product.description or []),
        published_spec_version=config.published_spec_version,
        ai_extract_status=config.ai_extract_status,
        sizes=[
            SellerProductSizeSchema(
                size_id=s.id,
                size_label=s.size_label,
                neck_cm=s.neck_cm,
                chest_cm=s.chest_cm,
                back_cm=s.back_cm,
                sleeve_cm=s.sleeve_cm,
                width_cm=s.width_cm,
                sort_order=s.sort_order,
            )
            for s in sizes
        ],
        options=[
            SellerProductOptionSchema(
                option_id=o.id,
                size_label=size_label_by_id.get(o.size_id) if o.size_id else None,
                name=o.name,
                extra_price=o.extra_price,
                stock=o.stock,
                is_active=o.is_active,
                sort_order=o.sort_order,
            )
            for o in options
        ],
        spec_cells=[
            SellerSpecCellSchema(
                cell_id=c.id,
                size_label=c.size_label,
                measure_key=c.measure_key,
                extracted_value=c.extracted_value,
                confirmed_value=c.confirmed_value,
                confidence=c.confidence,
                cell_status=c.cell_status,  # type: ignore[arg-type]
                anomaly_reason=c.anomaly_reason,
                crop_ref=c.crop_ref,
                measure_basis=c.measure_basis,  # type: ignore[arg-type]
                is_published_synced=c.is_published_synced,
            )
            for c in cells
        ],
        search_keywords=list(config.search_keywords or []),
        notice_info=dict(config.notice_info or {}),
        shipping_policy=_build_shipping_policy(config.shipping_policy),
    )


def _validate_publish_invariants(
    category: str,
    notice_info: dict[str, str],
    shipping_policy: ShippingPolicySchema,
    effective_cells: list[SellerSpecCellInputSchema] | list[SellerSpecCell],
) -> None:
    pending_cells = [
        c
        for c in effective_cells
        if c.cell_status in ("pending_anomaly", "pending_low_confidence")
    ]
    if pending_cells:
        labels = ", ".join(f"{c.size_label}:{c.measure_key}" for c in pending_cells)
        raise HTTPException(
            status_code=400,
            detail=f"미검수 AI 치수 셀({labels})을 확인/수정하기 전에 발행할 수 없습니다.",
        )

    for key, val in notice_info.items():
        normalized_val = re.sub(r"\s+", "", val)
        if "상세설명참조" in normalized_val or "상세페이지참조" in normalized_val:
            raise HTTPException(
                status_code=400,
                detail=f"고시정보 '{key}'에 '상세설명 참조'를 입력할 수 없습니다.",
            )

    required_keys = REQUIRED_NOTICE_KEYS_BY_CATEGORY.get(category, ("origin", "manufacturer"))
    missing = [k for k in required_keys if not notice_info.get(k, "").strip()]
    if missing:
        raise HTTPException(
            status_code=400,
            detail=f"카테고리({category}) 필수 고시정보가 누락되었습니다: {', '.join(missing)}",
        )

    compact_notice = re.sub(r"\s+", "", shipping_policy.return_notice)
    for phrase in ILLEGAL_RETURN_PHRASES:
        compact_phrase = re.sub(r"\s+", "", phrase)
        if phrase in shipping_policy.return_notice or compact_phrase in compact_notice:
            raise HTTPException(
                status_code=400,
                detail=f"반품/교환 안내에 법적 금지 문구('{phrase}')를 포함할 수 없습니다.",
            )


def _validate_payload_numbers(payload: SellerProductUpsertRequest) -> None:
    if payload.action == "publish" and payload.price <= 0:
        raise HTTPException(status_code=400, detail="상품 발행 시 가격은 0보다 커야 합니다.")
    if payload.price < 0:
        raise HTTPException(status_code=400, detail="상품 가격은 0 이상이어야 합니다.")
    for s in payload.sizes:
        for key in SIZE_MEASURE_KEYS:
            val = getattr(s, key)
            if val is not None and val <= 0:
                raise HTTPException(
                    status_code=400,
                    detail=f"사이즈 '{s.size_label}'의 {key} 값은 0보다 커야 합니다.",
                )
    for o in payload.options:
        if o.extra_price < 0 or o.stock < 0:
            raise HTTPException(
                status_code=400,
                detail=f"옵션 '{o.name}'의 추가 금액과 재고는 0 이상이어야 합니다.",
            )


def _apply_spec_cells(
    db: Session,
    product_id: UUID,
    cell_inputs: list[SellerSpecCellInputSchema],
    is_published_synced: bool,
) -> list[SellerSpecCell]:
    existing_cells = db.scalars(
        select(SellerSpecCell).where(SellerSpecCell.product_id == product_id)
    ).all()
    by_id = {c.id: c for c in existing_cells}
    by_key = {(c.size_label, _normalize_measure_key(c.measure_key)): c for c in existing_cells}

    updated: list[SellerSpecCell] = []
    for item in cell_inputs:
        measure_key = _normalize_measure_key(item.measure_key)
        cell = by_id.get(item.cell_id) if item.cell_id else None
        if cell is None:
            cell = by_key.get((item.size_label, measure_key))
        if cell is None:
            cell = SellerSpecCell(
                product_id=product_id,
                size_label=item.size_label,
                measure_key=measure_key,
                cell_status=item.cell_status,
            )
            db.add(cell)

        cell.size_label = item.size_label
        cell.measure_key = measure_key
        cell.extracted_value = item.extracted_value
        cell.confirmed_value = item.confirmed_value
        cell.confidence = item.confidence
        cell.cell_status = item.cell_status
        cell.anomaly_reason = item.anomaly_reason
        cell.crop_ref = item.crop_ref
        cell.measure_basis = item.measure_basis
        if is_published_synced and item.cell_status in ("verified", "approved", "missing_fixed"):
            cell.is_published_synced = True
        elif not is_published_synced:
            cell.is_published_synced = False
        updated.append(cell)
    db.flush()
    return db.scalars(
        select(SellerSpecCell).where(SellerSpecCell.product_id == product_id)
    ).all()


def _merge_cells_for_validation(
    existing_cells: list[SellerSpecCell],
    cell_inputs: list[SellerSpecCellInputSchema] | None,
) -> list[SellerSpecCell | SellerSpecCellInputSchema]:
    if cell_inputs is None:
        return list(existing_cells)

    merged_by_id: dict[UUID, SellerSpecCell | SellerSpecCellInputSchema] = {
        c.id: c for c in existing_cells
    }
    by_key: dict[tuple[str, str], UUID] = {
        (c.size_label, _normalize_measure_key(c.measure_key)): c.id
        for c in existing_cells
    }
    extra_inputs: list[SellerSpecCellInputSchema] = []
    for item in cell_inputs:
        norm_key = _normalize_measure_key(item.measure_key)
        matched_id = (
            item.cell_id
            if item.cell_id is not None and item.cell_id in merged_by_id
            else by_key.get((item.size_label, norm_key))
        )
        if matched_id is not None:
            merged_by_id[matched_id] = item
        else:
            extra_inputs.append(item)
    return [*merged_by_id.values(), *extra_inputs]


def _sync_published_sizes_and_options(
    db: Session,
    product: Product,
    payload: SellerProductUpsertRequest,
    cells: list[SellerSpecCell],
) -> None:
    existing_sizes = db.scalars(
        select(ProductSize).where(ProductSize.product_id == product.id)
    ).all()
    sizes_by_label = {s.size_label: s for s in existing_sizes}

    for idx, size_in in enumerate(payload.sizes):
        size_row = sizes_by_label.get(size_in.size_label)
        if size_row is None:
            size_row = ProductSize(
                product_id=product.id,
                size_label=size_in.size_label,
                sort_order=size_in.sort_order or (idx + 1),
            )
            db.add(size_row)
            sizes_by_label[size_in.size_label] = size_row

        size_row.neck_cm = size_in.neck_cm
        size_row.chest_cm = size_in.chest_cm
        size_row.back_cm = size_in.back_cm
        size_row.sleeve_cm = size_in.sleeve_cm
        size_row.width_cm = size_in.width_cm
        size_row.sort_order = size_in.sort_order or (idx + 1)

    # 확정된 AI 셀만 공식 ProductSize에 반영 (미확정/반려 셀은 절대 임의 추정치 반영 금지)
    for cell in cells:
        measure_key = _normalize_measure_key(cell.measure_key)
        if measure_key not in SIZE_MEASURE_KEYS:
            continue
        if cell.cell_status == "rejected":
            cell.is_published_synced = False
            continue
        if cell.cell_status not in ("verified", "approved", "missing_fixed"):
            continue

        raw_val = cell.confirmed_value
        if raw_val is None and cell.cell_status == "verified":
            raw_val = cell.extracted_value

        parsed_val = _parse_positive_float(raw_val, f"{cell.size_label} {measure_key}")
        size_row = sizes_by_label.get(cell.size_label)
        if size_row is None and parsed_val is not None:
            size_row = ProductSize(
                product_id=product.id,
                size_label=cell.size_label,
                sort_order=len(sizes_by_label) + 1,
            )
            db.add(size_row)
            sizes_by_label[cell.size_label] = size_row
        if size_row is not None and parsed_val is not None:
            setattr(size_row, measure_key, parsed_val)
            cell.is_published_synced = True

    db.flush()

    existing_options = db.scalars(
        select(ProductOption).where(ProductOption.product_id == product.id)
    ).all()
    options_by_id = {o.id: o for o in existing_options}

    if payload.options:
        for idx, opt_in in enumerate(payload.options):
            target_size_id: UUID | None = None
            if opt_in.size_label:
                matched_size = sizes_by_label.get(opt_in.size_label)
                if matched_size is None:
                    raise HTTPException(
                        status_code=400,
                        detail=(
                            f"옵션 '{opt_in.name}'의 사이즈 '{opt_in.size_label}'가 "
                            "상품에 없습니다."
                        ),
                    )
                target_size_id = matched_size.id

            if opt_in.option_id is not None:
                opt_row = options_by_id.get(opt_in.option_id)
                if opt_row is None:
                    raise HTTPException(
                        status_code=400,
                        detail="다른 상품의 옵션 ID를 사용할 수 없습니다.",
                    )
            else:
                opt_row = ProductOption(
                    product_id=product.id,
                    name=opt_in.name,
                    stock=opt_in.stock,
                    sort_order=opt_in.sort_order or (idx + 1),
                )
                db.add(opt_row)

            opt_row.size_id = target_size_id
            opt_row.name = opt_in.name
            opt_row.extra_price = opt_in.extra_price
            opt_row.stock = opt_in.stock
            opt_row.is_active = opt_in.is_active
            opt_row.sort_order = opt_in.sort_order or (idx + 1)
    elif not existing_options:
        db.add(
            ProductOption(
                product_id=product.id,
                size_id=None,
                name="단일 상품",
                extra_price=0,
                stock=10,
                is_active=True,
                sort_order=1,
            )
        )


def _sync_product_ingredients(db: Session, product: Product) -> None:
    if not product.raw_ingredients:
        return
    codes = db.scalars(
        select(CommonCode).where(CommonCode.group_code == "INGREDIENT")
    ).all()
    existing_codes = {
        row.ingredient_code
        for row in db.scalars(
            select(ProductIngredient).where(ProductIngredient.product_id == product.id)
        ).all()
    }
    for code_row in codes:
        if code_row.name in product.raw_ingredients and code_row.code not in existing_codes:
            db.add(
                ProductIngredient(
                    product_id=product.id,
                    ingredient_code=code_row.code,
                    raw_name=code_row.name,
                )
            )


# --- 1. Dashboard (#155) ---


def get_seller_dashboard(db: Session) -> SellerDashboardResponse:
    ensure_seller_seed(db)
    store = _get_default_store(db)

    pending_orders = (
        db.scalar(
            select(func.count(func.distinct(OrderItem.order_id))).where(
                OrderItem.status == "new"
            )
        )
        or 0
    )
    preparing_orders = (
        db.scalar(
            select(func.count(func.distinct(OrderItem.order_id))).where(
                OrderItem.status == "preparing"
            )
        )
        or 0
    )
    pending_qna = (
        db.scalar(
            select(func.count(SellerInquiry.id)).where(SellerInquiry.status == "pending_seller")
        )
        or 0
    )
    pending_inspections = (
        db.scalar(
            select(func.count(SellerAiInspection.id)).where(
                SellerAiInspection.status == "pending"
            )
        )
        or 0
    )
    fit_corrections = (
        db.scalar(
            select(func.count(SellerAiInspection.id)).where(
                SellerAiInspection.status == "pending",
                SellerAiInspection.inspection_type == "fit_correction",
            )
        )
        or 0
    )

    products = db.scalars(select(Product).order_by(Product.updated_at.desc(), Product.name)).all()
    product_map = {p.id: p for p in products}
    configs = {
        c.product_id: c
        for c in db.scalars(select(SellerProductConfig)).all()
    }

    stock_by_product: dict[UUID, int] = defaultdict(int)
    for opt in db.scalars(select(ProductOption).where(ProductOption.is_active.is_(True))).all():
        stock_by_product[opt.product_id] += opt.stock

    pending_cells_by_product: dict[UUID, int] = defaultdict(int)
    for cell in db.scalars(
        select(SellerSpecCell).where(
            SellerSpecCell.cell_status.in_(("pending_anomaly", "pending_low_confidence"))
        )
    ).all():
        pending_cells_by_product[cell.product_id] += 1

    pending_insp_by_product: dict[UUID, int] = defaultdict(int)
    pending_inspections_list = db.scalars(
        select(SellerAiInspection)
        .where(SellerAiInspection.status == "pending")
        .order_by(SellerAiInspection.created_at.desc())
    ).all()
    for insp in pending_inspections_list:
        pending_insp_by_product[insp.product_id] += 1

    pending_qna_by_product: dict[UUID, int] = defaultdict(int)
    ingredient_inquiries: list[SellerInquiry] = []
    for inq in db.scalars(
        select(SellerInquiry).where(SellerInquiry.status == "pending_seller")
    ).all():
        pending_qna_by_product[inq.product_id] += 1
        if inq.inquiry_type == "ingredient_source":
            ingredient_inquiries.append(inq)

    urgent_requests: list[UrgentRequestSchema] = []
    for insp in pending_inspections_list:
        prod = product_map.get(insp.product_id)
        if prod is None:
            continue
        is_fit = insp.inspection_type == "fit_correction"
        urgent_requests.append(
            UrgentRequestSchema(
                id=insp.id,
                product_id=prod.id,
                product_name=prod.name,
                type=insp.inspection_type,  # type: ignore[arg-type]
                title=(
                    f"[{insp.size_label or '공통'}] 실착 치수 보정 제안 ({insp.target_field})"
                    if is_fit
                    else f"[{insp.size_label or '공통'}] 상세 치수 확인 요청 ({insp.target_field})"
                ),
                summary=insp.evidence_summary,
                severity="danger" if is_fit else "warn",
                target_href="/seller/inspections",
            )
        )

    seen_ingredient_clusters: set[tuple[UUID, str]] = set()
    for inq in ingredient_inquiries:
        key = (inq.product_id, inq.cluster_key)
        if key in seen_ingredient_clusters:
            continue
        seen_ingredient_clusters.add(key)
        prod = product_map.get(inq.product_id)
        if prod is None:
            continue
        urgent_requests.append(
            UrgentRequestSchema(
                id=inq.id,
                product_id=prod.id,
                product_name=prod.name,
                type="ingredient_check",
                title=f"알레르기 원료 확인 요청 ({inq.target_field or '성분'})",
                summary=inq.question_text,
                severity="danger" if inq.waiting_pet_count >= 3 else "warn",
                target_href="/seller/qna",
            )
        )

    product_items: list[DashboardProductItemSchema] = []
    for prod in products:
        cfg = configs.get(prod.id) or _ensure_product_config(db, prod, store)
        pending_count = pending_cells_by_product.get(prod.id, 0)
        insp_count = pending_insp_by_product.get(prod.id, 0)
        qna_count = pending_qna_by_product.get(prod.id, 0)

        if pending_count > 0 or insp_count > 0:
            inspection_status = "needs_review"
        elif qna_count > 0 or cfg.sale_status == "pending_review":
            inspection_status = "unconfirmed"
        else:
            inspection_status = "verified"

        total_stock = stock_by_product.get(prod.id, 0)
        # 수동 품절(sale_status='sold_out') 또는 자동 품절(재고 0)이면 품절
        effective_sale_status = (
            "sold_out"
            if cfg.sale_status == "sold_out" or total_stock <= 0
            else cfg.sale_status
        )

        product_items.append(
            DashboardProductItemSchema(
                product_id=prod.id,
                name=prod.name,
                brand=prod.brand,
                category=prod.category,
                category_detail=cfg.category_detail,
                price=prod.price,
                stock=total_stock,
                sale_status=effective_sale_status,  # type: ignore[arg-type]
                inspection_status=inspection_status,  # type: ignore[arg-type]
                pending_cell_count=pending_count,
                published_spec_version=cfg.published_spec_version,
                image_url=prod.s3_key,
                updated_at=cfg.updated_at,
            )
        )

    db.commit()

    return SellerDashboardResponse(
        store=SellerStoreSchema(store_id=store.id, store_name=store.store_name),
        badges=SellerDashboardBadgesSchema(
            pending_orders=pending_orders,
            preparing_orders=preparing_orders,
            pending_qna=pending_qna,
            pending_inspections=pending_inspections,
            fit_corrections=fit_corrections,
        ),
        kpis=SellerDashboardKpisSchema(
            today_new_orders=pending_orders,
            preparing_orders=preparing_orders,
            unanswered_qna=pending_qna,
            pending_inspections=pending_inspections,
        ),
        urgent_requests=urgent_requests,
        products=product_items,
    )


# --- 2. Products & AI Exception Gate (#156) ---


def get_seller_product(db: Session, product_id: UUID) -> SellerProductDetailResponse:
    ensure_seller_seed(db)
    store = _get_default_store(db)
    product = db.get(Product, product_id)
    if product is None:
        raise HTTPException(status_code=404, detail="상품을 찾을 수 없습니다.")
    config = _ensure_product_config(db, product, store)
    db.commit()
    return _build_product_detail(db, product, config)


def create_seller_product(
    db: Session, payload: SellerProductUpsertRequest
) -> SellerProductDetailResponse:
    ensure_seller_seed(db)
    store = _get_default_store(db)
    _validate_common_code(db, "CATEGORY", payload.category, "카테고리")
    _validate_payload_numbers(payload)

    cell_inputs = payload.spec_cells or []
    if payload.action == "publish":
        _validate_publish_invariants(
            payload.category,
            payload.notice_info,
            payload.shipping_policy,
            cell_inputs,
        )
        sale_status = "sold_out" if payload.sale_status == "sold_out" else "on_sale"
        is_active = sale_status == "on_sale"
    else:
        sale_status = payload.sale_status or "pending_review"
        is_active = sale_status == "on_sale"

    product = Product(
        name=payload.name.strip(),
        brand=payload.brand.strip(),
        category=payload.category,
        price=payload.price,
        s3_key=payload.image_url or "/catalog/vest.png",
        raw_ingredients=payload.raw_ingredients,
        raw_materials=payload.raw_materials,
        tags=payload.tags,
        description=payload.description,
        is_stretchy=payload.is_stretchy,
        size_measure_type=payload.size_measure_type,
        is_active=is_active,
    )
    db.add(product)
    db.flush()

    config = SellerProductConfig(
        product_id=product.id,
        store_id=store.id,
        sale_status=sale_status,
        category_detail=payload.category_detail,
        published_spec_version=1,
        ai_extract_status="verified" if payload.action == "publish" else "idle",
        search_keywords=payload.search_keywords,
        notice_info=payload.notice_info,
        shipping_policy=payload.shipping_policy.model_dump(by_alias=True),
    )
    db.add(config)
    db.flush()

    cells = _apply_spec_cells(
        db,
        product.id,
        cell_inputs,
        is_published_synced=(payload.action == "publish"),
    )

    if payload.action == "publish":
        _sync_published_sizes_and_options(db, product, payload, cells)
        _sync_product_ingredients(db, product)
    else:
        # draft에서는 공식 ProductSize를 생성/변경하지 않고 기본 옵션만 확보한다
        if payload.options:
            for idx, opt_in in enumerate(payload.options):
                db.add(
                    ProductOption(
                        product_id=product.id,
                        size_id=None,
                        name=opt_in.name,
                        extra_price=opt_in.extra_price,
                        stock=opt_in.stock,
                        is_active=opt_in.is_active,
                        sort_order=opt_in.sort_order or (idx + 1),
                    )
                )
        else:
            db.add(
                ProductOption(
                    product_id=product.id,
                    size_id=None,
                    name="단일 상품",
                    extra_price=0,
                    stock=0,
                    is_active=True,
                    sort_order=1,
                )
            )

    db.commit()
    db.refresh(product)
    db.refresh(config)
    return _build_product_detail(db, product, config)


def update_seller_product(
    db: Session, product_id: UUID, payload: SellerProductUpsertRequest
) -> SellerProductDetailResponse:
    ensure_seller_seed(db)
    store = _get_default_store(db)
    product = db.get(Product, product_id)
    if product is None:
        raise HTTPException(status_code=404, detail="상품을 찾을 수 없습니다.")
    config = _ensure_product_config(db, product, store)

    _validate_common_code(db, "CATEGORY", payload.category, "카테고리")
    _validate_payload_numbers(payload)

    existing_cells = db.scalars(
        select(SellerSpecCell).where(SellerSpecCell.product_id == product.id)
    ).all()

    if payload.action == "publish":
        effective_cells = _merge_cells_for_validation(existing_cells, payload.spec_cells)
        _validate_publish_invariants(
            payload.category,
            payload.notice_info,
            payload.shipping_policy,
            effective_cells,
        )

    # 공통 설정(draft/publish 모두 저장)
    config.category_detail = payload.category_detail
    config.search_keywords = payload.search_keywords
    config.notice_info = payload.notice_info
    config.shipping_policy = payload.shipping_policy.model_dump(by_alias=True)

    if payload.spec_cells is not None:
        cells = _apply_spec_cells(
            db,
            product.id,
            payload.spec_cells,
            is_published_synced=(payload.action == "publish"),
        )
    else:
        cells = existing_cells

    if payload.action == "draft":
        # draft는 공식 ProductSize 및 published_spec_version을 절대 변경하지 않는다
        if payload.sale_status is not None:
            config.sale_status = payload.sale_status
        has_pending = any(
            c.cell_status in ("pending_anomaly", "pending_low_confidence") for c in cells
        )
        if has_pending:
            config.ai_extract_status = "needs_review"
    else:
        product.name = payload.name.strip()
        product.brand = payload.brand.strip()
        product.category = payload.category
        product.price = payload.price
        product.s3_key = payload.image_url or product.s3_key
        product.is_stretchy = payload.is_stretchy
        product.size_measure_type = payload.size_measure_type
        product.raw_ingredients = payload.raw_ingredients
        product.raw_materials = payload.raw_materials
        product.tags = payload.tags
        product.description = payload.description

        sale_status = "sold_out" if payload.sale_status == "sold_out" else "on_sale"
        config.sale_status = sale_status
        product.is_active = sale_status == "on_sale"
        config.published_spec_version += 1
        config.ai_extract_status = "verified"

        _sync_published_sizes_and_options(db, product, payload, cells)
        _sync_product_ingredients(db, product)

    db.commit()
    db.refresh(product)
    db.refresh(config)
    return _build_product_detail(db, product, config)


def trigger_ai_extract(db: Session, product_id: UUID) -> SellerProductDetailResponse:
    """상세 정보에서 AI 검수용 draft 셀만 생성/갱신하며 공식 ProductSize는 건드리지 않는다."""
    ensure_seller_seed(db)
    store = _get_default_store(db)
    product = db.get(Product, product_id)
    if product is None:
        raise HTTPException(status_code=404, detail="상품을 찾을 수 없습니다.")
    config = _ensure_product_config(db, product, store)

    existing_cells = {
        (c.size_label, _normalize_measure_key(c.measure_key)): c
        for c in db.scalars(
            select(SellerSpecCell).where(SellerSpecCell.product_id == product.id)
        ).all()
    }
    sizes = db.scalars(
        select(ProductSize)
        .where(ProductSize.product_id == product.id)
        .order_by(ProductSize.sort_order)
    ).all()

    if sizes:
        for size_row in sizes:
            if (
                size_row.chest_cm is not None
                and (size_row.size_label, "chest_cm") not in existing_cells
            ):
                db.add(
                    SellerSpecCell(
                        product_id=product.id,
                        size_label=size_row.size_label,
                        measure_key="chest_cm",
                        extracted_value=str(size_row.chest_cm),
                        confirmed_value=str(size_row.chest_cm),
                        confidence=0.96,
                        cell_status="verified",
                        crop_ref=product.s3_key,
                        measure_basis="circumference",
                        is_published_synced=False,
                    )
                )
            if (
                product.category == "clothes"
                and size_row.sleeve_cm is None
                and (size_row.size_label, "sleeve_cm") not in existing_cells
            ):
                db.add(
                    SellerSpecCell(
                        product_id=product.id,
                        size_label=size_row.size_label,
                        measure_key="sleeve_cm",
                        extracted_value=None,
                        confirmed_value=None,
                        confidence=0.41,
                        cell_status="pending_low_confidence",
                        anomaly_reason="소매 길이 수치 미기재(누락) — 판매자 확인 필요",
                        crop_ref=product.s3_key,
                        measure_basis="unknown",
                        is_published_synced=False,
                    )
                )
    elif not existing_cells:
        db.add_all(
            [
                SellerSpecCell(
                    product_id=product.id,
                    size_label="M",
                    measure_key="chest_cm",
                    extracted_value="36",
                    confirmed_value=None,
                    confidence=0.78,
                    cell_status="pending_anomaly",
                    anomaly_reason="단면 18×2=36 기준 확인 필요",
                    crop_ref=product.s3_key,
                    measure_basis="single_x2",
                    is_published_synced=False,
                ),
                SellerSpecCell(
                    product_id=product.id,
                    size_label="M",
                    measure_key="sleeve_cm",
                    extracted_value=None,
                    confirmed_value=None,
                    confidence=0.39,
                    cell_status="pending_low_confidence",
                    anomaly_reason="소매 길이 수치 미검출 — 직접 입력 필요",
                    crop_ref=product.s3_key,
                    measure_basis="unknown",
                    is_published_synced=False,
                ),
            ]
        )

    db.flush()
    all_cells = db.scalars(
        select(SellerSpecCell).where(SellerSpecCell.product_id == product.id)
    ).all()
    has_pending = any(
        c.cell_status in ("pending_anomaly", "pending_low_confidence") for c in all_cells
    )
    config.ai_extract_status = "needs_review" if has_pending else "verified"

    db.commit()
    db.refresh(config)
    return _build_product_detail(db, product, config)


# --- 3. Orders & Fulfillment (#157) ---


def _build_order_code(order: Order) -> str:
    return f"ORD-{order.created_at.strftime('%y%m%d')}-{str(order.id).split('-')[0].upper()}"


def _derive_order_status(items: list[OrderItem]) -> str:
    if not items:
        return "new"
    statuses = [item.status for item in items]
    if all(s == "delivered" for s in statuses):
        return "delivered"
    if any(s == "shipping" for s in statuses):
        return "shipping"
    if any(s == "preparing" for s in statuses):
        return "preparing"
    return "new"


def _to_order_schema(order: Order, items: list[OrderItem]) -> SellerOrderSchema:
    derived_status = _derive_order_status(items)
    primary = next((i for i in items if i.tracking_number), items[0] if items else None)
    return SellerOrderSchema(
        order_id=order.id,
        order_code=_build_order_code(order),
        created_at=order.created_at,
        status=derived_status,  # type: ignore[arg-type]
        recipient_name=order.recipient_name,
        phone=order.phone,
        postal_code=order.postal_code,
        address=order.address,
        address_detail=order.address_detail,
        delivery_request=order.delivery_request,
        payment_method=order.payment_method,
        subtotal=order.subtotal,
        shipping=order.shipping,
        total=order.total,
        carrier=primary.carrier if primary else None,
        tracking_number=primary.tracking_number if primary else None,
        confirmed_at=next((i.confirmed_at for i in items if i.confirmed_at), None),
        shipped_at=next((i.shipped_at for i in items if i.shipped_at), None),
        delivered_at=next((i.delivered_at for i in items if i.delivered_at), None),
        items=[
            SellerOrderItemSchema(
                item_id=item.id,
                product_id=item.product_id,
                name=item.name,
                option=item.option,
                quantity=item.quantity,
                unit_price=item.unit_price,
            )
            for item in items
        ],
    )


def get_seller_orders(
    db: Session, status: str | None = None, q: str | None = None
) -> SellerOrderListResponse:
    ensure_seller_seed(db)
    all_orders = db.scalars(select(Order).order_by(Order.created_at.desc())).all()
    all_items = db.scalars(select(OrderItem)).all()
    items_by_order: dict[UUID, list[OrderItem]] = defaultdict(list)
    for item in all_items:
        items_by_order[item.order_id].append(item)

    statuses_by_order = {
        o.id: _derive_order_status(items_by_order.get(o.id, [])) for o in all_orders
    }
    counts = SellerOrderCountsSchema(
        all=len(all_orders),
        new=sum(1 for s in statuses_by_order.values() if s == "new"),
        preparing=sum(1 for s in statuses_by_order.values() if s == "preparing"),
        shipping=sum(1 for s in statuses_by_order.values() if s == "shipping"),
        delivered=sum(1 for s in statuses_by_order.values() if s == "delivered"),
    )

    if status and status != "all" and status not in ("new", "preparing", "shipping", "delivered"):
        raise HTTPException(
            status_code=400, detail=f"유효하지 않은 주문 상태 필터입니다: '{status}'"
        )

    query_text = q.strip().lower() if q else ""
    filtered_schemas: list[SellerOrderSchema] = []
    for order in all_orders:
        if status and status != "all" and statuses_by_order[order.id] != status:
            continue
        order_items = items_by_order.get(order.id, [])
        schema = _to_order_schema(order, order_items)
        if query_text:
            haystack = " ".join(
                [
                    schema.order_code,
                    schema.recipient_name,
                    schema.phone,
                    schema.tracking_number or "",
                    *(item.name for item in order_items),
                ]
            ).lower()
            if query_text not in haystack:
                continue
        filtered_schemas.append(schema)

    db.commit()
    return SellerOrderListResponse(counts=counts, orders=filtered_schemas)


def confirm_order(db: Session, order_id: UUID) -> SellerOrderSchema:
    ensure_seller_seed(db)
    order = db.get(Order, order_id)
    if order is None:
        raise HTTPException(status_code=404, detail="주문을 찾을 수 없습니다.")
    items = db.scalars(select(OrderItem).where(OrderItem.order_id == order.id)).all()
    current_status = _derive_order_status(items)
    if current_status != "new":
        raise HTTPException(
            status_code=400,
            detail=f"신규 주문(new) 상태에서만 발주 확인할 수 있습니다 (현재: {current_status}).",
        )
    now = datetime.now(UTC)
    for item in items:
        if item.status == "new":
            item.status = "preparing"
            item.confirmed_at = now
    db.commit()
    return _to_order_schema(order, items)


def ship_order(db: Session, order_id: UUID, payload: ShipOrderRequest) -> SellerOrderSchema:
    ensure_seller_seed(db)
    carrier = payload.carrier.strip()
    tracking_number = payload.tracking_number.strip()
    if not carrier or not tracking_number:
        raise HTTPException(
            status_code=400,
            detail="택배사와 운송장 번호를 모두 입력해야 발송 처리할 수 있습니다.",
        )

    order = db.get(Order, order_id)
    if order is None:
        raise HTTPException(status_code=404, detail="주문을 찾을 수 없습니다.")
    items = db.scalars(select(OrderItem).where(OrderItem.order_id == order.id)).all()
    current_status = _derive_order_status(items)
    if current_status != "preparing":
        raise HTTPException(
            status_code=400,
            detail=(
                f"배송 준비(preparing) 상태에서만 송장 발송할 수 있습니다 "
                f"(현재: {current_status})."
            ),
        )

    now = datetime.now(UTC)
    for item in items:
        if item.status == "preparing":
            item.status = "shipping"
            item.carrier = carrier
            item.tracking_number = tracking_number
            item.shipped_at = now
    db.commit()
    return _to_order_schema(order, items)


def deliver_order(db: Session, order_id: UUID) -> SellerOrderSchema:
    ensure_seller_seed(db)
    order = db.get(Order, order_id)
    if order is None:
        raise HTTPException(status_code=404, detail="주문을 찾을 수 없습니다.")
    items = db.scalars(select(OrderItem).where(OrderItem.order_id == order.id)).all()
    current_status = _derive_order_status(items)
    if current_status != "shipping":
        raise HTTPException(
            status_code=400,
            detail=(
                f"배송 중(shipping) 상태에서만 배송 완료 처리할 수 있습니다 "
                f"(현재: {current_status})."
            ),
        )

    now = datetime.now(UTC)
    for item in items:
        if item.status == "shipping":
            item.status = "delivered"
            item.delivered_at = now
    db.commit()
    return _to_order_schema(order, items)


# --- 4. Product Q&A & Spec Recovery (#158) ---


def _build_qna_response(db: Session) -> SellerQnaResponse:
    products_by_id = {p.id: p.name for p in db.scalars(select(Product)).all()}
    inquiries = db.scalars(
        select(SellerInquiry).order_by(SellerInquiry.created_at.desc())
    ).all()

    pending_groups: dict[tuple[UUID, str], list[SellerInquiry]] = defaultdict(list)
    ai_answered_list: list[SellerAiAnsweredSchema] = []
    pending_seller_count = 0

    for inq in inquiries:
        if inq.status == "pending_seller":
            pending_seller_count += 1
            pending_groups[(inq.product_id, inq.cluster_key)].append(inq)
        elif inq.status == "ai_answered":
            ai_answered_list.append(
                SellerAiAnsweredSchema(
                    inquiry_id=inq.id,
                    product_id=inq.product_id,
                    product_name=products_by_id.get(inq.product_id, "알 수 없는 상품"),
                    inquiry_type=inq.inquiry_type,  # type: ignore[arg-type]
                    buyer_label=inq.buyer_label,
                    question_text=inq.question_text,
                    ai_answer=inq.ai_answer,
                    evidence_source=inq.evidence_source,
                    answered_at=inq.answered_at,
                )
            )

    pending_clusters: list[SellerQnaClusterSchema] = []
    for (product_id, cluster_key), rows in pending_groups.items():
        rep = rows[0]
        total_waiting = sum(r.waiting_pet_count for r in rows)
        pending_clusters.append(
            SellerQnaClusterSchema(
                cluster_key=cluster_key,
                representative_inquiry_id=rep.id,
                product_id=product_id,
                product_name=products_by_id.get(product_id, "알 수 없는 상품"),
                inquiry_type=rep.inquiry_type,  # type: ignore[arg-type]
                target_field=rep.target_field,
                size_label=rep.size_label,
                question_count=len(rows),
                waiting_pet_count=total_waiting,
                ingredient_confirm_status=rep.ingredient_confirm_status,  # type: ignore[arg-type]
                sample_questions=[r.question_text for r in rows],
                inquiries=[
                    SellerQnaClusterItemSchema(
                        inquiry_id=r.id,
                        buyer_label=r.buyer_label,
                        question_text=r.question_text,
                        waiting_pet_count=r.waiting_pet_count,
                        created_at=r.created_at,
                    )
                    for r in rows
                ],
            )
        )

    pending_clusters.sort(key=lambda c: (-c.waiting_pet_count, -c.question_count))

    summary = SellerQnaSummarySchema(
        today_incoming=len(inquiries),
        ai_answered_count=len(ai_answered_list),
        pending_seller_count=pending_seller_count,
        pending_cluster_count=len(pending_clusters),
    )
    return SellerQnaResponse(
        summary=summary,
        pending_clusters=pending_clusters,
        ai_answered_list=ai_answered_list,
    )


def get_seller_qna(db: Session) -> SellerQnaResponse:
    ensure_seller_seed(db)
    response = _build_qna_response(db)
    db.commit()
    return response


def _upsert_spec_cell_and_size(
    db: Session,
    product_id: UUID,
    size_label: str,
    measure_key: str,
    numeric_value: float | None,
    measure_basis: str | None = None,
) -> None:
    normalized_key = _normalize_measure_key(measure_key)
    if normalized_key not in SIZE_MEASURE_KEYS:
        raise HTTPException(
            status_code=400,
            detail=f"지원하지 않는 치수 항목입니다: '{measure_key}'",
        )

    if numeric_value is not None:
        size_row = db.scalar(
            select(ProductSize).where(
                ProductSize.product_id == product_id,
                ProductSize.size_label == size_label,
            )
        )
        if size_row is None:
            size_row = ProductSize(
                product_id=product_id,
                size_label=size_label,
                sort_order=10,
            )
            db.add(size_row)
        setattr(size_row, normalized_key, numeric_value)

    cell = db.scalar(
        select(SellerSpecCell).where(
            SellerSpecCell.product_id == product_id,
            SellerSpecCell.size_label == size_label,
            SellerSpecCell.measure_key == normalized_key,
        )
    )
    if cell is None:
        cell = SellerSpecCell(
            product_id=product_id,
            size_label=size_label,
            measure_key=normalized_key,
            cell_status="approved",
        )
        db.add(cell)

    if numeric_value is not None:
        cell.confirmed_value = str(numeric_value)
        cell.cell_status = "approved"
        cell.is_published_synced = True
    if measure_basis is not None:
        cell.measure_basis = measure_basis


def resolve_qna_cluster(
    db: Session, inquiry_id: UUID, payload: ResolveQnaRequest
) -> ResolveQnaResponse:
    ensure_seller_seed(db)
    rep = db.get(SellerInquiry, inquiry_id)
    if rep is None:
        raise HTTPException(status_code=404, detail="문의 내역을 찾을 수 없습니다.")

    cluster_rows = db.scalars(
        select(SellerInquiry).where(
            SellerInquiry.product_id == rep.product_id,
            SellerInquiry.cluster_key == rep.cluster_key,
            SellerInquiry.status == "pending_seller",
        )
    ).all()
    if not cluster_rows:
        raise HTTPException(status_code=400, detail="이미 처리된 문의 클러스터입니다.")

    now = datetime.now(UTC)
    resolved_display = payload.resolved_value
    auto_reply = payload.answer_text

    if payload.action_type == "set_size":
        if not rep.target_field or not rep.size_label:
            raise HTTPException(
                status_code=400,
                detail="치수 연동 대상(targetField/sizeLabel)이 없는 문의입니다.",
            )
        parsed = _parse_positive_float(payload.resolved_value, rep.target_field)
        if parsed is None:
            raise HTTPException(status_code=400, detail="반영할 실측 치수 값을 입력해주세요.")
        _upsert_spec_cell_and_size(
            db, rep.product_id, rep.size_label, rep.target_field, parsed
        )
        resolved_display = str(parsed)
        auto_reply = auto_reply or (
            f"{rep.size_label} 사이즈 {rep.target_field} 실측 {parsed}cm로 확인·반영되었습니다."
        )

    elif payload.action_type == "set_ingredient":
        confirm_status = payload.ingredient_confirm_status
        if confirm_status not in ("confirmed_included", "confirmed_excluded", "unconfirmed"):
            raise HTTPException(
                status_code=400,
                detail=(
                    "원료 확정 상태(confirmed_included/confirmed_excluded/unconfirmed)를 "
                    "선택해주세요."
                ),
            )
        target_code = rep.target_field
        if target_code and confirm_status == "confirmed_included":
            _validate_common_code(db, "INGREDIENT", target_code, "원료")
            existing_ing = db.scalar(
                select(ProductIngredient).where(
                    ProductIngredient.product_id == rep.product_id,
                    ProductIngredient.ingredient_code == target_code,
                )
            )
            if existing_ing is None:
                code_row = db.scalar(
                    select(CommonCode).where(
                        CommonCode.group_code == "INGREDIENT",
                        CommonCode.code == target_code,
                    )
                )
                db.add(
                    ProductIngredient(
                        product_id=rep.product_id,
                        ingredient_code=target_code,
                        raw_name=code_row.name if code_row else target_code,
                    )
                )
            auto_reply = auto_reply or (
                f"확인 결과 해당 원료({target_code})가 포함되어 성분표에 반영했습니다."
            )
        elif target_code and confirm_status == "confirmed_excluded":
            db.execute(
                delete(ProductIngredient).where(
                    ProductIngredient.product_id == rep.product_id,
                    ProductIngredient.ingredient_code == target_code,
                )
            )
            auto_reply = auto_reply or f"확인 결과 해당 원료({target_code})는 포함되지 않습니다."
        else:
            # unconfirmed 선택 시 절대 추정 반영하지 않는다
            auto_reply = auto_reply or (
                "원료 공급처 확인 중으로 '미확인(unconfirmed)' 상태를 유지합니다."
            )

        for row in cluster_rows:
            row.ingredient_confirm_status = confirm_status
        resolved_display = resolved_display or confirm_status

    elif payload.action_type == "set_measure_basis":
        if payload.measure_basis not in ("single_x2", "circumference"):
            raise HTTPException(
                status_code=400,
                detail="측정 기준(single_x2 또는 circumference)을 선택해주세요.",
            )
        if not rep.target_field or not rep.size_label:
            raise HTTPException(
                status_code=400,
                detail="측정 기준을 지정할 사이즈/필드가 없습니다.",
            )
        parsed = (
            _parse_positive_float(payload.resolved_value, rep.target_field)
            if payload.resolved_value
            else None
        )
        _upsert_spec_cell_and_size(
            db,
            rep.product_id,
            rep.size_label,
            rep.target_field,
            parsed,
            measure_basis=payload.measure_basis,
        )
        basis_label = "단면×2" if payload.measure_basis == "single_x2" else "실제 둘레"
        resolved_display = resolved_display or payload.measure_basis
        auto_reply = auto_reply or f"{rep.size_label} 측정 기준을 '{basis_label}'로 확정했습니다."

    else:  # reply_only
        text_reply = (payload.answer_text or payload.resolved_value or "").strip()
        if not text_reply:
            raise HTTPException(status_code=400, detail="답변 내용을 입력해주세요.")
        resolved_display = text_reply
        auto_reply = text_reply

    affected_pets = 0
    for row in cluster_rows:
        row.status = "seller_resolved"
        row.resolved_value = resolved_display
        row.ai_answer = auto_reply
        row.answered_at = now
        affected_pets += row.waiting_pet_count

    db.commit()
    return ResolveQnaResponse(
        resolved_count=len(cluster_rows),
        affected_waiting_pets=affected_pets,
        qna=_build_qna_response(db),
    )


# --- 5. AI Inspections & Fit Corrections (#159) ---


def _to_inspection_schema(
    insp: SellerAiInspection, product_name: str
) -> SellerInspectionItemSchema:
    return SellerInspectionItemSchema(
        inspection_id=insp.id,
        product_id=insp.product_id,
        product_name=product_name,
        inspection_type=insp.inspection_type,  # type: ignore[arg-type]
        target_field=insp.target_field,
        size_label=insp.size_label,
        current_value=insp.current_value,
        proposed_value=insp.proposed_value,
        applied_value=insp.applied_value,
        crop_ref=insp.crop_ref,
        evidence_summary=insp.evidence_summary,
        status=insp.status,  # type: ignore[arg-type]
        decision_note=insp.decision_note,
        resolved_at=insp.resolved_at,
        created_at=insp.created_at,
    )


def get_seller_inspections(db: Session) -> SellerInspectionListResponse:
    ensure_seller_seed(db)
    products_by_id = {p.id: p.name for p in db.scalars(select(Product)).all()}
    rows = db.scalars(
        select(SellerAiInspection).order_by(
            (SellerAiInspection.status != "pending"),
            SellerAiInspection.created_at.desc(),
        )
    ).all()

    items = [
        _to_inspection_schema(r, products_by_id.get(r.product_id, "알 수 없는 상품"))
        for r in rows
    ]
    pending_count = sum(1 for r in rows if r.status == "pending")
    fit_correction_count = sum(
        1 for r in rows if r.status == "pending" and r.inspection_type == "fit_correction"
    )
    db.commit()
    return SellerInspectionListResponse(
        pending_count=pending_count,
        fit_correction_count=fit_correction_count,
        items=items,
    )


def decide_inspection(
    db: Session, inspection_id: UUID, payload: DecideInspectionRequest
) -> SellerInspectionItemSchema:
    ensure_seller_seed(db)
    insp = db.get(SellerAiInspection, inspection_id)
    if insp is None:
        raise HTTPException(status_code=404, detail="검수 항목을 찾을 수 없습니다.")
    if insp.status != "pending":
        raise HTTPException(
            status_code=400,
            detail=f"이미 처리된 검수 항목입니다 (상태: {insp.status}).",
        )

    product = db.get(Product, insp.product_id)
    if product is None:
        raise HTTPException(status_code=404, detail="연결된 상품을 찾을 수 없습니다.")

    if payload.decision == "modified":
        if not payload.modified_value or not payload.modified_value.strip():
            raise HTTPException(status_code=400, detail="수정 승인 시 수정 값을 입력해야 합니다.")
        applied_value = payload.modified_value.strip()
    elif payload.decision == "approved":
        if not insp.proposed_value or not insp.proposed_value.strip():
            raise HTTPException(status_code=400, detail="승인할 제안 값이 없습니다.")
        applied_value = insp.proposed_value.strip()
    else:
        applied_value = None

    if payload.decision in ("approved", "modified") and applied_value is not None:
        normalized_field = _normalize_measure_key(insp.target_field)
        if insp.size_label and normalized_field in SIZE_MEASURE_KEYS:
            parsed = _parse_positive_float(applied_value, f"{insp.size_label} {normalized_field}")
            if parsed is None:
                raise HTTPException(status_code=400, detail="유효한 치수 숫자를 입력해주세요.")
            _upsert_spec_cell_and_size(
                db, insp.product_id, insp.size_label, normalized_field, parsed
            )
        elif normalized_field in ("raw_ingredients", "raw_materials"):
            setattr(product, normalized_field, applied_value)
        elif normalized_field == "is_stretchy":
            product.is_stretchy = applied_value.lower() in ("true", "1", "yes", "있음")
    else:
        # 반려 시 공식 치수를 절대 덮어쓰지 않는다
        if insp.size_label:
            normalized_field = _normalize_measure_key(insp.target_field)
            cell = db.scalar(
                select(SellerSpecCell).where(
                    SellerSpecCell.product_id == insp.product_id,
                    SellerSpecCell.size_label == insp.size_label,
                    SellerSpecCell.measure_key == normalized_field,
                )
            )
            if cell is not None and cell.cell_status in (
                "pending_anomaly",
                "pending_low_confidence",
            ):
                cell.cell_status = "rejected"
                cell.is_published_synced = False

    insp.status = payload.decision
    insp.applied_value = applied_value if payload.decision in ("approved", "modified") else None
    insp.decision_note = payload.decision_note
    insp.resolved_at = datetime.now(UTC)

    db.commit()
    db.refresh(insp)
    return _to_inspection_schema(insp, product.name)


# --- 6. Review Management (#160) ---


def _to_review_schema(
    review: Review,
    product_name: str,
    image_urls: list[str] | None = None,
    seller_reply_row: SellerReviewReply | None = None,
) -> SellerReviewItemSchema:
    seller_reply = seller_reply_row.reply if seller_reply_row is not None else None
    seller_replied_at = seller_reply_row.created_at if seller_reply_row is not None else None
    seller_reply_updated_at = (
        seller_reply_row.updated_at
        if (
            seller_reply_row is not None
            and seller_reply_row.updated_at != seller_reply_row.created_at
        )
        else None
    )
    return SellerReviewItemSchema(
        review_id=review.id,
        product_id=review.product_id,
        product_name=product_name,
        source=review.source,
        rating=review.rating,
        content=review.content,
        breed=review.breed,
        weight_kg=review.weight_kg,
        chest_cm=review.chest_cm,
        size_label=review.size_label,
        answers=review.answers,
        image_urls=image_urls or [],
        seller_reply=seller_reply,
        seller_replied_at=seller_replied_at,
        seller_reply_updated_at=seller_reply_updated_at,
        created_at=review.created_at,
    )


def get_seller_reviews(db: Session) -> SellerReviewListResponse:
    ensure_seller_seed(db)
    products_by_id = {p.id: p.name for p in db.scalars(select(Product)).all()}
    reviews = db.scalars(select(Review).order_by(Review.created_at.desc())).all()
    replies_by_review = {
        row.review_id: row for row in db.scalars(select(SellerReviewReply)).all()
    }
    images_by_review: dict[UUID, list[str]] = defaultdict(list)
    for img in db.scalars(
        select(ReviewImage).order_by(ReviewImage.sort_order, ReviewImage.id)
    ).all():
        images_by_review[img.review_id].append(img.s3_key)

    ratings = [r.rating for r in reviews if r.rating is not None]
    average_rating = round(sum(ratings) / len(ratings), 2) if ratings else 0.0
    unanswered_count = sum(
        1
        for r in reviews
        if not (
            (row := replies_by_review.get(r.id)) is not None and row.reply.strip()
        )
    )

    fit_issues_by_product: dict[UUID, int] = defaultdict(int)
    fit_issue_count = 0
    for r in reviews:
        size_answer = (r.answers or {}).get("size")
        if size_answer in FIT_ISSUE_SIZE_ANSWERS:
            fit_issue_count += 1
            fit_issues_by_product[r.product_id] += 1

    repeat_fit_issue_products = [
        RepeatFitIssueProductSchema(
            product_id=pid,
            product_name=products_by_id.get(pid, "알 수 없는 상품"),
            issue_count=count,
        )
        for pid, count in sorted(
            fit_issues_by_product.items(), key=lambda pair: (-pair[1], str(pair[0]))
        )
        if count >= 2
    ]

    db.commit()
    return SellerReviewListResponse(
        summary=SellerReviewSummarySchema(
            total_count=len(reviews),
            average_rating=average_rating,
            unanswered_count=unanswered_count,
            fit_issue_count=fit_issue_count,
        ),
        repeat_fit_issue_products=repeat_fit_issue_products,
        reviews=[
            _to_review_schema(
                r,
                products_by_id.get(r.product_id, "알 수 없는 상품"),
                images_by_review.get(r.id, []),
                replies_by_review.get(r.id),
            )
            for r in reviews
        ],
    )


def reply_review(
    db: Session, review_id: UUID, payload: ReplyReviewRequest
) -> SellerReviewItemSchema:
    ensure_seller_seed(db)
    reply_text = payload.seller_reply.strip()
    if not reply_text:
        raise HTTPException(status_code=400, detail="판매자 답글 내용을 입력해주세요.")

    review = db.get(Review, review_id)
    if review is None:
        raise HTTPException(status_code=404, detail="리뷰를 찾을 수 없습니다.")

    now = datetime.now(UTC)
    reply_row = db.scalar(
        select(SellerReviewReply).where(SellerReviewReply.review_id == review.id)
    )
    if reply_row is not None:
        reply_row.reply = reply_text
        reply_row.updated_at = now
    else:
        reply_row = SellerReviewReply(
            review_id=review.id,
            reply=reply_text,
            created_at=now,
            updated_at=now,
        )
        db.add(reply_row)

    db.commit()
    db.refresh(reply_row)
    product = db.get(Product, review.product_id)
    image_urls = [
        img.s3_key
        for img in db.scalars(
            select(ReviewImage)
            .where(ReviewImage.review_id == review.id)
            .order_by(ReviewImage.sort_order, ReviewImage.id)
        ).all()
    ]
    return _to_review_schema(
        review,
        product.name if product else "알 수 없는 상품",
        image_urls,
        reply_row,
    )
