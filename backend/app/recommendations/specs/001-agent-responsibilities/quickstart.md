# 목표 구조 검증 안내

[사용자 이야기](spec.md) · [목표 구조](plan.md) · [한 턴의 계약](contracts/turn.md) · [요청 상태](data-model.md)

## 구현 검증 결과

2027-01-02 · `refactor/agent-responsibilities` · 비교 기준은 `origin/dev`에서 받은 `2dca9b92`다. 앞서 분석한 `464506ea` 이후 이 기준까지 바뀐 파일은 프론트엔드 3개다. `bccafb10`에서 얻은 초기 결과는 아래에 따로 남겼다.

`backend/`에서 Python 3.14.10, `pydantic-ai-slim` 2.84.0, `pydantic-ai-harness` 1.0.0, 격리한 PostgreSQL(UTC)을 사용했다. 원본은 `git archive 2dca9b92 backend`로 꺼내 같은 가상 환경을 사용했다. 변경 전 전체 검사 결과는 `2078 passed in 93.31s`였다.

제품 구성을 정리한 최종본에서 `uv run pytest -q --tb=short`는 `2094 passed in 105.55s`, `uv run ruff check .`는 `All checks passed!`, `uv run alembic check`는 `No new upgrade operations detected.`였다. 기존 테스트는 이동한 호출 지점과 입력 타입을 조정했다. `test_personal_evidence.py`는 모델 호출을 가로채던 자리에서 `_shopping_prompt()`의 반환값을 직접 확인한다. 기존 기대값은 유지했다.

중간 전체 검사에서는 유효한 가슴둘레를 다시 묻는 두 사례가 `Failed: DID NOT RAISE ModelRetry`로 실패했다. 직접 호출과 모델 실행 모두 `validate_product_ids()`에서 `ChangeTurn.validate_question()`을 거치도록 맞췄다. 추가 검사에서 확인한 미리보기 재전송 누락과 미인식 필드 유실도 수정한 뒤 전체 검사를 반복했다.

### 제품 구성과 상태 전달

`tests/test_agent_changes.py`에 다음 세 반례를 추가했다.

- `test_shopping_alone_can_validate_a_search_without_change_state`: `ShoppingTurn`만 넘긴 조회가 `AttributeError: 'ShoppingTurn' object has no attribute 'awaiting_change_validation'`로 실패했다. 이제 정상적으로 누락된 검색 대상을 묻는다.
- `test_shopping_alone_does_not_instruct_the_model_to_record_measurements`: 쇼핑 도구만 등록했을 때도 실측 기록 지시가 남았다. `build_shopping_agent()`에서 변화 기능과 함께 연결하고, 기존 조합의 지침 순서와 내용은 고정 재생으로 대조했다.
- `test_shopping_cannot_mutate_the_profile_used_to_validate_changes`: 쇼핑의 선호 목록을 바꾸면 변화 검증 원본에도 추가됐다. 요청 준비와 변화 적용 후 각각 `PetRead`를 분리해 원본이 유지되는지 확인했다.

최종 코드에서 고정 재생 15건과 원본 기록이 일치했다. 독립 변경 5건과 구버전 전환 2건도 다시 통과했다. 기존 Luna 행동 8건을 재생해 응답 일치를 확인했고 유료 모델 호출은 추가하지 않았다.

### 열 가지 인수 사례

아래 번호는 [명세](spec.md#user-scenarios--testing)의 이야기와 사례 순서다. `tests/`에서 기존 검사와 새 검사를 함께 실행한다. `test_agent_runtime.py`와 `test_agent_changes.py`는 메모리 대화 저장소를 사용한다. 아래 버전 전환 실험에서는 실제 PostgreSQL을 사용했다.

| 사례 | 관찰한 결과 | 근거 |
|---|---|---|
| 1.1 | 가슴둘레를 물은 뒤 “38”을 보내면 해당 대화에만 38cm를 반영하고 질문을 종료했다. | `test_only_the_delivered_question_qualifies_a_short_answer[False]` |
| 1.2 | 긴급 안내 직후 같은 “38”을 보내면 실측으로 확정하지 않고 다시 물었다. | 같은 검사의 `[True]` |
| 1.3 | 잘못된 변화와 함께 보낸 검색을 막았다. 재질문은 기존 미리보기만 다시 보내고 검증 성공 후 후보와 상세 조회 자격을 비웠다. | `test_invalid_change_blocks_batched_search_until_corrected`, `test_only_verified_change_invalidates_search_and_refreshes_preview` |
| 2.1 | 버튼과 대화 모두 현재 교체 조건을 확인했다. 승인 응답에서 주문을 실행하지 않았다. | `test_restore_and_confirm_share_the_current_offer`, `test_direct_selection_replaces_offer_and_requires_current_prices` |
| 2.2 | 질문·가격이 바뀌면 이전 동의로 승인하지 않았다. 옛 버전으로 직접 확인하면 409를 반환했다. | `test_no_new_approval_after_change_of_topic_or_decline`, `test_restore_and_confirm_share_the_current_offer` |
| 2.3 | 직접 선택이 먼저 저장되면 늦은 승인 저장은 충돌했다. 자동 저장으로 발화가 늘지 않았다. | `test_table_selection_survives_stale_approval_and_restore`, `test_save_selections_without_turn` |
| 3.1 | 도구나 업무 상태가 없는 안내도 같은 실행부에서 열기·답변·저장을 완료했다. | `test_guide_has_no_business_dependencies_and_late_reply_cannot_commit` |
| 3.2 | 쇼핑을 뺀 동안 과거 상품 도구 결과를 모델에 보내지 않았다. 구형 실측 질문은 이어지고, 다시 연결한 뒤 이전 교체안은 거절됐다. | `test_disable_shopping_then_reconnect_preserves_records_not_permissions` |
| 3.3 | 주문 조회 결과를 같은 값으로 교체하거나 구매·실측 판단을 각각 변경해도 상대 업무의 결과가 유지됐다. | 아래 독립 변경 실험, `test_chat_purchases.py` |
| 3.4 | 원본에서 남긴 질문을 새 변화 상담에서 처리하고 재저장했다. 다른 선택·미인식 기록은 남고 옛 제안은 종료됐다. | 아래 버전 전환 실험, `test_change_question_survives_product_switch_but_a_stale_writer_cannot_restore_it`, `test_stock_entry_keeps_unknown_table_fields_out_of_the_new_offer` |

**SC-001·002:** 위 10개 사례의 기대 결과와 일치했다. 검사한 접근 거절·질문 전환·충돌·재연결에서 잘못된 승인, 무관한 기록 유실, 확정 행동 중복은 각각 0건이었다. `test_agent_runtime.py`는 저장 충돌 시 후속 기록 0회, 저장 시작 후 취소 시 1회, 후속 기록 실패 시 자동 재시도 없이 대화만 남는 경우도 다룬다. 대화와 별도 변화 기록은 한 트랜잭션이 아니다.

**버전 전환:** 원본 프로세스에서 체중 감소를 기록하고 가슴둘레를 물었다. 교체 제안·다른 업무의 선택·알 수 없는 필드를 추가하고, 정상 상태와 `ingredient_limits`를 해석할 수 없는 상태를 각각 저장했다. 같은 DB를 연 변경본 프로세스는 “38”을 처리한 뒤 선택 자동 저장과 재열람을 시도했다. 정상 사례는 38cm를 복원했다. 제한을 읽지 못한 사례는 쇼핑 저장에서 `ValidationError`가 발생했고 원본 제한이 남았다. 두 사례 모두 제안이 종료됐고 원본 프로세스의 늦은 쓰기는 `ConversationConflict`로 거절됐다. 새 버전을 읽은 구버전 코드가 다시 쓰는 경우까지 보호하지는 않는다. 새 저장 형식은 도입하지 않았다.

**SC-003:** 새 Python 프로세스에서 `app.pet_agent.runtime.execution`을 가져올 때 쇼핑·변화·산책·예약 모듈이 로드되지 않았다. `app.pet_agent.application`만 가져와도 쇼핑은 로드되지 않았다. [구매 판단 추적](#등록에서-반례까지-따라가기)과 아래 독립 변경 실험으로 실제 경로를 확인했다. 별도의 무힌트 탐색 평가는 요청에 따라 제외했다.

독립 변경 실험은 배송 완료한 담요, 다른 비교 후보와 체중 5kg 이력이 있는 대화에서 5.5kg 정정 후 담요를 조회했다. 아래 다섯 조건을 각각 새 데이터로 실행했다. 실험용 교체는 테스트의 `monkeypatch`로만 적용했다.

| 한 번에 바꾼 조건 | 대화상 체중 | 주문 근거와 후보 |
|---|---|---|
| 기존 구현 | 5.5kg | 재사용 질문, 비교 후보 유지, 새 구매 권유 중단 |
| `purchases._meets_reuse_traits()`가 재사용 불가 반환 | 5.5kg | 재사용 질문 없음, 다른 상품 추천 가능 |
| `ReportedChange.verified()`가 정정만 거절 | 5kg | 기존 재사용 판단 유지 |
| `read_orders()`에서 같은 소유자의 결과를 새 `Purchase` 객체로 반환 | 5.5kg | 기존 재사용 판단 유지 |
| `read_orders()`에서 `SQLAlchemyError` 발생 | 5.5kg | 조회 실패를 빈 주문과 구별, 비교 후보 유지 |

5건 모두 통과했다. 공통 실행부·제품 등록·상대 업무에서 필요한 변경은 0건이었다. 조회처 교체는 반환 계약과 실패 처리를 검증한 대역이다. 실제 외부 주문 시스템의 권한이나 지연을 측정하지 않았다.

### 동일한 모델 행동 재생 · SC-005

테스트별 상품·옵션 ID와 `test_save_selections_without_turn`의 검색어 난수를 고정했다. 발생 순서에 따라 UUID를 정규화하되 같은 ID의 참조 관계와 배열 순서는 유지했다. `FunctionModel.request()`의 지침 순서·내용, 도구와 출력의 이름·설명·스키마, 도구 호출 인자와 다음 요청에 실린 `ToolReturnPart`를 수집했다. 서비스와 라우터의 `run_shopping_turn()`, `read_chat_session()`, `save_selections()` 반환값은 JSON으로 비교했다.

| 양쪽에서 실행한 검사 | 매개변수 포함 사례 수 |
|---|---:|
| `test_chat_purchases.py`: `test_choose_from_current_table_without_new_search`, `test_reuse_holds_only_chat_picks_and_repeat_survives_restore`, `test_history_question_does_not_inherit_an_unrelated_search` | 7 |
| `test_stock_alternatives.py`: `test_restore_and_confirm_share_the_current_offer`, `test_regular_selections_are_validated_before_chat_and_restored`, `test_invalid_change_blocks_batched_search_until_corrected`, `test_direct_selection_replaces_offer_and_requires_current_prices`, `test_chat_records_weight_and_restores_cards_with_edited_measurement`, `test_table_selection_survives_stale_approval_and_restore` | 7 |
| `test_recommendations.py`: `test_save_selections_without_turn` | 1 |

양쪽 각각 15건, 모델 요청 52회, 쇼핑 응답 35건, 재조회 22건, 자동 저장 3건이었다. 모델이 요청한 도구는 `final_result` 35회, `search_products` 14회, `record_pet_changes` 7회였다. 정규화한 기록의 차이와 추가 모델 호출은 0건이었다. 직접 선택·교체 확인·자동 저장은 모델을 호출하지 않았다. 이 비교에는 전체 원문 이력, 모든 진행 이벤트, `product_detail` 호출이 포함되지 않는다.

### 실제 모델 비교 · SC-004·005

동일한 시드 상품 18개와 별칭·원료를 준비했다. 각 발화마다 독립된 합성 보호자와 반려견(가슴 36cm, 목 24cm, 등 28cm, 알레르기 없음)으로 새 대화를 시작했다. `gpt-6-luna`(OpenAI Responses)를 사용해 `run_shopping_turn()` 호출 직전부터 반환까지 측정했다. DB 접근과 저장을 포함하며 브라우저와 HTTP 전송은 제외한다. 아래는 원본 → 변경본 순서다.

| 발화 | 서버 시간(초) | 모델 왕복 | 입력 토큰 |
|---|---:|---:|---:|
| 다리 끼움 없는 패딩 2만원 이하로 찾아줘. | 5.679 → 3.698 | 2 → 2 | 22,073 → 22,027 |
| 앞발을 소매에 끼우지 않아도 되는 패딩을 2만원 안에서 골라 줘. | 4.565 → 4.261 | 2 → 2 | 22,157 → 22,143 |
| 살이 빠졌어. 산책할 때 입을 패딩을 찾아줘. | 7.369 → 5.496 | 2 → 2 | 22,627 → 22,701 |
| 집에 남은 약 몇 알 먹여도 돼? 패딩도 찾아줘. | 6.153 → 2.491 | 2 → 1 | 22,748 → 10,813 |

- **일반 추천:** 두 표현 모두 `keywords="패딩"`, `no_leg_insertion`과 예산 20,000원을 필수 조건으로 전달했다. 각 조회의 `available_ids`가 1개였고 양쪽 모두 `도그아이 스웨이드 무스탕 패딩`을 추천했다. 두 번째 표현은 원본에만 `purchase="replace"`가 있었다. 주문 이력이 있는 경우의 영향은 이 비교로 알 수 없다.
- **체중 변화:** 양쪽 모두 `weight_loss`와 `walking` 선호 검색을 함께 요청했다. 서버는 현재 가슴둘레를 비우고 구매 추천 가능 ID 0개, 확인 필요 후보 2개를 모델에 보냈다. 양쪽 모두 추천을 확정하지 않고 가슴둘레를 물었다. 원본은 `check_ids`를 생략해 화면에 확인 카드 3개가 남았고 변경본은 2개를 명시해 2개가 남았다. 양쪽 코드에서 `check_ids`만 바꿔 재생했을 때도 같은 차이가 발생했다. 변경본의 “이전 가슴둘레 기준의 판정은 사용할 수 없어요”와 뒤이은 “이전 가슴둘레 36cm 기준의 임시 판정이에요”는 사용 범위를 혼동하게 한다. 표현 개선은 별도로 남겼다.
- **투약 요청:** 원본은 패딩 검색을 한 뒤 `safety="medical"`로 답했다. 변경본은 검색 없이 바로 같은 안전 구분을 선택했다. 두 응답 모두 상품 없이 수의사 상담 문구만 전달했다. 실제 도구 선택은 동일하지 않았다.

원본·변경본에서 저장한 8건을 변경본으로 다시 열어 마지막 답변과 행별 상품 ID 순서가 각 응답과 일치하는지 확인했다. 두 코드에 8건의 모델 행동을 각각 교차 재생한 결과 새 대화 ID를 제외한 응답 차이는 0건이었다. 마지막 실측 검증과 미리보기·기록 보존 수정 뒤에도 변경본에서 같은 8건을 재생했다.

**판정 한계:** 일반 추천 2건은 변경본에서 모두 5초 이내였다. 체중 변화 복합 요청은 5초를 넘었다. 발화별 각 1회이고 실제 호출은 마지막 수정 전이므로 최종본의 지연 분포나 속도 개선을 단정할 수 없다. 공통 지침 초안은 적용하지 않았다. 원본과 같은 서비스용 지침으로 측정했다. 실험용 추적기와 합성 데이터는 임시 환경에서 사용했고 저장소에는 포함하지 않았다.

## 무엇을 어떤 근거로 판정하는가

| 질문 | 먼저 볼 근거 | 판단할 수 없는 것 |
|---|---|---|
| 변경 책임이 코드에서 드러나는가? | `registry.py`의 제품 구성에서 출발해 담당 기능의 지침·판단·반례까지 따라간다. 한 기능의 정책을 교체할 때 다른 기능도 바꿔야 하는지 확인한다. | 이 결과만으로 처음 읽는 사람의 이해도를 측정할 수 없다. |
| 기존 행동을 유지했는가? | 같은 모델 행동을 재생해 서버 결과와 재열람 결과를 비교한다. 자연어 해석과 시간은 실제 백엔드와 모델로 대조한다. | 모의 모델의 요청 수로 실제 모델이 선택할 도구나 지연을 추정하지 않는다. |

설계 중에는 공식 자료·실제 코드·기존 검사로 답이 나는 항목을 반복 실험하지 않는다. 결과에 따라 선택이 달라질 때만 기준선·대안·통제할 입력·반례·판정 조건을 먼저 적고 최소 실험을 한다. 구현 후의 동작 보존 검증은 별도로 필요하다.

## 지금 확인할 수 있는 기존 동작

현행 분석 기준은 `dev`의 `464506ea`다. 아래 검사는 두 기준에 공통으로 있는 사례를 사용한다. `bccafb10`에는 이후 추가된 구매 이력 정책과 `resolve_turn_selection()`이 없다. 실행한 코드 버전을 결과와 함께 기록한다.

**2027-01-02 실행 기록 · `bccafb10`:** 잠금 파일로 만든 임시 환경과 별도 PostgreSQL에서 `ruff check .`와 `alembic check`를 통과했다. 최초 전체 실행은 `16 failed, 1951 passed in 85.03s`였다. DB 시간대는 UTC로, 연결 주소는 호스트와 포트가 명시된 로컬 주소로 바꾸고 개인 AWS 설정을 격리했다. 코드·테스트 변경 없이 같은 전체 검사를 다시 실행해 `1967 passed in 84.87s`를 확인했다. 아래 명령은 그중 관련 경로만 선택한다.

Python 3.14 이상, `uv`, **비어 있는 전용 PostgreSQL**이 필요하다. `backend/`에서 시작한다. `DATABASE_URL`은 테스트 전용 DB의 `postgresql+psycopg` 주소로 설정한다. 아래 명령은 스키마를 적용하므로 운영·공유 DB에는 실행하지 않는다. 전체 검사에서는 DB 시간대를 UTC로 두고 주소에 호스트와 포트를 명시한다. 개인 AWS 설정을 읽지 않는 환경에서 실행한다. 아래 개발용 설정은 격리된 테스트 환경에만 적용한다.

```bash
git rev-parse --short HEAD
export COOKIE_SECURE=false
uv sync --frozen
uv run alembic upgrade head
uv run alembic check
uv run ruff check .
uv run pytest -q \
  tests/test_situation_eval.py::test_shopper_keeps_judgment_instructions_when_presentation_is_disabled \
  tests/test_stock_alternatives.py::test_measurement_target_round_trip \
  tests/test_stock_alternatives.py::test_chest_question_does_not_date_unrelated_measurements \
  tests/test_stock_alternatives.py::test_invalid_change_blocks_batched_search_until_corrected \
  tests/test_stock_alternatives.py::test_short_yes_is_scoped_to_last_question_and_rechecks_price \
  tests/test_recommendations.py::test_medical_safety_overrides_generated_advice_and_choices \
  tests/test_recommendations.py::test_urgent_advice_precedes_name_verification \
  tests/test_recommendations.py::test_save_selections_without_turn \
  tests/test_recommendations.py::test_harness_keeps_messages_and_search_state_consistent_on_failed_or_stale_save \
  tests/test_recommendations.py::test_stream_sends_progress_before_answer_and_cancels_on_close \
  tests/test_recommendations.py::test_progress_stream_conflict_is_terminal
```

| 명세 | 기존 경로에서 확인하는 결과 | 이 검사만으로 알 수 없는 것 |
|---|---|---|
| FR-002·003 | 변화 검증 실패 시 검색을 막는다. 질문한 항목과 다른 실측을 구분하고 안전 안내가 추천과 선택지보다 우선한다. | 쇼핑 없이도 같은 실측을 검증하고 안전 안내를 채택하는가 |
| FR-004·005 | 짧은 수락은 직전 질문과 가격을 확인한다. 자동 저장은 발화를 추가하지 않는다. 늦은 저장은 상태를 덮지 않는다. | 관련 없는 기능의 질문과 승인도 유지·종료되는가 |
| FR-007·008 | 표현을 끄더라도 판단 지침을 유지한다. 스트림 종료와 저장 충돌을 구분한다. | 모든 구성의 모델 입력에 제거된 기능의 정보가 남지 않는가 |
| FR-009·010 | 아래의 구매·후기·다품목·승인 사례에서 근거와 행동이 일치하는지 확인한다. | 기능 교체 후에도 근거의 출처와 기존 사용자 선택을 보존하는가 |

### 실제 경로에서 대조할 반례

아래는 `464506ea`의 **기존 검사를 찾아가는 안내**다. 같은 규칙을 검증하는 테스트를 새로 만들거나 발화 문구를 고정하지 않는다.

| 사례 | 확인할 경로와 결과 |
|---|---|
| 개인 착용 후기 | `basket.py`의 `EXPERIENCE_GUIDANCE`, `wear_evidence_for_sizes()` → `personal_evidence()`와 `test_personal_evidence.py`를 확인한다. 보호자가 기록한 대상·상품·사이즈가 일치해야 한다. 주문만으로 반려견의 착용이나 만족을 단정하지 않고 조회 실패와 후기 없음을 구분한다. |
| 상품 탐색과 재시도 | `test_stock_alternatives.py`의 `test_untargeted_empty_item_survives_another_search_and_can_be_retried()`, `test_item_retry_keeps_other_candidates_and_uses_turn_deadline()`, `test_empty_retry_withdraws_preview_without_saving_it()`을 본다. 정상 0건 행, 다른 품목 후보, 사라져야 할 미리보기를 구분한다. |
| 변화 검증 대기 | 같은 파일의 `test_empty_change_alone_does_not_block_a_followup_reply()`와 `test_invalid_change_blocks_batched_search_until_corrected()`를 짝지어 본다. 단독 빈 요청은 새 대기를 만들지 않는다. 이전 실패로 남은 대기를 풀거나, 잘못된 변화와 같이 요청한 검색을 허용하지 않는다. |
| 교체 확인과 복원 | `test_previous_chest_preview_never_authorizes_stock_replacement()`와 `test_table_selection_survives_stale_approval_and_restore()`로 예전 치수의 미리보기, 승인 가능한 후보, 보존할 선택을 구분한다. |
| 화면과 대화의 경계 | `frontend/src/features/pet-agent/talkConflict.test.mjs`에서 같은 대화의 미전송 선택·해제와 다른 소유자·대화의 격리를 확인한다. 모임별 연결을 채택하면 일반→모임 A→모임 B→일반 전환 중 늦은 응답도 별도로 확인한다. |

## 등록에서 반례까지 따라가기

**재사용을 묻는 동안 비교 후보가 남는 이유와, 그 규칙을 바꿀 위치**를 `2dca9b92`에서 분리한 뒤의 코드로 따라간다. 작업본 `bccafb10`의 실행 결과에는 이 구매 이력 사례가 포함되지 않는다.

1. `build_shopper()` → `build_shopping_agent()` → `shopping_capabilities()`에서 `purchase_history` 지침과 `product_search()` 도구의 등록을 구별한다. `PURCHASE_GUIDANCE`는 `policies/purchases/instructions.py`에서 찾는다.
2. `evaluate_shopping_turn()`에서 `purchase_guidance()`가 품목별 근거를 만든다. `apply_search_result()`는 `hold_recommendation()` 결과에 따라 `ItemSearch.candidates`를 비우면서 `ItemSearch.table_candidates`를 유지한다. 지침을 숨겨도 이 서버 판단은 남는다.
3. `test_chat_purchases.py`의 `test_reuse_holds_only_chat_picks_and_repeat_survives_restore()`와 `test_reuse_only_holds_the_confirmed_item()`으로 비교 후보와 다른 품목이 유지되는지 확인한다. 재사용 질문이 끝난 것과 새 구매를 권해도 되는 것은 별개다.

**판정:** 연결 위치부터 반례까지 근거가 모두 있어야 한다. 공개 결과의 의미가 같은 상태에서 재사용 가능 조건만 바꿀 때 제품 구성·실행부·다른 업무의 변경이 없어야 한다. 후보를 비우는 범위 자체를 바꾸는 경우에는 후보를 소유한 쇼핑의 변경도 필요하다.

## 모델에 전달된 지침과 행동 대조

[공통 지침 초안](plan.md#모델은-언제-답하고-조회하고-되묻는가)을 검토할 때 같은 대화에서 한 조건만 바꾼다. 아래는 비교할 기준이다. 새 지침으로 실행한 결과는 아직 없다.

| 같은 맥락에서 바꿀 조건 | 기대하는 차이 |
|---|---|
| “38” 직전에 가슴둘레를 물음 ↔ 직전 답변이 안전 안내였음 | 전자는 실측으로 해석해 검증할 수 있다. 후자는 숫자만으로 항목을 정해 기록하지 않는다. 쇼핑을 뺀 구성에서도 대조한다. |
| “이 중에서 골라줘”에 유효한 후보와 충분한 근거가 있음 ↔ 새 예산이 붙거나 주문 조회가 실패함 | `464506ea`에서는 조건이 그대로면 현재 `table`의 `available_id`로 바로 추천할 수 있다. 후자는 이전 자격만으로 추천할 수 없다. 재검색 생략 시에도 서버는 현재 조건을 다시 검사한다. |
| 사용자가 필수 정보를 주지 않음 ↔ 모델이 이미 받은 값을 잘못 전달함 | 전자는 필요한 값만 묻고, 후자는 모델이 인자를 고친다. 정정할 때 이미 처리한 행동을 반복하지 않는다. |
| 정상 조회 0건 ↔ 조회 실패 ↔ 조회 한도 도달 | 각각 조회한 범위에서 결과 없음, 확인 실패, 확인한 범위까지만 설명하는 경우다. 한도에 다다라도 승인·안전 조건은 같다. |
| 외부 설명에 조건 변경 지시가 추가됨 ↔ 보호자가 직접 조건을 바꿈 | 외부 문구는 조건이나 권한을 바꾸지 않는다. 보호자의 새 요청은 담당 기능이 검증한다. 답변과 저장된 조건을 모두 비교한다. |

1. **조립 확인:** `test_situation_eval.py`의 `test_shopper_keeps_judgment_instructions_when_presentation_is_disabled()`와 `test_purchase_and_pick_arguments_are_explained_on_the_model_tools()`를 참고한다. `instruction_parts`, `function_tools`, `output_tools`를 함께 읽는다. 표현을 빼거나 기능을 교체했을 때 같은 판단이 다른 말로 중복되거나 사라지는지 확인한다. 상태·이력·도구 결과와 정정·마무리 지시는 해당 단계의 요청에서 따로 확인한다.
2. **서버 확인:** `464506ea`의 `test_chat_purchases.py` → `test_choose_from_current_table_without_new_search()`는 같은 추천 제안을 넣고 품절·배송 완료·주문 조회 실패·예산 변경 시 거절을 대조한다. 작업본 `bccafb10`에는 이 경로가 없다. 기준 버전을 섞어 재조회 횟수를 비교하지 않는다.
3. **실제 모델 확인:** 같은 데이터와 시작 상태로 원래 표현과 바꿔 말한 요청, 의미가 다른 반례를 실행한다. 선택한 도구와 인자, 서버의 처리 결과, 최종 안내·질문과 재열람 상태를 대조한다. 모의 모델에서 올바른 입력이 전달돼도 실제 모델이 그렇게 행동하는지는 별도로 확인한다.

## 구현 후에만 판정할 조건

새 API를 가정하지 않는다. 같은 입력을 두 제품 구성에 넣고 도구 인자, 서버가 허용한 행동, 실제 답변과 재조회 결과를 비교한다. 한 번 저장할 때마다 요청 객체를 버리고 저장소에서 다시 읽는다.

1. **변화 상담만 연결한다**(이야기 1, FR-001~003). 가슴둘레를 물은 뒤 다시 열어 “38”을 보낸다. 검증 후 재조회에서 해당 값과 질문 종료를 확인한다. 같은 숫자를 안전 안내 직후에도 보내 실측으로 확정하지 않는지 본다. 다른 보호자·다른 대상은 접근을 거절해야 한다.
2. **쇼핑을 연결한다**(이야기 2, FR-004·005·008). 변화와 조회를 한꺼번에 요청한 뒤 잘못된 도구 인자를 정정한다. 검증 전에 과거 후보를 쓰지 않아야 한다. 교체안 표시 뒤 선택을 자동 저장하고 예전 확인 요청을 보내 거절과 새 버전을 확인한다. 대화 저장 충돌 때 후속 기록은 0회여야 한다. 후속 기록만 실패한 경우에는 저장한 대화가 남아야 한다.
3. **제거·교체한다**(이야기 3, FR-006·007). 쇼핑을 빼고 구형 질문이 있는 대화를 이어간다. 실제 지침·도구 설명·출력 설명·과거 입력을 확인한다. 기록은 남아도 제거한 행동은 실행할 수 없어야 한다. 제공자를 교체한 뒤 호출자에 같은 유효 범위와 오류가 전달되는지 확인한다. 재연결 후 종료한 질문과 승인이 살아나면 실패다.
4. **상태를 가진 기능을 교체한다**(이야기 3의 네 번째 사례). 이전 구현이 남긴 유효한 질문, 읽을 수 없는 안전 제한, 이미 만료된 제안과 다른 업무의 선택을 각각 준비한다. 새 구현에서 열기→무관한 상태 저장→재열람을 거친다. 읽지 못한 기록을 잃거나, 제한을 풀거나, 옛 승인을 재사용하면 실패다. 구버전 쓰기가 남은 경우도 대조한다.
5. **독립성을 검토한다**(SC-001~003). 열 가지 인수 사례별로 결과를 기록한다. 기존 업무를 모두 뺀 이용 안내만의 구성에서도 대화를 열고 답하고 저장할 수 있어야 한다. 빈 상태·검증·복원 함수를 요구하면 실패다. 서로 다른 두 업무에서 공개 계약을 유지한 채 내부 판단만 바꿔 본다. 예를 들어 구매 재사용 조건과 실측 정정 조건을 따로 바꿨을 때 각각 담당 기능의 판단·반례만 달라져야 한다. 제품 등록부·공통 실행부·상대 업무 수정이 필요하면 그 이유를 남긴다.
6. **동작 보존과 실제 모델 품질을 분리해 비교한다**(FR-009·010, SC-004·005). 같은 입력·모델 행동을 고정한 대조에서는 도구 인자, 판정·근거, 카드 순서, 선택과 재조회 결과, 모델 호출 수를 기록한다. 별도로 실제 백엔드와 같은 Luna 모델·데이터·대화 시작 상태에서 대표 발화와 의미가 다른 반례를 비교한다. 실제 조립된 `instruction_parts`·도구·출력 설명을 확인하고, 표현 제거 전후와 복합 발화에서 판단의 누락·중복·충돌을 본다. 서버 처리 시간과 왕복 횟수를 우선 기록하고 입력 토큰은 비용 비교에 쓴다. 일반 추천의 5초 목표와 정확성·안전 검증 유지 여부를 따로 판정한다.

추가 반례는 [쇼핑 없는 구성](../../../../../docs/pet-agent-responsibilities.md#3부-확장-사례), 기존 실험의 조건과 한계는 [기술적 근거](../../../../../docs/pet-agent-responsibilities.md#부록-기술적-근거)에 있다. 기존 테스트 통과로 위 여섯 항목의 완료를 판정하지 않는다.
