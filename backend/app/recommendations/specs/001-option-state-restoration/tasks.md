# Tasks: 실측 정정 후 의류 판정과 품절 교체 상태 복원

**Input**: [spec.md](./spec.md), [plan.md](./plan.md), [data-model.md](./data-model.md), [contracts/option-state.md](./contracts/option-state.md), [research.md](./research.md), [quickstart.md](./quickstart.md)

**범위**: #511에 필요한 화면 응답 반영과 서버 제안 비교 규칙만 정리한다. 독립 상품 상세, 공용 장바구니 저장 형식, DB 모델, 프롬프트와 주문 정책은 이 작업에서 바꾸지 않는다. 아래 경로는 현재 Git 워크트리 기준이다.

**형식**: `[P]`는 선행 작업이 끝난 뒤 다른 작업과 파일 충돌 없이 진행할 수 있는 항목, `[USn]`은 대응하는 사용자 시나리오다.

## Phase 1: 준비

- [x] T001 `backend/app/recommendations/specs/001-option-state-restoration/quickstart.md`에 따라 독립 포트·합성 데이터·격리 DB를 준비하고 기준 브라우저 증상을 기록한다.

## Phase 2: 공통 계약과 기준 확인

- [x] T002 `backend/tests/test_stock_alternatives.py`, `frontend/src/features/pet-agent/recommendationPanel.test.mjs`, `frontend/src/features/pet-agent/cartStock.test.mjs`에서 기존 타 품목 선택 유지, 가격 변경 후 재동의, 장바구니 중복 적용 방지의 기준 결과를 확인한다.

## Phase 3: US1 — 추천 카드와 상품 창에서 같은 실측으로 판단하기 (P1)

**독립 검증**: 동일한 M의 판정이 40→38cm에서 두 화면에 일치하고, 50cm 정정 후 조끼 선택만 해제된다. 독립 상품 상세는 기존 프로필 기준을 사용한다.

- [x] T003 [US1] 현재 대화 판정 우선, 임시 판정과 기본 선택의 구분, 독립 상세의 기존 판정에 대한 회귀를 `frontend/src/features/pet-agent/productConclusion.test.mjs`에 추가한다.
- [x] T004 [US1] `frontend/src/features/pet-agent/components/BagPanel.tsx`, `BagTabs.tsx`, `StockRows.tsx`, `BagRow.tsx`에서 같은 행·상품의 판정과 이전 치수 여부를 상품 창에 연결한다. 기준: [data-model.md — 대화별 의류 판정](./data-model.md#대화별-의류-판정)의 `SessionMeasurements`, `ShoppingRow.fittings`, `ShoppingRow.previous_chest`.
- [x] T005 [US1] `frontend/src/features/pet-agent/components/ProductDialog.tsx`, `DialogDog.tsx`와 `frontend/src/features/pet-agent/hooks/useProductConclusion.ts`에서 대화 안에서는 최신 행의 서버 판정을 사용하고, 누락 시 확인 필요를 표시한다. 독립 상세의 기존 `useSizeVerdict()` 경로는 유지한다.

## Phase 4: US2 — 대화와 화면에서 같은 교체안을 확인하고 승인하기 (P1)

**독립 검증**: 28,000→30,000원 변경 후 채팅 안내·카드·확인 창이 한 응답으로 갱신된다. 후보 0건이면 이전 승인 조작이 사라지고, 유효한 제안은 새로고침 후에도 이어서 확인할 수 있다. 가격 질문, 조회, 오래된 버튼으로는 교체할 수 없다.

- [x] T006 [P] [US2] `backend/tests/test_stock_alternatives.py`에 조회와 승인에서 같은 가격·조건 일치 기준을 쓰는지, 후보 0건·재입고·적합성 탈락·이전 버전에서 승인하지 않는지, 읽기만으로 제안이나 승인이 저장되지 않는지 검증한다. 자연어 가격 질문 시 모델로 전달된 최신 후보·비용도 확인한다.
- [x] T007 [P] [US2] `frontend/src/features/pet-agent/recommendationPanel.test.mjs`와 `frontend/src/features/pet-agent/talkConflict.test.mjs`에 최신 가격 반영, 명시적인 후보 0건으로 이전 승인 제거, 교체 상태 갱신이 없는 응답으로 기존 다른 품목 유지, 다른 세션·늦은 응답 무시의 회귀를 추가한다.
- [x] T008 [US2] `backend/app/recommendations/schemas.py`, `frontend/src/features/pet-agent/types.ts`, `frontend/src/features/pet-agent/shoppingApi.ts`에 현재 제안·무효 상태와 화면에서 확인한 제안을 제출하는 계약을 연결한다. 기준: [data-model.md — 대기 제안과 서버 승인](./data-model.md#대기-제안과-서버-승인)의 `StockSearch.pending`·`proposed`·`checked_for`·`approved`·`approval_id`, `Replacement`, `offerRevision`; [옵션 상태 계약](./contracts/option-state.md)의 `replacementUnavailable`과 `replacementConfirmation`.
- [x] T009 [US2] **서버 제안 비교 규칙 재사용:** `backend/app/recommendations/stock_alternatives.py`의 `PendingStockQuestion.matches_replacement()`를 `backend/app/recommendations/agent.py`의 조회 시 대기 제안 검증과 최종 승인 판정이 공통으로 쓰도록 한다. 조회는 읽기 전용으로 두고, 최종 승인은 현재 후보를 다시 검증한 뒤 기존 승인·저장 경로에서만 처리한다.
- [x] T010 [US2] `backend/app/recommendations/agent.py`의 자연어 턴 최종 응답과 `read_chat_session()`에 검증된 `table`·`replacement`를 담는다. 후보가 없거나 이전 제안이 무효인 경우를 재판정 결과가 없는 응답과 구분하고, 다른 품목이나 대화 이력을 다시 쓰지 않는다.
- [x] T011 [US2] **프론트 화면 반영 규칙 한곳에 두기:** `frontend/src/features/pet-agent/recommendationPanel.ts`의 `nextPanel()`·`restoredPanel()`에서 메시지 응답·교체안 확인·복원에 공통으로 적용할 화면 갱신 규칙을 정리한다. `frontend/src/features/pet-agent/hooks/useShoppingTurn.ts`는 최신 요청인지 확인하고 대화와 패널에 같은 결과를 적용한다. 명시적인 후보 0건이나 무효 제안이 이전 카드로 되돌아가지 않게 한다.
- [x] T012 [US2] `frontend/src/features/pet-agent/components/AgentFlow.tsx`, `BagPanel.tsx`, `StockRows.tsx`, `CartReplacementOptions.tsx`에서 서버가 확인한 현재 가격과 제안 상태를 카드·열린 확인 창에 함께 반영한다. 복원만으로 승인하지 않고, 승인 버튼은 화면에 표시한 조건과 `offerRevision`을 제출한다. `CartStockNotice`의 기존 별도 사용 경로는 유지한다.

## Phase 5: US3 — 승인과 실제 장바구니 적용을 구분하기 (P1)

**독립 검증**: 서버가 승인한 교체 안건에 대해 적용 성공과 적용 미확인 상태를 각각 복원한다. 화면은 실제 장바구니 기록과 일치하고 새로고침으로 교체를 반복하지 않는다.

- [x] T013 [US3] `frontend/src/features/pet-agent/cartStock.test.mjs`와 `frontend/src/entities/cart/guestCart.test.mjs`에서 적용 기록 있음·없음·읽기 실패 및 기존 배열형 장바구니를 검증한다.
- [x] T014 [US3] `frontend/src/entities/cart/useCart.ts`에서 현재 계정의 기존 적용 기록을 읽어 `frontend/src/features/pet-agent/components/AgentFlow.tsx`의 교체 상태 안내와 연결한다. 기준: [data-model.md — 장바구니 적용 기록](./data-model.md#장바구니-적용-기록)의 장바구니 `approvalIds`와 현재 세션의 서버 `Replacement.approval_id`. 기록을 읽거나 복원하는 경로에서 장바구니를 갱신하지 않는다.
- [x] T015 [US3] `frontend/src/features/pet-agent/hooks/useShoppingTurn.ts`와 `frontend/src/features/pet-agent/components/AgentFlow.tsx`에서 승인 응답을 받은 현재 실행만 장바구니 적용 경로로 보내고, 적용 완료·미확인 안내가 추천 표 유무와 무관하게 복원되도록 한다.

## Phase 6: 교차 회귀

- [x] T016 `backend/app/recommendations/specs/001-option-state-restoration/quickstart.md`에 따라 SC-001~005를 브라우저와 서버에서 대조한다. 최신 모델 입력, 서버 승인 및 장바구니 결과를 분리해 기록한다. 브라우저의 모델 응답은 합성 응답을 사용했으며 실제 Luna 재시험은 별도다.

## Dependencies & Execution Order

- `T001 → T002` 이후 US1을 독립적으로 시작할 수 있다. US2의 선행 작업은 같은 상품 식별자와 판정 응답을 사용하되 US1 UI가 끝날 필요는 없다.
- US2는 `T006/T007 → T008 → T009 → T010 → T011/T012` 순서로 통합한다. US3의 실제 승인 연결은 US2 서버 승인 응답에 의존한다. US3의 검증 데이터는 승인 응답과 적용 기록을 분리해 단독으로 준비할 수 있다.
- `T015`는 `T011`·`T012`와 같은 프론트 파일을 건드리므로 순차 적용한다. 최종 교차 회귀는 세 시나리오가 연결된 뒤 실행한다.

## Parallel Examples

- US1의 상품 창 회귀(`T003`)와 US2의 서버·패널 회귀(`T006`, `T007`)는 서로 다른 파일에서 작성할 수 있다.
- US2 서버 계약 검증과 프론트 순수 함수 검증은 분리해서 돌릴 수 있다. 같은 세션의 실제 브라우저 흐름은 양쪽 연결이 끝난 뒤 확인한다.
- US3의 장바구니 기록 테스트(`T013`)는 US2 작업과 파일이 겹치지 않으며, 서버 승인 결과를 합성해 먼저 확인할 수 있다.

## Implementation Strategy

상품 창의 실측 통일(US1)을 첫 독립 검증 단위로 잡는다. 이후 대기 교체안에서 대화·카드·확인 창을 맞추는 US2를 연결하고, 마지막으로 실제 적용 여부를 복원하는 US3를 확인한다. 이슈 완료는 세 시나리오와 교차 회귀가 모두 통과한 시점이다.
