"""최신 검색에서 공개한 후보의 추천 자격과 품목별 선택을 검증한다."""

from collections.abc import Iterator
from dataclasses import dataclass
from itertools import groupby
from uuid import UUID

from app.recommendations.io.structured_response import MAX_ITEM_PICKS, ShoppingAnswer
from app.recommendations.io.structured_response import (
    MAX_VISIBLE_RECOMMENDATIONS as MAX_VISIBLE_RECOMMENDATIONS,
)
from app.recommendations.schemas import EvaluatedProductView, RecommendationResultView

MAX_DETAILED_CANDIDATES = 3
MAX_VISIBLE_EXCLUSIONS = 2
_MISSING_SELECTION = "추천할 상품을 고르거나 맞지 않는 조건이나 부족한 근거를 설명하세요."


class InvalidProductSelection(ValueError):
    """모델이 현재 추천 범위에서 다시 선택해야 한다."""


@dataclass(frozen=True)
class PeerReviewRanking:
    counts: dict[UUID, int]
    match_price: bool


def review_comparison_groups(
    recommended: list[EvaluatedProductView], *, match_price: bool,
) -> Iterator[list[EvaluatedProductView]]:
    """같은 판정·취향의 연속 후보를 묶고, 예산이 있으면 가격도 맞춰 비교한다."""
    def group(card: EvaluatedProductView) -> tuple:
        if (card.category != "clothes" or card.size.status != "fit"
                or card.size.availability != "available" or not card.size.recommended_size_id):
            return (card.product_id,)
        price_key = card.price if match_price else None
        return (price_key, frozenset(card.matched_likes), frozenset(card.warnings))

    for _, cards in groupby(recommended, key=group):
        yield list(cards)


def recommendation_candidates(
    result: RecommendationResultView, *, peer_review_ranking: PeerReviewRanking | None = None,
) -> list[EvaluatedProductView]:
    ordered = result.recommended
    if peer_review_ranking:
        groups = review_comparison_groups(
            result.recommended, match_price=peer_review_ranking.match_price,
        )
        ordered = []
        for group in groups:
            ordered.extend(
                sorted(group, key=lambda item: item.product_id not in peer_review_ranking.counts)
            )

    # 상세 근거를 읽는 상위 후보의 치수 판정이 한쪽에 몰리면 다른 판정도 공개한다.
    candidates = ordered[:MAX_DETAILED_CANDIDATES]
    if len(ordered) <= MAX_DETAILED_CANDIDATES:
        return candidates

    missing = {"fit", "ambiguous"} - {item.size.status for item in candidates}
    if len(missing) == 1:
        for item in ordered[MAX_DETAILED_CANDIDATES:]:
            if item.size.status in missing:
                candidates.append(item)
                break
    # 기존 순서를 유지하고 추가 후보는 간략 정보만 공개한다.
    for item in ordered[MAX_DETAILED_CANDIDATES:MAX_VISIBLE_RECOMMENDATIONS]:
        if item not in candidates and len(candidates) < MAX_VISIBLE_RECOMMENDATIONS:
            candidates.append(item)
    return candidates


def update_candidates(
    allowed: dict[UUID, EvaluatedProductView], result: RecommendationResultView, *,
    for_table: bool = False, visible: tuple[EvaluatedProductView, ...] | None = None,
) -> None:
    """재판정은 두 목록에 함께 반영하고, 모델의 선택 범위만 공개한 상품으로 한정한다."""
    for item in result.needs_check + result.excluded:
        allowed.pop(item.product_id, None)
    if for_table:
        allowed.update((item.product_id, item) for item in result.recommended)
        return

    for item in result.recommended:
        if item.product_id in allowed:
            allowed[item.product_id] = item
    if visible is None:
        visible = tuple(recommendation_candidates(result))
    allowed.update((item.product_id, item) for item in visible)


def resolve_recommendations(
    allowed: dict[UUID, EvaluatedProductView], product_ids: list[UUID], *, has_explanation: bool,
) -> list[EvaluatedProductView]:
    """현재 공개한 후보에서만 모델의 순서대로 서버 상품을 돌려준다."""
    if len(product_ids) > MAX_ITEM_PICKS:
        raise InvalidProductSelection(f"한 품목에서 최대 {MAX_ITEM_PICKS}개만 고르세요.")
    if allowed and not product_ids and not has_explanation:
        raise InvalidProductSelection(_MISSING_SELECTION)

    selected = set(product_ids)
    if len(selected) != len(product_ids) or not selected <= allowed.keys():
        raise InvalidProductSelection("이번 턴의 최신 available_ids에서 중복 없이 선택하세요.")

    return [allowed[key] for key in product_ids]


def resolve_item_recommendations(
    candidates_by_item: dict[str, dict[UUID, EvaluatedProductView]], output: ShoppingAnswer,
    *, defer_missing: bool = False,
) -> dict[str, list[EvaluatedProductView]]:
    """품목의 최신 후보를 검증한다. 평면 응답은 귀속이 유일할 때만 허용한다."""
    selected: dict[str, list[UUID]] = {}
    if output.item_picks:
        if output.product_ids:
            raise InvalidProductSelection("item_picks를 쓰면 product_ids는 비우세요.")
        for pick in output.item_picks:
            if pick.item_key not in candidates_by_item or pick.item_key in selected:
                raise InvalidProductSelection("이번 조회의 item_key를 중복 없이 사용하세요.")
            selected[pick.item_key] = pick.product_ids
    elif output.product_ids:
        if len(set(output.product_ids)) != len(output.product_ids):
            raise InvalidProductSelection("product_ids는 중복 없이 선택하세요.")
        for pid in output.product_ids:
            keys = [key for key, candidates in candidates_by_item.items() if pid in candidates]
            if not keys:
                raise InvalidProductSelection("이번 턴의 최신 available_ids에서만 선택하세요.")
            if len(keys) > 1:
                raise InvalidProductSelection(
                    "여러 품목에 나온 상품은 item_picks로 품목을 지정하세요."
                )
            selected.setdefault(keys[0], []).append(pid)
    elif not defer_missing and any(candidates_by_item.values()) and not output.message():
        raise InvalidProductSelection(_MISSING_SELECTION)

    cards_by_item = {}
    for key, ids in selected.items():
        cards_by_item[key] = resolve_recommendations(
            candidates_by_item[key], ids, has_explanation=True,
        )
    return cards_by_item


def validate_combined_picks(
    groups: list[list[EvaluatedProductView]], *, has_candidates: bool, has_reason: bool,
) -> None:
    if has_candidates and not any(groups) and not has_reason:
        raise InvalidProductSelection(_MISSING_SELECTION)
    for cards in groups:
        if len(cards) > MAX_ITEM_PICKS:
            raise InvalidProductSelection(f"한 품목에서 최대 {MAX_ITEM_PICKS}개만 고르세요.")
        if len({card.product_id for card in cards}) != len(cards):
            raise InvalidProductSelection("한 품목에서 같은 상품을 중복 선택할 수 없어요.")
