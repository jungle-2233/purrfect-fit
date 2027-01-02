# Tasks: 기능 구성이 바뀌어도 이어지는 펫 대화

[명세](spec.md) · [계획](plan.md) · [계약](contracts/turn.md) · [검증](quickstart.md). 경로는 `backend/` 기준. 신규 업무·외부 계약·DB 변경은 제외한다.

## Phase 1: 기준 확보

- [x] T001 `app/recommendations/specs/001-agent-responsibilities/plan.md`의 스킬과 설치 버전, `dev` 변경분을 확인하고 개발 기준을 맞춘다.
- [x] T002 `tests/` 전체를 전용 PostgreSQL에서 실행하고 변경 전 추천·복원·모델 호출을 재생할 기준을 `app/recommendations/specs/001-agent-responsibilities/quickstart.md`에 기록한다 (FR-010).

## Phase 2: 공통 실행

- [x] T003 `tests/test_agent_runtime.py`에 접근 거절·저장 충돌·취소·실패 복구와 무관한 기록 보존 반례를 먼저 작성한다 (FR-001/005/008).
- [x] T004 `app/pet_agent/runtime/conversation.py`에서 기존 Harness 저장과 버전 검사를 분리하고 `app/recommendations/io/chat_store.py`에 쇼핑 상태 해석을 남긴다.
- [x] T005 `app/pet_agent/runtime/execution.py`에서 접근 확인·준비·제한된 모델 실행·결과 처리·저장 및 후속 기록 순서를 보장한다.

## Phase 3: US1 변화 상담 (P1)

독립 검증: 쇼핑 없이 실제로 물은 질문과 안전 안내 후 같은 실측 답을 비교한다.

- [x] T006 [US1] `tests/test_agent_changes.py`에 변화 검증 대기·재시도·후보 무효화와 쇼핑 없는 질문 복원 사례를 추가한다 (FR-002/003/009).
- [x] T007 [US1] `app/pet_changes/agent/`에 변화 판단과 상태·도구를 모으고 `app/recommendations/`에서 검증된 결과로 쇼핑 후보와 미리보기를 갱신한다.
- [x] T008 [US1] `app/recommendations/agent.py`의 자연어 경로를 공통 실행에 연결한다. 제품이 순서·질문 채택·실패 복구와 응답 완성을 결정한다 (FR-008/010).
- [x] T009 [US1] `app/pet_agent/`에서 쇼핑 없이 변화 도구·안전 안내·질문을 조합하고 `tests/test_agent_changes.py`로 재열람까지 검증한다.

## Phase 4: US2 직접 행동 보호 (P1)

독립 검증: 같은 교체안의 수락과 거절, 늦은 대화 저장과 직접 선택의 충돌을 대조한다.

- [x] T010 [US2] `tests/test_stock_alternatives.py`와 `tests/test_agent_runtime.py`에서 만료된 승인·가격 변경·선택 충돌 및 직접 행동의 모델 호출 0회를 검증한다 (FR-004/005).
- [x] T011 [US2] `app/recommendations/agent.py`와 `app/recommendations/io/chat_store.py`에서 직접 행동의 기존 업무 검증과 버전 검사를 유지하고 대화와 무관한 상태 유실을 방지한다.

## Phase 5: US3 기능 교체 (P2)

독립 검증: 안내만 남긴 경우와 상태가 있는 기능을 제거·교체한 경우를 동일한 저장소에서 비교한다.

- [x] T012 [US3] `tests/test_agent_runtime.py`와 `tests/test_agent_changes.py`에서 기능 제거·교체·재연결과 과거 도구 결과의 공개 범위, 종료된 승인 및 선택 보존을 검사한다 (FR-006/007/009).
- [x] T013 [US3] `app/pet_agent/`의 제품 조합에서 허용된 이력과 저장 범위를 구분하고 `app/recommendations/io/model_input/`의 실제 등록과 구매 이력 반례를 추적한다 (SC-003).

`registry.py`에 두 제품 구성을 모으고 `ShoppingTurn`과 `ShoppingConversation`의 입력을 구분했다. [구매 판단 경로](quickstart.md#등록에서-반례까지-따라가기)와 정책 변경 실험으로 SC-003을 대조했다. 별도의 독립 탐색 평가는 범위에서 제외했다.

## Phase 6: 회귀 확인

- [x] T014 `tests/` 전체·Ruff·Alembic과 동일 행동 재생을 반복하고 `app/recommendations/specs/001-agent-responsibilities/quickstart.md`에 결과와 미검증 항목을 남긴다 (SC-001~005).
- [x] T015 실제 모델 접근이 가능할 때 `app/recommendations/specs/001-agent-responsibilities/quickstart.md`의 표현별 품질과 일반 추천 5초 목표를 변경 전후 비교한다 (SC-004/005).

## 의존 순서와 병렬 예시

T001 → T002 → T003~T005 → US1 → US2 → US3 → T014. US1까지가 첫 독립 상담 검증 단위다. T006의 쇼핑 없는 질문 사례와 T010의 기존 교체안 검사는 별도 파일에서 병행 가능하다. 실제 제품 연결부는 순서대로 변경한다. T015는 T002 시점의 원본과 동일 조건으로 별도 실행한다.
