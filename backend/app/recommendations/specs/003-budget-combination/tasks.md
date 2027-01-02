# Tasks: #26 고정 선택 후 잔여 예산

기존 상품 합계 단계는 [검증 완료](quickstart.md#실제-백엔드-연결). [RB-1~4](spec.md#고정-선택-후-잔여-예산) 작업은 다음과 같다.

- [x] T001 [RB-1~4] `backend/tests/test_shopping_budget.py`에 정상 잔여액, 고정 예산 초과, 최신 고정 줄 불일치·재고 부족, 저장 상태 보존을 확인할 API 검사를 추가하고 구현 전 실패를 확인한다.
- [x] T002 [RB-1~3] [잔여 예산 계약](contracts/remaining-budget.md)의 요청·응답을 `backend/app/recommendations/schemas.py`에 정의하고 `backend/app/recommendations/policies/shopping_table/budget.py`에서 기존 가격·재고 조회를 재사용한다. 선택과 입력의 관계는 [상태 명세](data-model.md)를 따른다.
- [x] T003 [RB-4] `backend/app/recommendations/agent.py`에서 기존 대화 접근·선택 복원을 사용하고 `backend/app/recommendations/router.py`에 저장 없는 계산 경로를 연결한다.
- [x] T004 [RB-1~4] 새 API 및 기존 저장·복원 회귀, Ruff와 Alembic을 실행하고 `quickstart.md`에 결과를 남긴다.

T001 → T002 → T003 → T004.

## 기존 후보의 예산 대안

- [x] T005 대안 단계 우선순위, 고정·수량 보존, 확인한 범위의 부족액, 읽기 전용 동작을 확인하는 API 검사가 구현 전에 실패하는지 확인한다.
- [x] T006 기존 조건으로 Working Table 후보를 재판정하고 검증된 옵션만 조합한다. [대안 조합 계약](contracts/budget-alternatives.md)에 맞춰 접속 경로를 연결한다.
- [x] T007 대안 및 기존 대화·예산 회귀, Ruff와 Alembic을 검사한다.

## 탐색 중 선택 저장

- [x] T008 대안 계산 도중 새 선택을 저장하는 API 검사에서 최신 조합과 독립 판정 재사용을 대조한다.
- [x] T009 기존 대안 API에 최신 상태 대조와 영향받은 계산 재실행을 연결한다. 기존 스트림 이벤트·화면은 변경하지 않는다.
- [x] T010 선택 충돌·기존 추천 회귀, Ruff와 Alembic을 검사한다.
