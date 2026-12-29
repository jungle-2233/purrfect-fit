from collections.abc import Collection
from typing import NamedTuple
from uuid import UUID

from fastapi import HTTPException
from sqlalchemy import func, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.codes.models import CommonCode
from app.core import storage
from app.core.images import Image
from app.orders.models import Order, OrderItem
from app.pets import service as pets_service
from app.pets.schemas import PetRead
from app.products.models import Product, ProductOption, ProductSize
from app.reviews.models import Review, ReviewImage
from app.reviews.schemas import ReviewCreate, ReviewList, ReviewRead, ReviewUpdate

MAX_IMAGES = 5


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


def list_product_reviews(
    db: Session, product_id: UUID, limit: int, offset: int, pet: PetRead | None = None
) -> ReviewList:
    """최신순으로 준다. pet을 주면 그 강아지와 몸무게, 가슴둘레가 가까운 후기를 앞에 둔다."""
    stats = review_stats(db, [product_id])[product_id]
    newest = (
        select(Review)
        .where(Review.product_id == product_id)
        .order_by(Review.created_at.desc(), Review.id)
    )
    if pet is None:
        reviews = list(db.scalars(newest.limit(limit).offset(offset)))
    else:
        # shortcut: 상품의 후기를 모두 읽어 정렬한다, 후기가 상품당 수천 개가 되면 DB에서 정렬한다
        ordered = sorted(db.scalars(newest), key=lambda review: _closeness(review, pet))
        reviews = ordered[offset : offset + limit]
    return ReviewList(
        total_count=stats.count,
        rating_average=stats.rating_average,
        reviews=_read(db, reviews),
    )


def _closeness(review: Review, pet: PetRead) -> float:
    """그 강아지와 몸무게, 가슴둘레가 얼마나 다른지. 작을수록 가깝고, 견줄 값이 없으면 맨 뒤다."""
    if pet.weight_kg is None or review.weight_kg is None:
        return float("inf")
    distance = abs(review.weight_kg - pet.weight_kg) / pet.weight_kg
    if pet.chest_cm is not None and review.chest_cm is not None:
        distance += abs(review.chest_cm - pet.chest_cm) / pet.chest_cm
    return distance


def list_my_reviews(db: Session, user_id: UUID) -> list[ReviewRead]:
    reviews = db.scalars(
        select(Review)
        .where(Review.user_id == user_id)
        .order_by(Review.created_at.desc(), Review.id)
    )
    return _read(db, list(reviews))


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
    return _read_and_release(db, review)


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
    return _read_and_release(db, review)


def delete_review(db: Session, user_id: UUID, review_id: UUID) -> None:
    """DB에서 실제로 지운다. 지우면 그 구매에 다시 후기를 쓸 수 있다."""
    review = _find(db, user_id, review_id, lock=True)
    keys = [row.s3_key for row in _images(db, [review_id])]
    db.delete(review)  # review_images 줄은 DB가 함께 지운다
    db.commit()
    for key in keys:
        storage.delete_image(key)


def add_image(db: Session, user_id: UUID, review_id: UUID, image: Image) -> ReviewRead:
    """후기에 사진 한 장을 더한다. 화면은 후기를 저장한 뒤 사진을 한 장씩 올린다."""
    _find(db, user_id, review_id)
    _check_image_count(db, review_id)  # 꽉 찬 후기는 파일을 저장하기 전에 거절한다
    db.commit()  # 파일을 저장하는 동안 DB 연결을 붙잡지 않는다
    key = storage.save_image(f"reviews/{review_id}", image)
    try:
        # 동시에 올려도 5장을 넘지 않게 후기 줄을 잠그고 다시 센다
        review = _find(db, user_id, review_id, lock=True)
        _check_image_count(db, review_id)
        # 가운데 사진을 지운 뒤에도 새 사진이 맨 뒤에 오게 마지막 순서 다음 번호를 준다
        last = max((row.sort_order for row in _images(db, [review_id])), default=0)
        db.add(ReviewImage(review_id=review_id, s3_key=key, sort_order=last + 1))
        db.commit()
    except Exception:
        storage.delete_image(key)
        raise
    return _read(db, [review])[0]


def remove_image(db: Session, user_id: UUID, review_id: UUID, image_id: UUID) -> ReviewRead:
    """후기의 사진 한 장을 지운다. image_id는 응답 imageIds의 사진 번호다.

    자리가 아니라 번호로 골라, 같은 요청이 두 번 와도 다른 사진을 지우지 않고 404로 답한다.
    """
    review = _find(db, user_id, review_id, lock=True)
    row = db.scalar(
        select(ReviewImage).where(ReviewImage.id == image_id, ReviewImage.review_id == review_id)
    )
    if row is None:  # 이미 지웠거나 다른 후기의 사진이다
        raise HTTPException(404, "사진을 찾을 수 없습니다.")
    key = row.s3_key
    db.delete(row)
    db.commit()
    storage.delete_image(key)
    return _read(db, [review])[0]


def _check_image_count(db: Session, review_id: UUID) -> int:
    count = len(_images(db, [review_id]))
    if count >= MAX_IMAGES:
        raise HTTPException(409, f"사진은 {MAX_IMAGES}장까지 올릴 수 있습니다.")
    return count


def _images(db: Session, review_ids: Collection[UUID]) -> list[ReviewImage]:
    rows = db.scalars(
        select(ReviewImage)
        .where(ReviewImage.review_id.in_(review_ids))
        .order_by(ReviewImage.sort_order, ReviewImage.id)
    )
    return list(rows)


def _find(db: Session, user_id: UUID, review_id: UUID, lock: bool = False) -> Review:
    # 모아 온 후기와 예시 후기는 user_id가 없어 아무도 고치거나 지울 수 없다
    query = select(Review).where(Review.id == review_id, Review.user_id == user_id)
    review = db.scalar(query.with_for_update() if lock else query)
    if review is None:  # 남의 후기도 있는지 알 수 없게 똑같이 404로 답한다
        raise HTTPException(404, "후기를 찾을 수 없습니다.")
    return review


def questions_for(category: str, has_size: bool) -> tuple[str, ...]:
    """상품 종류마다 보호자에게 묻는 속성. 화면은 구매 기록의 questions로 받아 그대로 묻는다."""
    if category in ("food", "snack"):
        return ("appetite", "after_eating", "kibble_size")
    if category == "health":  # 영양제도 먹는 것이지만 알갱이 크기는 묻지 않는다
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


def _read_and_release(db: Session, review: Review) -> ReviewRead:
    """응답을 만들고 DB 연결을 돌려준다.

    요청의 세션은 응답 뒤에 도는 AI 작업까지 끝나야 닫혀서, 그냥 두면 그동안 연결을 붙잡는다.
    """
    found = _read(db, [review])[0]
    db.commit()
    return found


def _read(db: Session, reviews: list[Review]) -> list[ReviewRead]:
    images: dict[UUID, list[ReviewImage]] = {review.id: [] for review in reviews}
    for row in _images(db, list(images)):
        images[row.review_id].append(row)
    fields = ReviewRead.model_fields.keys() - {"review_id", "image_urls", "image_ids"}
    return [
        ReviewRead(
            review_id=review.id,
            image_urls=[storage.image_url(row.s3_key) for row in images[review.id]],
            image_ids=[row.id for row in images[review.id]],
            **{field: getattr(review, field) for field in fields},
        )
        for review in reviews
    ]
