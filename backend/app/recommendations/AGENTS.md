# 펫 에이전트의 판단과 검증

**LLM은 사용자가 무엇을 뜻했는지 판단한다. 서버는 요청된 행동을 현재 상태에서 실행해도 되는지 검증한다.**
이 원칙은 변경 기준이다. 기존 코드에 남은 원문 검사를 선례로 삼지 않는다.
버그도 재현과 원인 분석 후 변경 범위·위험·검증 방법을 제시하고, 사용자 승인 뒤에 코드를 수정한다.

## LLM이 판단하는 것

- 직전 질문과 대화 이력을 바탕으로 생략된 대상·단위, 현재 실측과 과거 값·추정·정정, 부정·조건 변경·동의의 의미를 해석한다.
- 필요한 도구, 추가 조회·재검색·질문 여부, 후보 비교와 추천 이유를 결정한다. 불확실하면 확인하거나 보류할 수 있다.
- 지침은 `io/model_input/instructions.py`와 `io/model_input/tools.py`에 일반 원칙으로 적는다. 대본, 특정 상품, 오타, 조사·어미별 예외를 만들지 않는다.

## 서버가 검증하는 것

- 구조화된 인자의 타입·범위·조합, 대화의 대상과 직전 질문, 정정 대상의 기존 값·측정일, 실제 후보·옵션과의 일치를 검증한다.
- 권한·소유권, 알레르기 제한, 상품 적합성, 실측 기반 계산, 재고·가격, 승인 대상과 유효성은 서버가 보장한다. 대화에 반영한 값과 명시적으로 승인해 저장한 프로필을 구분한다.
- 사용자 발화나 모델이 복사한 `quote`를 키워드·정규식·부분 문자열로 검사해 실행 여부를 정하지 않는다. 숫자·단위·금액·원료를 원문에서 다시 추출하거나 인용 일치를 강제하지 않는다.
- 원문은 서버가 받은 메시지로 대화 이력에 보존한다. 모델에 정확한 복사를 요구하지 않는다. 원문 전체를 상품 검색어, 품목 식별자, 프로필 변화 요약으로 재사용하지 않는다.
- 구조 오류와 정보 부족을 구분한다. 모델 인자 오류를 사용자에게 같은 질문을 반복하는 방식으로 처리하지 않는다. 안전 조건이나 승인이 충족되지 않으면 실행하지 않는다.

예: 가슴둘레를 cm로 물은 뒤 “40”, “40이야”, “방금 재니 40”은 같은 답일 수 있다.
LLM이 `answers_current_measurement`로 현재 실측임을 판단한다. 서버는 원본 대화의 `asked_measurement`, `kind`, 구조화된 `value`의 유효성을 확인한다. 이전 세션의 `asked_chest`는 `previous_measurement()`에서 읽는다.
“마흔이야”를 40cm로 해석할 수 있는지, “40kg”이나 과거 값을 현재 가슴둘레로 오인하지 않는지는 실제 모델로 평가한다.
실측 질문이 끝났다면 다음 숫자에 그 질문의 단위를 자동 적용하지 않는다. `required_measurements()`가 발화 직후와 재조회 시 같은 기준으로 재측정 대상을 계산한다. `TurnContext.remeasure`를 참조하고 품절 상태에서 다시 계산하지 않는다.

일반·품절 모두 `record_pet_changes`의 `corrected_allergy`로 정정한다. 프로필 변경과 대화 중 제한 해제에는 각각 기존 승인 절차가 필요하다. `independent_of_allergy`로 명시한 구매 제외는 별도로 유지한다.

## 변경 전후 검증

- 자연어 해석은 실제 모델에 표현 변형과 반례(과거·추정·다른 대상)를 넣어 확인한다. 모의 모델의 도구 인자로 자연어 이해를 입증하지 않는다.
- 서버 계약은 자동화 테스트로 검증한다. 도구 인자 → 적용·거절 결과 → 대화 재조회 → 승인 후 저장값과 상품 재판정을 대조한다.
- 재질문이 반복되면 모델의 도구 호출 여부와 서버 거절 이유부터 구분한다. 화면의 `저장됨`만으로 이번 발화가 반영됐다고 결론 내리지 않는다.

## 한 턴을 수정할 때 읽을 곳

`agent.py`의 `run_shopping_turn()`에서 시작한다. 직접 선택과 교체 확인은 모델 호출 전에 처리한다. 대화 요청은 `_run_shopper()` → `_apply_shopping_answer()` → `_build_turn_response()` → `_save_shopping_turn()` 순서다. 도구 등록과 실행 순서, 시간 제한, 저장 중 취소 처리는 `agent.py`에서 관리한다.

`turn_state.py`의 `ShoppingTurn`은 한 턴 동안 도구와 응답 처리가 공유하는 작업 상태다. 판단을 옮길 때는 허용·거절 조건과 상태를 갱신하거나 만료하는 경우를 함께 검토한다.

### 독립적인 판단과 상태 (`policies/`)

| 판단 | 담당 코드 |
| --- | --- |
| 반려견 변화 | `pet_changes/reported.py`의 `ReportedChange.verified()`와 `pet_changes/application.py`의 `apply_reported_changes()`. `apply_known_changes()`가 `../pet_changes/service.py`의 `read_changes()` 결과를 반영한다. |
| 검색 조건 | `search_conditions/scope.py`의 `prepare_search()`, `exploration_scope()`와 `search_conditions/items.py`의 `validate_search_args()`, `retry_scope()`, `finalize_search_conditions()` |
| 상품 적합성 | `product_suitability.py`의 `evaluate_shopping_turn()`과 `evaluate_products()`가 치수·원료·재고를 판정한다. |
| 추천 선택 | `recommendation_selection/results.py`에서 조회 결과를 갱신한다. `candidates.py`는 후보 자격과 품목별 선택, `checks.py`는 확인 카드와 선택 검증, `selection.py`는 최종 선택과 이어갈 질문을 담당한다. |
| 품절 교체 | `stock_replacement/candidates.py`의 `StockSearch`와 `stock_replacement/approval.py`의 `resolve_stock_reply()`, `confirm_replacement()`, `resolve_replacement_status()` |
| 쇼핑 테이블 | `shopping_table/rows.py`의 `ShoppingTable.remember_search()`와 `shopping_table/restoration.py`의 `remember_turn_result()`, `restore_table()` |

### 입출력 (`io/`)

- 모델 입력: `model_input/instructions.py`의 `profile_prompt()`, `turn_prompt()`와 `model_input/tools.py`의 도구 지침. `stock_instructions()`는 품절 상담에서만 적용한다.
- 도구 정의: `tool_definitions.py`의 `ShoppingTools`. 모델에 전달할 상품 근거는 `product_evidence.py`, 검색 결과는 `search_result.py`에서 구성한다. 비교에는 검색 근거를 사용하고 `product_detail`은 직전 검색에서 공개한 `product_id`만 허용한다.
- 구조화된 응답: `structured_response.py`의 `ShoppingAnswer`가 출력 형식을 검증한다. 실제로 선택할 수 있는 상품은 `policies/recommendation_selection/`에서 검증한다.
- 사용자 표시: `presentation.py`의 `present_turn()`이 확정한 답변과 상품을 `ShoppingTurnResponse`로 구성한다.
- 대화 기록: `chat_store.py`의 `turn_metadata()`, `store_turn()`, `load_chat()`이 다음 턴에 필요한 상태와 이력을 다룬다.
