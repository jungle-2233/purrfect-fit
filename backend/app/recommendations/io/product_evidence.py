"""상품 설명과 후기에서 검색·상세 도구에 공개할 근거를 읽는다."""

from collections.abc import Callable
from uuid import UUID

from sqlalchemy import select
from sqlalchemy.orm import Session, load_only

from app.pets.schemas import PetRead
from app.pets.service import get_pet
from app.products.models import Product
from app.products.service import _visible_products
from app.recommendations.basket import candidate_sizes, wear_evidence_for_sizes
from app.recommendations.policies.recommendation_selection.candidates import (
    MAX_DETAILED_CANDIDATES,
    MAX_VISIBLE_EXCLUSIONS,
)
from app.recommendations.policies.requirement_evaluation import PublishedProduct
from app.recommendations.policies.search_conditions.scope import TurnContext
from app.recommendations.schemas import EvaluatedProductView
from app.recommendations.turn_state import TurnDraft
from app.reviews.models import Review
from app.reviews.service import list_product_reviews
from app.reviews.summary import close_fit

MAX_DESCRIPTION_CHARS = 1500
MAX_REVIEW_CHARS = 400
MAX_REVIEW_EXAMPLES = 3

DETAIL_ACTIONS = """[상품 상세 조회]
서버 판정과 공개된 근거로 충분하면 바로 답한다. product_detail은 선택을 바꿀 구체적인
근거가 빠졌을 때만 쓴다. 이미 받은 판정이나 설명을 다시 확인하지 않는다.
이번 턴에 search_products를 호출하기 전에는 사용할 수 없다. 이전 대화의 ID는 무효다.
이번 턴의 마지막 조회에서 공개한 recommended와 needs_check의 product_id만 사용한다.
다른 구매자의 후기 본문이 꼭 필요하면 include_reviews=true로 추가 확인한다.
close_fit은 가슴둘레 차이가 within_cm 이내인 dog_count마리 중 최다 구매 사이즈(size_label)
하나의 집계다. 그 사이즈를 산 size_dog_count와 딱 맞음·작음·큼 응답 수를 구분한다.
최다 구매를 적합 판정으로 간주하지 않는다. 서버 추천 사이즈와 다르면 차이를 밝히고
같은 사이즈만 참고한다. null이면 발췌로 통계를 추정하지 않는다.
"""


def published_options(product: PublishedProduct) -> dict:
    """옵션 ID와 규격의 연결만 공개한다. 재고와 추가금은 조회 시점의 서버 자료다."""
    return {
        "source": product.source,
        "revision": str(product.revision),
        "options": [
            option.model_dump(mode="json", include={"option_id", "size_id", "name"})
            for option in product.checked.detail.options
        ],
    }


def _fit_summaries(db: Session, pet: PetRead, ids: set[UUID]) -> dict[UUID, dict]:
    if not ids or pet.chest_cm is None:
        return {}

    grouped: dict[UUID, list[Review]] = {}
    for row in db.scalars(
        select(Review)
        .options(load_only(Review.product_id, Review.pet_id, Review.chest_cm, Review.size_label,
                           Review.answers, Review.aspects))
        .where(Review.product_id.in_(ids), Review.source != "example",
               Review.chest_cm.is_not(None), Review.size_label.is_not(None))
    ):
        grouped.setdefault(row.product_id, []).append(row)

    return {pid: fit.model_dump() for pid, rows in grouped.items() if (fit := close_fit(rows, pet))}


def attach_search_evidence(
    db: Session, context: TurnContext, answer: TurnDraft, visible: list[EvaluatedProductView],
    *, check_deadline: Callable[[], None] | None,
) -> None:
    """상세 설명과 개인 후기는 공개 대상과 비용 한도가 서로 다르다."""
    if answer.result is None:
        return
    sizes = candidate_sizes(visible + answer.result.excluded[:MAX_VISIBLE_EXCLUSIONS])
    ids = {item.product_id for item in visible[:MAX_DETAILED_CANDIDATES]}
    if (ids or sizes) and check_deadline:
        check_deadline()
    if ids:
        answer.evidence = _search_evidence(db, context, ids, ids & sizes.keys())
    # 선택적 조회가 실패하더라도 앞서 읽은 판정과 상세 근거를 전달한다.
    answer.experiences = wear_evidence_for_sizes(
        db, context.user_id, context.pet_id, sizes,
    )


def _search_evidence(
    db: Session, context: TurnContext, ids: set[UUID], sized: set[UUID],
) -> dict[UUID, dict]:
    """검색에서 공개한 상위 후보만 묶어 읽는다. 판매자 문구는 판정에 사용하지 않는다."""
    summaries = {}
    if sized:
        pet = context.session_pet or get_pet(db, context.user_id, context.pet_id)
        if context.chest_cm is not None:
            pet = pet.model_copy(update={"chest_cm": context.chest_cm})
        summaries = _fit_summaries(db, pet, sized)

    evidence = {}
    for product in db.scalars(_visible_products().where(Product.id.in_(ids))):
        description = "\n".join(
            block["text"].strip() for block in product.description or []
            if block.get("type") == "text" and block.get("text", "").strip()
        )
        fields = {
            "description": description, "raw_materials": product.raw_materials,
            "raw_ingredients": product.raw_ingredients,
        }
        facts = {name: value[:240] for name, value in fields.items() if value}
        facts["truncated_fields"] = [k for k, v in fields.items() if v and len(v) > 240]
        if product.is_stretchy is not None:
            facts["is_stretchy"] = product.is_stretchy
        if product.id in sized:
            facts["close_fit"] = summaries.get(product.id)
        evidence[product.id] = facts
    return evidence


def _review_excerpts(db: Session, pet: PetRead, product_id: UUID) -> list[dict]:
    page = list_product_reviews(db, product_id, limit=50, offset=0, pet=pet)
    excerpts = []
    for review in page.reviews:
        content = (review.content or "").strip()
        if review.source == "example" or review.pet_id == pet.pet_id or not content:
            continue

        excerpts.append({
            "content": content[:MAX_REVIEW_CHARS], "truncated": len(content) > MAX_REVIEW_CHARS,
            "size_label": review.size_label, "weight_kg": review.weight_kg,
            "chest_cm": review.chest_cm, "rating": review.rating,
        })
        if len(excerpts) == MAX_REVIEW_EXAMPLES:
            break
    return excerpts


def _product_facts(item: EvaluatedProductView) -> dict:
    facts = {
        "untrusted_fields": {"catalog": ["name", "tags"]},
        "product_id": str(item.product_id), "bucket": item.bucket,
        "name": item.name, "price": item.price, "tags": item.tags, "category": item.category,
        "conflicts": item.conflict_reasons, "warnings": item.warnings,
        "size_status": item.size.status, "allergy_status": item.allergy.status,
        "allergy_reason": item.allergy.reason_code,
        "closest_size": item.size.closest_size_label,
        "size": item.size.recommended_size_label, "size_availability": item.size.availability,
        "is_sold_out": item.is_sold_out, "reasons": item.reasons, "check": item.needs_check_action,
        "missing_profile_parts": list(item.size.missing_profile_parts),
        "missing_product_parts": item.size.missing_product_parts,
    }
    return {k: v for k, v in facts.items() if v is not None and v != []}
