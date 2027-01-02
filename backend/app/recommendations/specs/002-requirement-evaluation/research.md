# 판단 근거와 대안

[설계안](plan.md) · [기존 구조와 확장 경계](../../../../../docs/recommendation-requirements.md) · [#728 검증 기록](../001-agent-responsibilities/quickstart.md)

## 현행 계약에서 막히는 곳

1. [`_apply_conditions()`](../../policies/search_conditions/scope.py)에서 미지원 필수 조건을 차단한다. [`_search_one()`](../../agent.py)은 `unresolved_constraint`를 먼저 반환하고 이후에야 `request.requirements()`를 기록한다. `evaluate_requirements()`만 확장하면 이 조건을 받지 못한다.
2. [`RequirementResult`](../../policies/requirement_evaluation.py)는 통과 상품과 전체 차단 사유를 준다. 상품별·조건별 근거는 없다. [`evaluate_shopping_turn()`](../../policies/product_suitability.py)이 끝난 뒤 판매자 설명과 개인 후기가 공개된다. 근거 조합을 기존 선행 검사 하나에 모두 넣기 어렵다.
3. 재검색 결과는 누적될 수 있지만 `ItemSearch.answer`는 교체된다. [`ShoppingTools.product_detail()`](../../io/tool_definitions.py)은 직전 조회 기준이며 `detail_ids`만으로 공개한 자료의 내용·옵션·품목을 증명할 수 없다.
4. [`ShoppingAnswer.message()`](../../io/structured_response.py)는 본문과 상품별 문장을 조합한다. ID 검증 성공만으로 본문에 다른 상품을 권하는 표현이 없다고 보장할 수 없다.

## 검토한 기술 선택 — 승인 전 권장안

| 주제 | 제안과 근거 | 검토한 대안과 비용 |
| --- | --- | --- |
| 요구 관리 | 기존 `search_conditions/`에서 유효한 요구를 관리한다. 검색어가 바뀌어도 요구의 의미가 남는다. | `SearchScope`에 모든 비교를 추가하면 탐색·복원 계약이 검사마다 바뀐다. `UserRequirements` 전체를 저장하면 일회성 행동까지 살아날 수 있다. |
| 모델 참여 | 기존 쇼핑 `Agent`와 `deps`를 유지한다. B·C에 고유한 지침이 생기면 `shopping_capabilities()`에서 묶는다. | 기존 지침에 분산하면 같은 규칙을 중복하기 쉽다. A·B·C별 에이전트나 도구는 추가 왕복과 상태 전달이 필요하다. |
| 출력 | 기본 `ShoppingAnswer`를 유지하고 F 구성에서만 제한된 제안을 담을 수 있게 한다. | 공용 타입에 선택 필드를 추가해도 기본 모델이 보는 스키마는 바뀐다. 실행별 `output_type` 교체는 등록된 출력 검증기와 충돌한다. |
| 자격 | 검토 대상과 추천 자격을 분리한다. 모델의 제안이 검증되어야 추천으로 확정한다. | 미검증 상품을 `available_ids`에 넣으면 기존 의미가 바뀐다. 전용 검사 도구 호출은 결과를 본 뒤 선택할 수 있으나 왕복과 도구 한도를 쓴다. |
| 본문 | 검증이 필요한 경우 승인된 선택에 묶인 문장으로 제한하거나 검증 결과로 권유 문장을 구성하는 안을 우선 비교한다. | 자유 문장의 의미를 별도 모델이 판독하면 추가 비용이 든다. 본문 형식은 D1에서 결정한다. |

## Pydantic AI 확인 근거

2027-01-02 기준 [에이전트 스킬](../../../../../.agents/skills/building-pydantic-ai-agents/SKILL.md), [내장 기능 검토 지침](../../../../../.agents/skills/advising-pydantic-ai-repos/SKILL.md), [Harness 스킬](../../../../../.agents/skills/pydantic-ai-harness/SKILL.md)을 참고했다. #716의 연결 지점만 검토했다. 아래는 고정 버전 문서·소스에서 확인한 제약이다.

- [`args_validator`](https://github.com/pydantic/pydantic-ai/blob/v2.84.0/docs/tools-advanced.md#L719)는 스키마 검증 후 도구 실행 전에 동작한다. 변화 검증 성공 여부는 기존 `can_search`와 최종 `validate_product_ids()`에서도 확인한다.
- [`Capability.state()`](https://github.com/pydantic/pydantic-ai/blob/v2.84.0/docs/capabilities/custom.md#L626)는 모델에 보일 상태를 제공한다. 유효성 판단은 서버 정책에 둔다. [지연 로딩](https://github.com/pydantic/pydantic-ai/blob/v2.84.0/docs/capabilities/on-demand.md#L124)은 선택적 전문 지침이 커질 때만 비교한다. 모델이 기능을 불러오지 않아도 필수 검사는 실행해야 한다.
- [`Agent._prepare_output_schema()`](https://github.com/pydantic/pydantic-ai/blob/v2.84.0/pydantic_ai_slim/pydantic_ai/agent/__init__.py#L4961)는 출력 검증기가 등록된 에이전트의 실행별 출력 타입 변경을 거부한다. [`build_shopping_agent()`](../../../pet_agent/registry.py)는 이미 `validate_product_ids`를 등록한다.
- [`output_validator`](https://github.com/pydantic/pydantic-ai/blob/v2.84.0/docs/output.md#L861)의 `ModelRetry`는 정정 기회를 소모한다. 근거 자체가 없는 경우에 같은 자료로 반복하지 않는다. `_decide_shopping()`은 실행 종료 후 복구를 조율하며 새 모델 재시도를 시작하지 않는다.
- `pydantic-ai-harness` 1.0.0 배포본의 `wrap_up_at_limits/_capability.py`와 [한도 문서](../../../../../.agents/skills/pydantic-ai-harness/references/CONTROL-AND-SAFETY.md#wrapupatlimits)를 대조했다. 마지막 요청에서 추가 도구 호출이 불가능할 수 있다. [`run_agent_guarded()`](../../../core/ai.py)의 외부 `asyncio.wait_for()` 제한을 Harness가 예측한다고 전제하지 않는다. `OutputGuardrail`을 중복 등록하거나 `CodeMode`로 제안식을 실행하지 않는다.

### 실험 구성 선택

2027-01-02 · `5c1e9fed` · `pydantic-ai-slim` 2.84.0과 `pydantic-ai-harness` 1.0.0 기준. 앞선 검토에서는 제품 구성부를 바꾸지 않는 방향을 우선했다. [실제 생성부](../../../pet_agent/registry.py#L65)에 출력 타입과 쇼핑 기능 등록이 고정되어 있어, 기본 계약을 유지하려면 F만 구성 시점을 분리하는 쪽이 명확하다. 변경 비용은 제품 구성 인자와 두 구성 간 검증 사례다. 공통 실행부에 실험 분기를 넣지 않는다.

| 확인한 지침 | 실제 적용과 확인 근거 |
| --- | --- |
| `advising-pydantic-ai-repos` · 실제 래퍼까지 추적 | [`build_shopper()`](../../agent.py#L389) → `build_shopping_agent()` → `Agent` 생성 → `output_validator` 등록. [생성 시 스키마 구성](https://github.com/pydantic/pydantic-ai/blob/v2.84.0/pydantic_ai_slim/pydantic_ai/agent/__init__.py#L1284)과 [실행 시 교체 제한](https://github.com/pydantic/pydantic-ai/blob/v2.84.0/pydantic_ai_slim/pydantic_ai/agent/__init__.py#L4964)을 대조했다. |
| `building-pydantic-ai-agents` · 구조화 출력과 검증 | F는 생성 시 [단일 `ToolOutput`](https://github.com/pydantic/pydantic-ai/blob/v2.84.0/docs/output.md#L391)에 `final_result`를 지정하는 안이다. [`ChangesFirst.after_model_request()`](../../../pet_agent/registry.py#L144)가 이 이름으로 일반 도구와 최종 답변의 동시 제출을 막는다. [기본 도구명](https://github.com/pydantic/pydantic-ai/blob/v2.84.0/pydantic_ai_slim/pydantic_ai/output.py#L940)도 같다. |
| `pydantic` · 외부 입력 검증 | 수량은 양의 정수로 제한하고, 제안 종류·연산·단위는 허용 목록으로 검증한다. F의 추가 자료를 기본 타입으로만 선언한 중첩 필드에 넣으면 직렬화할 때 유실될 수 있다. 구체적인 형식으로 검증하고 최종 조립까지 전달되는지 확인한다. 현재 상태에 의존하는 자격은 쇼핑 정책이 확인한다. |
| `building-pydantic-ai-agents` · 테스트 | [공식 테스트 지침](https://github.com/pydantic/pydantic-ai/blob/v2.84.0/docs/testing.md#L18)에 따라 `TestModel`로 등록된 계약을 대조하고 `FunctionModel`로 실제 도구 호출과 오류 정정을 재현한다. [`AgentInfo.function_tools`와 `AgentInfo.output_tools`](https://github.com/pydantic/pydantic-ai/blob/v2.84.0/pydantic_ai_slim/pydantic_ai/models/function.py#L266)를 확인한다. `Agent.override(model=…)`는 구성 선택을 대신하지 않는다. |
| `pydantic-ai-harness` · 실행 한도 | `WrapUpAtLimits`를 공통 유지한다. 추가 도구를 부를 수 없는 마지막 응답과 외부 시간 초과를 나눠 확인한다. `DynamicOutput`은 모델이 형식을 작성·저장하는 기능까지 필요해 제외한다. |

이 검토는 #716 연결 경로와 고정 버전 문서·소스에 한정했다. 버전 업그레이드 검토, 저장소 전체 감사, 실제 런타임 실험은 수행하지 않았다.

## 선행 실험과 한계

[실험 기록과 재현 입력](../../../../../docs/pet-agent-evaluation.md#후보-분리-후-독립-실험-2027-01-01) 기준이다. 이번 설계에서 재실행하지 않았다.

- #707의 고정 입력 16건은 분리 전후 판정·근거·순서·선택이 같았다. #728과 후기 순위 변경 이후에는 현재 기준선을 다시 확보해야 한다.
- 합성 6문항을 방식별로 두 번씩 실행했다. 당시 현행과 결합 방식은 완료 11/12 대 12/12, 추천 가능 4턴의 카드 0/4 대 4/4, 완료 턴 모델 요청 36회 대 26회, 중앙값 7.77초 대 5.84초였다. 상품명을 지정했고 결과 검증은 기록만 했다. HTTP·저장·브라우저 시간은 빠졌다.
- 별도 Luna 채점은 원본 11/12 통과, 변형 5/5 검출, 추가 채점 중앙값 2.569초였다. 연산자 제약 후 실패한 한 건만 재실행했다. [단일 상품 채점](../../../../scripts/shopper_requirement_eval.py)은 별도 정답을 받는다. 다품목·옵션·미공개 상품군의 운영 성능은 미확인이다.
