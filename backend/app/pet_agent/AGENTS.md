# 펫 에이전트 기능 구성과 대화 실행

**기능을 바꿔도 대화를 이어갈 수 있어야 한다.** 예를 들어 쇼핑을 꺼도 직전에 물어본 가슴둘레에 “38”이라고 답할 수 있어야 한다. 쇼핑을 다시 켜면 확인된 치수로 상품을 다시 판정한다.

## 전체 구조와 변경 범위

한 발화에 “살이 빠졌어. 패딩 찾아줘”처럼 여러 업무가 섞인다. 같은 대화 맥락에서 행동을 선택하고 답변을 하나로 완성할 수 있도록, 한 백엔드 안에서 **제품 구성마다 하나의 `Agent`**에 필요한 기능을 연결한다.

```text
Application · 제품 구성과 요청 처리
├── Runtime · 대화 접근, 실행 한도, 저장 순서와 충돌 처리
└── Features · 제품이 선택한 기능들
    ├── 반려견 변화: 어떤 값을 현재 판정에 쓸 수 있는가?
    └── 쇼핑: 그 값으로 어떤 상품을 권할 수 있는가?
```

이 구분은 책임을 나타낸다. **제품이 공통 실행부와 기능을 연결한다.** 변경할 규칙을 기준으로 시작점을 고른다.

| 바꾸려는 것 | 먼저 볼 곳 | 유지할 경계 |
|---|---|---|
| 실측 인정, 구매품 재사용 등 한 기능의 판단 | [변화 상담](../pet_changes/AGENTS.md) 또는 [쇼핑](../recommendations/AGENTS.md)의 정책과 테스트 | 입출력의 의미가 같다면 제품 구성·공통 실행부·다른 기능은 그대로 둔다. |
| 기능 추가·교체·제거, 기능 간 전달 순서 | [registry.py](registry.py)의 기능 선택과 아래 제품별 요청 경로 | 공통 실행부에 업무별 분기를 넣지 않는다. |
| 대화 접근, 취소, 저장 충돌 | [runtime/conversation.py](runtime/conversation.py), [runtime/execution.py](runtime/execution.py) | 공통 실행부는 업무 모듈을 가져오거나 업무 상태를 해석하지 않는다. |

## 실제 요청은 어디로 들어오는가?

- **쇼핑 + 변화 상담:** `POST /api/pet-agent/turns`를 받는 [send_shopping_turn()](../recommendations/router.py)은 일반 응답과 스트리밍 모두 `_run_turn()`을 거쳐 [run_shopping_turn()](../recommendations/agent.py)을 호출한다. 자연어 요청에는 `build_shopper()`가 `build_shopping_agent()`로 구성한 `shopper`를 쓴다. [shopping.py](shopping.py)는 두 기능의 상태와 검증을 연결한다. 요청 준비와 답변 조합은 `recommendations/agent.py`의 `_prepare_shopping()`과 `_decide_shopping()`이 맡는다.
- **변화 상담 단독:** [application.py](application.py)의 `run_change_turn()`은 `build_change_agent()`로 구성한 `change_agent`와 자체 `prepare()`·`_decide_change()`를 쓴다. 별도 HTTP 경로가 없는 내부 구성이다.

현재 대화 API는 `ShoppingTurnRequest`·`ShoppingTurnResponse`를 사용한다. 독립 업무를 추가할 때는 그 업무만 남겨도 필요한 입력·출력·상태부터 정한다. 예를 들어 예약 가능 여부를 안내한다면 예약 기능이 업체 조건을 확인하고, 제품이 그 결과와 쇼핑 답변을 조합한다. 예약 날짜를 `ShoppingTurn`이나 `ShoppingAnswer`에 넣으면 쇼핑을 뺄 때 예약까지 수정해야 한다.

## 기능을 추가하거나 교체할 때

1. **기능이 결정할 것:** 해당 모듈에서 지침·도구·상태를 `Capability`로 묶는다. 도구 인자와 결과를 검증하고, 실패 시 재시도할 조건과 무효화할 근거도 그 기능이 정한다. 지침만 필요한 기능에 빈 도구나 상태를 요구하지 않는다.
2. **제품이 연결할 것:** `registry.py`에서 함께 쓸 기능과 `Agent`의 `deps_type`·`output_type`을 정한다. 두 기능을 함께 쓸 때만 필요한 지침, 도구 간 순서, 결과 전달과 최종 검증을 여기서 연결한다. 실행 중 바뀌는 값은 요청별 `deps`에 둔다.
3. **실행 중 지킬 것:** 모델은 발화의 의미와 요청할 행동을 판단한다. 서버는 구조화된 요청을 현재 권한·상태·근거에 대조한다. 원문은 보존하되 발화나 `quote`를 문자열 규칙으로 재해석하거나 모델에 원문 복사를 요구하지 않는다. 사용자 데이터는 지침과 구분한다.
4. **순서와 허용 조건:** Hook으로 순서를 정해도 선행 도구가 실패할 수 있다. 의존 도구가 실행될 때와 최종 결과를 확정할 때 각각 조건을 확인한다. 모델에 도구를 숨기거나 출력 일부가 생략돼도 활성 기능의 필수 검증은 유지한다.

예를 들어 `ChangesFirst`가 변화 기록을 먼저 배치해도 인자 검증에서 실패할 수 있다. 그동안 `ShoppingConversation.can_search`가 조회를 막고 `validate_product_ids()`가 이전 후보 확정을 막는다. 검증에 성공하면 `share_verified_profile()`이 프로필 사본을 전달하고 쇼핑의 `refresh_after_change()`가 기존 후보를 무효화한다.

정보를 받는 기능이 필요한 값과 유효 범위를 정하고 제품이 제공자를 연결한다. 제공자를 교체할 때는 단위·권한과 함께 빈 결과와 조회 실패가 구분되는지 확인한다. 상대 기능의 내부 상태를 직접 수정하지 않는다.

## 한 턴을 실행하고 저장할 때

두 구성 모두 자연어 요청에 [run_agent_turn()](runtime/execution.py)을 사용한다.

1. `open_chat()`으로 대화를 연다. 기존 대화는 [load_chat()](runtime/conversation.py)에서 보호자·반려견·유휴 만료·버전을 확인한다. 유휴 만료를 이유로 기록을 삭제하지 않는다.
2. 제품의 `prepare()`가 허용된 맥락을 복원한다. `run_agent_guarded()`가 요청·도구·시간 한도 안에서 모델을 실행한다.
3. 제품의 `decide()`가 실행 결과나 오류를 받아 복구 여부, 실제로 보낼 답변과 질문, 저장할 상태와 후속 작업을 정한다. 예를 들어 모델 출력 검증에 실패하면 `_decide_shopping()`은 `_recover_answer()`로 복구를 시도하고 `_decide_change()`는 오류를 전달한다.
4. `_commit_turn()`은 이미 시작한 저장을 취소로 끊지 않는다. `revision` 충돌 시 `after_save`를 실행하지 않는다. 후속 기록은 별도 트랜잭션이므로 실패해도 대화가 남을 수 있다. 확정 행동을 자동 반복하지 않는다.

직접 선택·교체 확인처럼 행동이 정해진 요청은 모델을 거치지 않는다. 대화 접근·버전 검사와 해당 기능의 업무 검증은 그대로 적용한다.

## 기능을 뺄 때

지침·도구·출력·직접 행동 경로와 과거 이력의 공개 범위를 함께 점검한다. `CurrentRunOnly`는 변화 상담에서 모델에 보낼 메시지만 제한한다. [legacy.py](legacy.py)의 `without_shopping_permissions()`는 이전 쇼핑 제안과 승인을 종료하되 선택과 미인식 기록을 보존한다. 재연결해도 종료된 승인이 살아나면 안 된다.

## 변경 후 확인할 것

테스트 DB를 준비한 뒤 `backend/`에서 `uv run pytest -q tests/test_agent_runtime.py tests/test_agent_changes.py`로 공통 실행과 기능 연결을 먼저 확인한다. 변경한 기능의 테스트와 [백엔드 전체 검사](../../AGENTS.md)도 실행한다.

- 공통 실행을 바꿨다면 [test_agent_runtime.py](../../tests/test_agent_runtime.py)에서 업무 없는 안내도 완료되고, 저장 충돌 시 후속 작업이 실행되지 않는지 확인한다.
- 구성을 바꿨다면 [test_agent_changes.py](../../tests/test_agent_changes.py)에서 기능 단독·결합·제거 후 재연결을 대조한다. 입력 오류와 정정이 이어져도 이전 근거가 사용되지 않고, 대화를 다시 열었을 때 검증한 값과 실제 전달한 질문만 이어져야 한다.
- 내부 판단만 바꿨다면 해당 기능의 반례와 **결과가 유지돼야 할 다른 기능의 사례**를 함께 확인한다. 예를 들어 [구매품 재사용](../../tests/test_chat_purchases.py) 기준이 달라져도 실측 인정 기준은 유지해야 한다.

추가 자료(선택): [설계 이유와 대안](../../../docs/pet-agent-responsibilities.md) · [기능 추가 예시: #660 미용 견적·일정 조회](../recommendations/specs/001-agent-responsibilities/plan.md#새-기능을-붙이는-예시) · [검증 기록](../recommendations/specs/001-agent-responsibilities/quickstart.md). 모두 일반 Markdown으로 읽을 수 있으며, 작업에 Spec Kit 설치나 명령 실행은 필요 없다.
