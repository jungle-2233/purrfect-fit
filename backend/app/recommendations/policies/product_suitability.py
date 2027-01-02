"""쇼핑 검색 조건을 적용하고 적합성 판정 결과를 검색 순서로 정리한다."""

from collections.abc import Callable
from uuid import UUID

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.codes.models import CommonCode
from app.pets import service as pets_service
from app.pets.schemas import PetRead
from app.recommendations.policies.candidate_retrieval import find_candidates
from app.recommendations.policies.purchases import OrderLookup, RepurchasePolicy, purchase_guidance
from app.recommendations.policies.requirement_evaluation import (
    CheckedProduct,
    evaluate_requirements,
)
from app.recommendations.policies.search_conditions.scope import SearchScope
from app.recommendations.ports import (
    DomainPorts,
    ShoppingJudgmentCache,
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
from app.recommendations.suitability.contracts import ProductRecord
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


def catalog_categories(db: Session) -> dict[str, str]:
    rows = db.scalars(select(CommonCode).where(CommonCode.group_code == "CATEGORY")
                      .order_by(CommonCode.sort_order, CommonCode.code))
    return {row.code: "의류" if row.code == "clothes" else row.name for row in rows}


def evaluate_shopping_turn(
    db: Session, user_id: UUID, pet_id: UUID, scope: SearchScope,
    *, check_deadline: Callable[[], None] | None = None,
    chest_cm: float | None = None,
    previous_chest_cm: float | None = None,
    judgments: ShoppingJudgmentCache | None = None,
    candidate_ids: set[UUID] | None = None,
    additional_ids: set[UUID] | None = None,
    session_pet: PetRead | None = None,
    order_lookup: OrderLookup | None = None,
    selected_ids: frozenset[UUID] = frozenset(),
    check_related_orders: bool = False,
    checked_products: dict[UUID, CheckedProduct] | None = None,
) -> RecommendationResultView:
    if check_deadline:
        check_deadline()
    pet = session_pet or pets_service.get_pet(db, user_id, pet_id)
    if chest_cm is not None:
        pet = pet.model_copy(update={"chest_cm": chest_cm})

    if check_deadline:
        check_deadline()
    candidates = find_candidates(
        db, scope, allowed_ids=candidate_ids, additional_ids=additional_ids,
    )
    policy_scope = scope.for_product_policy()
    matching_ids = candidates.ids
    lookup = order_lookup or OrderLookup()
    ids = frozenset(matching_ids)
    need_history = candidate_ids is None or check_related_orders
    orders = (lookup.related(db, user_id, policy_scope, ids) if need_history
              else lookup.for_candidates(db, user_id, ids))

    def with_history(
        result: RecommendationResultView, discovered: list[ProductRecord],
    ) -> RecommendationResultView:
        # 구매 이력 안내는 이번 구매 조건으로 좁히기 전의 상품을 기준으로 한다.
        if need_history:
            result._purchase_history = purchase_guidance(db, orders, policy_scope, discovered, pet)
        return result

    if not matching_ids:
        return with_history(RecommendationResultView(
            pet_id=pet_id,
            blocked_by_reason="검색어와 조건을 함께 만족하는 상품을 찾지 못했어요.",
        ), [])

    if check_deadline:
        check_deadline()
    discovered = load_visible_products(db, product_ids=matching_ids)
    requirements = evaluate_requirements(
        discovered, scope, load_aliases=lambda: load_alias_map(db), check_deadline=check_deadline,
    )
    if requirements.blocked_by_reason:
        return with_history(RecommendationResultView(
            pet_id=pet_id, blocked_by_reason=requirements.blocked_by_reason,
        ), discovered)

    repeats = RepurchasePolicy(
        frozenset(o.product_id for o in orders or ()), scope.purchase, selected_ids, orders is None,
    )
    result = _evaluate_pet_suitability(
        requirements.products, pet, policy_scope,
        ports=build_shopping_ports(
            db, previous_chest_cm=previous_chest_cm, read_purchase=repeats.evaluate,
            judgments=judgments,
        ),
        check_deadline=check_deadline,
    )
    candidates.apply_search_order(result, scope)
    if checked_products is not None:
        checked_products.update(
            (p.detail.product_id, CheckedProduct(p.detail, requirements.verified))
            for p in requirements.products
        )
    return with_history(result, discovered)


def _evaluate_pet_suitability(
    products: list[ProductRecord], pet: PetRead, scope: SearchScope, *,
    ports: DomainPorts, check_deadline: Callable[[], None] | None,
) -> RecommendationResultView:
    """공통 판정기에 이번 요청과 프로필을 함께 적용한다."""
    return evaluate_products(
        products=products,
        pet=pet,
        ports=ports,
        policy=SHOPPING_POLICY,
        requested_tags=frozenset(scope.preferred_tags).union(
            code for code, wanted in scope.traits.items() if wanted
        ),
        include_ambiguous=True,
        check_deadline=check_deadline,
        excluded_ingredients=scope.excluded_ingredients,
        use_profile_preferences=False,
        like_traits=[*pet.preferences.like, *scope.preferred_tags],
        dislike_traits=registry.shopping_dislikes(pet.preferences.dislike, scope.traits),
    )
