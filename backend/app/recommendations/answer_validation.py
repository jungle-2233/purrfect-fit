"""모델에 공개할 추천 후보와 최종 선택 범위. 조회·저장·모델 재시도는 호출자가 맡는다."""

from uuid import UUID

from app.recommendations.schemas import EvaluatedProductView, RecommendationResultView


class InvalidProductSelection(ValueError):
    """모델이 현재 추천 범위에서 다시 선택해야 한다."""


def recommendation_candidates(result: RecommendationResultView) -> list[EvaluatedProductView]:
    # 상위 세 후보의 치수 판정이 한쪽에 몰리면 비교할 다른 판정 한 건도 공개한다.
    candidates = result.recommended[:3]
    if len(result.recommended) <= 3:
        return candidates

    missing = {"fit", "ambiguous"} - {item.size.status for item in candidates}
    if len(missing) == 1:
        for item in result.recommended[3:]:
            if item.size.status in missing:
                candidates.append(item)
                break
    # 첫 세 후보와 치수 비교 대상의 번호를 유지하고, 추가 후보는 간략 정보만 공개한다.
    for item in result.recommended[3:8]:
        if item not in candidates and len(candidates) < 8:
            candidates.append(item)
    return candidates


def update_candidates(
    allowed: dict[UUID, EvaluatedProductView], result: RecommendationResultView,
) -> None:
    """이번 턴에서 공개한 후보만 유지하고, 재판정된 상품은 최신 결과를 따른다."""
    for item in result.needs_check + result.excluded:
        allowed.pop(item.product_id, None)
    for item in result.recommended:
        if item.product_id in allowed:
            allowed[item.product_id] = item
    allowed.update((item.product_id, item) for item in recommendation_candidates(result))


def resolve_recommendations(
    allowed: dict[UUID, EvaluatedProductView], product_ids: list[UUID], *, has_explanation: bool,
) -> list[EvaluatedProductView]:
    """현재 공개한 후보에서만 모델의 순서대로 서버 상품을 돌려준다."""
    if allowed and not product_ids and not has_explanation:
        raise InvalidProductSelection("추천할 상품을 선택하거나 추천을 보류한 이유를 설명하세요.")

    selected = set(product_ids)
    if len(selected) != len(product_ids) or not selected <= allowed.keys():
        raise InvalidProductSelection("이번 턴의 최신 available_ids에서 중복 없이 선택하세요.")

    return [allowed[key] for key in product_ids]
