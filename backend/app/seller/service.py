from collections import defaultdict
from datetime import UTC, datetime, timedelta
from uuid import UUID
from zoneinfo import ZoneInfo

from fastapi import HTTPException
from sqlalchemy import case, func, select
from sqlalchemy.orm import Session
from sqlalchemy.sql import Select, Subquery

from app.core.images import build_public_image_url
from app.orders.models import Order, OrderItem
from app.products.models import Product, ProductOption
from app.products.service import LABEL_FIELD
from app.reviews.models import Review
from app.seller.models import (
    SellerAiInspection,
    SellerInquiry,
    SellerProductConfig,
    SellerReviewReply,
    SellerSpecCell,
    SellerStore,
)
from app.seller.product_features import category_names
from app.seller.product_sizes import size_statuses
from app.seller.schemas import (
    DashboardProductItemSchema,
    ProductOptionSchema,
    SellerDashboardBadgesSchema,
    SellerDashboardKpisSchema,
    SellerDashboardResponse,
    SellerStoreSchema,
    UrgentRequestSchema,
)

KST = ZoneInfo("Asia/Seoul")


def owned_product_ids_select(store_id: UUID) -> Select[tuple[UUID]]:
    """스토어가 소유한 상품 ID 서브쿼리."""
    return select(SellerProductConfig.product_id).where(SellerProductConfig.store_id == store_id)


def build_order_status_subquery(owned_product_ids: Select[tuple[UUID]]) -> Subquery:
    """1주문 = 잔여 작업 우선(new > preparing > shipping > delivered) 대표 상태 서브쿼리."""
    item_total = func.count(OrderItem.id)
    delivered_count = func.count(case((OrderItem.status == "delivered", 1)))
    new_count = func.count(case((OrderItem.status == "new", 1)))
    preparing_count = func.count(case((OrderItem.status == "preparing", 1)))
    derived_status_expr = case(
        (delivered_count == item_total, "delivered"),
        (new_count > 0, "new"),
        (preparing_count > 0, "preparing"),
        else_="shipping",
    )
    return (
        select(
            OrderItem.order_id.label("order_id"),
            derived_status_expr.label("derived_status"),
        )
        .where(OrderItem.product_id.in_(owned_product_ids))
        .group_by(OrderItem.order_id)
        .subquery()
    )


def get_store_by_id(db: Session, store_id: UUID) -> SellerStore:
    store = db.get(SellerStore, store_id)
    if store is None:
        raise HTTPException(status_code=404, detail="판매자 스토어를 찾을 수 없습니다.")
    return store


def get_seller_dashboard(db: Session, store_id: UUID) -> SellerDashboardResponse:
    store = get_store_by_id(db, store_id)
    owned_product_ids = owned_product_ids_select(store_id)

    order_status_subq = build_order_status_subquery(owned_product_ids)
    order_status_counts = {
        row[0]: int(row[1])
        for row in db.execute(
            select(order_status_subq.c.derived_status, func.count()).group_by(
                order_status_subq.c.derived_status
            )
        ).all()
    }
    pending_orders = order_status_counts.get("new", 0)
    now_kst = datetime.now(KST)
    today_start_utc = now_kst.replace(hour=0, minute=0, second=0, microsecond=0).astimezone(UTC)
    tomorrow_start_utc = today_start_utc + timedelta(days=1)
    today_new_orders = (
        db.scalar(
            select(func.count(func.distinct(OrderItem.order_id)))
            .join(Order, Order.id == OrderItem.order_id)
            .where(
                OrderItem.product_id.in_(owned_product_ids),
                OrderItem.status == "new",
                Order.created_at >= today_start_utc,
                Order.created_at < tomorrow_start_utc,
            )
        )
        or 0
    )

    preparing_orders = order_status_counts.get("preparing", 0)
    pending_qna = (
        db.scalar(
            select(func.count(SellerInquiry.id)).where(
                SellerInquiry.product_id.in_(owned_product_ids),
                SellerInquiry.status == "pending_seller",
            )
        )
        or 0
    )
    unanswered_reviews = (
        db.scalar(
            select(func.count(Review.id))
            .outerjoin(SellerReviewReply, SellerReviewReply.review_id == Review.id)
            .where(
                Review.product_id.in_(owned_product_ids),
                (SellerReviewReply.id.is_(None)) | (func.trim(SellerReviewReply.reply) == ""),
            )
        )
        or 0
    )
    pending_inspections = (
        db.scalar(
            select(func.count(SellerAiInspection.id)).where(
                SellerAiInspection.product_id.in_(owned_product_ids),
                SellerAiInspection.status == "pending",
            )
        )
        or 0
    )
    fit_corrections = (
        db.scalar(
            select(func.count(SellerAiInspection.id)).where(
                SellerAiInspection.product_id.in_(owned_product_ids),
                SellerAiInspection.status == "pending",
                SellerAiInspection.inspection_type == "fit_correction",
            )
        )
        or 0
    )

    product_config_rows = db.execute(
        select(Product, SellerProductConfig)
        .join(SellerProductConfig, SellerProductConfig.product_id == Product.id)
        .where(SellerProductConfig.store_id == store_id)
        .order_by(Product.updated_at.desc(), Product.name)
    ).all()
    products = [row[0] for row in product_config_rows]
    product_map = {p.id: p for p in products}
    configs = {row[1].product_id: row[1] for row in product_config_rows}

    options_by_product: dict[UUID, list[ProductOptionSchema]] = defaultdict(list)
    for opt in db.scalars(
        select(ProductOption)
        .where(
            ProductOption.product_id.in_(owned_product_ids),
            ProductOption.is_active.is_(True),
        )
        .order_by(ProductOption.sort_order, ProductOption.id)
    ).all():
        options_by_product[opt.product_id].append(
            ProductOptionSchema(option_id=opt.id, name=opt.name, stock=opt.stock)
        )

    pending_cells_by_product: dict[UUID, int] = defaultdict(int)
    for cell in db.scalars(
        select(SellerSpecCell).where(
            SellerSpecCell.product_id.in_(owned_product_ids),
            SellerSpecCell.cell_status.in_(("pending_anomaly", "pending_low_confidence")),
        )
    ).all():
        pending_cells_by_product[cell.product_id] += 1

    pending_insp_by_product: dict[UUID, int] = defaultdict(int)
    pending_inspections_list = db.scalars(
        select(SellerAiInspection)
        .where(
            SellerAiInspection.product_id.in_(owned_product_ids),
            SellerAiInspection.status == "pending",
        )
        .order_by(SellerAiInspection.created_at.desc())
    ).all()
    for insp in pending_inspections_list:
        pending_insp_by_product[insp.product_id] += 1

    pending_qna_by_product: dict[UUID, int] = defaultdict(int)
    ingredient_inquiries: list[SellerInquiry] = []
    for inq in db.scalars(
        select(SellerInquiry).where(
            SellerInquiry.product_id.in_(owned_product_ids),
            SellerInquiry.status == "pending_seller",
        )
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
        size = insp.size_label or "공통"
        if is_fit:
            title = f"[{size}] 실착 치수 보정 제안 ({insp.target_field})"
        elif insp.target_field == LABEL_FIELD:
            title = "원료 확인 요청"
        else:
            title = f"[{size}] 상세 치수 확인 요청 ({insp.target_field})"
        urgent_requests.append(
            UrgentRequestSchema(
                request_id=insp.id,
                product_id=prod.id,
                product_name=prod.name,
                type=insp.inspection_type,  # type: ignore[arg-type]
                title=title,
                summary=insp.evidence_summary,
                severity="danger" if is_fit else "warn",
                target_href="/seller",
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
                request_id=inq.id,
                product_id=prod.id,
                product_name=prod.name,
                type="ingredient_check",
                title=f"알레르기 원료 확인 요청 ({inq.target_field or '성분'})",
                summary=inq.question_text,
                severity="danger" if inq.waiting_pet_count >= 3 else "warn",
                target_href="/seller",
            )
        )

    sizes = size_statuses(db, products)
    categories = category_names(db)
    product_items: list[DashboardProductItemSchema] = []
    for prod in products:
        cfg = configs[prod.id]
        pending_count = pending_cells_by_product.get(prod.id, 0)
        insp_count = pending_insp_by_product.get(prod.id, 0)
        qna_count = pending_qna_by_product.get(prod.id, 0)

        if pending_count > 0 or insp_count > 0:
            inspection_status = "needs_review"
        elif qna_count > 0 or cfg.sale_status == "pending_review":
            inspection_status = "unconfirmed"
        else:
            inspection_status = "verified"

        options = options_by_product[prod.id]
        total_stock = sum(option.stock for option in options)
        effective_sale_status = (
            "sold_out"
            if cfg.sale_status == "on_sale" and total_stock <= 0
            else cfg.sale_status
        )

        product_items.append(
            DashboardProductItemSchema(
                product_id=prod.id,
                name=prod.name,
                brand=prod.brand,
                category=prod.category,
                category_name=categories.get(prod.category, prod.category),
                category_detail=cfg.category_detail,
                price=prod.price,
                stock=total_stock,
                options=options,
                sale_status=effective_sale_status,  # type: ignore[arg-type]
                inspection_status=inspection_status,  # type: ignore[arg-type]
                pending_cell_count=pending_count,
                published_spec_version=cfg.published_spec_version,
                size_status=sizes[prod.id][0] if prod.id in sizes else None,
                image_url=build_public_image_url(prod.s3_key),
                updated_at=cfg.updated_at,
            )
        )

    return SellerDashboardResponse(
        store=SellerStoreSchema(store_id=store.id, store_name=store.store_name),
        badges=SellerDashboardBadgesSchema(
            pending_orders=pending_orders,
            preparing_orders=preparing_orders,
            pending_qna=pending_qna,
            unanswered_reviews=unanswered_reviews,
            pending_inspections=pending_inspections,
            fit_corrections=fit_corrections,
        ),
        kpis=SellerDashboardKpisSchema(
            today_new_orders=today_new_orders,
            preparing_orders=preparing_orders,
            unanswered_qna=pending_qna,
            unanswered_reviews=unanswered_reviews,
            pending_inspections=pending_inspections,
        ),
        urgent_requests=urgent_requests,
        products=product_items,
    )
