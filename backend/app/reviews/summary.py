"""비슷한 아이의 후기를 고르고 세는 계산. 결과는 저장하지 않고 조회할 때마다 계산한다.

AI가 쓰는 요약 글(pros, cons, size_opinion)만 review_summaries에 저장한다. 만드는 일은 ai.py가 한다.
"""

import hashlib
from bisect import bisect_right
from collections.abc import Collection, Sequence
from uuid import UUID

from fastapi import HTTPException
from sqlalchemy import ColumnElement, and_, select
from sqlalchemy.orm import Session

from app.pets import service as pets_service
from app.pets.schemas import PetRead
from app.products.models import Product, ProductSize
from app.reviews.models import Review, ReviewSummary
from app.reviews.schemas import AnswerConflict, CloseFit, ReviewSummaryRead, Stage
from app.reviews.service import questions_for

MIN_DOGS = 3  # 이보다 적으면 요약하지 않는다
# shortcut: 최근 후기 50개만 요약한다, 한 묶음의 후기가 그보다 많아지면 나눠 요약한다
MAX_SOURCES = 50
# 구간의 경계. 경계에 딱 걸린 값은 위 구간에 넣는다. 예: 3.0kg은 3~4kg 구간
# shortcut: 몸무게는 폭을 약 30%로, 가슴둘레는 5cm로 잡은 임시 값이다.
# 후기를 모두 넣고 구간마다 3마리 이상 모이는지 세어 본 뒤 확정한다 (docs/data-format/decisions.md)
WEIGHT_EDGES_KG = (2, 3, 4, 5.5, 7.5, 10, 15, 25)
CHEST_EDGES_CM = (25, 30, 35, 40, 45, 50, 55, 60, 70)
CLOSE_CHEST_CM = 2  # "우리 아이만의 한 줄"에서 가슴둘레가 가깝다고 보는 차이
# 어느 견종인지 알 수 없어 견종으로는 묶지 않는 코드
VAGUE_BREEDS = {"etc", "mix"}


def read_summary(db: Session, user_id: UUID, product_id: UUID, pet_id: UUID) -> ReviewSummaryRead:
    """그 강아지와 비슷한 아이들의 후기를 세어 준다. 남의 강아지면 404다."""
    pet = pets_service.get_pet(db, user_id, pet_id)
    category = db.scalar(select(Product.category).where(Product.id == product_id))
    if category is None:
        raise HTTPException(404, "상품을 찾을 수 없습니다.")
    has_size = has_sizes(db, product_id)
    reviews = list(db.scalars(select(Review).where(Review.product_id == product_id)))
    questions = questions_for(category, has_size)

    stage, similar = similar_reviews(reviews, pet, has_size)
    # 지금 후기 목록으로 만든 글만 쓴다. 후기가 바뀌었으면 키가 달라져 옛 글이 나오지 않는다
    text = saved_text(db, product_id, similar) if stage else None
    return ReviewSummaryRead(
        product_id=product_id,
        pet_id=pet_id,
        stage=stage,
        sample_count=count_dogs(similar),
        source_review_ids=[review.id for review in similar],
        pros=text.pros if text else None,
        cons=text.cons if text else None,
        size_opinion=text.size_opinion if text else None,
        # 3마리가 안 모였으면 숫자도 주지 않는다. 한두 마리의 답이 "비슷한 아이들"로 보이면 안 된다
        counts=answer_counts(similar, questions) if stage else {},
        overall_counts=answer_counts(reviews, questions),
        conflicts=answer_conflicts(similar, questions) if stage else [],
        close_fit=close_fit(reviews, pet) if has_size else None,
    )


def has_sizes(db: Session, product_id: UUID) -> bool:
    found = select(ProductSize.id).where(ProductSize.product_id == product_id).limit(1)
    return db.scalar(found) is not None


def summary_sources(reviews: Collection[Review]) -> list[Review]:
    """요약 글을 쓸 후기. 글이 있는 최근 후기만 쓴다."""
    written = [review for review in reviews if review.content]
    return sorted(written, key=lambda review: (review.created_at, review.id), reverse=True)[
        :MAX_SOURCES
    ]


def review_key(reviews: Collection[Review]) -> str:
    """후기 번호와 수정 시각으로 만든 키. 후기가 추가, 수정, 삭제되면 달라진다."""
    parts = sorted(f"{review.id}:{review.updated_at.timestamp()}" for review in reviews)
    return hashlib.sha256("|".join(parts).encode()).hexdigest()


def saved_text(db: Session, product_id: UUID, reviews: Collection[Review]) -> ReviewSummary | None:
    """이 후기 묶음으로 만들어 둔 요약 글. 다른 묶음의 글은 주지 않는다."""
    return db.scalar(
        select(ReviewSummary).where(
            ReviewSummary.product_id == product_id,
            ReviewSummary.review_key == review_key(summary_sources(reviews)),
        )
    )


def similar_reviews(
    reviews: Sequence[Review], pet: PetRead, has_size: bool
) -> tuple[Stage | None, list[Review]]:
    """3마리 이상 모이는 가장 좁은 묶음을 고른다.

    사이즈가 있는 상품은 견종 + 몸무게 + 가슴둘레, 견종 + 몸무게, 몸무게 순으로 넓힌다.
    그 밖의 상품은 몸무게만 본다. 끝까지 3마리가 안 되면 단계는 None이고 몸무게 묶음을 돌려준다.
    그 강아지가 직접 쓴 후기는 뺀다. 상품 상세와 추천이 같은 묶음을 쓰도록 둘 다 이 함수로 고른다.
    """
    if pet.weight_kg is None:
        return None, []
    weight = _bucket(pet.weight_kg, WEIGHT_EDGES_KG)
    by_weight = [
        review
        for review in reviews
        if review.pet_id != pet.pet_id
        and review.weight_kg is not None
        and _bucket(review.weight_kg, WEIGHT_EDGES_KG) == weight
    ]
    groups: list[tuple[Stage, list[Review]]] = []
    if has_size and pet.breed is not None and pet.breed not in VAGUE_BREEDS:
        by_breed = [review for review in by_weight if review.breed == pet.breed]
        if pet.chest_cm is not None:
            chest = _bucket(pet.chest_cm, CHEST_EDGES_CM)
            by_chest = [
                review
                for review in by_breed
                if review.chest_cm is not None and _bucket(review.chest_cm, CHEST_EDGES_CM) == chest
            ]
            groups.append(("breed_weight_chest", by_chest))
        groups.append(("breed_weight", by_breed))
    groups.append(("weight", by_weight))

    for stage, group in groups:
        if count_dogs(group) >= MIN_DOGS:
            return stage, group
    return None, by_weight


def in_weight_bucket(weight_kg: float) -> ColumnElement[bool]:
    """같은 몸무게 구간의 후기만 읽는 DB 조건. similar_reviews에 넘길 후기를 미리 줄일 때 쓴다."""
    edges = (0, *WEIGHT_EDGES_KG, float("inf"))
    index = _bucket(weight_kg, WEIGHT_EDGES_KG)
    return and_(Review.weight_kg >= edges[index], Review.weight_kg < edges[index + 1])


def count_dogs(reviews: Collection[Review]) -> int:
    """pet_id가 같은 후기는 한 마리로, pet_id가 없는 후기는 후기 하나를 한 마리로 센다."""
    return len({review.pet_id or review.id for review in reviews})


def answer_counts(
    reviews: Collection[Review], questions: Sequence[str]
) -> dict[str, dict[str, int]]:
    """질문마다 답별 마리 수. 예: {"size": {"just_right": 4, "small": 1}}"""
    counts: dict[str, dict[str, int]] = {}
    for name in questions:
        dogs: dict[str, set[UUID]] = {}
        for review in reviews:
            value = _answer(review, name)
            if value is not None:
                dogs.setdefault(value, set()).add(review.pet_id or review.id)
        if dogs:
            counts[name] = {value: len(ids) for value, ids in dogs.items()}
    return counts


def answer_conflicts(reviews: Collection[Review], questions: Sequence[str]) -> list[AnswerConflict]:
    """보호자가 고른 답과 글에서 뽑은 값이 다른 후기. 어느 쪽이 맞는지 고르지 않고 둘 다 준다."""
    found = []
    for review in reviews:
        for aspect in review.aspects or []:
            name = aspect.get("aspect")
            answer = (review.answers or {}).get(name)
            if name in questions and answer is not None and aspect.get("value") != answer:
                found.append(
                    AnswerConflict(
                        review_id=review.id,
                        aspect=name,
                        answer=answer,
                        value=aspect.get("value", ""),
                        quote=aspect.get("quote", ""),
                    )
                )
    return found


def close_fit(reviews: Collection[Review], pet: PetRead) -> CloseFit | None:
    """가슴둘레가 가까운 아이들이 가장 많이 산 사이즈. AI 없이 세기만 한다.

    구간 경계에 걸려 다른 묶음으로 간 아이도 여기서는 함께 센다. 3마리가 안 되면 None이다.
    """
    if pet.chest_cm is None:
        return None
    close = [
        review
        for review in reviews
        if review.pet_id != pet.pet_id
        and review.chest_cm is not None
        and review.size_label is not None
        # 37.0 - 35.0이 2.0000000000000004가 되지 않게 0.1cm 단위로 비교한다
        and round(abs(review.chest_cm - pet.chest_cm) * 10) <= CLOSE_CHEST_CM * 10
    ]
    if count_dogs(close) < MIN_DOGS:
        return None
    size_label, counts = size_counts(close)
    return CloseFit(
        within_cm=CLOSE_CHEST_CM, dog_count=count_dogs(close), size_label=size_label, **counts
    )


def size_counts(reviews: Collection[Review]) -> tuple[str, dict[str, int]]:
    """가장 많이 산 사이즈와 그 사이즈를 산 마리 수, 답별 마리 수. 사이즈를 아는 후기만 넣는다."""
    by_size: dict[str, list[Review]] = {}
    for review in reviews:
        by_size.setdefault(review.size_label, []).append(review)
    # 마리 수가 같으면 사이즈 이름 순으로 골라 조회할 때마다 같은 답을 준다
    size_label, bought = max(sorted(by_size.items()), key=lambda item: count_dogs(item[1]))
    counts = {"size_dog_count": count_dogs(bought)}
    # 많이 샀어도 작거나 컸다는 답이 많으면 화면이 함께 말할 수 있게 답별로 센다
    for value in ("just_right", "small", "large"):
        counts[f"{value}_dog_count"] = count_dogs(
            [review for review in bought if _answer(review, "size") == value]
        )
    return size_label, counts


def _answer(review: Review, name: str) -> str | None:
    """보호자가 고른 답. 답이 없는 후기(모아 온 후기 등)는 AI가 글에서 뽑은 값을 쓴다."""
    if review.answers and name in review.answers:
        return review.answers[name]
    for aspect in review.aspects or []:
        if aspect.get("aspect") == name:
            return aspect.get("value")
    return None


def _bucket(value: float, edges: Sequence[float]) -> int:
    return bisect_right(edges, value)
