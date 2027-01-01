# 추천 모듈 설계와 유지보수

**LLM은 사용자의 의도를 해석하고, 서버는 현재 상태에서 가능한 행동을 검증한다.** 변경할 때는 어떤 판단이 달라지는지, 그 판단의 기준과 상태를 누가 관리하는지부터 확인한다.

## 쇼핑 대화 용어집 (Glossary)

- **품목**은 사용자가 찾는 한 가지 대상이다. Working Table의 한 행(`ShoppingRow`)에 해당한다. **상품**은 그 행에서 비교하는 개별 판매 상품(`product_id`)이다.
- **Working Table**은 대화 중 탐색하고 직접 선택하는 목록이다. 서버가 품목별 검색 조건과 후보 ID, 사용자 선택을 `ShoppingTable`에 남기고 복원할 때 다시 판정한다. 장바구니 반영이나 교체 승인과는 별개다.
- **상품 판정**은 서버가 현재 조건과 상품 정보를 대조한 결과다. `bucket`의 `recommended`는 추천 가능, `needs_check`는 추가 확인 필요, `excluded`는 제외를 뜻한다. 추천 가능하다는 사실만으로 LLM이 권했다거나 사용자가 골랐다고 해석하지 않는다.
- **대화 추천**은 LLM이 이번 턴에 공개된 후보 중 특별히 권한 상품이다. 서버가 `ShoppingAnswer.product_ids` 또는 `item_picks`를 검증해 일반 쇼핑의 `result.recommended`에 담는다. 추천을 보류하면 비워 둔다.
- **사용자 선택**은 사용자가 직접 고르고 서버가 현재 행에서 다시 검증한 `ShoppingRow.selected_ids`다. 미리 입혀 본 `preview`와 구분한다.

LLM이 검색 범위를 정하면 서버가 판정한 추천 가능 상품을 품목별로 표에 남긴다. 목록 구성을 위해 LLM에 재선별을 요구하지 않는다. 단일·다품목 모두 질문이나 추천 보류로 유효한 후보를 지우지 않는다. 예를 들어 ‘발 세척컵’ 검색에 교체용 솔도 포함되면 사용자는 솔도 선택할 수 있다. 검색 범위가 잘못됐다면 검색 조건과 판정을 점검한다.

- `ItemSearch.table_candidates`는 표에 올릴 추천 가능 상품, `ItemSearch.candidates`는 이번 턴에 모델에 공개해 추천할 수 있는 상품이다. 같은 조건에서 탐색을 이어갈 때는 누적하고, 검색어를 교체하거나 판정 근거가 바뀌면 두 목록을 함께 갱신한다. 안전 안내나 모델 검증 실패를 정상적인 추천 보류로 처리하지 않는다.
- 긴 목록에서 대화로 권한 상품을 바로 찾을 수 있도록 `remember_item_search()`는 품목별로 검증된 대화 추천을 추천 순서대로 앞에 놓고 나머지 후보의 상대 순서를 유지한다. 이 순서는 `ShoppingTable.candidates`에 남아 대화를 다시 열어도 유지되며, `ShoppingTable.selected`에는 영향을 주지 않는다.
- 모델 비용은 검색당 공개 범위(`MAX_VISIBLE_RECOMMENDATIONS`)와 상세 근거 범위(`MAX_DETAILED_CANDIDATES`), 품목당 대화 추천 수(`MAX_ITEM_PICKS`)로 관리한다. 표의 추천 가능 상품에는 이 한도를 적용하지 않는다. 실측 대기 등 확인 카드와 제외 카드, 품절 교체는 각각의 표시·승인 규칙을 따른다.
- 다음 발화에서 `turn_prompt()`는 품목별 조건과 판정 개수를 `table_summary`로, 후보 일부와 유효한 사용자 선택 전부를 `table`로 전달한다. `selected`는 재검증한 현재 선택이다. 과거 대화나 대화 추천으로 채우지 않는다.
- `table`의 `status`는 상품의 `bucket`, `size_status`는 `ShoppingSize.status`다. `recommended` 중에도 `ambiguous`가 있어 `size`와 `closest_size`를 구별한다. `slack_cm`은 `limiting_part`의 치수 차이로만 설명한다.
- 구매·재구매할 상품이나 사이즈를 고르는 질문은 기존 후보라도 이번 턴에 조회하고, 구매를 권할 때 `action=results`로 문장과 추천 목록을 일치시킨다. 같은 사이즈의 후기가 엇갈리면 현재 판정에 따른 조언에 두 평가를 함께 전한다. 가격·후기 등 사실만 확인하는 질문은 최신 `table`로 충분하면 `action=reply`로 답한다.

## 코드 구조와 진입점

`router.py`에서 요청이 갈린다. API 요청·응답 형식은 `schemas.py`에 있다.

- **쇼핑 대화** — `agent.py`의 `run_shopping_turn()`이 대화를 복원하고, 요청을 처리한 뒤 결과를 저장한다. 한 턴의 작업 상태는 `turn_state.py`의 `ShoppingTurn`에 모인다.
  - `policies/pet_changes/`는 반려견 변화, `policies/search_conditions/`는 품목별 검색 조건을 다룬다.
  - `policies/recommendation_selection/`은 후보 공개와 최종 선택 검증, `policies/shopping_table/`은 품목별 선택과 복원, `policies/stock_replacement/`는 품절 대안과 승인을 맡는다.
  - `io/model_input/`은 공통 지침과 기능별 지침·상태·도구 등록, `io/structured_response.py`는 모델 출력 형식, `io/presentation.py`는 사용자에게 보여줄 답변, `io/chat_store.py`는 대화 저장과 조회를 담당한다.
- **대화 밖 추천** — `first_screen.py`는 펫 에이전트 첫 화면, `service.py`는 홈·목록 추천과 상품 재평가의 진입점이다.
- **공통 상품 판정** — `policies/product_suitability.py`의 `evaluate_shopping_turn()`이 검색·예산 조건을 적용한 뒤 `suitability/evaluator.py`의 `evaluate_products()`를 호출한다. 홈·목록도 같은 평가 함수를 사용한다. 화면별 결과가 다르면 반려견 정보와 조건, `SHOPPING_POLICY`와 `CATALOG_POLICY`의 차이부터 확인한다.

### 상품별 판정을 바꿀 때

아래 경로는 `suitability/` 기준이다. 테스트는 `backend/tests/suitability/`에서 같은 역할의 경로를 찾는다.

- **상품군 정책(FE)** — `categories/registry.py`의 `policy_for()`는 세부 유형인 `_PRODUCT_TYPES`를 먼저 확인하고 판매 카테고리별 `POLICIES`를 찾는다. 전용 치수 정책이 없으면 `ports.py`의 `judge_size_via_service()`가 `categories/defaults.py`를 사용한다.
  - `categories/clothing.py`의 `judge_size()`는 신발 등 수동 확인 대상을 구분한다. `allows_boundary()`는 여유가 큰 경우의 추천 허용 여부, `preference_checks()`는 기피 특징, `home_preference_evidence()`는 홈 전용 근거를 맡는다.
  - `categories/harness.py`의 `judge_size()`는 단독 하네스에 권장 몸 치수 비교를 적용한다. 중첩 해석만 바꾸려면 `compare_body_ranges()`에 전달하는 `body_range_result()`를 하네스 전용 해석 함수로 교체하고 목줄 결과를 대조한다.
  - `categories/snack.py`의 `inspect()`는 요청과 등록 태그를 대조한다. `categories/test_snack.py`에서 사료와 구분되는지, 원료 충돌 시 급여 목적이 노출되지 않는지 확인한다.
- **공유 계약(IR)** — `contracts.py`의 `ProductRecord`, `SizeOptions`가 입력이고 `SizeResult`, `AllergyResult`, `CategoryEvidence`가 판정과 근거를 전달한다. `CategoryPolicy`는 유형별 동작을 연결한다.
- **검사(BE)** — `checks/garment.py`와 `checks/body_range.py`는 `app.size_verdicts`를 재사용한다. `checks/profile.py`는 이전 실측 적용, `checks/stock.py`는 옵션 재고, `checks/ingredients.py`는 `app.snack_verdicts`와 요청 원료 대조, `checks/traits.py`는 특징 일치를 맡는다.

`evaluator.py`의 `_evaluate_single_product()`는 `ports.py`를 통해 치수·원료·후기·구매 결과를 받고 유형별 근거를 합친다. 원료 충돌·상품 품절 등 제외가 우선하며 추가 추천 근거는 추천 가능·확인 필요 목록에만 붙인다. 치수·원료 판정 예외는 쇼핑 대화에서는 전파하고 카탈로그에서는 `unknown`으로 처리한다. `evaluate_products()`가 분류별로 정렬한 뒤 검색 진입점에서 요청별 우선순위를 적용한다.

### 상품군별로 분업할 때

1. **시작 전** — 위 목록에서 맡은 상품 유형과 테스트를 정한다. 각자 별도 브랜치·워크트리에서 작업하고, 바뀌어야 할 사례 하나와 그대로여야 할 다른 유형의 사례 하나를 공유한다. `outdoor` 전체처럼 판매 카테고리만으로 담당 범위를 정하지 않는다.
2. **상품군 담당자** — `categories/`에서 검사 선택과 누락·경계의 해석을 관리한다. 기존 계약 안에서 새 유형은 정책 파일과 `categories/registry.py` 등록만으로 연결한다. 혼합 검색에서 기피 코드 해석과 다른 유형의 순위도 확인한다.
3. **검사 담당자** — 새 비교 방법은 `checks/`와 이를 사용하는 정책에만 추가한다. 공통 실행 담당자는 `evaluator.py`와 `ports.py` 연결을 관리한다. 상품군별 근거로 알레르기·재고·예산 제한을 해제하지 않는다. 검색 조건·대화 상태·최종 선택은 기존 담당 모듈에 둔다.
4. **같은 파일을 바꿔야 할 때** — 새 유형 연결, `SizeResult`·`AllergyResult` 변경, 공통 모델 지침 `SUITABILITY_GUIDANCE` 수정은 먼저 영향받는 유형과 호출부를 공유한다. 공통 변경은 한 사람이 맡고 나머지는 합의한 입력·결과에 맞춰 작업한다. 미확정 데이터 계약은 최상위 `AGENTS.md`의 승인 절차를 따른다.
5. **통합 전** — 변경 파일 목록과 유형별 테스트 결과를 공유한다. 공통부를 바꾸면 모든 사용 유형에서 분류·근거·순서·선택을 대조한다. Git 충돌이 없어도 이 검증은 필요하다. 충돌이 생기면 양쪽 변경 의도를 보여 주고 확인받은 뒤 해결한다.

## 책임을 나누는 기준

- **LLM**은 대화 맥락에서 대상·단위·정정·동의의 의미를 해석한다. 질문, 도구 호출, 후보 선택과 보류 여부도 결정한다. 서버는 원문을 대화 이력에 보존하되 발화나 `quote`를 문자열 규칙으로 다시 해석하거나 모델에 원문 복사를 요구하지 않는다.
- **대화 표현**은 질문에 먼저 답하고 결정에 필요한 근거를 전한다. 정보 누락·조건 불일치·근거 충돌은 구체적인 사실로 설명한다. “단정하기 어려워요”, “추천을 보류할게요”처럼 모델의 확신 수준이나 내부 결정을 선언하지 않는다. 실제 조회 실패와 안전 경고는 분명히 알린다.
- **`agent.py`**는 실행 순서와 자원, 실패 처리를 조율한다. 직접 선택과 교체 확인처럼 이미 행동이 정해진 요청은 모델을 거치지 않는다.
- **`policies/`**는 구조화된 요청을 현재 대화와 실제 후보에 대조한다. 모델의 인자 오류를 사용자 정보 부족으로 처리하지 않는다.
- **`io/`**는 판정 결과를 전달한다. 답변 문구에서 상품의 적합성이나 승인 여부를 추론하지 않는다.

## 코드를 작성하고 확장할 때

- **같은 규칙은 한 곳에서 관리한다.** 입력 형식과 단위는 스키마에 둔다. 담당 정책은 허용·거절 기준과 그 결과로 갱신하거나 무효화할 상태를 함께 다룬다. 지침에 필요한 한도는 검증 코드와 같은 상수를 쓴다.
- **기존 표현으로 충분한지 먼저 본다.** 예를 들어 예산 변경의 의미를 명확히 하려면 `BUDGET_ACTIONS`를, 예산이 상품을 거르는 방식을 바꾸려면 해당 판정 코드를 살핀다. 독립된 지침·상태·도구가 필요할 때 `shopping_capabilities()`를 확장한다. 서비스와 평가는 `build_shopper()`를 공유한다.
- **호출부에서 결정과 결과가 읽히게 쓴다.** 공통 실행부가 개별 정책의 내부 상태를 해석한다면 책임이 어디에 있는지 다시 본다. 실제로 같은 규칙을 공유하는 경로가 있을 때 공통화하고, 예상만으로 새 계층이나 도구를 만들지 않는다.

### 쇼핑 지침의 위치

- `io/model_input/instructions.py`의 `SHOPPING_POLICY`는 역할·안전·공통 판단 순서, `REPLY_STYLE`은 말투, `CARD_GUIDANCE`는 답변 배치와 카드 중복 방지를 맡는다. `io/model_input/tools.py`의 `TURN_ACTIONS`는 도구 간 호출 순서와 공통 응답 규칙을 맡는다.
- 기능별 판단은 `policies/`의 각 기능 폴더 안 `instructions.py`에 둔다. 예를 들어 알레르기 정정은 `pet_changes/`, 별도 구매 제외는 `search_conditions/`, 추천 대상 선택은 `recommendation_selection/`에 둔다. 상품 판정의 의미는 `policies/product_suitability.py`, 개인 후기는 `basket.py`, 상품 상세와 유사 체형 통계는 `io/product_evidence.py`에서 관리한다.
- `shopping_capabilities()`는 담당 모듈의 지침을 등록한다. `build_shopper()`에서 표현을 바꿔도 판단 기준을 유지한다. 예전에는 `REPLY_STYLE`을 빼면 치수만으로 보온성을 추정하지 않는 규칙도 빠졌다. `tests/test_situation_eval.py`에서 실제 모델 요청의 `instruction_parts`를 비교해 판단 누락과 중복을 확인한다.
- 준비물 선정과 품목별 조회는 `SEARCH_ACTIONS`에서 다룬다. `MAX_TURN_TOOLS`는 변화 기록과 추가 확인에도 쓰는 전체 한도다. `TABLE_GUIDANCE`는 이번 턴의 `item_key`와 다음 턴의 `table_summary` 키를 구별한다. 검색 결과가 0건인 독립 품목도 저장된 키로 이어간다.
- `io/search_result.py`의 `publish_search_guidance()`와 `publish_table_preview()`가 실제 검색 진행 상황을 알린다. `CARD_GUIDANCE`는 먼저 안내한 품목의 반복을 줄인다. 미리보기는 읽기 전용이며 최종 추천과 사용자 선택을 결정하지 않는다.
- 첫 응답에서 바로 답하는 경우도 `final_result` 호출이다. `TURN_ACTIONS`와 모델에 노출되는 도구 설명을 함께 점검한다. 이번 턴의 `table`로 답할 수 있는 가격·후기 질문에 이전 턴의 ID로 `product_detail`을 요청하면 거절되고 모델을 한 번 더 호출하게 된다. 새 추천·재고 확인이나 실제 변화 반영은 생략하지 않는다.
- `needs_check`는 확인이 필요하다는 판정이다. `check`에 적힌 행동을 화면에서 수행할 수 있다고 추측하지 않는다. 예를 들어 `no_ingredients`일 때 포장지나 판매자에게 원료를 확인하도록 안내하되 카드에 전체 원료표가 있다고 말하지 않는다.

## 상태를 바꿀 때 지킬 것

모델에 전달하는 `profile`은 현재 유효한 값, `previous_changes`는 턴 시작 전 이력, `message`는 이번 발화다. 이력을 새 변화로 기록하거나 사용자 데이터를 모델 지침에 섞지 않는다.

- **현재 판정과 이력:** 같은 변화는 적용 직후와 대화 복원 후에 같은 기준으로 판정한다. 예를 들어 재측정 여부는 `required_measurements()`의 결과인 `TurnContext.remeasure`를 따른다. 필요한 치수가 없으면 질문 여부와 관계없이 해당 의류를 확인 필요로 남긴다.
- **조건과 승인:** 대화에 반영한 변화와 프로필 저장을 구분한다. 알레르기 정정만으로 기존 제한을 풀지 않으며, 해제 승인 뒤에도 `independent_of_allergy`로 지정한 구매 제외는 유지한다. 권한·대상·가격·재고와 승인 유효성은 실행 시 서버가 확인한다.
- **저장과 복원:** 기존 세션을 계속 읽을 수 있어야 한다. `io/chat_store.py`의 `revision` 충돌 검사를 유지해 늦게 도착한 응답이 사용자의 직접 선택을 덮거나 유효하지 않은 승인을 남기지 않게 한다.

## 문제를 고치고 검증할 때

실패한 발화에서 모델이 요청한 행동과 서버가 적용하거나 거절한 결과를 구분한다. 같은 원인이 다른 상품이나 실행 경로에도 있는지 확인하고, 특정 문구·상품명에만 맞춘 예외는 두지 않는다. 버그는 재현과 원인 분석 후 변경 범위·위험·검증 방법을 제시하고 사용자 승인 뒤에 수정한다. 리팩터링과 새 정책 도입은 구분한다.

- **서버 계약**은 자동화 테스트로 확인한다. 같은 원인의 다른 사례와 기존 동작이 유지돼야 할 반례를 포함한다. 상태가 바뀌면 응답뿐 아니라 재조회한 표, 선택과 승인 결과도 대조한다.
- **자연어 해석**은 실제 백엔드와 모델에서 표현을 바꾸거나 반례를 넣어 확인한다. 모의 모델은 특정 행동에 대한 서버 반응을 검증하는 데 쓴다. 변경 전후의 도구 인자와 최종 결과를 기록하고, 호출 비용에 영향을 주는 변경은 턴별 요청 수와 입력 토큰도 비교한다.
