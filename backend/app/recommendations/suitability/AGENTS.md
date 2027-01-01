# 상품 적합성 판정과 분업 지침

코드 경로는 이 폴더 기준이다. 테스트는 `backend/tests/suitability/`에서 같은 역할의 경로를 찾는다. 검색·대화 상태·최종 선택은 [추천 모듈 지침](../AGENTS.md)을 따른다.

**아키텍처 패턴:** 컴파일러가 중간 표현을 공유하듯, `categories/`의 상품군 정책과 `checks/`의 공통 검사는 `contracts.py`의 타입을 공유한다. 상품군별 판단에는 전략 패턴을 적용한다. `categories/registry.py`의 `policy_for()`가 `CategoryPolicy`를 선택하므로 `evaluator.py`에 상품군별 분기를 추가하지 않는다.

## 상품별 판정을 바꿀 때

- **상품군 정책** — `categories/registry.py`의 `policy_for()`는 세부 유형인 `_PRODUCT_TYPES`를 먼저 확인하고 판매 카테고리별 `POLICIES`를 찾는다. 전용 치수 정책이 없으면 `../ports.py`의 `judge_size_via_service()`가 `categories/defaults.py`를 사용한다.
  - `categories/clothing.py`의 `judge_size()`는 신발 등 수동 확인 대상을 구분한다. `allows_boundary()`는 여유가 큰 경우의 추천 허용 여부, `preference_checks()`는 기피 특징, `home_preference_evidence()`는 홈 전용 근거를 맡는다.
  - `categories/harness.py`의 `judge_size()`는 단독 하네스에 권장 몸 치수 비교를 적용한다. 중첩 해석만 바꾸려면 `compare_body_ranges()`에 전달하는 `body_range_result()`를 하네스 전용 해석 함수로 교체하고 목줄 결과를 대조한다.
  - `categories/snack.py`의 `inspect()`는 요청과 등록 태그를 대조한다. `backend/tests/suitability/categories/test_snack.py`에서 사료와 구분되는지, 원료 충돌 시 급여 목적이 노출되지 않는지 확인한다.
- **공유 계약** — `contracts.py`의 `ProductRecord`, `SizeOptions`가 입력이고 `SizeResult`, `AllergyResult`, `CategoryEvidence`가 판정과 근거를 전달한다. `CategoryPolicy`는 유형별 동작을 연결한다.
- **검사** — `checks/garment.py`와 `checks/body_range.py`는 `app.size_verdicts`를 재사용한다. `checks/profile.py`는 이전 실측 적용, `checks/stock.py`는 옵션 재고, `checks/ingredients.py`는 `app.snack_verdicts`와 요청 원료 대조, `checks/traits.py`는 특징 일치를 맡는다.

`evaluator.py`의 `_evaluate_single_product()`는 `../ports.py`를 통해 치수·원료·후기·구매 결과를 받고 유형별 근거를 합친다. 원료 충돌·상품 품절 등 제외가 우선하며 추가 추천 근거는 추천 가능·확인 필요 목록에만 붙인다. 치수·원료 판정 예외는 쇼핑 대화에서는 전파하고 카탈로그에서는 `unknown`으로 처리한다. `evaluate_products()`가 분류별로 정렬한 뒤 검색 진입점에서 요청별 우선순위를 적용한다.

## 상품군별로 분업할 때

1. **시작 전** — 위 목록에서 맡은 상품 유형과 테스트를 정한다. 각자 별도 브랜치·워크트리에서 작업하고, 바뀌어야 할 사례 하나와 그대로여야 할 다른 유형의 사례 하나를 공유한다. `outdoor` 전체처럼 판매 카테고리만으로 담당 범위를 정하지 않는다.
2. **상품군 담당자** — `categories/`에서 검사 선택과 누락·경계의 해석을 관리한다. 기존 계약 안에서 새 유형은 정책 파일과 `categories/registry.py` 등록만으로 연결한다. 혼합 검색에서 기피 코드 해석과 다른 유형의 순위도 확인한다.
3. **검사 담당자** — 새 비교 방법은 `checks/`와 이를 사용하는 정책에만 추가한다. 공통 실행 담당자는 `evaluator.py`와 `../ports.py` 연결을 관리한다. 상품군별 근거로 알레르기·재고·예산 제한을 해제하지 않는다. 검색 조건·대화 상태·최종 선택은 기존 담당 모듈에 둔다.
4. **같은 파일을 바꿔야 할 때** — 새 유형 연결, `SizeResult`·`AllergyResult` 변경, `../policies/product_suitability.py`의 `SUITABILITY_GUIDANCE` 수정은 먼저 영향받는 유형과 호출부를 공유한다. 공통 변경은 한 사람이 맡고 나머지는 합의한 입력·결과에 맞춰 작업한다. 미확정 데이터 계약은 최상위 `AGENTS.md`의 승인 절차를 따른다.
5. **통합 전** — 변경 파일 목록과 유형별 테스트 결과를 공유한다. 공통부를 바꾸면 모든 사용 유형에서 분류·근거·순서·선택을 대조한다. Git 충돌이 없어도 이 검증은 필요하다. 충돌이 생기면 양쪽 변경 의도를 보여 주고 확인받은 뒤 해결한다.
