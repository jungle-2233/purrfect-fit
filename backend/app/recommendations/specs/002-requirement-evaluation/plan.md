# Implementation Plan: 쇼핑 구매 조건 평가의 책임 분리와 확장

**Branch**: `feat/requirement-evaluation` · **Date**: 2027-01-02 · **Spec**: [#716 명세](spec.md) · 검토 기준 `5c1e9fed`

## Summary

사용자가 무엇을 요구했는지, 어떤 상품을 발견했는지, 어떤 근거로 그 상품을 권할 수 있는지를 독립적으로 추적한다. [#707](https://github.com/jungle-2233/purrfect-fit/pull/707)의 기존 검사와 [#728](https://github.com/jungle-2233/purrfect-fit/pull/728)의 제품 구성·실행 분리를 유지한다. 이 문서는 논의한 설계안이다.

### 승인 범위

| 구분 | 제안과 완료 기준 | 현재 상태 |
| --- | --- | --- |
| R · 동작 보존 | 기존 추천 경로의 요구 관리·평가·공개 근거 책임을 정리한다. 기존 두 검사의 결과와 미지원 차단을 유지한다. | T001–T009 구현 및 [검증 완료](quickstart.md#최종-결과) |
| F · 구조 검증 | 전용 정책이 없는 상품군에서도 AI가 기존 검사를 선택해 결과를 받고 권유에 반영할 수 있는지 확인한다. | 검증용 구성의 검사 선택·실행까지 승인. T019–T024는 범위 밖 |
| 실측 | 같은 기준선과 새 사례로 실제 모델·백엔드 성능을 측정한다. | 과거 결과만 있음. 유료 호출은 별도 승인 |
| 운영 | [D1–D3](spec.md#운영-전-별도-결정)을 확정하고 회귀·복원·본문 권유 검증을 통과한 범위만 적용한다. | 보류 |

**범위 정정**: 2027-01-02 · `e146bd9e`의 [기존 검사 연결 실험](quickstart.md#검증용-구성의-비교-결과)에서 `check_links`는 이미 실행된 결과와 대조만 했다. 현재 [완료 기준](spec.md#measurable-outcomes)은 AI의 선택으로 필요한 검사가 실제 실행되고 답변 전에 결과를 받는 것이다. 기존 필수 검사는 서버가 계속 책임진다. 아래 두 검토와 작업 번호는 이전 설계 기록이다.

### 정합성 검토 후 보완

아래는 구현 시 확인할 설계 기준이다. 운영 정책 D1–D3은 계속 미정이다.

| 분석 항목 | 책임과 관찰할 결과 | 작업 |
| --- | --- | --- |
| H1 최초 해석 | 독립 정답 → 최초 요구 → 최종 제안 → 서버 결과를 따로 대조한다. | T010·011·024 |
| H2 정정 시점 | 같은 턴에는 요구를 고정한다. 다음 발화의 정정은 이전 요구를 제공해 시험하고 저장·복원은 D3에 남긴다. | T007·011·018 |
| H3 구성 격리 | 생성 시 검색 입력과 출력 계약을 함께 선택한다. 기본 요청과 섞이지 않아야 한다. | T010–013·023 |
| H4 검토에서 권유로 | 이번 응답의 선택을 계산하고 재검증한다. 원래 후보 목록을 넓히지 않는다. | T012–015·022 |
| H5 표 전달 | 기존 표 저장 경로에 넘길 범위·후보·선택 보존 책임을 구현 작업에 연결한다. | T008·009 |
| M1 재고와 총액 | 동일 옵션의 실제 수량과 추가금을 포함한 상품 합계를 확인한다. | T012·016–018 |
| M2 조건 철회 | 지정한 조건만 제거하고 영향을 받는 상품을 다시 평가한다. | T011·016–018 |
| M3 성능 | 모의 검증과 실제 모델 측정의 완료 기준을 나눈다. | T024 및 [별도 실측](quickstart.md#실측-승인-후) |

### 재검토에서 정한 검증 순서

예를 들어 매트 두 장의 폭을 계산하는 기능만 준비돼도, 규격이 바뀌면 이전 계산을 버리고 조건에 맞는 매트가 없으면 본문에서도 권하지 않아야 한다. 이를 위해 다음 순서로 **검증용 구성**을 준비한다. 기본 구성은 유지한다.

1. **기존 결과부터 기록한다.** 지금은 폭 80cm 이상과 초과가 모두 미지원으로 차단된다. 계산 기능을 연결한 뒤에야 두 결과가 달라져야 한다. [단계별 기대값](quickstart.md#같은-매트로-단계별-결과-확인)을 구분한다.
2. **공통 처리를 먼저 완성한다.** 재검색·상세 자료 교체·프로필 변경을 평가 정책에 알리고, 정책이 영향받은 근거와 판정을 폐기한다. [표와 미리보기](data-model.md#표와-추천의-전달-경계)에 새 검토 후보가 섞이지 않게 한다. 추천 정책은 기존 선택과 새 제안을 검증해 합친 뒤 선택 누락을 판단한다. 추가 필수 조건이 유효하면 후보가 없어도 [본문 권유 제한](contracts/selection.md#본문과-복구)을 유지한다.
3. **기존 검사 결과를 연결하는 데 모델이 필요한지 확인한다.** 같은 요구와 상품에서 서버가 직접 연결한 경우와 모델의 제안을 받은 경우를 비교한다. 검사를 반복하지 않고 더 많은 요구를 올바르게 확인할 수 있는지가 판단 기준이다. 차이가 없으면 모델에 별도 연결을 요구할 이유가 없다.
4. **이전 확장 사례**: [계산 단독 검증](quickstart.md#계산-단독-검증)까지 기록했다. 근거 해석과 조합은 진행하지 않는다.

## Technical Context

- Python 3.14+, FastAPI, PostgreSQL, `pytest`. [잠금 파일](../../../../uv.lock)의 `pydantic-ai-slim` 2.84.0, `pydantic-ai-harness` 1.0.0 기준. 신규 패키지·공통 DB·외부 API·화면 변경은 제안 범위 밖이다.
- 제품당 `Agent` 하나. `run_agent_turn()`이 접근·저장·취소·충돌·실행 한도를 관리한다. `ShoppingConversation`은 변화와 쇼핑을 연결한다. 쇼핑 정책은 `ShoppingTurn`만으로 사용할 수 있게 한다.
- 현재 일반 쇼핑은 턴당 모델 요청 6회, 도구 호출 4회, 실행 제한 30초, `Agent(retries=1)`. 모델 실행 제한과 일반 추천 처리 시간 목표 5초를 구별한다. 신규 방식은 전용 모델 왕복을 기본 경로에 추가하지 않는 안부터 비교한다.

## Constitution Check

추천 모듈 원칙 1.2.0과 [제품 구성](../../../pet_agent/AGENTS.md) · [쇼핑](../../AGENTS.md) · [상품 판정](../../suitability/AGENTS.md) · [변화 상담](../../../pet_changes/AGENTS.md)을 기준으로 검토했다.

- **설계 전**: 모델이 의미를 해석하고 서버가 구조화된 요청과 실제 자료를 대조한다. 발화나 `quote`를 키워드로 재해석하지 않는다. 특정 상품·문구 예외를 만들지 않는다.
- **설계 후**: R은 쇼핑 내부에서 끝낸다. F는 `pet_agent/registry.py`의 제품 구성에 한해 변경을 제안한다. 판단과 상태는 쇼핑에 두고 `pet_agent/runtime/`, 홈·목록 공용 판정기는 유지한다. 일반 추천 지연·안전·복원은 [검증 안내](quickstart.md)에서 별도로 확인한다.
- **구현 전**: [공통 규칙](../../../../../AGENTS.md), [백엔드 규칙](../../../../AGENTS.md), [데이터 형식](../../../../../docs/data-format/README.md)과 관련 `models.py`를 다시 확인한다. 미확정 데이터 계약은 승인받는다. [#728의 스킬 활용 지침](../001-agent-responsibilities/plan.md#구현-전-pydantic-ai-스킬-사용)을 따른다.

## Project Structure

### Documentation

[명세](spec.md) → [대안과 근거](research.md) → [상태](data-model.md) · [추천 검증 계약](contracts/selection.md) → [작업 목록](tasks.md) · [검증](quickstart.md).

### Source Code

아래는 `backend/app/` 기준 현행 호출 관계다. **일반 쇼핑**을 따라간다. 직접 선택·교체 확인은 `_run_direct_action()`에서 모델 없이 처리한다.

```text
recommendations/router.py · send_shopping_turn() → _run_turn()
└── recommendations/agent.py · run_shopping_turn()
    └── pet_agent/runtime/execution.py · run_agent_turn()
        ├── _prepare_shopping()               복원·프로필·요청 상태 준비
        ├── run_agent_guarded()              모델 실행, 여러 번의 왕복 가능
        │   ├── ShoppingTools.search_products() → _search_one()
        │   │   ├── history_scope()             과거 주문만 조회할 범위
        │   │   ├── retry_scope()               기존 조건을 지킨 재검색 또는 차단
        │   │   ├── prepare_item_scope() → prepare_search()  첫 검색의 조건 적용
        │   │   ├── _verify_ingredient_limits() → apply_verified_scope()  대기·차단·확정
        │   │   └── _observe_search() → _evaluate_search()
        │   │       ├── evaluate_shopping_turn()  탐색·기존 구매 조건·상품군 판정
        │   │       ├── read_peer_review_ranking() → prepare_search_result()
        │   │       └── attach_search_evidence()  공개할 상세 자료 조회
        │   │   이후 apply_search_result() → publish_search()
        │   │   검증용 EvaluationTools.search_products() → PurchaseEvaluation.run_planned_checks()
        │   ├── ShoppingTools.product_detail()   직전 공개 후보의 추가 자료
        │   ├── EvaluationTools.check_product_tags() 또는 check_ingredients()  검증용 구성에서 선택
        │   │   └── PurchaseEvaluation.check_features() → _verify_features()  사전 선택과 같은 검사
        │   └── validate_product_ids() → validate_selection() → resolve_turn_selection()
        ├── _decide_shopping() → _apply_shopping_answer() → _resolve_turn_answer()
        │   └── finish_shopping_reply() → _finish_items() 또는 _finish_turn()
        └── _commit_turn()                    저장 성공 후에만 후속 기록
```

### R · 기존 동작 보존

1. **요구 관리**: `policies/search_conditions/`에서 이전 조건에 이번 요청의 변경을 적용한다. `UserRequirements`의 재검색 제한과 `SearchScope`의 기존 적용 범위를 보존한다. 기존 `other` 차단과 승인 절차는 그대로 둔다.
2. **탐색과 상품 판정**: `find_candidates()`는 출처·정렬·복원 상한, `evaluate_requirements()`는 필수 원료 → 제외 특징의 순서·필요한 사전 조회·첫 차단 사유, `_evaluate_pet_suitability()`는 `evaluate_products()`에 전달할 프로필과 조건을 담당한다. 상품군별 선택은 계속 `policy_for()`에 둔다.
3. **평가와 공개**: 실행부가 DB 자원과 마감 시간을 관리한다. `prepare_search_result()`에서 [후기 순위](https://github.com/jungle-2233/purrfect-fit/pull/691)를 적용한 `TurnDraft.visible_recommendations`를 정한다. 같은 조회의 근거 수집·추천 자격 갱신·도구 응답·상세 접근은 그 순서를 공유한다. 재검색은 새 응답에서 다시 계산한다. 비교 목록은 공개 한도 밖의 후보도 유지하며 재사용 대기 중에도 비우지 않는다.
4. **최종 검증**: `resolve_turn_selection()`의 최신 자격·답변 순서·품목 귀속 검증을 유지한다. 평가 방법을 바꿔도 상위 호출자가 방법별 실패 코드나 내부 상태를 해석하지 않게 한다. 동일 입력으로 재검증할 때 DB 쓰기·모델 호출·재시도 횟수 변경을 반복하지 않는다.

### F · 새 기능 검증

첫 검색 요청에서 사용자 요구를 보존하고 검색에 적용할 부분과 조회 후 검증할 부분을 나눈다. AI는 미확인 요구에 필요한 검사를 선택하고 결과를 보고 후속 행동을 정한다. 서버의 평가 정책은 검사 적용 가능성·결과의 효력·오류 정정 가능 여부·상태 폐기를 맡는다. 최종 추천 정책은 기존 제한과 필수 조건을 다시 확인한다.

`shopping_capabilities()`가 검증용 구성의 기존 `requirement_evaluation`에 [두 검사 도구](contracts/selection.md#전용-정책이-없는-상품군의-검사-선택)를 등록한다. 첫 검색에서 `FeatureCriterion.check`로 선택한 검사는 `PurchaseEvaluation.run_planned_checks()`가 검색 응답 안에서 끝낸다. 조회 후 선택에는 별도 도구와 모델 왕복이 필요하다. 양쪽 모두 `PurchaseEvaluation._verify_features()`가 한 품목의 조건과 공개 상품을 묶어 검사한다. 새 에이전트나 상품군별 규칙은 추가하지 않는다.

#### 조건과 검사 시점의 책임

- **조건 확정**: `EvaluationRequest.purchase_conditions`는 등록 특징·포함 원료를 `RequestedCondition`으로 변환해 기존 필터와 합친다. `prepare_search()`와 `_verify_ingredient_limits()`가 동의·충돌·원료 사전을 확인한다. 차단된 조건은 `present_reviewed_reply()`가 서버의 안내대로 전달한다.
- **탐색과 판정**: `apply_verified_scope()`에서 `EvaluationRequest.candidate_filters()`가 기존 필터, 이전부터 이어진 조건, 질문 중 받은 조건을 유지한다. 검사 시점은 필터를 바꾸지 않는다. `prepare_evaluation()`은 재검색에서도 최초 요구를 사용한다. `evaluate_shopping_turn()`은 탐색용 범위와 `SearchScope.for_product_policy()`가 제공하는 구매 이력·적합성 판정용 범위를 각각 전달한다. 예를 들어 검토할 훈련용 특징도 간식 정책에서 볼 수 있다.
- **최종 선택**: 검사 계획은 사실의 출처가 될 수 없다. `PurchaseEvaluation.assess_proposal()`은 현재 공개 버전과 필수 조건의 실제 결과를 대조한다. `resolve_turn_selection()`에서 기존 추천 제한과 합쳐 판단한다.

### F 구성과 실행

[`run_shopping_turn()`](../../agent.py#L490)은 내부 인자 `shopper_agent`를 생략하면 기존 `shopper`를 사용한다. `model`만 바꾸면 생성 시 등록한 도구와 `ShoppingAnswer`는 그대로다. [고정 버전 검토](research.md#실험-구성-선택)에 따라 `build_shopper(evaluate_conditions=True)`가 `EvaluationTools`와 `EvaluationAnswer`를 함께 선택한다. HTTP 입력에는 이 선택이 없다.

1. **구성 선택**: `build_shopper()`가 운용할 쇼핑 도구·지침과 출력 계약을 한 쌍으로 정한다. 기본 호출은 그대로 둔다. F에서만 확장한 검색 입력과 평가 제안을 포함한 단일 구조화 출력을 사용한다. [`build_shopping_agent()`](../../../pet_agent/registry.py#L47)는 선택된 도구·지침과 출력 타입을 생성 시 연결한다. `ChangesFirst`, `validate_search_batch()`, `WrapUpAtLimits`, `validate_product_ids()`는 두 구성에 공통이다. 제품 구성부는 개별 검사 종류를 알 필요가 없다.
2. **실행**: 검증 코드에서 만든 Agent를 `run_shopping_turn()`의 내부 호출 인자로 전달할 수 있게 한다. 미지정 시 기존 `shopper`를 사용한다. 외부 요청·모델 인자·대화 이력이 구성을 바꿀 수 없게 한다. 전역 객체를 교체하지 않는다. 한 턴에 하나의 Agent만 `run_agent_turn()`으로 실행한다. F는 전용 테스트 DB와 대화만 사용한다.
3. **도구**: F도 `search_products`와 기존 최상위 `target`을 유지한다. 도구의 형식 검증 후 `args_validator`에서 기존 요청 부분과 추가 요구를 구별해 재검색을 검증한다. 추가 요구를 그대로 `SearchRequest.requirements()`에 직렬화하면 `UserRequirements`의 허용 필드와 충돌할 수 있다. 기존 부분은 기존 타입으로 전달하고 추가 요구는 같은 품목의 평가 정책에 연결한다. 실제 실행 시 `can_search`를 다시 확인하며 `ShoppingTools.search_products()`의 품목 배정·관측 경로를 공유한다.
4. **출력**: F에서도 단일 `final_result`를 사용한다. `ShoppingAnswer`와 함께 추가 제안을 검증할 수 있는 구체적인 출력 타입을 생성 시 지정한다. `validate_product_ids()`가 변화 질문을 우선해 기본 `ShoppingAnswer`를 반환하는 경우 제안은 폐기한다. 일반 선택에서는 원래 제안을 최종 조립까지 보존해 [같은 판정](contracts/selection.md#이번-응답의-추천-확정)을 다시 수행한다. 타입 변환으로 제안을 잃거나 검증 전 후보가 허용 목록에 들어가면 실패다.

검증용 구성도 기존 `run_agent_turn()`과 `validate_product_ids()`를 사용한다. `UserRequirements.conditions`에는 기존 정책에서 비교할 수 있는 요구가 남는다. 품목별 `PurchaseEvaluation`이 조건 키와 검사 계획을 보관하며 `PublishedProduct`는 조회 출처와 공개 버전을 보유한다. 검사 계획과 결과는 표나 대화 메타데이터에 저장하지 않는다. 검색 때 미확인으로 남긴 수치는 최종 제안을 받을 때 [서버가 확보한 규격](contracts/selection.md#동일-옵션의-규격과-구매-가능-수량)과 대조한다. 별도의 근거 해석이 필요한 조건은 계속 `insufficient`다.

### Complexity Tracking

후보별 추가 모델 호출, 별도 에이전트, 범용 실행 엔진, 영구 판정 캐시를 도입하지 않는다. 첫 검증에서는 변경된 품목의 평가를 다시 수행할 수 있다. 실측에서 재계산이 병목일 때만 더 세밀한 재사용을 검토한다.
