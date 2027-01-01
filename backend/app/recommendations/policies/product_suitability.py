"""쇼핑 검색 조건을 적용하고 적합성 판정 결과를 검색 순서로 정리한다."""

from collections.abc import Callable
from uuid import UUID

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.codes.models import CommonCode
from app.codes.product_tags import PRODUCT_TAGS
from app.pets import service as pets_service
from app.pets.schemas import PetRead
from app.products.models import Product
from app.products.service import _matching_products, search_candidate_products
from app.recommendations.policies.search_conditions.scope import SearchScope
from app.recommendations.ports import (
    build_shopping_ports,
    load_alias_map,
    load_visible_products,
)
from app.recommendations.schemas import RecommendationResultView
from app.recommendations.suitability.categories import registry
from app.recommendations.suitability.categories.clothing import (
    clothing_dislike_codes as clothing_dislike_codes,
)
from app.recommendations.suitability.categories.clothing import (
    has_disliked_feature as has_disliked_feature,
)
from app.recommendations.suitability.checks.ingredients import has_required_ingredients
from app.recommendations.suitability.evaluator import SHOPPING_POLICY, evaluate_products

SUITABILITY_GUIDANCE = """[상품 적합성]
서버의 치수·재고·알레르기 판정을 따른다. 필수 조건과 맞는 옵션의 재고를 확인한다.
is_sold_out은 상품 전체, size_availability는 해당 사이즈, not_applicable은 판정 대상 밖이다.
검색에 적용한 조건과 상품에서 확인한 사실을 구분한다. 잘린 원료 목록은 원료 부재의 근거가 아니다.
allergy_reason=pet_allergy_unknown은 아이 정보 미등록,
no_ingredients와 unread_ingredient는 상품 원료 정보 문제다. 이미 알려진 알레르기와
상품에 그 원료가 들어 있는지 여부를 구별한다. 품절과도 구분한다.
해당 원료 포함 여부가 불명확하면 확인 전에는 급여하지 않도록 안내한다.
확인 방법은 포장지의 전체 원료표를 살펴보거나 판매자에게 문의하는 것이다.
판매자 설명과 개별 후기를 구별한다. 개별 후기만으로 사양이나 전체 경향을 추정하지 않는다.
확인된 구조가 보호자의 불편을 어떻게 덜 수 있을지 근거와 함께 추론한다.
예컨대 등판 지퍼는 등에서 여미기 편할 수 있지만 다리를 끼우지 않는다는 뜻은 아니다.
폴리에스터만으로 생활 방수를, 방수 표시만으로 완전 방수를 추정하지 않는다.
태그 누락만으로 기능이 없다고 판단하지 않는다.

의류의 size_status=fit은 현재 치수에 size가 맞는다는 뜻이다. recommended에도
ambiguous가 있으므로 fit을 우선한다. 넉넉한 옷을 원하지 않으면
경계 후보를 권하지 않는다. 경계 후보를 추천할 때만 closest_size와 warnings의 여유 부위·수치를
알리고 fit과 구별한다. slack_cm은 limiting_part 한 부위의 치수 차이다. 서버 판정 범위를 넘어
치수만으로 옷 전체의 밀착도·착용감·활동성·무게·보온성을 추정하지 않는다.
"""

# 판매자 검색어 전체를 검색하지 않는다. 검토된 표현이라도 해당 상품에 등록돼야 한다.
_SHOPPING_EXACT_ALIASES = {"패딩 베스트"}


def catalog_categories(db: Session) -> dict[str, str]:
    rows = db.scalars(select(CommonCode).where(CommonCode.group_code == "CATEGORY")
                      .order_by(CommonCode.sort_order, CommonCode.code))
    return {row.code: "의류" if row.code == "clothes" else row.name for row in rows}


def _exploration_scores(db: Session, ids: list[UUID], query: str) -> dict[UUID, int]:
    """필수 조건을 통과한 상품만 대상으로 탐색어 일치 수를 센다."""
    # 긴 문장은 단어마다 하위 쿼리를 늘리지 않고 기존 검색 방식으로 처리한다.
    terms = query.split()
    if len(terms) > 6:
        terms = [query]
    matches = [
        Product.id.in_(_matching_products(term).with_only_columns(Product.id).correlate(None))
        for term in terms
    ]
    if query in _SHOPPING_EXACT_ALIASES:
        terms = [*terms, query]
        phrase_match = _matching_products(query, exact_aliases=_SHOPPING_EXACT_ALIASES)
        matches.append(Product.id.in_(phrase_match.with_only_columns(Product.id).correlate(None)))
    rows = db.execute(select(Product.id, Product.description, *matches).where(Product.id.in_(ids)))
    scores = {}
    for pid, blocks, *hits in rows:
        description = "\n".join(
            block.get("text", "") for block in blocks or [] if block.get("type") == "text"
        ).casefold()
        # 상품명·브랜드·태그·별칭 일치를 설명 본문보다 우선한다.
        score = sum(2 if hit else int(term.casefold() in description)
                    for term, hit in zip(terms, hits, strict=True))
        if score:
            scores[pid] = score
    return scores


def _shopping_candidate_ids(db: Session, scope: SearchScope) -> list[UUID]:
    required = [code for code, wanted in scope.traits.items() if wanted]
    return search_candidate_products(
        db, category=scope.category_filter, query=scope.query,
        required_tags=list(dict.fromkeys([*required, *scope.exploration_tags])),
        budget=scope.budget,
        exact_aliases=_SHOPPING_EXACT_ALIASES,
    )


def evaluate_shopping_turn(
    db: Session, user_id: UUID, pet_id: UUID, scope: SearchScope,
    *, check_deadline: Callable[[], None] | None = None,
    chest_cm: float | None = None,
    previous_chest_cm: float | None = None,
    candidate_ids: set[UUID] | None = None,
    session_pet: PetRead | None = None,
) -> RecommendationResultView:
    if check_deadline:
        check_deadline()
    pet = session_pet or pets_service.get_pet(db, user_id, pet_id)
    if chest_cm is not None:
        pet = pet.model_copy(update={"chest_cm": chest_cm})
    traits = scope.traits
    excluded_tags = [code for code, wanted in traits.items() if not wanted]
    if check_deadline:
        check_deadline()
    matching_ids = _shopping_candidate_ids(db, scope)
    if candidate_ids is not None:
        matching_ids = [pid for pid in matching_ids if pid in candidate_ids]
    scores = {}
    if matching_ids and scope.exploration_query:
        scores = _exploration_scores(db, matching_ids, scope.exploration_query)
        matching_ids = list(scores)
    if not matching_ids:
        return RecommendationResultView(
            pet_id=pet_id,
            blocked_by_reason="검색어와 조건을 함께 만족하는 상품을 찾지 못했어요.",
        )

    if check_deadline:
        check_deadline()
    products = load_visible_products(db, product_ids=set(matching_ids))
    if scope.required_ingredients:
        aliases = load_alias_map(db)
        products = [
            product for product in products
            if has_required_ingredients(product, scope.required_ingredients, aliases)
        ]
        if not products:
            return RecommendationResultView(
                pet_id=pet_id, blocked_by_reason="요청한 원료가 확인된 상품이 없어요.",
            )
    if check_deadline:
        check_deadline()
    if excluded_tags:
        products = [
            product for product in products if registry.passes_exclusions(product, excluded_tags)
        ]
    if not products and excluded_tags:
        labels = ", ".join(PRODUCT_TAGS[code] for code in excluded_tags)
        return RecommendationResultView(
            pet_id=pet_id, blocked_by_reason=f"‘{labels}’ 제외 조건을 적용하면 후보가 없어요.",
        )

    result = evaluate_products(
        products=products,
        pet=pet,
        ports=build_shopping_ports(db, previous_chest_cm=previous_chest_cm),
        policy=SHOPPING_POLICY,
        requested_tags=frozenset(scope.preferred_tags).union(
            code for code, wanted in traits.items() if wanted
        ),
        include_ambiguous=True,
        check_deadline=check_deadline,
        excluded_ingredients=scope.excluded_ingredients,
        use_profile_preferences=False,
        like_traits=[*pet.preferences.like, *scope.preferred_tags],
        dislike_traits=registry.shopping_dislikes(pet.preferences.dislike, traits),
    )
    if scores:
        for bucket in (result.recommended, result.needs_check):
            bucket.sort(key=lambda item: -scores[item.product_id])
    if scope.prefers_category:
        for bucket in (result.recommended, result.needs_check):
            bucket.sort(key=lambda item: item.category != scope.category_code)
    elif (registry.category_policy(scope.category_code).prefer_sized_products and not scope.query
          and not scores and not scope.prefer_cheaper):
        # 일반 탐색에서만 치수를 비교한 상품을 먼저 보여 준다.
        result.recommended.sort(key=lambda item: item.size.status == "not_applicable")
    return result
