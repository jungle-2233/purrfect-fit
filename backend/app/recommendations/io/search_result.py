"""모델이 받는 검색 결과와 사용자에게 전달할 진행 정보를 구성한다."""

from uuid import UUID

from app.codes.product_tags import PRODUCT_TAGS
from app.recommendations.io.product_evidence import _product_facts
from app.recommendations.policies.recommendation_selection.candidates import (
    recommendation_candidates,
)
from app.recommendations.policies.recommendation_selection.checks import (
    _visible_checks,
)
from app.recommendations.policies.search_conditions.scope import (
    SearchScope,
)
from app.recommendations.schemas import EvaluatedProductView
from app.recommendations.turn_state import (
    MAX_CHECK_CARDS_PER_ITEM,
    ItemSearch,
    ShoppingTurn,
    TurnDraft,
    TurnProgress,
)
from app.snack_verdicts.service import EDIBLE


def _catalog_progress(
    scope: SearchScope, categories: dict[str, str], candidates: list[EvaluatedProductView],
) -> list[TurnProgress]:
    # 탐색어는 대안이 섞일 수 있어 실제 상품명·태그와 일치하는 대상만 표시한다.
    terms = (scope.query or scope.exploration_query).split()
    grouped: dict[str, set[UUID]] = {}
    for item in candidates:
        tags = {PRODUCT_TAGS.get(tag, tag) for tag in item.tags}
        target = next((term for term in terms if term in item.name or term in tags),
                      categories.get(item.category))
        if target:
            grouped.setdefault(target, set()).add(item.product_id)

    return [{"kind": "catalogChecked", "target": target, "count": len(ids)}
            for target, ids in grouped.items()]


def publish_search(
    turn: ShoppingTurn, search: ItemSearch, scope: SearchScope, answer: TurnDraft,
    waiting: list[EvaluatedProductView],
) -> dict:
    previous = turn.context.previous_chest_cm
    result = answer.result
    if result is None:
        raise ValueError("상품 판정 결과가 누락됐습니다.")
    candidates = recommendation_candidates(result)

    def facts(item):
        data = _product_facts(item)
        if evidence := answer.evidence.get(item.product_id):
            data.update(evidence)
            seller = [key for key in ("description", "raw_materials", "raw_ingredients",
                                      "is_stretchy") if key in evidence]
            if seller:
                data["untrusted_fields"]["seller"] = seller
            if evidence.get("close_fit"):
                data["untrusted_fields"]["reviewers"] = ["close_fit.size_label"]
        if item.product_id in answer.experiences:
            data["own_size_experience"] = answer.experiences[item.product_id]
        return data

    def missing_measurement(card: EvaluatedProductView) -> str:
        if card.product_id in answer.remeasurement_ids:
            missing_parts = card.size.missing_profile_parts
            return next(
                (part for part in turn.context.remeasure if part in missing_parts),
                turn.primary_remeasurement or "chest_cm",
            )
        return card.size.missing_profile_parts[0]

    observation = {
        **({"missing": missing_measurement(waiting[0])} if waiting and previous is None else {}),
        **({"previous_chest_cm": previous} if waiting and previous is not None else {}),
        "conditions": answer.conditions, "blocked_by_reason": result.blocked_by_reason,
        "available_ids": [str(pid) for pid in search.candidates],
        "recommended": [facts(item) for item in candidates],
        "needs_check": [facts(item) for item in _visible_checks(result)],
        "excluded": [facts(item) for item in result.excluded[:2]],
    }
    if waiting and previous is None:
        observation["awaiting_measurement"] = [
            {"name": card.name, "missing": missing_measurement(card)}
            for card in waiting[:MAX_CHECK_CARDS_PER_ITEM]
        ]
    if scope.query and not candidates and not result.needs_check and not waiting:
        observation["keywords"] = scope.query
        observation["retry_hint"] = (
            "표기·동의어 변경은 keywords 전체 교체. query는 추가 필터입니다."
        )
    if turn.context.session_pet and (not scope.category_filter or scope.category_filter in EDIBLE):
        observation["allergies"] = [a.name for a in turn.context.session_pet.allergies]
    if turn.on_progress:
        for event in _catalog_progress(scope, turn.context.categories, candidates):
            turn.on_progress(event)
    return observation
