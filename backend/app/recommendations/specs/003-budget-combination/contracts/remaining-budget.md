# 고정 선택 후 잔여 예산 확인

`POST /api/pet-agent/sessions/{sessionId}/budget-adjustment/preview`

- 요청의 `petId`는 조회할 대화의 반려견이다. `fixedLines`에 유지할 `key`, `productId`, `optionId`, `quantity`를 담는다. 기존 Working Table에서 확인한 줄과 옵션·수량까지 같아야 한다. 단가·목표 예산은 요청으로 덮어쓰지 않는다. 중복 고정 줄·형식 오류는 `422`다.
- 응답의 `targetAmount`는 저장된 목표 예산, `fixedSubtotal`은 확인된 고정 줄 전체의 최신 상품 합계다. 두 값이 확인되면 `remainingAmount`는 `max(0, 목표 예산 − 고정 합계)`, `fixedOverBy`는 `max(0, 고정 합계 − 목표 예산)`다. 배송비·할인·장바구니는 이 계산 대상이 아니다.
- 요청한 고정 줄을 현재 선택에서 확인할 수 없거나 대상 옵션의 가격·구매 가능 상태를 검증하지 못하면 `fixedSubtotal`, `remainingAmount`, `fixedOverBy`는 `null`이다. 목표 예산을 정하지 않았으면 `targetAmount`, `remainingAmount`, `fixedOverBy`는 `null`이다. `fixedLines: []`의 `fixedSubtotal`은 0이다.
- 권한·대화 유효성 실패는 기존 대화 조회와 같은 `404`, 읽기 충돌은 `409`, 조회 장애는 `503`이다. 이 요청은 모델을 호출하거나 대화·선택·장바구니·승인을 기록하지 않는다.

이 계약은 어떤 고정을 풀거나 실제 교체를 승인하는 계약이 아니다. 이후 조합 탐색은 전체 조합의 가격·재고·적합성을 별도로 확인해야 한다.
