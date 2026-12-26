from collections import defaultdict
from datetime import UTC, datetime
from uuid import UUID

from fastapi import HTTPException
from sqlalchemy import select
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.orm import Session

from app.core.images import build_public_image_url
from app.products.models import Product
from app.reviews.models import Review, ReviewImage
from app.seller.models import SellerReviewReply
from app.seller.reviews_schemas import (
    RepeatFitIssueProductSchema,
    ReplyReviewRequest,
    SellerReviewItemSchema,
    SellerReviewListResponse,
    SellerReviewSummarySchema,
)
from app.seller.service import owned_product_ids_select

# common_codes REVIEW_SIZE 기준 치수 불일치 응답 코드
FIT_ISSUE_SIZE_ANSWERS = frozenset({"small", "large"})


def _to_review_schema(
    review: Review,
    product_name: str,
    product_category: str,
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
        product_category=product_category,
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


def _load_review_image_urls(db: Session, review_ids: list[UUID]) -> dict[UUID, list[str]]:
    images_by_review: dict[UUID, list[str]] = defaultdict(list)
    if not review_ids:
        return images_by_review

    image_rows = db.scalars(
        select(ReviewImage)
        .where(ReviewImage.review_id.in_(review_ids))
        .order_by(ReviewImage.sort_order, ReviewImage.id)
    ).all()
    for img in image_rows:
        images_by_review[img.review_id].append(build_public_image_url(img.s3_key))
    return images_by_review


def get_seller_reviews(db: Session, store_id: UUID) -> SellerReviewListResponse:
    """판매자 스토어 상품의 리뷰 목록과 요약 지표를 조회한다."""
    owned_product_ids = owned_product_ids_select(store_id)
    products_by_id = {
        p.id: (p.name, p.category)
        for p in db.scalars(select(Product).where(Product.id.in_(owned_product_ids))).all()
    }
    reviews = db.scalars(
        select(Review)
        .where(Review.product_id.in_(owned_product_ids))
        .order_by(Review.created_at.desc())
    ).all()

    review_ids = [r.id for r in reviews]
    replies_by_review = (
        {
            row.review_id: row
            for row in db.scalars(
                select(SellerReviewReply).where(SellerReviewReply.review_id.in_(review_ids))
            ).all()
        }
        if review_ids
        else {}
    )
    images_by_review = _load_review_image_urls(db, review_ids)

    ratings = [r.rating for r in reviews if r.rating is not None]
    average_rating = round(sum(ratings) / len(ratings), 2) if ratings else None
    unanswered_count = sum(
        1
        for r in reviews
        if not ((row := replies_by_review.get(r.id)) is not None and row.reply.strip())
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
            product_name=products_by_id.get(pid, ("알 수 없는 상품", ""))[0],
            issue_count=count,
        )
        for pid, count in sorted(
            fit_issues_by_product.items(), key=lambda pair: (-pair[1], str(pair[0]))
        )
        if count >= 2
    ]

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
                products_by_id.get(r.product_id, ("알 수 없는 상품", ""))[0],
                products_by_id.get(r.product_id, ("알 수 없는 상품", ""))[1],
                images_by_review.get(r.id, []),
                replies_by_review.get(r.id),
            )
            for r in reviews
        ],
    )


def reply_review(
    db: Session, review_id: UUID, payload: ReplyReviewRequest, store_id: UUID
) -> SellerReviewItemSchema:
    """판매자 답글을 원자적으로 등록하거나 수정한다. reviews.updated_at은 건드리지 않는다."""
    reply_text = payload.seller_reply.strip()
    if not reply_text:
        raise HTTPException(status_code=400, detail="판매자 답글 내용을 입력해 주세요.")

    owned_product_ids = owned_product_ids_select(store_id)
    review = db.scalar(
        select(Review).where(
            Review.id == review_id,
            Review.product_id.in_(owned_product_ids),
        )
    )
    if review is None:
        raise HTTPException(status_code=404, detail="리뷰를 찾을 수 없습니다.")

    # 동시 요청에서 review_id unique 충돌(500)을 막기 위해 INSERT ... ON CONFLICT DO UPDATE 사용
    now = datetime.now(UTC)
    stmt = (
        insert(SellerReviewReply)
        .values(
            review_id=review.id,
            reply=reply_text,
            created_at=now,
            updated_at=now,
        )
        .on_conflict_do_update(
            index_elements=["review_id"],
            set_={"reply": reply_text, "updated_at": now},
        )
        .returning(SellerReviewReply)
    )
    reply_row = db.scalars(stmt).one()
    db.commit()
    db.refresh(reply_row)

    product = db.get(Product, review.product_id)
    images_by_review = _load_review_image_urls(db, [review.id])
    return _to_review_schema(
        review,
        product.name if product else "알 수 없는 상품",
        product.category if product else "",
        images_by_review.get(review.id, []),
        reply_row,
    )
