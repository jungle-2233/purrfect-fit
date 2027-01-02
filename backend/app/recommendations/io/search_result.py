"""모델이 받는 검색 결과와 사용자에게 전달할 진행 정보를 구성한다."""

from uuid import UUID

from app.codes.product_tags import PRODUCT_TAGS
from app.recommendations.io.product_evidence import _product_facts, published_options
from app.recommendations.policies.purchases import hold_recommendation, should_ask_reuse
from app.recommendations.policies.recommendation_selection.candidates import MAX_VISIBLE_EXCLUSIONS
from app.recommendations.policies.recommendation_selection.checks import (
    _visible_checks,
)
from app.recommendations.policies.search_conditions.scope import (
    SearchScope,
)
from app.recommendations.policies.shopping_table.restoration import remember_item_search
from app.recommendations.policies.shopping_table.rows import ShoppingTable
from app.recommendations.schemas import EvaluatedProductView, ShoppingRow
from app.recommendations.turn_state import (
    MAX_CHECK_CARDS_PER_ITEM,
    ItemSearch,
    ShoppingTurn,
    TurnDraft,
    TurnProgress,
)
from app.snack_verdicts.service import EDIBLE

_GUIDANCE_LABEL_LIMIT = 30


def _guidance_label(label: str) -> str:
    """검색 조건과 표의 원문은 유지하고 한 줄 안내에 쓸 이름만 다듬는다."""
    if any(not char.isalnum() and char not in " -/()" for char in label):
        return ""
    if len(label) > _GUIDANCE_LABEL_LIMIT:
        label = label[:_GUIDANCE_LABEL_LIMIT - 1].rstrip() + "…"
    return label if any(char.isalnum() for char in label) else ""


def publish_search_guidance(turn: ShoppingTurn) -> None:
    """새로 탐색한 품목만 누적한다. 재조회·미실행·기존 표는 이번 안내에 더하지 않는다."""
    labels = []
    has_inferred_item = False
    for item in turn.items.values():
        if item.saved_key or not item.answer or not item.answer.result or not item.state.scope:
            continue
        scope = item.state.scope
        label = _guidance_label(scope.query or scope.item_label or "")
        if label:
            labels.append(label)
            if not scope.query:
                has_inferred_item = True

    # 직접 지정한 품목만 있으면 기존처럼 후보를 바로 보여 준다.
    if not labels or not (has_inferred_item or turn.guidance):
        return
    guidance = f"먼저 살펴볼 품목: {', '.join(dict.fromkeys(labels))}."
    if turn.guidance != guidance:
        turn.guidance = guidance
        if turn.on_progress:
            turn.on_progress({"kind": "guidance", "text": guidance})


def publish_table_preview(
    turn: ShoppingTurn, journey: ShoppingTable, original: list[ShoppingRow],
) -> None:
    """확정 표와 같은 행 키를 계산하되 선택·후보·활성 행은 실제 대화에 쓰지 않는다."""
    if not turn.on_progress or not turn.session_id or turn.stock:
        return

    if turn.applied_change_kinds or turn.allergy_correction:
        if turn.has_table_preview:
            _send_table_preview(turn, [])
        return

    draft = journey.model_copy(deep=True)
    rows = {row.key: row for row in original}
    for item in turn.items.values() if turn.items else [turn.search]:
        scope = item.state.scope
        if not scope or not item.answer or not item.answer.result:
            continue
        key = remember_item_search(turn, item, draft, chat_picks=[])
        if not key:
            continue
        # 확인·제외·재측정과 원료 제한을 합산해야 하는 먹거리는 최종 판정 후 표시한다.
        cards = [p for p in item.table_candidates.values() if p.category not in EDIBLE]
        show_empty_tab = scope.item_label and (len(turn.items) > 1 or not scope.query)
        if not cards and (not show_empty_tab or draft.candidates[key]):
            rows.pop(key, None)
            continue
        category = scope.category_code or (cards[0].category if cards else "")
        rows[key] = ShoppingRow(
            key=key, label=scope.query or scope.item_label
            or turn.context.categories.get(category, "추천 상품"), cards=cards,
            selected_ids=[
                p.product_id for p in cards if p.product_id in draft.selected.get(key, [])
            ],
        )
    # 재검색으로 마지막 후보가 없어졌다면 이전 목록도 즉시 거둔다.
    if rows or original or turn.has_table_preview:
        _send_table_preview(turn, list(rows.values()))


def _send_table_preview(turn: ShoppingTurn, rows: list[ShoppingRow]) -> None:
    if not turn.on_progress or not turn.session_id:
        return
    turn.has_table_preview = bool(rows)
    turn.on_progress({
        "kind": "tablePreview", "sessionId": str(turn.session_id),
        "petId": str(turn.context.pet_id),
        "table": [row.model_dump(mode="json", by_alias=True) for row in rows],
    })


def _catalog_progress(
    scope: SearchScope, categories: dict[str, str], candidates: tuple[EvaluatedProductView, ...],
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
    previous = answer.preview_chest(turn.context)
    result = answer.result
    if result is None:
        raise ValueError("상품 판정 결과가 누락됐습니다.")
    ranking = answer.peer_review_ranking
    candidates = answer.visible_recommendations

    def facts(item):
        data = _product_facts(item)
        if should_ask_reuse(result._purchase_history):
            data["previously_ordered"] = item.purchase.is_purchased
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
        if ranking and (count := ranking.counts.get(item.product_id)):
            data["same_size_peer_fit"] = {
                "size_label": item.size.recommended_size_label,
                "dog_count": count,
                "just_right_dog_count": count,
            }
        return data

    def missing_measurement(card: EvaluatedProductView) -> str:
        if required := answer.remeasurements_by_product.get(card.product_id):
            return required[0]
        return card.size.missing_profile_parts[0]

    observation = {
        **({"missing": missing_measurement(waiting[0])} if waiting and previous is None else {}),
        **({"previous_chest_cm": previous} if waiting and previous is not None else {}),
        "conditions": answer.conditions, "blocked_by_reason": result.blocked_by_reason,
        "available_ids": [str(pid) for pid in search.candidates],
        "recommended": [] if search.evaluation and search.evaluation.requires_review else [
            facts(item) for item in candidates
        ],
        "needs_check": [facts(item) for item in _visible_checks(result)],
        "excluded": [facts(item) for item in result.excluded[:MAX_VISIBLE_EXCLUSIONS]],
    }
    if evaluation := search.evaluation:
        observation["criteria"] = [c.model_dump() for c in evaluation.criteria]
        observation["criterion_results"] = {
            str(pid): evaluation.criterion_results(product)
            for pid, product in evaluation.published.items()
        }
        if evaluation.check_links:
            observation["confirmed_links"] = {
                str(pid): evaluation.confirmed_links(product)
                for pid, product in evaluation.published.items()
            }
        if evaluation.requires_review:
            observation["review_candidates"] = [
                {**facts(product.card), **published_options(product), "bucket": "review"}
                for product in evaluation.published.values()
            ]
    if result._purchase_history:
        observation["purchase_history"] = result._purchase_history
    if waiting and previous is None:
        observation["awaiting_measurement"] = [
            {"name": card.name, "missing": missing_measurement(card)}
            for card in waiting[:MAX_CHECK_CARDS_PER_ITEM]
        ]
    if answer.minimum_base_price is not None and scope.budget is not None:
        observation["budget_comparison"] = {
            "minimum_base_price": answer.minimum_base_price,
            "difference": answer.minimum_base_price - scope.budget,
        }
    elif (scope.query and not candidates and not result.needs_check and not waiting
          and not hold_recommendation(result._purchase_history)):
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
