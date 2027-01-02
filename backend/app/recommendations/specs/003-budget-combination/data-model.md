# 고정 선택과 잔여 예산의 상태

[명세](spec.md#고정-선택-후-잔여-예산) · [잔여 예산 계약](contracts/remaining-budget.md) · [대안 계약](contracts/budget-alternatives.md)

- **이번 쇼핑의 목표와 선택**은 `ShoppingTable.budget_selection`에 있는 기존 상태다. `ShoppingBudgetSelection.target_amount`와 `BudgetSelectionLine`의 품목·상품·옵션·수량을 읽는다.
- **이번 계산의 고정 범위**는 요청이 명시한 `BudgetSelectionLine`의 부분집합이다. 품목·상품·옵션·수량이 저장된 줄과 전부 일치해야 한다. 일부 수량만 고정한다고 추정하거나 같은 옵션 줄을 중복 인정하지 않는다. 빈 목록은 이 계산에서 고정된 상품이 없다는 뜻이며, 저장 선택을 해제하거나 교체를 승인하지 않는다.
- **잔여 예산 계산 결과**는 현재 판정·가격으로 만든 응답이다. 목표 예산과 고정 합계가 둘 다 확인된 경우에만 잔여액과 부족액을 계산한다. 기존 선택, 고정 요청, 금액을 새로 저장하지 않는다.
