# 추천 모듈 설계와 유지보수

**LLM은 사용자의 의도를 해석하고, 서버는 현재 상태에서 가능한 행동을 검증한다.** 변경할 때는 어떤 판단이 달라지는지, 그 판단의 기준과 상태를 누가 관리하는지부터 확인한다.

## 쇼핑 대화 용어집 (Glossary)

- **품목**은 사용자가 찾는 한 가지 대상이다. Working Table의 한 행(`ShoppingRow`)에 해당한다. **상품**은 그 행에서 비교하는 개별 판매 상품(`product_id`)이다.
- **Working Table**은 대화 중 탐색하고 직접 선택하는 목록이다. 서버가 품목별 검색 조건과 후보 ID, 사용자 선택을 `ShoppingTable`에 남기고 복원할 때 다시 판정한다. 장바구니 반영이나 교체 승인과는 별개다.
- **상품 판정**은 서버가 현재 조건과 상품 정보를 대조한 결과다. `bucket`의 `recommended`는 추천 가능, `needs_check`는 추가 확인 필요, `excluded`는 제외를 뜻한다. 추천 가능하다는 사실만으로 LLM이 권했다거나 사용자가 골랐다고 해석하지 않는다.
- **대화 추천**은 LLM이 이번 턴에 공개된 후보 중 특별히 권한 상품이다. 서버가 `ShoppingAnswer.product_ids` 또는 `item_picks`를 검증해 일반 쇼핑의 `result.recommended`에 담는다. 추천을 보류하면 비워 둔다.
- **검색 도구의 `recommended`**는 이번 조회에서 모델에 공개한 적합 후보이고, `available_ids`는 이번 턴에 구매를 권할 수 있는 ID다. 재사용 확인 중이거나 재사용에 동의한 품목은 `recommended`를 유지하고 `available_ids`만 비운다. 이유는 `purchase_history`의 `ask_reuse`와 `reuse_confirmed`로 구분한다.
- **사용자 선택**은 사용자가 직접 고르고 서버가 현재 행에서 다시 검증한 `ShoppingRow.selected_ids`다. 미리 입혀 본 `preview`와 구분한다.

LLM이 검색 범위를 정하면 서버가 판정한 추천 가능 상품을 품목별로 표에 남긴다. 목록 구성을 위해 LLM에 재선별을 요구하지 않는다. 단일·다품목 모두 질문이나 추천 보류로 유효한 후보를 지우지 않는다. 예를 들어 ‘발 세척컵’ 검색에 교체용 솔도 포함되면 사용자는 솔도 선택할 수 있다. 검색 범위가 잘못됐다면 검색 조건과 판정을 점검한다.

- `ItemSearch.table_candidates`는 표에 올릴 추천 가능 상품, `ItemSearch.candidates`는 이번 턴에 모델에 공개해 추천할 수 있는 상품이다. 같은 조건에서 탐색을 이어갈 때는 누적하고, 검색어를 교체하거나 판정 근거가 바뀌면 두 목록을 함께 갱신한다. 안전 안내나 모델 검증 실패를 정상적인 추천 보류로 처리하지 않는다.
- 긴 목록에서 대화로 권한 상품을 바로 찾을 수 있도록 `remember_item_search()`는 품목별로 검증된 대화 추천을 추천 순서대로 앞에 놓고 나머지 후보의 상대 순서를 유지한다. 이 순서는 `ShoppingTable.candidates`에 남아 대화를 다시 열어도 유지되며, `ShoppingTable.selected`에는 영향을 주지 않는다.
- 모델 비용은 검색당 공개 범위(`MAX_VISIBLE_RECOMMENDATIONS`)와 상세 근거 범위(`MAX_DETAILED_CANDIDATES`), 품목당 대화 추천 수(`MAX_ITEM_PICKS`)로 관리한다. 표의 추천 가능 상품에는 이 한도를 적용하지 않는다. 실측 대기 등 확인 카드와 제외 카드, 품절 교체는 각각의 표시·승인 규칙을 따른다.
- 다음 발화에서 `turn_prompt()`는 품목별 조건과 판정 개수를 `table_summary`로, 후보 일부와 유효한 사용자 선택 전부를 `table`로 전달한다. `selected`는 재검증한 현재 선택이다. 과거 대화나 대화 추천으로 채우지 않는다.
- `table`의 `status`는 상품의 `bucket`, `size_status`는 `ShoppingSize.status`다. `recommended` 중에도 `ambiguous`가 있어 `size`와 `closest_size`를 구별한다. `slack_cm`은 `limiting_part`의 치수 차이로만 설명한다.
- 이번 턴에 다시 판정한 표에서 조건 그대로 고를 때 `prepare_table_picks()`가 공개한 `table`의 `available_id`만 직접 추천한다. 관련 주문 근거가 있거나 주문 조회 실패, 재사용·교체 상태, 미확정 조건이 있으면 이 경로를 쓰지 않는다. 새 검색이나 프로필·조건 변경 뒤에는 `uses_table_picks()`가 기존 자격을 차단한다. 다른 행의 단순 재사용 동의는 `confirmed_table_result()`로 처리하며 기존 선택과 후보 순서를 유지한다.
- 구매를 권하는 상품만 `ShoppingAnswer.product_ids` 또는 `item_picks`에 담는다. 후속 질문은 별도 `follow_up_question`에 담으며 추천과 함께 보낼 수 있다. `action`은 서버가 기존 응답을 조립할 때 쓰는 내부 분기다. 같은 사이즈의 후기가 엇갈리면 현재 판정에 따른 조언에 두 평가를 함께 전한다. 가격·후기 등 사실만 묻고 최신 `table`로 충분하면 상품 선택 없이 답한다.

## 코드 구조와 진입점

`router.py`에서 요청이 갈린다. API 요청·응답 형식은 `schemas.py`에 있다.

- **쇼핑 대화** — `agent.py`의 `run_shopping_turn()`이 직접 행동과 자연어 요청을 구분한다. 자연어는 `run_agent_turn()`에 `_prepare_shopping()`과 `_decide_shopping()`을 넘긴다. 기능 연결·실행·저장 순서를 바꿀 때는 [펫 에이전트 지침](../pet_agent/AGENTS.md)을 따른다.
  - `agent.py`에는 쇼핑 정책 호출과 제품별 요청 조율이 함께 있다. 여러 기능의 결과를 한 답변으로 조합하는 곳은 `_decide_shopping()`이다. 상품을 추천해도 되는지 같은 쇼핑 내부 판단은 담당 `policies/`에서 바꾼다.
  - `shopping_capabilities()`에는 `ShoppingTurn`만으로 쓸 수 있는 지침과 도구를 둔다. `ShoppingConversation`은 `ShoppingTurn`을 상속해 `ChangeTurn`을 연결한 현재 제품의 상태다. 새 업무의 공통 상위 타입으로 사용하지 않는다.
  - 쇼핑 도구는 `ChangeTurn` 없이 실행할 수 있지만 `turn_state.py`는 아직 `app.pet_changes.agent.application`의 `CHEST_QUESTION`과 `AllergyCorrection`을 가져온다. 변화 상담을 제거할 때는 도구 등록 외에 이 의존성과 `agent.py`의 변화 복원·기록 경로도 확인한다.
  - [반려견 변화 검증](../pet_changes/AGENTS.md) 후 `policies/pet_changes/`에서 쇼핑 후보와 미리보기를 갱신하고 구매 조건을 다룬다. `policies/search_conditions/`는 품목별 검색 조건을 담당한다.
  - `policies/purchases/`는 보호자 주문 조회와 같은 상품의 재추천 자격, 이전 주문 옵션의 재사용 질문을 담당한다. `OrderLookup`은 한 요청 동안 주문 사실만 재사용한다. 현재 치수 판정과 주문을 특정 반려견의 착용 경험으로 연결하지 않는다.
  - `policies/recommendation_selection/`은 후보 공개와 최종 선택 검증, `policies/shopping_table/`은 품목별 선택과 복원, `policies/stock_replacement/`는 품절 대안과 승인을 맡는다.
  - `io/model_input/`은 쇼핑 지침·상태·도구 등록, `io/structured_response.py`는 모델 출력 형식, `io/presentation.py`는 사용자에게 보여줄 답변, `io/chat_store.py`는 쇼핑이 저장할 상태를 담당한다.
- **대화 밖 추천** — `first_screen.py`는 펫 에이전트 첫 화면, `service.py`는 홈·목록 추천과 상품 재평가의 진입점이다.
- **공통 상품 판정** — `policies/product_suitability.py`의 `evaluate_shopping_turn()`이 검색·예산 조건을 적용한 뒤 `suitability/evaluator.py`의 `evaluate_products()`를 호출한다. 홈·목록도 같은 평가 함수를 사용한다. 화면별 결과가 다르면 반려견 정보와 조건, `SHOPPING_POLICY`와 `CATALOG_POLICY`의 차이부터 확인한다.

상품군 정책·공통 검사·판정 계약이나 관련 테스트를 변경할 때는 [상품 적합성 판정과 분업 지침](suitability/AGENTS.md)을 따른다.

## 책임을 나누는 기준

- **LLM**은 대화 맥락에서 대상·단위·정정·동의의 의미를 해석하고 질문, 도구 호출, 후보 선택과 보류 여부를 결정한다. 발화 원문과 `quote` 처리는 [펫 에이전트 지침](../pet_agent/AGENTS.md)을 따른다.
- **대화 표현**은 질문에 먼저 답하고 결정에 필요한 근거를 전한다. 정보 누락·조건 불일치·근거 충돌은 구체적인 사실로 설명한다. “단정하기 어려워요”, “추천을 보류할게요”처럼 모델의 확신 수준이나 내부 결정을 선언하지 않는다. 실제 조회 실패와 안전 경고는 분명히 알린다.
- **`agent.py`**는 쇼핑 입력과 결과 조합·복구를 결정한다. 직접 선택과 교체 확인은 `_run_direct_action()`에서 처리한다.
- **`policies/`**는 구조화된 요청을 현재 대화와 실제 후보에 대조한다. 모델의 인자 오류를 사용자 정보 부족으로 처리하지 않는다.
- **`io/`**는 판정 결과를 전달한다. 답변 문구에서 상품의 적합성이나 승인 여부를 추론하지 않는다.

## 코드를 작성하고 확장할 때

- **같은 규칙은 한 곳에서 관리한다.** 입력 형식과 단위는 스키마에 둔다. 담당 정책은 허용·거절 기준과 그 결과로 갱신하거나 무효화할 상태를 함께 다룬다. 지침에 필요한 한도는 검증 코드와 같은 상수를 쓴다.
- **기존 표현으로 충분한지 먼저 본다.** 예를 들어 예산 변경의 의미를 명확히 하려면 `BUDGET_ACTIONS`를, 예산이 상품을 거르는 방식을 바꾸려면 해당 판정 코드를 살핀다. 독립된 지침·상태·도구가 필요할 때 `shopping_capabilities()`를 확장한다. 서비스와 평가는 `build_shopper()`를 공유한다.
- **호출부에서 결정과 결과가 읽히게 쓴다.** 공통 실행부가 개별 정책의 내부 상태를 해석한다면 책임이 어디에 있는지 다시 본다. 실제로 같은 규칙을 공유하는 경로가 있을 때 공통화하고, 예상만으로 새 계층이나 도구를 만들지 않는다.

### 모델 지침과 도구·응답 계약을 나누는 기준

모델이 잘못 답하면 지침을 추가하기 전에 실제 도구 입력·반환값·최종 응답을 대조해 처음 어긋난 지점을 찾는다. 같은 규칙을 여러 곳에 반복하면 필드가 바뀔 때 설명과 동작이 달라질 수 있다.

- **기능별 Instructions**에는 언제, 왜 어떤 행동을 선택하는지 적는다. 예: 이전 구매품을 다시 쓸 수 있다면 새 구매를 권하기 전에 사용 여부를 묻는다.
- **도구 입력 스키마**에는 인자의 의미, 허용값, 단위와 생략 조건을 적는다. 예: `SearchRequest.purchase`에서 추가·교체 구매를 어떤 값으로 전달하는지 설명한다.
- **도구 반환값**에는 서버가 확인한 사실과 판단 결과를 구분해 담는다. 예: `publish_search()`에서 적합 후보는 `recommended`, 구매를 권할 수 있는 범위는 `available_ids`, 재사용 확인 사유는 `purchase_history`로 전달한다.
- **최종 응답 스키마**에는 결과를 어느 필드에 어떻게 담는지 적는다. 예: `ShoppingAnswer.product_ids`, `ShoppingAnswer.item_picks`, `ItemPicks.product_ids`의 설명에 단일·다품목별 선택 범위와 빈 목록 처리 기준을 둔다.
- **서버 검증**은 모델이 설명을 따르지 않아도 동작해야 한다. 예: `validate_selection()`에서 이번 턴의 품목별 허용 범위를 벗어난 선택을 거절한다.

### 쇼핑 지침의 위치

- `io/model_input/instructions.py`의 `SHOPPING_POLICY`는 역할·안전·공통 판단 순서, `REPLY_STYLE`은 말투, `CARD_GUIDANCE`는 답변 배치와 카드 중복 방지를 맡는다. `io/model_input/tools.py`의 `TURN_ACTIONS`는 도구 간 호출 순서와 공통 응답 규칙을 맡는다.
- 기능별 판단은 해당 기능의 `instructions.py`에 둔다. 알레르기 정정 자체는 `app/pet_changes/agent/`, 정정 후 상품 재검색은 `policies/pet_changes/`, 별도 구매 제외는 `policies/search_conditions/`, 추천 대상 선택은 `policies/recommendation_selection/`에 둔다. 상품 판정의 의미는 `policies/product_suitability.py`, 개인 후기는 `basket.py`, 상품 상세와 유사 체형 통계는 `io/product_evidence.py`에서 관리한다.
- `shopping_capabilities()`는 담당 모듈의 지침을 등록한다. `build_shopper()`에서 표현을 바꿔도 판단 기준을 유지한다. 예전에는 `REPLY_STYLE`을 빼면 치수만으로 보온성을 추정하지 않는 규칙도 빠졌다. `tests/test_situation_eval.py`에서 실제 모델 요청의 `instruction_parts`를 비교해 판단 누락과 중복을 확인한다.
- 준비물 선정과 품목별 조회는 `SEARCH_ACTIONS`에서 다룬다. `MAX_TURN_TOOLS`는 변화 기록과 추가 확인에도 쓰는 전체 한도다. `TABLE_GUIDANCE`는 이번 턴의 `item_key`와 다음 턴의 `table_summary` 키를 구별한다. 검색 결과가 0건인 독립 품목도 저장된 키로 이어간다.
- `io/search_result.py`의 `publish_search_guidance()`와 `publish_table_preview()`가 실제 검색 진행 상황을 알린다. `CARD_GUIDANCE`는 먼저 안내한 품목의 반복을 줄인다. 미리보기는 읽기 전용이며 최종 추천과 사용자 선택을 결정하지 않는다.
- 첫 응답에서 바로 답하는 경우도 `final_result` 호출이다. `TURN_ACTIONS`와 모델에 노출되는 도구 설명을 함께 점검한다. 이번 턴의 `table`로 답할 수 있는 가격·후기 질문에 이전 턴의 ID로 `product_detail`을 요청하면 거절되고 모델을 한 번 더 호출하게 된다. 새 추천·재고 확인이나 실제 변화 반영은 생략하지 않는다.
- `needs_check`는 확인이 필요하다는 판정이다. `check`에 적힌 행동을 화면에서 수행할 수 있다고 추측하지 않는다. 예를 들어 `no_ingredients`일 때 포장지나 판매자에게 원료를 확인하도록 안내하되 카드에 전체 원료표가 있다고 말하지 않는다.

## 상태를 바꿀 때 지킬 것

- **프로필과 후보:** `refresh_after_change()`는 검증한 프로필 사본으로 `TurnContext`를 교체하고 이번 턴의 후보·품목별 검색 결과·상세 조회 자격을 비운다. 실측을 다시 묻는 동안에는 기존 미리보기만 다시 보낸다. 재측정 여부는 `TurnContext.remeasure`를 따른다. 필요한 치수가 없으면 질문 여부와 관계없이 해당 의류를 확인 필요로 남긴다.
- **조회 시점:** `ShoppingTools.search_products()`와 `ShoppingTools.product_detail()`은 실행할 때 `turn.can_search`를 확인한다. 같은 응답의 변화 기록이 실행되기 전인 인자 검증에서 대기를 `ModelRetry`로 처리하면 정상 정정도 재시도 한도를 소진할 수 있다. 대기 중에는 조회 없이 안내를 반환한다. [test_agent_changes.py](../../tests/test_agent_changes.py)에서 정정과 상세 재요청을 함께 보낸 경우와 따로 보낸 경우를 대조한다.
- **구매와 착용:** `RepurchasePolicy.evaluate()`는 개별 상품을, `purchase_guidance()`는 판매 후보가 없는 경우까지 포함해 품목을 판단한다. `hold_recommendation()`이 참이면 `ItemSearch.candidates`만 비우고 표의 비교 후보를 유지한다. 개인 후기는 공개 후보를 정한 뒤 `basket.py`에서 보호자·반려견·구매 옵션과 사이즈를 대조한다. 주문과 후기의 조회 실패를 빈 목록으로 해석하지 않는다.
- **조건과 승인:** 알레르기 정정만으로 기존 제한을 풀지 않으며, 해제 승인 뒤에도 `independent_of_allergy`로 지정한 구매 제외는 유지한다. 권한·대상·가격·재고와 승인 유효성은 실행 시 서버가 확인한다.
- **저장과 복원:** `io/chat_store.py`에서 자기 상태만 교체하고 다른 업무의 기록은 보존한다. `journey_metadata()`는 `table`과 `stock` 바로 아래의 미인식 필드를 원래 위치에 남긴다. 교체 제안의 `offer_revision`은 저장 성공 후 받은 버전으로 채운다.

## 문제를 고치고 검증할 때

실패한 발화에서 모델이 요청한 행동과 서버가 적용하거나 거절한 결과를 구분한다. 같은 원인이 다른 상품이나 실행 경로에도 있는지 확인하고, 특정 문구·상품명에만 맞춘 예외는 두지 않는다. 버그는 재현과 원인 분석 후 변경 범위·위험·검증 방법을 제시하고 사용자 승인 뒤에 수정한다. 리팩터링과 새 정책 도입은 구분한다.

- **서버 계약**은 자동화 테스트로 확인한다. 같은 원인의 다른 사례와 기존 동작이 유지돼야 할 반례를 포함한다. 상태가 바뀌면 응답뿐 아니라 재조회한 표, 선택과 승인 결과도 대조한다.
- **자연어 해석**은 실제 백엔드와 모델에서 표현을 바꾸거나 반례를 넣어 확인한다. 모의 모델은 특정 행동에 대한 서버 반응을 검증하는 데 쓴다. 변경 전후의 도구 인자와 최종 결과를 기록하고, 호출 비용에 영향을 주는 변경은 턴별 요청 수와 입력 토큰도 비교한다.
