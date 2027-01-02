"""품목별 검색 조건과 선택한 상품을 같은 행에 유지한다."""

from collections import Counter
from uuid import UUID

from pydantic import BaseModel

from app.recommendations.policies.search_conditions.scope import SearchScope
from app.recommendations.schemas import EvaluatedProductView, ProductIds, ShoppingBudgetSelection


class ShoppingTable(BaseModel):
    searches: dict[str, SearchScope] = {}
    candidates: dict[str, list[UUID]] = {}
    selected: dict[str, ProductIds] = {}
    active_key: str | None = None
    item_assignments_verified: bool = False
    budget_selection: ShoppingBudgetSelection | None = None

    def budget_for_current_selections(self) -> ShoppingBudgetSelection | None:
        if self.budget_selection is None:
            return None
        lines = [
            line for line in self.budget_selection.lines
            if line.key != "stock" and line.product_id in self.selected.get(line.key, [])
        ]
        return self.budget_selection.model_copy(update={"lines": lines})

    def prune_budget_lines_for_item_selection(self, key: str, product_id: UUID | None) -> None:
        """직접 선택으로 교체한 행에서만 이전 옵션과 수량을 제거한다."""
        budget = self.budget_selection
        if budget is not None:
            lines = [
                line for line in budget.lines if line.key != key or line.product_id == product_id
            ]
            self.budget_selection = budget.model_copy(update={"lines": lines})

    def keeps_empty_rows(self) -> bool:
        return bool(self.searches)

    def discard_unverified_item_assignments(self) -> None:
        if self.item_assignments_verified:
            return

        # 예전 평면 응답은 여러 행에 복사됐다. 어느 행이 맞는지 알 수 없어 모두 재확인한다.
        counts = Counter(pid for ids in self.candidates.values() for pid in set(ids))
        ambiguous = {pid for pid, count in counts.items() if count > 1}
        for key, ids in self.candidates.items():
            self.candidates[key] = [pid for pid in ids if pid not in ambiguous]
        for key, ids in self.selected.items():
            self.selected[key] = [pid for pid in ids if pid not in ambiguous]
        self.budget_selection = self.budget_for_current_selections()
        self.item_assignments_verified = True

    def remember_search(
        self, scope: SearchScope, items: list[EvaluatedProductView], *,
        previous_scope: SearchScope | None, keep_preview: UUID | None = None,
    ) -> None:
        key = self.active_key
        if not key or not previous_scope or self.searches.get(key) != previous_scope:
            key = None
        if not key:
            # 이름이 있는 독립 품목은 첫 조회가 0건이어도 후속 조건을 받을 행이 필요하다.
            if not items and not scope.item_label and not self.keeps_empty_rows():
                return
            key = f"request:{len(self.searches) + 1}"
        self.active_key = key
        self.searches[key] = scope
        # 직접 고른 상품과 재측정 중 입힌 옷은 기존 행 안에서만 보존한다.
        # 현재 조건에 맞는지와 선택 가능 여부는 표를 다시 읽을 때 검증한다.
        retained = {keep_preview, *self.selected.get(key, [])}
        ids = [item.product_id for item in items]
        ids.extend(
            pid for pid in self.candidates.get(key, []) if pid in retained and pid not in ids
        )
        self.candidates[key] = ids
