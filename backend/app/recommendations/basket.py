"""구매 당시 옵션과 보호자가 직접 고른 평가를 후기 단위로 읽는다."""

import logging
from collections.abc import Iterable
from typing import TypedDict
from uuid import UUID

from sqlalchemy import select, tuple_
from sqlalchemy.exc import SQLAlchemyError
from sqlalchemy.orm import Session

from app.codes.models import CommonCode
from app.orders.models import Order, OrderItem
from app.pets.models import Pet
from app.products.models import ProductOption, ProductSize
from app.recommendations.schemas import ShoppingProduct
from app.reviews.models import Review

EXPERIENCE_GUIDANCE = """[개인 착용 경험]
own_size_experience는 한 보호자가 현재 반려견에 대해 남긴 후기다. 이번 턴의 table을 보고,
다시 조회한 상품은 이번 검색 결과를 따른다. 개인 후기를 위해 product_detail을 호출하거나
과거 대화로 보충하지 않는다. 다른 구매자 후기는 질문과 무관하면 언급하지 않는다.
size_label은 후기 작성 시 연결된 사이즈, answers는 보호자가 고른 평가다.
여러 건도 같은 보호자의 기록이다. ‘남겨 주신 후기에는 …’처럼 작성·평가의 주어는 보호자다.
반려견 이름은 착용 반응의 주어로만 쓴다. 구매만으로 착용을 추정하지 않는다.

착용감과 재구매는 같은 반려견·상품·사이즈 기준이다. 현재 실측 판정과 과거 평가를 구분한다.
재사용을 물을 때도 같은 사이즈에 남겨 주신 평가가 있다면 현재 판정과 함께 설명한다.
후기끼리 엇갈려도 그 이유만으로 추천에서 빼지 않는다. 재구매에 적합한 경우의 예:
‘다시 구매하신다면 [사이즈]를 추천해요. 현재 치수에 맞고, 남겨 주신 후기에는
[평가 1]와 [평가 2]가 모두 있어요.’ 실제 사이즈와 평가는 이번 근거만 쓴다.
앞서 옵션을 비교했어도 재구매·착용감 답변 전체에서 색상과 옵션명을 뺀다. 서로 다른 기록은
‘한 후기에는 …, 다른 후기에는 …’으로 구별한다. 과거 반응으로 다음 착용감을 예측하지 않는다.
착용 평가가 일관되게 실측 판정과 어긋나면 적합한 대안을 우선하고, 없으면 우려를 밝히고
추천할 수 있다.

예외로 구매 기록의 출처를 물었을 때만 option을 밝힌다. 특정 구매 건은 해당 건의 후기만 답하고
후기가 없으면 다른 평가를 덧붙이지 않는다. 옵션별 기록은 각 옵션과 그 후기에 남긴 평가를
짝지어 답한다. 색상에 따른 착용 차이나 원인을 추론하지 않는다.

후기 상태는 요청이나 판단에 필요할 때만 알린다. []는 ‘이 사이즈에 남겨 주신 후기가 없어요’,
필드 생략은 미확인, error는 ‘개인 후기 조회에 실패했어요’다. 상품 상세 조회와 구분한다.
이번 table에 이 필드가 있으면 재확인까지 끝난 상태다. 빈 목록과 조회 실패도 그대로 알리고
같은 후기를 다시 검색하지 않는다. 이전 옵션·평가는 과거형이나 비교로도 되풀이하지 않고
삭제 여부를 추측하지 않는다. 후기 재확인만 요청하면 headline 한 문장으로 끝낸다.
"""


class WearReview(TypedDict):
    option: str
    size_label: str
    answers: list[dict[str, str]]


class WearLookupError(TypedDict):
    error: str


# 상품별로 빈 목록은 조회 성공, 오류는 후기 유무를 모르는 상태다.
WearEvidence = dict[UUID, list[WearReview] | WearLookupError]


def wear_evidence_for_sizes(
    db: Session, user_id: UUID, pet_id: UUID, sizes: dict[UUID, UUID],
) -> WearEvidence:
    if not sizes:
        return {}
    try:
        rows = personal_evidence(db, user_id, pet_id, sizes)
    except SQLAlchemyError as error:
        logging.getLogger(__name__).warning(
            "personal_evidence unavailable: %s", type(error).__name__,
        )
        return {pid: {"error": "개인 후기 조회 실패"} for pid in sizes}
    return {pid: rows.get(pid, []) for pid in sizes}


def candidate_sizes(products: Iterable[ShoppingProduct]) -> dict[UUID, UUID]:
    """경계 판정이면 가장 가까운 사이즈에 한해서만 후기를 참고한다."""
    return {
        item.product_id: size_id for item in products
        if (size_id := item.size.recommended_size_id or item.size.closest_size_id)
    }


def _matching_wear_reviews(
    db: Session, user_id: UUID, pet_id: UUID, sizes: dict[UUID, UUID],
):
    # 옵션의 현재 연결과 후기 작성 당시 사이즈가 모두 후보와 일치해야 한다.
    query = (
        select(Review.product_id, Review.answers, Review.size_label, OrderItem.option)
        .join_from(Review, Pet, Pet.id == Review.pet_id)
        .join(OrderItem, OrderItem.id == Review.order_item_id)
        .join(Order, Order.id == OrderItem.order_id)
        .join(ProductOption, ProductOption.id == OrderItem.option_id)
        .join(ProductSize, ProductSize.id == ProductOption.size_id)
        .where(
            Pet.user_id == user_id, Review.user_id == user_id, Order.user_id == user_id,
            Review.pet_id == pet_id, Review.source.in_(("agent", "form")),
            OrderItem.status == "delivered", OrderItem.product_id == Review.product_id,
            ProductOption.product_id == Review.product_id,
            ProductSize.product_id == Review.product_id,
            ProductSize.size_label == Review.size_label,
            tuple_(Review.product_id, ProductSize.id).in_(sizes.items()),
        )
        .order_by(Review.created_at.desc(), Review.id)
    )
    return db.execute(query).all()


def _answer_labels(db: Session) -> dict[tuple[str, str], str]:
    rows = db.execute(
        select(CommonCode.group_code, CommonCode.code, CommonCode.name)
        .where(CommonCode.group_code.startswith("REVIEW_", autoescape=True))
    )
    return {(group, code): name for group, code, name in rows}


def _describe_answers(
    answers: dict[str, str], labels: dict[tuple[str, str], str],
) -> list[dict[str, str]]:
    # 작성 질문이 바뀌어도 기록된 항목을 읽는다. 알 수 없는 값은 해석하지 않는다.
    described = []
    for key, code in answers.items():
        aspect = labels.get(("REVIEW_ASPECT", key))
        value = labels.get((f"REVIEW_{key.upper()}", code))
        if aspect and value:
            described.append({"aspect": aspect, "value": value})
    return described


def personal_evidence(
    db: Session, user_id: UUID, pet_id: UUID, sizes: dict[UUID, UUID],
) -> dict[UUID, list[WearReview]]:
    rows = _matching_wear_reviews(db, user_id, pet_id, sizes)
    if not rows:
        return {}

    labels = _answer_labels(db)
    evidence: dict[UUID, list[WearReview]] = {}
    for row in rows:
        evidence.setdefault(row.product_id, []).append({
            "option": row.option,
            "size_label": row.size_label,
            "answers": _describe_answers(row.answers or {}, labels),
        })
    return evidence
