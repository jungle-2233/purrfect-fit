# 요구와 근거가 유지되는 범위

[설계안](plan.md) · [최종 검증](contracts/selection.md)

## 현재 보존되는 정보

| 현재 표현 | 역할 | 주의할 경계 |
| --- | --- | --- |
| [`SearchRequest`](../../policies/search_conditions/scope.py) | `SearchRequest.target`은 품목 귀속, `SearchRequest.keywords`는 상품 종류·브랜드 검색 표현 | 둘 다 `SearchRequest.requirements()` 결과에서 빠진다. 품목 귀속은 별도로 확인한다. |
| `UserRequirements` · `RequestedCondition` | `UserRequirements.conditions`에서 `RequestedCondition.kind`, `RequestedCondition.value`, `RequestedCondition.priority`, `RequestedCondition.negated`, `RequestedCondition.independent_of_allergy`를 비교 | `RequestedCondition.label`은 비교에서 제거된다. 값이 비어 있고 설명만 다르면 다른 조건을 구별하기 어렵다. `UserRequirements.confirm_override`, `UserRequirements.replace_ingredients`는 이번 행동을 나타낸다. |
| `SearchState` · `SearchScope` | `SearchState.pending_conditions`는 질문 중인 조건, `SearchState.pending_override`는 승인 대기 범위, `SearchState.unresolved_constraint`는 차단 사유 | `SearchScope.exploration_query`, `SearchScope.exploration_tags`는 저장에서 빠진다. |
| [`ItemSearch`](../../turn_state.py) | `ItemSearch.requirements`는 재검색 기준, `ItemSearch.state`는 적용 상태, `ItemSearch.saved_key`는 기존 품목 키 | `ItemSearch.answer`는 최근 응답이다. `ItemSearch.candidates`는 이번 턴의 권유 가능 후보, `ItemSearch.table_candidates`는 표에서 비교할 후보다. 최근 응답만으로 누적 후보의 모든 근거를 복원할 수 없다. |
| [`ShoppingTable`](../../policies/shopping_table/rows.py) | `ShoppingTable.searches`에 품목별 범위, `ShoppingTable.candidates`에 후보 ID, `ShoppingTable.selected`에 직접 선택 ID | `remember_item_search()`가 대화 추천을 앞으로 정렬한다. [`turn_metadata()`](../../io/chat_store.py)가 검색 상태와 표를 남긴다. 새 조건과 판정의 영속화 계약은 없다. |

## 제안하는 의미와 소유권

아래 항목은 필요한 정보의 의미다. 필드명·저장 위치·응답 형식은 아직 고정하지 않는다.

| 정보 | 필요한 구분 | 변경 주체 |
| --- | --- | --- |
| 유효한 요구 | 어느 품목, 무엇을, 필수인지 선호인지, 포함·제외, 수량·배치·측정 대상·단위·방향·목표 | `search_conditions/`가 정정·철회·상속을 적용한다. 모델의 제안식이 원래 목표를 덮어쓸 수 없다. |
| 상품 사실 | 품목·상품·필요한 옵션, 자료 출처와 공개 범위, 잘림 여부, 조회 성공 여부 | 조회·공개 경로가 사실을 제공한다. 평가 정책은 해당 사실을 쓸 수 있는지 판단한다. |
| 모델의 검사 선택 | 현재 품목에서 확인할 조건과 검사 종류 | 첫 검색의 `FeatureCriterion.check` 또는 조회 후 [검사 도구](contracts/selection.md#전용-정책이-없는-상품군의-검사-선택)로 고른다. 서버는 최초 조건에 적용할 수 있는지 확인하고 실행·결과 재사용을 결정한다. |
| 조건별 결과 | 충족·불충족·근거 부족, 근거 참조, 유효 범위. 실행 실패는 별도 구분 | 구매 조건 평가 정책이 근거 선택·결과·정정 가능성·폐기를 관리한다. |
| 최종 선택 | 현재 자격, 품목별 귀속, 답변 순서 | `recommendation_selection/`이 검증한다. 저장된 선택과 이번 권유는 구분한다. |

`EvaluationRequest.purchase_conditions`가 기존 정책에 전달할 조건과 재검색 기준을 만든다. 기존 조건의 적용과 동의가 끝난 후에만 `EvaluationRequest.candidate_filters()`가 추가 검사에만 쓰는 포함 요구를 분리한다. `SearchScope._review_tags`는 현재 탐색용 사본에만 설정한다. 저장 직전의 표와 다시 연 표에는 임시 특징이나 검사 선택권이 남지 않는다. 기피 동의를 기다릴 때는 기존 `SearchState.pending_override`에 동의할 범위를 보존한다.

`PublishedProduct.feature_results`는 해당 품목의 공개 상품 한 버전에만 속한다. 포함 검사에 한해 같은 `subject`와 `expected`의 결과를 재사용한다. `PurchaseEvaluation.replace_search()`와 `replace_detail()`은 새 공개 자료에 이전 검사 결과를 복사하지 않는다. `invalidate()`가 공개 자료를 비우면 결과도 함께 폐기된다. 원료 사전을 기다리는 중 대상이 바뀌면 이전 결과를 모델에 반환하지 않는다.

## 요구 해석과 평가의 기준

1. **독립 정답**: 평가자가 원래 발화에서 품목·조건·필수 여부·수량·단위·비교 방향·대상을 먼저 표시한다. 이 정보는 채점에만 쓰며 실행 중인 모델이나 추천 정책에 전달하지 않는다.
2. **처음 수용한 요구**: 서버는 첫 유효한 구조화 요청을 현재 제한에 대조해 품목에 귀속시킨다. 이때 확정되는 것은 이번 평가의 기준이다. 최초 해석의 정확성은 별도 측정한다. 조회 후 검사할 필수 조건은 검색 범위에 표현되지 않아도 남긴다. 안내용 `label`만으로 두 조건의 동일성을 결정하지 않는다.
3. **후속 제안**: 최초 요구와 공개된 사실을 참조한다. 제안은 수량·목표·방향을 다시 정할 수 없다. 품목에 속하지 않는 참조나 중복을 거절한다. 필수 조건 누락 여부는 모델이 보낸 제안 개수가 아니라 서버가 유지한 요구 전체로 판단한다.
4. **서버 판정**: 조건마다 제안·참조 근거와 결과를 구별한다. 현재 품목의 입력이 달라지면 해당 판정을 폐기한다. 최종 선택을 검사한 사실만으로 영구 권한이 생기지 않는다.

예를 들어 원문이 ‘80cm 초과’인데 첫 요청부터 ‘이상’이면 **최초 해석 오류**다. 첫 요청이 ‘초과’이고 제안만 ‘이상’이면 서버가 거절할 **제안 오류**다. ‘초과’를 유지한 채 80cm를 통과시키면 **계산 오류**다. 첫 단계의 오해를 찾으려고 서버가 발화를 문자열 규칙으로 다시 읽지 않는다.

## 변화에 따른 처리

- **같은 턴의 재검색**: 탐색 표현만 바꾼다. 완료된 조회에서 적용 범위가 바뀌면 기존 `apply_search_result()`의 후보 갱신 규칙을 따른다. 남은 후보도 유효한 근거가 없으면 이전 판단을 사용하지 않는다. 늦거나 실패한 조회는 새 성공 결과를 만들지 않는다.
- **조건 정정·철회**: 같은 턴에서 생략한 조건은 유지하고 변경·철회 시도는 거절한다. 다음 발화에서는 지정한 품목의 대상 조건이 하나로 확인될 때만 바꾼다. 대상을 특정할 수 없으면 기존 요구를 유지한다. 폭 기준을 정정하면 이전 결론을 폐기하고, 폭만 철회하면 그 조건으로 탈락했던 후보도 남은 요구와 안전 제한으로 다시 평가한다. 후보 복구는 자동 통과가 아니다.
- **F의 정정 시험**: 첫 요청의 품목별 `PurchaseEvaluation`과 검색 범위를 격리된 다음 요청의 `ShoppingTurn.previous_evaluations`와 `ShoppingTurn.saved_scopes`에 제공한다. `EvaluationRequest.target`과 `measurement_change.key`로 대상을 한 개로 좁힌다. 정정은 단위·비교 방향·목표만 교체하고, `withdraw=true`는 측정 기준을 지우되 `RemainingQuantity`에 구매 수량과 총예산을 남긴다. 새 `PurchaseEvaluation`은 이전 공개 자료나 추천 자격을 이어받지 않는다. 저장·재조회로 요구를 복원하는 능력은 검증하지 않는다.
- **다품목**: 같은 상품도 품목마다 요구와 결론이 다를 수 있다. [`_shared_limits()`](../../policies/search_conditions/items.py)가 유지하는 구매 제외 원료는 대화에서 공유한다. 프로필 알레르기와 별도 제외 요청은 해제 조건이 다르다.
- **프로필·옵션·상세 자료 변경**: `share_verified_profile()`이 검증한 사본을 전달하고 [`refresh_after_change()`](../../policies/pet_changes/application.py)가 후보와 상세 조회 자격을 갱신한다. 이 경로와 `ShoppingTools.product_detail()`은 바뀐 사실을 평가 정책에 알린다. 정책은 이전 입력에 의존한 근거와 결론을 함께 폐기한다. 처음에는 해당 품목 전체를 재판정해도 된다. 계산과 근거 해석 모두 이 처리를 공유한다.
- **후보가 모두 사라진 경우**: 후보와 평가 결과를 비워도 해당 품목의 유효한 요구는 남는다. 이번 응답에서 [본문을 제한할지](contracts/selection.md#본문과-복구)는 유지 중인 필수 조건으로 결정한다. 정정·철회로 마지막 추가 필수 조건이 해제되면 기존 응답 규칙을 따른다.
- **복원**: 저장된 후보 ID는 상한이다. 빈 범위를 전체 검색으로 확대하지 않는다. 기존 기록·선택·미인식 필드를 보존하고 종료된 승인을 되살리지 않는다. 새 조건의 복원 방식은 D3의 결정 전까지 변경하지 않는다.

## 표와 추천의 전달 경계

R에서 [`remember_item_search()`](../../policies/shopping_table/restoration.py#L217)는 품목의 범위와 표 후보를 받아 검증된 대화 추천만 앞으로 옮긴다. [`ShoppingTable.remember_search()`](../../policies/shopping_table/rows.py#L35)는 해당 행에 범위와 후보를 남기고 기존 선택과 미리보기 보존 규칙을 적용한다. 추천 순서가 바뀌어도 보호자의 선택을 새로 만들지 않는다.

F에서 추가 검토로만 발견한 상품은 `apply_search_result()`에서 `ItemSearch.candidates`와 `ItemSearch.table_candidates` 양쪽에 새로 넣지 않는다. `publish_table_preview()`의 미리보기와 `remember_item_search()`가 저장할 표에도 이 상품을 추가하지 않는다.

평가를 통과하면 이번 대화 답변에서만 권할 수 있다. 통과 자체로 `available_ids`나 다음 발화의 추천 권한을 늘리지 않는다. 기존 표에 같은 상품이 있었다면 기존 판정·순서·직접 선택 보존 규칙을 따른다. 그 상품이 표에 있다는 사실로 새 요구를 입증할 수 없다. 미리보기, 최종 표, 저장 후 다시 연 표에서 이 두 경우를 나눠 확인한다. 운영에서의 노출과 복원은 D2·D3에서 결정한다.
