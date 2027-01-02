# Tasks: 쇼핑 구매 조건 평가의 책임 분리와 확장

**입력**: [#716 명세](spec.md) · [승인 범위](plan.md#승인-범위) · [판단 근거](research.md) · [상태](data-model.md) · [추천 계약](contracts/selection.md) · [검증 안내](quickstart.md)

**2027-01-02 · 범위 정정**: 목표는 전용 판정 정책이 없는 상품군에서 AI가 기존 검증 도구를 골라 실제 결과를 받아 사용하는 구조다. T001–T018은 수행 기록이며 T019–T024는 이번 범위에서 제외했다. 유료 호출·운영 전환·D1–D3 변경은 보류한다.

경로 기준은 `backend/app/recommendations/`다. `../../tests/`는 백엔드 테스트 폴더다. `[P]`는 아래에 명시한 짝과 병렬로 진행할 수 있다. 완료 표시 전 [검증 안내](quickstart.md)에 실행 조건과 실제 결과를 남긴다.

## Phase 1: Setup · R 비교 준비

- [X] T001 `../../tests/conftest.py`와 `../../app/core/config.py`를 기준으로 격리 DB와 외부 모델 호출 차단을 확인한다. [설계안](plan.md#constitution-check)의 지침·데이터 계약을 확인하고 `specs/002-requirement-evaluation/quickstart.md`에 실제 기준 커밋과 환경을 기록한다.

## Phase 2: Foundational · R 변경 전 기준선

- [X] T002 [P] `../../tests/test_recommendations.py`에서 [첫 검사](quickstart.md#r--구현-승인-후-첫-확인)를 실행한다. 필수 원료와 제외 특징의 순서·첫 차단 사유·별칭 조회, 미지원 조건 차단, 재검색과 탐색 출처 변경 결과를 확보한다.
- [X] T003 [P] `../../tests/test_review_candidate_ranking.py`, `../../tests/test_chat_purchases.py`, `../../tests/test_agent_changes.py`, `../../tests/test_agent_runtime.py`로 후기 순위·재사용·변화 검증·저장 실패의 현행 결과를 확보한다. 병렬 실행 시 T002와 DB를 분리한다.

**통과 기준**: 두 결과가 같은 코드와 동등한 환경에서 재현된다. 기존 실패는 원문과 조건을 기록하고 비교를 가리는 실패부터 해소한다. 기존 기대값을 바꿔 통과시키지 않는다.

## Phase 3: User Story 1 · R 다시 찾아도 기존 조건과 안전 제한 유지 (P1)

**목표**: FR-001·002·005·007. 탐색 방법, 상품군 판정, 구매 조건 검사를 따로 바꿀 수 있고 기존 추천 결과가 유지된다.

**독립 검증**: 같은 상품을 다른 경로로 찾고 간식과 하네스 중 한 품목만 정정한다. 기존 자격·순서·차단 사유·표·선택·복원 결과의 의도하지 않은 차이는 0건이어야 한다(SC-001).

- [X] T004 [US1] `../../tests/test_recommendations.py`의 기존 재검색·다품목·빈 복원 사례를 이야기 1과 대조한다. 빠진 업무 규칙만 변경 전 결과로 고정한다. 기존 동작과 명세가 다르면 정책 변경을 R에 섞지 않고 차이를 기록한다.
- [X] T005 [P] [US1] `policies/search_conditions/scope.py`, `policies/search_conditions/items.py`에서 요구 비교와 품목 상속을 담당하도록 정리한다. [data-model.md](data-model.md#현재-보존되는-정보)의 `SearchRequest.target`, `SearchRequest.keywords`, `UserRequirements.conditions`, `UserRequirements.confirm_override`, `UserRequirements.replace_ingredients`, `RequestedCondition.kind`, `RequestedCondition.value`, `RequestedCondition.priority`, `RequestedCondition.negated`, `RequestedCondition.label`, `RequestedCondition.independent_of_allergy`를 기준으로 재검색 생략·변경과 공유 제외 원료를 구분한다.
- [X] T006 [P] [US1] `policies/requirement_evaluation.py`에서 기존 검사 선택·필요한 사실 요청·결과와 중단 사유를 함께 관리한다. `policies/product_suitability.py`의 `evaluate_shopping_turn()`은 탐색 결과와 조회 수단을 넘기고 기존 구매 이력·상품군 판정으로 연결한다. 검사별 분기와 새 조회가 호출부에 생기지 않는지 T002로 대조한다.
- [X] T007 [US1] `agent.py`의 `_search_one()`에서 T005의 결정과 T006으로 이어지는 조회를 연결한다. [data-model.md](data-model.md#현재-보존되는-정보)의 `ItemSearch.requirements`, `ItemSearch.state`, `ItemSearch.saved_key`, `SearchState.pending_conditions`, `SearchState.pending_override`, `SearchState.unresolved_constraint`, `SearchScope.exploration_query`, `SearchScope.exploration_tags`에 맞춰 첫 검색·재검색·승인 대기·미지원 반환을 보존한다.
- [X] T008 [US1] `policies/recommendation_selection/results.py`, `io/search_result.py`, `turn_state.py`에서 후기 순위를 적용한 공개 대상과 갱신 기준을 일치시킨다. [data-model.md](data-model.md#현재-보존되는-정보)의 `ItemSearch.answer`, `ItemSearch.candidates`, `ItemSearch.table_candidates`에 따라 누적·교체·철회·재사용 대기를 처리한다. `policies/shopping_table/restoration.py`의 `remember_item_search()`에 넘기는 범위·후보·추천 순서를 [data-model.md](data-model.md#현재-보존되는-정보)의 `ShoppingTable.searches`, `ShoppingTable.candidates`, `ShoppingTable.selected`에 맞춘다. `policies/shopping_table/rows.py`의 기존 저장·선택 보존 규칙을 재사용한다.
- [X] T009 [US1] `policies/recommendation_selection/checks.py`와 `policies/shopping_table/rows.py`를 거친 최종 자격·품목 순서·재조회를 T002–T004와 대조한다. [data-model.md](data-model.md#현재-보존되는-정보)의 `ShoppingTable.searches`, `ShoppingTable.candidates`, `ShoppingTable.selected`를 확인한다. 탐색·상품군·구매 검사 중 하나씩 바꿔 나머지 정책과 공통 실행부의 변경 필요 여부를 기록하고 `../../AGENTS.md`의 검사를 실행한다.

**R 완료 지점**: [T009 검증 결과](quickstart.md#최종-결과)를 기록하고 중단했다. 이후 작업은 별도 승인 대상이며 운영 기본값은 계속 유지한다.

## Phase 4: F · 공통 검증 경로와 기존 검사 결과 재사용

**진입 조건**: R 통과 및 F 구현 승인. T011부터 `../pet_agent/registry.py`의 제품 구성 변경까지 승인받았는지 확인한다. A는 이야기 1의 기존 검사를 새 평가 경로에서 재사용하는지 확인한다. B와 C는 이 경로를 각각 독립적으로 사용한다.

- [X] T010 `../../tests/test_recommendations.py`에서 외부 호출을 차단하고 `FunctionModel`로 `run_shopping_turn()`의 기존 검사 통과·충돌을 확인한다. 폭 40cm 두 장에 80cm 이상과 초과를 요청하면 둘 다 미지원으로 차단되는지 기록한다. [계산 연결 후 기대값](quickstart.md#같은-매트로-단계별-결과-확인)은 T018에서 판정한다. `../../tests/test_situation_eval.py`에서 기본 도구·출력 계약을 확보한다.
- [X] T011 `agent.py`의 `build_shopper()`·`run_shopping_turn()`과 `../pet_agent/registry.py`의 `build_shopping_agent()`에 [생성 시 구성 선택](plan.md#f-구성과-실행)을 연결한다. `policies/search_conditions/scope.py`, `policies/search_conditions/items.py`에서 [최초 요구와 변경](data-model.md#요구-해석과-평가의-기준)을 관리한다. `policies/requirement_evaluation.py`에서 모델 제안과 독립적으로 필수 검사를 실행하고 각 결과가 입증하는 요구를 확인한다. 기본 구성은 유지한다.
- [X] T012 `policies/product_suitability.py`와 `ports.py`의 기존 조회 결과로 [동일 옵션의 규격과 구매 가능 수량](contracts/selection.md#동일-옵션의-규격과-구매-가능-수량)을 확인할 자료를 확보한다. `turn_state.py`, `io/product_evidence.py`, `io/search_result.py`에서 공개한 품목·상품·옵션·출처·잘림·시점을 구분하고 `policies/recommendation_selection/results.py`에서 [표와 추천의 전달 경계](data-model.md#표와-추천의-전달-경계)를 적용한다. 재검색, `io/tool_definitions.py`의 상세 자료 교체, `policies/pet_changes/application.py`의 `refresh_after_change()`에서 변경 사실을 전달한다. `policies/requirement_evaluation.py`가 영향받은 근거와 판정을 폐기하고 추천 정책은 이전 자격을 철회한다. 유효한 요구는 유지한다.
- [X] T013 `io/model_input/__init__.py`, `io/tool_definitions.py`, `io/structured_response.py`에서 F 전용 검색 입력·평가 지침·단일 최종 출력을 한 구성으로 연결한다. `../../tests/test_situation_eval.py`에서 `TestModel`로 기본 계약 불변, F의 `final_result`와 검색 인자, 표현 변경 후 판단 지침을 확인한다. `FunctionModel`로 동시 도구 제출 거절과 제안 유실 여부를 확인한다.
- [X] T014 `policies/requirement_evaluation.py`에서 기존 검사의 재사용 여부와 조건별 결과·정정 가능성을 결정한다. `policies/recommendation_selection/candidates.py`, `policies/recommendation_selection/checks.py`, `policies/recommendation_selection/selection.py`에서 [추천 확정](contracts/selection.md#이번-응답의-추천-확정)을 공유한다. 제출한 기존 ID의 자격부터 확인하고 통과 제안을 합친 뒤 순서·귀속·한도와 선택 누락을 판단한다. 부분 오류를 처리하고 재검증으로 허용 목록이나 재시도 횟수를 바꾸지 않는다. `io/presentation.py`에서 추가 필수 조건이 유효하면 후보가 없어도 [본문과 복구](contracts/selection.md#본문과-복구) 규칙을 적용한다.
- [X] T015 `../../tests/test_recommendations.py`에서 [기존 검사 결과 재사용](quickstart.md#기존-검사-결과-재사용)을 비교한다. 필수 검사 유지, 재검색 후 자격 철회, 미검증 후보의 표·미리보기 유입 방지와 후보 0건일 때의 본문을 확인한다. 계산과 근거 해석을 연결하기 전에는 두 폭 조건 모두 권유할 수 없다.

**공통 경로 기준점**: [T010–T015 검증 결과](quickstart.md#검증용-구성의-비교-결과)와 독립 확장 기준을 `e146bd9e`에 기록했다.

**공통 처리 완료 기준**: 이후 두 이야기 중 하나만 구현해도 근거 변경부터 최종 답변까지 검증할 수 있다. 새 제안만으로 실제 추천에 성공하는 경우는 각 이야기에서 확인한다.

## Phase 5: User Story 3 · C 수량과 단위 비교 (P2)

**목표**: FR-004·005·006·007. 같은 사실로 계산하더라도 수량·측정 대상·비교 기준을 보존한다.

**독립 검증**: 계산을 연결한 후 T010과 같은 매트로 다시 확인한다. 두 장의 합이 80cm이면 80cm 이상만 충족한다. 42cm 두 장의 기존 요구를 다음 요청의 시작 상태로 제공하고 90cm 초과로 정정하면 이전 통과 결과가 사라진다. 여러 근거의 해석과 새 조건의 영속화 없이 실행한다.

- [X] T016 [P] [US3] `../../tests/test_recommendations.py`에서 [이야기 3](spec.md#user-story-3---수량과-단위를-포함한-구매-조건을-비교한다-priority-p2)의 정정·철회와 재검색 생략, 단위·부분 숫자·측정 대상·배치, 옵션별 재고·추가금·총액 경계 사례를 먼저 확인한다. 합성 규격 출처를 명시하고 제약은 한 번에 하나만 바꾼다.
- [X] T017 [US3] `policies/requirement_evaluation.py`에서 단일 값·같은 규격의 합산·호환 단위 변환만 계산한다. `io/structured_response.py`에서 받은 제안과 최초 요구를 대조하고 [옵션 계약](contracts/selection.md#동일-옵션의-규격과-구매-가능-수량)으로 요청 수량과 상품 합계를 확인한다. `policies/search_conditions/items.py`에서 지정한 조건의 정정·철회를 전달받아 이전 판정을 폐기하고 남은 요구로 재평가한다.
- [X] T018 [US3] `../../tests/test_recommendations.py`에서 최초 요청 오류와 최종 비교 제안 오류를 구분하고 T010·T016의 사례를 재검사한다. 새 제안만으로 추천하는 경우와 규격·프로필 변경 후 이전 계산이 무효가 되는 경우를 본문·카드에서 확인한다. 정정·철회 후 다른 조건과 품목을 유지한다. 수치 충족과 구매 가능 수량·총액 충족을 구분하고 실제 대화 복원은 미검증으로 남긴다.

**T018 완료 조건**: 근거 해석 없이 계산만 연결한 결과와 코드 변경 범위·이유를 [SC-005 검증 기록](quickstart.md#평가-방법의-독립-확장-검증)에 남긴다. 탐색·상품군 판정의 수정이나 공통 실행부의 계산 규칙·상태 해석이 필요하면 미완료다.

## 승인 범위 · 기존 검증 도구의 자율 선택

[계산 단독 검증](quickstart.md#계산-단독-검증)은 개발자가 평가 방법을 추가한 사례다. [기존 검사 연결 실험](quickstart.md#검증용-구성의-비교-결과)에서는 AI의 선택으로 더 확인한 요구가 없었다.

- [X] 전용 정책이 없는 상품에서 AI가 아직 확인되지 않은 요구에 맞는 기존 검사를 선택해 실행을 요청하고, 답변을 정하기 전에 결과를 받을 수 있게 한다. [검사 요청 계약](contracts/selection.md#전용-정책이-없는-상품군의-검사-선택)
- [X] 같은 후보로 검사 선택·생략·오선택·근거 부족을 대조한다. 실제 검사 실행과 본문·카드 결과, 기존 필수 검사 유지 여부를 [현재 완료 기준](spec.md#measurable-outcomes)에 따라 기록한다. [도구 선택 결과](quickstart.md#전용-정책이-없는-상품군에서의-도구-선택-결과)

## 승인 범위 · 구매 조건 확정과 검사 시점 분리

- [X] `../../tests/test_recommendations.py`에서 같은 요구의 기피 동의·충돌·원료 제한과 첫 검색 결과의 검사 누락을 재현한다.
- [X] `policies/search_conditions/`에서 기존 구매 조건을 한 번 확정하고 조회 후 확인할 대상과 기존 필터를 구분한다. 차단 사유를 최종 답변까지 유지한다.
- [X] `policies/requirement_evaluation.py`에서 사전 선택과 추가 도구가 검사와 근거를 공유하게 하고 `io/tool_definitions.py`에서 검색 결과에 연결한다. 일반 경로 요청 수·재검색·중복 검사·운영 구성과 전체 회귀를 대조한다. [검증 기록](quickstart.md#구매-조건과-검사-시점-비교)

## 이전 계획 보관 · 이번 브랜치 범위 밖

`e146bd9e`의 `tasks.md`에 있던 T019–T021(여러 근거의 의미 해석)과 T022–T024(수치 계산과의 조합)는 미착수로 남긴다. 전용 정책 없이 기존 검증 도구를 사용하는 구조까지가 이번 목표이므로 실행 대기 목록에서 제외했다. [실제 모델 측정](quickstart.md#실측-승인-후)과 운영 전환도 별도 승인 대상이다.
