from collections.abc import Collection
from typing import NamedTuple
from uuid import UUID

from fastapi import HTTPException
from sqlalchemy import func, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.codes.models import CommonCode
from app.orders.models import Order, OrderItem
from app.pets import service as pets_service
from app.products.models import Product, ProductOption, ProductSize
from app.reviews.models import Review
from app.reviews.schemas import ReviewCreate, ReviewList, ReviewRead, ReviewUpdate


class ReviewStats(NamedTuple):
    count: int
    rating_average: float | None  # 별점이 있는 후기만으로 낸 평균


def review_stats(db: Session, product_ids: Collection[UUID]) -> dict[UUID, ReviewStats]:
    """상품마다 후기 개수와 평균 별점을 쿼리 한 번으로 센다. 상품 목록과 상세가 함께 쓴다."""
    rows = db.execute(
        select(Review.product_id, func.count(), func.avg(Review.rating))
        .where(Review.product_id.in_(product_ids))
        .group_by(Review.product_id)
    )
    found = {
        product_id: ReviewStats(count, None if average is None else float(average))
        for product_id, count, average in rows
    }
    return {product_id: found.get(product_id, ReviewStats(0, None)) for product_id in product_ids}


def list_product_reviews(db: Session, product_id: UUID, limit: int, offset: int) -> ReviewList:
    stats = review_stats(db, [product_id])[product_id]
    reviews = db.scalars(
        select(Review)
        .where(Review.product_id == product_id)
        .order_by(Review.created_at.desc(), Review.id)
        .limit(limit)
        .offset(offset)
    )
    return ReviewList(
        total_count=stats.count,
        rating_average=stats.rating_average,
        reviews=[_read(review) for review in reviews],
    )


def list_my_reviews(db: Session, user_id: UUID) -> list[ReviewRead]:
    reviews = db.scalars(
        select(Review)
        .where(Review.user_id == user_id)
        .order_by(Review.created_at.desc(), Review.id)
    )
    return [_read(review) for review in reviews]


def create_review(db: Session, user_id: UUID, data: ReviewCreate) -> ReviewRead:
    item = db.scalar(
        select(OrderItem)
        .join(Order, Order.id == OrderItem.order_id)
        .where(OrderItem.id == data.order_item_id, Order.user_id == user_id)
    )
    if item is None:  # 남의 구매도 있는지 알 수 없게 똑같이 404로 답한다
        raise HTTPException(404, "구매한 상품을 찾을 수 없습니다.")
    if item.status != "delivered":  # 받아 보지 않은 상품의 후기는 받지 않는다
        raise HTTPException(409, "배송이 끝난 상품에만 후기를 쓸 수 있습니다.")
    if db.scalar(select(Review.id).where(Review.order_item_id == item.id)) is not None:
        raise HTTPException(409, "이 구매에는 이미 후기를 썼습니다.")

    pet = pets_service.get_pet(db, user_id, data.pet_id)
    size_label = db.scalar(
        select(ProductSize.size_label)
        .join(ProductOption, ProductOption.size_id == ProductSize.id)
        .where(ProductOption.id == item.option_id)
    )
    _check_answers(db, data.answers, item.product_id, size_label)

    review = Review(
        product_id=item.product_id,
        pet_id=pet.pet_id,
        order_item_id=item.id,
        user_id=user_id,
        # 강아지 정보가 나중에 바뀌어도 후기에는 쓸 때의 값을 남긴다
        breed=pet.breed,
        weight_kg=pet.weight_kg,
        chest_cm=pet.chest_cm,
        size_label=size_label,
        **data.model_dump(include={"source", "answers", "rating", "content"}),
    )
    db.add(review)
    try:
        db.commit()
    except IntegrityError as error:  # 같은 구매에 동시에 두 번 쓴 경우
        db.rollback()
        raise HTTPException(409, "이 구매에는 이미 후기를 썼습니다.") from error
    return _read(review)


def update_review(db: Session, user_id: UUID, review_id: UUID, data: ReviewUpdate) -> ReviewRead:
    review = _find(db, user_id, review_id)
    values = data.model_dump(include=data.model_fields_set)
    for field in ("answers", "rating"):
        if field in values and values[field] is None:
            raise HTTPException(422, f"{field}는 비울 수 없습니다.")
    if "answers" in values:
        _check_answers(db, values["answers"], review.product_id, review.size_label)
    if "content" in values and values["content"] != review.content:
        review.aspects = None  # 글이 바뀌었으니 AI가 다시 뽑는다
    for field, value in values.items():
        setattr(review, field, value)
    db.commit()
    return _read(review)


def delete_review(db: Session, user_id: UUID, review_id: UUID) -> None:
    """DB에서 실제로 지운다. 지우면 그 구매에 다시 후기를 쓸 수 있다."""
    db.delete(_find(db, user_id, review_id))
    db.commit()


def _find(db: Session, user_id: UUID, review_id: UUID) -> Review:
    # 모아 온 후기와 예시 후기는 user_id가 없어 아무도 고치거나 지울 수 없다
    review = db.scalar(select(Review).where(Review.id == review_id, Review.user_id == user_id))
    if review is None:  # 남의 후기도 있는지 알 수 없게 똑같이 404로 답한다
        raise HTTPException(404, "후기를 찾을 수 없습니다.")
    return review


def questions_for(category: str, has_size: bool) -> tuple[str, ...]:
    """상품 종류마다 보호자에게 묻는 속성. 화면은 구매 기록의 questions로 받아 그대로 묻는다."""
    if category in ("food", "snack"):
        return ("appetite", "after_eating")
    if has_size:
        return ("size", "comfort")
    return ("satisfaction", "comfort")


def _check_answers(
    db: Session, answers: dict[str, str], product_id: UUID, size_label: str | None
) -> None:
    """답이 그 상품의 질문과 맞고 값이 공통코드에 있는지 확인한다. DB는 검사하지 않는다."""
    category = db.scalar(select(Product.category).where(Product.id == product_id))
    questions = questions_for(category, size_label is not None)
    if set(answers) != set(questions):
        raise HTTPException(422, f"answers에는 {', '.join(questions)}를 넣어야 합니다.")
    # 값은 "REVIEW_" + 속성 이름 대문자 분류에 있다. 예: size -> REVIEW_SIZE
    groups = {name: f"REVIEW_{name.upper()}" for name in answers}
    rows = db.execute(
        select(CommonCode.group_code, CommonCode.code).where(
            CommonCode.group_code.in_(groups.values())
        )
    )
    known = {tuple(row) for row in rows}
    for name, value in answers.items():
        if (groups[name], value) not in known:
            raise HTTPException(422, f"{groups[name]} 공통코드에 없는 값입니다: {value}")


def _read(review: Review) -> ReviewRead:
    fields = ReviewRead.model_fields.keys() - {"review_id", "image_urls"}
    return ReviewRead(
        review_id=review.id,
        image_urls=[],  # shortcut: 사진 올리기가 아직 없다, 만들 때 review_images에서 채운다
        **{field: getattr(review, field) for field in fields},
    )
