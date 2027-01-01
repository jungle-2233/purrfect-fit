"""탐색 단서로 찾은 후보를 통합하되 명시한 조건과 복원 범위는 모든 출처에 적용한다."""

from dataclasses import dataclass
from uuid import UUID

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.products.models import Product
from app.products.service import _matching_products, search_candidate_products
from app.recommendations.policies.search_conditions.scope import SearchScope
from app.recommendations.schemas import RecommendationResultView
from app.recommendations.suitability.categories import registry

# 판매자 검색어 전체를 검색하지 않는다. 검토된 표현이라도 해당 상품에 등록돼야 한다.
_SHOPPING_EXACT_ALIASES = {"패딩 베스트"}


@dataclass(frozen=True)
class SearchCandidates:
    catalog_ids: set[UUID]
    additional_ids: set[UUID]
    scores: dict[UUID, int]

    @property
    def ids(self) -> set[UUID]:
        return self.catalog_ids | self.additional_ids

    def apply_search_order(self, result: RecommendationResultView, scope: SearchScope) -> None:
        if self.scores:
            for bucket in (result.recommended, result.needs_check):
                bucket.sort(key=lambda item: -self.scores.get(item.product_id, 0))
        if scope.prefers_category:
            for bucket in (result.recommended, result.needs_check):
                bucket.sort(key=lambda item: item.category != scope.category_code)
        elif (not scope.query and not self.scores and not scope.prefer_cheaper
              and registry.category_policy(scope.category_code).prefer_sized_products):
            result.recommended.sort(key=lambda item: item.size.status == "not_applicable")


def find_candidates(
    db: Session, scope: SearchScope, *, allowed_ids: set[UUID] | None = None,
    additional_ids: set[UUID] | None = None,
) -> SearchCandidates:
    """추가 출처는 서버가 제공한다. 빈 복원 범위는 어떤 출처도 넓힐 수 없다."""
    if allowed_ids == set():
        return SearchCandidates(set(), set(), {})

    extra = additional_ids or set()
    if allowed_ids is not None:
        extra = extra & allowed_ids

    required = [code for code, wanted in scope.traits.items() if wanted]
    # 단일 출처에서는 기존처럼 탐색 태그까지 한 번의 쿼리로 좁힌다.
    defer_tags = bool(extra and scope.exploration_tags)
    tags = required if defer_tags else [*required, *scope.exploration_tags]
    eligible = set(search_candidate_products(
        db, category=scope.category_filter, query=scope.query,
        required_tags=list(dict.fromkeys(tags)), budget=scope.budget,
        exact_aliases=_SHOPPING_EXACT_ALIASES,
    ))
    if allowed_ids is not None:
        eligible.intersection_update(allowed_ids)

    catalog = eligible
    if defer_tags and eligible:
        catalog = set(db.scalars(select(Product.id).where(
            Product.id.in_(eligible), Product.tags.contains(scope.exploration_tags),
        )))

    scores = {}
    if catalog and scope.exploration_query:
        scores = _exploration_scores(db, catalog, scope.exploration_query)
        catalog = set(scores)
    return SearchCandidates(catalog, extra & eligible, scores)


def _exploration_scores(db: Session, ids: set[UUID], query: str) -> dict[UUID, int]:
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
