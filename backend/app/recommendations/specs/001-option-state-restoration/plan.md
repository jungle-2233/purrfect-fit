# Implementation Plan: 실측 정정 후 의류 판정과 품절 교체 상태 복원

**Branch**: `chore/agent-option-regression` | **Date**: 2026-12-31 | **Spec**: [spec.md](./spec.md)

## Summary

[#511](https://github.com/jungle-2233/purrfect-fit/issues/511)에서 재현한 판정·교체 상태 불일치를 해결한다. 추천 카드에서 연 상품 창은 같은 서버 판정을 표시한다. 품절 교체에서는 서버의 재판정 결과를 답변 근거와 연결된 카드·확인 창의 공통 입력으로 사용한다. 복원과 승인 요청에서도 현재 유효한 제안을 검증하고, 실제 적용 여부는 브라우저 장바구니의 승인 기록과 대조한다.

## Technical Context

- **Language/Version**: 백엔드 Python 3.14 이상, 프론트엔드 TypeScript 5 계열(저장소 선언 기준).
- **Primary Dependencies**: 백엔드 FastAPI 및 기존 대화 저장소, 프론트엔드 Next.js와 React. 추가 패키지 없음.
- **Storage**: 기존 대화 기록과 계정별 브라우저 장바구니. DB 모델·마이그레이션·장바구니 저장 형식 변경 없음.
- **Testing**: 기존 `pytest`, 프론트엔드 `npm test`, 합성 데이터 기반 브라우저·서버 대조.
- **Target Platform**: 기존 펫 에이전트 웹 화면과 백엔드.
- **Project Type**: 웹 프론트엔드와 API의 호환 가능한 계약 보완.
- **Performance Goals**: 동일한 턴의 후보·판정을 LLM과 화면에 전달하며, 해당 응답을 화면에 반영하기 위한 추가 가격 요청이나 갱신용 LLM 도구를 만들지 않는다. 상시 갱신 요청은 추가하지 않고, 복원과 명시적인 승인 버튼은 모델 호출 없이 처리한다.
- **Constraints**: 자연어 정정·동의와 후보 탐색 정책을 유지한다. 실제 주문 없이 검증한다.
- **Scale/Scope**: 추천 카드에서 연 의류 창, 품절 교체 조건 확인 시 대화와 화면의 동기화, 대기·승인·장바구니 적용 안내. 독립 상품 상세와 #503, 주문·결제는 범위 밖.

## Constitution Check

| 원칙 | 계획 전 확인 및 설계 후 재검토 |
|---|---|
| LLM은 의도, 서버는 사실과 승인 검증 | 통과. 자연어 동의 흐름은 그대로 두고, 승인 버튼은 이미 명시적인 입력이므로 서버가 해당 제안과 현재 상태를 검증한다. |
| 표현·상품별 특례 금지 | 통과. 사이즈 판정·제안 일치 여부·실제 적용 이력으로 분기한다. 40→38→50cm와 28,000→30,000원은 회귀 사례다. |
| 기존 동작 보존, 정책 변경 분리 | 통과. 추천 계산, 가격 변경 후 재동의, 소유권, 장바구니 적용 시 재검증과 중복 방지를 유지한다. 조회는 읽기 전용이다. |

## Implementation Sequence

1. **상품 창 판정 연결 (FR-001~003)**\
   `BagPanel`·`StockRows`에 전달된 해당 행의 `ShoppingRow.fittings`와 `previousChest`를 `BagRow`를 통해 `ProductDialog`에 전달한다. `useProductConclusion()`은 활성 대화의 판정으로 선택 사이즈를 표시하고, 대화 판정이 명시된 상태에서는 프로필 기반 판정이 덮어쓰지 못하게 한다. 대화에서 열었으나 현행 판정을 찾을 수 없다면 확인 필요를 표시한다. 독립 상품 창의 기존 조회는 계속 사용한다.
2. **같은 서버 판정으로 대화와 화면 갱신 (FR-004, FR-007, FR-008)**\
   자연어 턴은 `run_shopping_turn()`에서 상품·대화 상태를 읽고 후보를 재판정해 `_run_shopper()`에 넘기는 기존 경로를 사용한다. LLM은 의도를 해석하고, `_build_turn_response()`는 화면에 필요한 현재 `table`과 `replacement`를 함께 반환한다. 답변에 안내하는 가격과 승인 가능 여부는 최종 서버 판정과 일치해야 한다. 모델 응답을 기다리는 동안 상품 상태가 바뀌어 최종 검증 결과가 다르면 서버가 확인한 최종 상태를 기준으로 안내한다.

   `useShoppingTurn()`은 같은 보호자·반려견·세션의 최종 응답에서 대화와 추천 영역을 함께 갱신한다. `restoredPanel()`·`StockRows`와 열린 `CartReplacementOptions`는 응답의 구조화된 가격·제안 상태를 사용하고, 답변 문구나 진행 이벤트에서 가격을 추출하지 않는다. 재판정 결과가 **후보 0건**이거나 **이전 제안 무효**라면 `nextPanel()`의 기존 화면 유지 경로로 해당 교체 카드를 되살리지 않는다. 이때 실제로 다시 확인하지 않은 다른 품목이나 과거 대화 이력은 지우지 않는다.
3. **교체안 확인과 새로고침에서 현재 제안을 복원 (FR-004~005, FR-007, FR-008)**\
   `read_chat_session()`에서 `_read_table()`이 계산한 현재 후보와 직전 제안의 조건을 대조한다. 그대로 유효한 제안만 승인 조작으로 복원하고, 무효·확인 불가 제안은 다시 확인하도록 안내한다. `restoredPanel()`·`StockRows`는 새 답변인지 복원된 답변인지에 가리지 않고 서버가 반환한 유효한 제안에서만 승인 조작을 노출한다.
   화면에서 교체안을 확인할 때도 기존 세션 조회와 같은 검증 결과를 카드와 확인 창에 함께 반영한다. 가격이 바뀌면 새 가격을 표시하고 이전 승인 조작은 제거한다. 단순 조회나 가격 질문은 새 제안에 대한 동의로 처리하지 않는다.
4. **승인 버튼과 장바구니 반영을 연결 (FR-004~007)**\
   승인 버튼은 화면에 표시된 제안의 조건과 대화 버전을 기존 턴 요청에 함께 보낸다. 서버는 같은 세션의 직전 제안과 현재 후보를 대조한 뒤 기존 승인 검증으로 처리한다. 승인 성공 응답을 받은 경우에만 기존 `useCartApproval()`이 실제 장바구니를 갱신한다. 복원은 현재 대화의 승인 ID와 계정별 장바구니에 기록된 `approvalIds`를 대조해 상태만 표시한다.
   자연어로 이전 제안에 동의해도 `_stock_reply()`는 승인 직전 다시 확인한다. 이전 제안의 가격이나 승인 조건이 바뀌었으면 교체하지 않는다.
5. **회귀 검증 (SC-001~004, SC-005)**\
   [quickstart.md](./quickstart.md)에 따라 서버·프론트엔드 회귀와 실제 브라우저를 대조한다. 새로고침 없이 가격·재고가 바뀐 뒤 채팅 전송 또는 교체안 확인의 응답이 도착하면, 현재 안내·카드·확인 창이 함께 바뀌고 무효가 된 제안의 승인 조작은 사라지는지 확인한다. 이전 동의, 두 탭의 이전 버튼, 수량 변경, 승인 후 저장 실패, 재측정 대기도 각각 검증한다.

## Project Structure

### Documentation (this feature)

```text
specs/001-option-state-restoration/
├── spec.md
├── plan.md
├── research.md
├── data-model.md
├── contracts/option-state.md
└── quickstart.md
```

### Source Code (Git 워크트리 기준)

```text
backend/app/recommendations/{agent.py,schemas.py,stock_alternatives.py}
backend/tests/test_stock_alternatives.py
frontend/src/features/pet-agent/{types.ts,shoppingApi.ts,recommendationPanel.ts}
frontend/src/features/pet-agent/components/{AgentFlow,BagPanel,BagRow,StockRows,CartReplacementOptions,ProductDialog}.tsx
frontend/src/features/pet-agent/hooks/{useProductConclusion,useShoppingTurn}.ts
frontend/src/entities/cart/useCart.ts
```

**Structure Decision**: 서버가 판정과 승인 유효성을 소유하고, 상품 창은 서버 결과를 표시하며, 장바구니 훅은 실제 적용 기록을 읽는다. 기존 순서와 책임을 재사용한다. 독립 상품 상세의 사이즈 API, 상품 검색, 프롬프트, 주문 검증은 변경 대상이 아니다.
