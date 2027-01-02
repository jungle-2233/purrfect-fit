# 검증 안내와 재개 절차

**현재 기록**: 2027-01-02 · [구매 조건과 검사 시점 비교](#구매-조건과-검사-시점-비교)에서 기존 정책 적용과 모델 요청 수를 확인했다. [기존 검사 연결 제안](#검증용-구성의-비교-결과)과 [계산 단독 검증](#계산-단독-검증)은 이전 실험 기록이다. 여러 자료의 의미 해석, 실제 모델 측정과 운영 전환은 제외했다.

## 다시 시작할 때

1. [명세 첫 부분](spec.md#이어서-읽을-때)과 [승인 범위](plan.md#승인-범위)를 읽는다. `git status --short --branch`와 `git rev-parse HEAD`로 기준 `5c1e9fed` 이후의 차이만 확인한다.
2. 추천 모듈 루트는 `backend/app/recommendations/`다. Spec Kit의 로컬 `.specify/feature.json`은 Git에서 제외된다. 새 워크트리에서는 같은 모듈의 설정이 있는지 확인하고 `SPECIFY_FEATURE_DIRECTORY=specs/002-requirement-evaluation`로 기존 명세를 지정한다. 새 번호를 발급하지 않는다.
3. 구조 승인 전에는 설계만 진행한다. 구현·유료 실험·운영 적용 범위를 구분해 기록한다. 합의 내용은 [명세](spec.md)와 [계약](contracts/selection.md)에 함께 반영한다.

## R · 구현 승인 후 첫 확인

기준은 `5c1e9fed3ad979f80e9c0d668f57464e10f53980`이다. `backend/`에서 `uv sync --frozen --offline`으로 Python 3.14.10, `pydantic-ai-slim` 2.84.0, `pydantic-ai-harness` 1.0.0을 준비했다. 별도 PostgreSQL 18.7 클러스터에서 TCP를 끄고 전용 소켓으로 `shopping`과 `related` DB를 만들었다. 두 DB의 실제 데이터 디렉터리와 Alembic 버전 `ab569d70c601`을 대조했다.

[테스트 설정](../../../../tests/conftest.py)은 앱의 DB 연결을 사용한다. 아래 검사마다 환경을 비운 뒤 전용 `DATABASE_URL`과 `COOKIE_SECURE=false`를 지정했다. 외부 연결을 막고 pytest 수집 전에 `pydantic_ai.models.ALLOW_MODEL_REQUESTS = False`를 설정했다. 기존 모델과 확정된 추천·구매·원료 계약만 사용한다.

```bash
uv run pytest -q tests/test_recommendations.py -k 'shopping_requirements or extra_discovery or selection_keeps_item or situation_search_never_drops_unsupported_condition or repeat_search_cannot_reset_requirements'
uv run pytest -q tests/test_review_candidate_ranking.py tests/test_chat_purchases.py tests/test_agent_changes.py tests/test_agent_runtime.py
```

- 가장 먼저 기존 원료·제외 특징의 검사 순서와 사전 조회, 미지원 조건 차단을 변경 전후 대조한다. 기존 기대값을 새 동작에 맞춰 수정하지 않는다.
- 이후 같은 입력으로 검색 출처, 상품군 판단, 구매 조건 평가를 한 번에 하나씩 변경한다. 공통 실행부에서 방법별 내부 상태를 읽거나 초기화하는지 코드 차이도 검토한다. 통과한 결과만으로 책임 분리를 판정하지 않는다.
- 같은 조건의 재검색, 후보 철회, 빈 복원 범위, 후기 순위 적용·조회 장애, 재사용 질문, 변화 검증 중 상세 요청, 직접 선택과 승인 충돌을 확인한다. 완료 전 [백엔드 검사](../../../../AGENTS.md)를 따른다.

### 변경 전 결과

- `shopping`: 첫 명령 7개 통과. 필수 원료가 없으면 원료 사유로 먼저 중단하고, 통과 뒤 제외 특징으로 후보가 사라지면 제외 사유를 반환했다. 원료 조건이 없을 때 별칭을 읽지 않았다. 추가 출처·빈 복원 범위·미지원 조건·재검색 변경 거절·최종 선택을 확인했다.
- `related`: 두 번째 명령 47개 통과. 후기 순위와 공개 범위, 주문 조회 실패와 재사용 대기, 변화 검증과 저장 충돌을 포함한다.
- 두 실행에서 차단 설정을 위해 pytest보다 먼저 모듈을 가져와 `PytestAssertRewriteWarning: Module already imported so cannot be rewritten; anyio`가 각각 한 번 발생했다.
- `tests/test_recommendations.py`와 `tests/test_stock_alternatives.py` 전체 383개 통과. 기존 검사에서 품절 시 자격 철회, 검색어 교체, 대화 재조회, 빈 품목 유지, 품목별 추천 순서와 직접 선택을 확인했다.
- 추가한 `test_snack_requirements_survive_retry_and_another_items_budget_change`도 구현 변경 전에 통과했다. 실제 DB와 `ShoppingTools.search_products()`를 사용했다. 육포 0건 후 큐브를 찾으면 연어 훈련용 상품만 추천 가능하고 닭 혼합 상품은 제외됐다. 다음 요청에서 하네스에 1만 원 상한을 적용해도 간식의 조건·후보·직접 선택이 남았다. 이 검사는 표를 메모리에서 이어받는다. 저장 후 재조회는 기존 검사에서 별도로 확인했다.
- 변경 전 구조 검사에서는 `validate_search_args()`가 교체한 검색어를, `_search_one()`이 차단·필수 원료·품목 이름을 직접 해석했다. 공개 후보를 근거 조회, 자격 갱신, 도구 반환, 상세 접근 때 각각 다시 계산했다. `evaluate_shopping_turn()`에는 이미 검사 종류별 분기가 없었다.

### 리팩터링 중 확인

- `SearchRequest.validate_retry()`와 `_start_item_search()` 적용 후 재검색·품목 상속 관련 48개 통과. 생략한 조건, 바뀐 설명, 교체한 단어의 재도입과 한 품목의 예산 변경을 대조했다.
- `evaluate_requirements()`에서 원료와 제외 특징의 검사를 분리하고 `evaluate_shopping_turn()`에서 구매 이력 안내에 줄 원래 상품을 명시했다. 첫 검사 7개 재통과, 정책 폴더 Ruff 통과.
- `history_scope()`·`retry_scope()`·`prepare_item_scope()`·`apply_verified_scope()`를 연결한 뒤 검색·승인 대기 등 175개, 구매·변화 검증 43개 통과. `SearchArgumentError`를 `ModelRetry`로 바꾸는 범위는 기존처럼 인자 준비 단계에 한정했다.
- `TurnDraft.visible_recommendations`로 이번 조회의 공개 순서를 공유한 뒤 표·상세·재검색 등 67개와 연관 검사 47개 통과. 재검색은 새 `TurnDraft`를 만들고, `ItemSearch.candidates`의 누적·철회와 `ItemSearch.table_candidates`의 전체 비교 범위는 구분한다. `remember_item_search()`와 `ShoppingTable.remember_search()`의 기존 순서와 선택 보존 규칙은 그대로 사용했다.

### 동작 보존과 독립 변경 검증

2027-01-02 · `5c1e9fed`와 변경본에서 같은 입력을 다섯 번씩 재생했다. 기준 코드만 별도 Python 프로세스에서 `git show`로 읽어 비교했다. 다른 워크트리를 사용하거나 작업 파일을 되돌리지 않았다. 아래 교체는 임시 검사 안에서만 적용했다.

**입력**: 닭 알레르기가 있는 반려견에게 “연어가 든 훈련용 큐브 간식”을 요청했다. `FunctionModel`로 `category="snack"`, `query="큐브"`, 필수 `ingredient="연어"`와 `product_tag="training_treat"`를 전달했다. 상품은 같은 가격·재고에 훈련용 태그가 있고, 하나는 연어만, 하나는 연어와 닭을 포함한다. `run_shopping_turn()`부터 `read_chat_session()`까지 실제 DB로 실행했다.

1. **기본**: 연어 큐브 1개 추천, 닭 혼합 큐브 1개 제외. 직접 선택은 비어 있었다.
2. **탐색 경로만 교체**: `find_candidates()`의 일반 탐색 점수 결과를 비우고 같은 두 ID를 `additional_ids`로 제공했다. 일반 탐색 결과 0건과 추가 출처 2건을 확인했다. 기본과 도구 응답·최종 답변·표가 일치했다.
3. **상품군 판정만 교체**: `registry.POLICIES`에서 간식의 `inspect`만 제거했다. `verified_feeding_purpose`가 사라지고 추천·제외 대상과 저장된 표는 유지됐다.
4. **구매 검사만 교체**: `requirement_evaluation`의 `has_required_ingredients()`가 원료를 확인하지 못한 경우를 주입했다. 두 상품 모두 상품군 판정 전에 멈췄다. 추천과 제외는 각각 0건, `blocked_by_reason`은 “요청한 원료가 확인된 상품이 없어요.”였다.
5. **원상 복귀**: 교체를 모두 해제하자 기본 결과와 다시 일치했다.

`session_id`를 빼고 매 실행 새로 생성한 반려견과 두 상품의 UUID를 역할별로 대응시켜 도구 응답, 최종 응답, 저장된 `table`과 다시 읽은 표를 대조했다. **5개 중 차이 0개**였다. 이 다섯 건은 한 입력의 변형이며 자연어 해석의 정확도를 측정하지 않는다.

**변경 범위**: 각 교체에 다른 두 정책과 `pet_agent/runtime/`의 소스 수정은 필요하지 않았다. 기존 `args_validator`에서 재검색 허용 여부를, 출력 검증과 최종 조립에서 `resolve_turn_selection()`으로 최신 자격을 확인한다. 도구·출력 형식과 재시도 한도는 유지했다. 조회 전에 거절하는 조건과 승인 대기는 `search_conditions/`가 관리한다. 조회 중 예외와 시간 제한은 실행부가 처리하며, 완료된 결과만 `apply_search_result()`가 반영한다. 구조 재검사에서도 `_search_one()`의 조건별 필드 해석과 도구 반환·상세 접근의 후보 재선정이 사라졌다.

### 백엔드 전체 검사 환경

첫 실행은 2,150개 통과, 16개 실패였다. 실패 항목을 포함한 18개를 기준 커밋의 추천 코드로 다시 검사해 동일한 16개가 실패한 것을 확인했다. 아래는 원인별 원문 예시다.

```text
AssertionError: assert '2027-01-02T1....883540+09:00' == '2027-01-02T06:27:33.883540Z'
botocore.exceptions.MissingDependencyException: Missing Dependency: Using the login credential provider requires an additional dependency. You will need to pip install "botocore[crt]" before proceeding.
demo: error: 공유 DB 대상 불일치 또는 지원하지 않는 연결 설정입니다.
```

상담·예약·판매자 후기 12개는 DB의 `Asia/Seoul`과 UTC 표현이 달랐다. Bedrock 구성 3개는 사용자 홈의 AWS 설정을 읽었다. 데모 CLI 1개는 호스트 없이 소켓을 쿼리에 지정한 URL을 거절했다. 임시 DB 시간대를 UTC로 맞추고 인증이 필요한 `127.0.0.1`에만 TCP를 열었다. `AWS_CONFIG_FILE`·`AWS_SHARED_CREDENTIALS_FILE`은 `/dev/null`로 지정하고 `AWS_EC2_METADATA_DISABLED=true`를 유지했다. 외부 호출 차단을 pytest 초기 훅으로 옮겨 `anyio` 경고도 해소했다. 제품 코드·기존 기대값·패키지 변경 없이 해당 18개가 통과했다.

### 최종 결과

- 외부 모델 호출을 차단한 전체 `uv run --frozen pytest`에서 **2,166개 통과, 실패 0개**(96초). 앞서 대조한 두 파일의 기존 383개와 추가 1개, 연관 47개가 포함된다. 첫 검사 7개는 383개에 포함된다.
- `uv run --frozen ruff check .`: `All checks passed!` · `uv run --frozen alembic check`: `No new upgrade operations detected.` · `git diff --check` 통과.
- `SearchRequest.requirements()`의 이전 필드 제외 방식과 현재 필드 선택 방식을 조건 종류·우선순위·부정·알레르기 독립 여부·승인·원료 교체의 160개 조합으로 대조했다. 불일치 0개.
- SC-001: 기존 검사 기대값을 바꾸지 않았고 [동일 입력 비교](#동작-보존과-독립-변경-검증)에서 의도하지 않은 차이가 없었다. 실제 모델의 자연어 해석과 응답 시간은 측정하지 않았다.

## F · 실제 추천 경로 검증

2027-01-02 · 공통 경로는 `d22e6268`, 계산 확장은 `e146bd9e`를 기준으로 비교했다. 앞서 준비한 전용 `shopping` DB(UTC), 외부 연결 차단과 모델 요청 금지를 유지했다.

- T010: `tests/test_recommendations.py`의 `default_shopper` 3건과 `tests/test_situation_eval.py`의 기본 구성 검사 3건 통과. 연어만 든 간식 1개 추천, 닭 혼합 1개 제외, 소만 든 간식은 원료 검사에서 탈락했다. 판매자 설명에 한 장 폭 40cm, 나란히 설치 가능이라고 적은 합성 매트(재고 2개)의 두 조건 모두 `other`로 차단됐다. `TestModel`로 `record_pet_changes`, `search_products`, `product_detail`, `final_result`의 설명·스키마와 지침 14개를 비교용으로 확보했다.

외부 호출을 막기 위해 테스트에서 `pydantic_ai.models.ALLOW_MODEL_REQUESTS`를 끄고 `FunctionModel`을 `run_shopping_turn()`의 `model`로 전달한다. 검증용 입출력은 [생성 시 선택한 구성](plan.md#f-구성과-실행)으로만 사용한다.

- T011: `build_shopper(evaluate_conditions=True)`로 만든 구성을 `run_shopping_turn()`의 `shopper_agent`로 전달했다. 추가 조건 생략 후 검색어만 변경하면 포장 요구를 유지하고, 빈 목록 제출과 선호로 완화한 재검색은 거절했다. 기본·검증용 6건 및 공통 실행·변화 18건 통과.

- T012: 같은 매트의 검색 설명은 잘렸고 상세 설명은 잘리지 않았으며, 같은 옵션 ID에 서로 다른 공개 버전이 부여됐다. 검토 상품은 `available_ids`, 표 미리보기, 확정·재조회한 표에 없었다. 기본·검증용·프로필·후기 23건 통과. `ports.py`가 이미 읽는 `ProductRecord.detail`의 활성 옵션과 규격을 사용했다. 추가 쿼리나 매트 폭 전용 필드는 만들지 않았다.

- T013: 구성·표현·도구·검색 16건 통과. T010의 기본 도구 4개와 지침 14개가 원본과 일치했다. 검증용 검색의 최상위 `target`과 `criteria`, `check_links`, 단일 `final_result`의 `proposals`를 확인했다. 동시 제출은 도구를 실행하지 않고 재요청했으며 상세 근거 버전이 최종 조립까지 전달됐다. `ChangesFirst`의 거절 뒤에는 `RetryPromptPart` 대신 `ToolReturnPart` 두 개와 `UserPromptPart`가 전달돼, 테스트는 도구 미실행과 새 응답 채택을 확인한다.

- T014: 구성·선택·기존 검사 27건 통과. 잘못된 매트 구매 제안을 정상 간식 선택과 섞자 해당 응답을 거절하고, 정정한 답변에서 간식만 권했다. 잘못된 자유 문구는 다시 읽은 답변에도 없었다. 병합 단위 검사에서만 조건 충족 결과를 주입해 기존 선택 뒤에 검토 제안이 한 번 붙고, 재검사로 허용 목록이 늘지 않으며, 근거 폐기 후 이전 선택이 사라지는 것을 확인했다. 실제 계산·해석으로 통과한 사례는 아니다.

### 검증용 구성의 비교 결과

`tests/test_recommendations.py::test_check_links_never_replace_or_repeat_required_checks`에서 연어 간식과 소고기 간식을 함께 조회했다. 두 상품의 가격·재고, 닭 알레르기 프로필, 연어 포함과 재밀봉 필수 요구를 고정했다. 검색 인자의 `check_links`만 바꿨다.

- 서버 직접 연결(필드 없음), 올바른 연결(`ingredient:연어` → `ingredient`), 빈 연결, 잘못된 연결(`package` → `ingredient`) 순으로 실행했다. 네 경우 모두 소고기 간식은 탈락했다. 연어 간식은 원료만 `met`, 포장은 `insufficient`였다. 올바른 제안만 `confirmed_links`에 남았다.
- 조건 8건 중 4건은 원료 확인, 4건은 포장 근거 부족이다. 잘못 충족 처리한 조건 0건, 오추천 0건. 각 경우 `has_required_ingredients()`는 상품당 한 번, 총 두 번 실행됐다. 검색 1회와 최종 응답 1회로 끝났고 추가 모델 요청은 없었다.
- 상품·프로필 테스트 연결에서 대화 재조회까지 센 `SELECT`는 각각 39회였다. 별도 대화 저장소 연결은 집계에서 제외했다. 첫 비교의 `AssertionError: [40, 39, 39, 39]`는 테스트 준비 중 `commit()`으로 만료된 반려견 객체를 첫 요청에서만 다시 읽은 결과였다. 준비 시점에 두 ID를 확보한 뒤 전용 `related` DB에서도 네 경우의 횟수가 같았다.
- 이 사례에서 연결 제안으로 더 확인한 조건은 0건이다. 모델이 검사 이름을 따로 지정할 실익은 관찰되지 않았다. 실제 모델의 인자 선택 정확도나 입력 토큰 비용은 측정하지 않았다.

`test_evaluation_does_not_endorse_unverified_width`에서는 같은 합성 매트의 `gte`, `gt` 모두 검토만 가능했다. `test_required_review_survives_zero_candidates`에서는 처음부터 검색 결과가 없을 때, 원료 검사로 전부 탈락했을 때, 재검색으로 마지막 후보가 사라졌을 때도 `ask`의 권유와 선택지가 사라졌다. `requirement_turn`으로 실행한 사례마다 저장 후 다시 읽은 본문과 표를 응답과 대조했다. 상세 조회에서 재고 변경을 주입하면 직전 권유 자격이 철회됐고, 프로필 갱신 후 같은 품목을 다시 조회하면 첫 조건은 유지되고 공개 버전이 달라졌다.

**T015 최종 검사**: 2027-01-02 · `d22e6268` 이후 기존 테스트 기대값은 그대로 두고 20건을 추가했다. 외부 모델 요청을 막은 전용 DB에서 백엔드 전체 `uv run --frozen pytest` 2,186건 통과(97.16초), `uv run --frozen ruff check .`와 `uv run --frozen alembic check` 통과. 운영 도구 설명·스키마와 지침을 T010 원본과 다시 비교해 차이가 없었다.

첫 전체 실행에서는 2,135건 통과, 51건 실패했다. 기본 조회에도 `checked_products`를 전달해 기존 조회 대역 50건에서 `AiCallError: provider_error: TypeError`가 발생했다. 표 후보가 없는 기존 선택 경로 1건에서도 `AttributeError: 'types.SimpleNamespace' object has no attribute 'evaluation'`이 발생했다. 검증용 조회에만 추가 인자를 넘기고 표 추천의 기존 진입 조건을 먼저 확인하도록 수정했다. 실패한 51건을 먼저 재검사한 뒤 전체 검사를 통과했다.

실제 모델의 자연어 해석 정확도와 일반 추천 5초 목표는 미측정이다. 새 요구를 다음 발화로 복원하는 정책은 변경하지 않았다.

### 같은 매트로 단계별 결과 확인

나란히 놓을 수 있는 폭 40cm 매트 두 장을 준비한다. 재고와 예산 등 다른 조건은 모두 충족하도록 고정하고, 요청에서 ‘80cm 이상’과 ‘80cm 초과’만 바꾼다.

- **변경 전(T010)**: 기본 구성에서는 둘 다 미지원으로 차단된다. 이 결과를 이후에도 기본 구성의 기대값으로 유지한다.
- **공통 처리까지(T015)**: 검증용 구성에서 후보를 살펴볼 수 있어도 계산이 아직 지원되지 않으므로 어느 쪽도 권하지 않는다. 본문에만 상품을 권하는 응답도 차단한다.
- **계산 연결 후(T018)**: 검증용 구성에서 ‘이상’일 때만 권한다. 첫 요청부터 비교 방향이 틀린 사례와 최종 제안에서만 방향을 바꾼 사례를 구분한다. 이 차이를 확인하기 전 대규모 반복 실험은 하지 않는다.

### 기존 검사 결과 재사용

연어 포함과 재밀봉을 함께 요구한 사례에서 상품과 구조화된 요구를 고정한다. 서버가 직접 결과를 연결하는 경우를 기준으로, 모델이 원료 검사 결과를 올바르게 연결하거나 생략하거나 포장 조건에 잘못 연결하는 경우를 비교한다.

모든 경우 필수 검사 순서와 차단 사유가 유지돼야 한다. 원료를 확인한 뒤에는 같은 사실을 다시 증명할 필요가 없고, 포장 근거가 없으면 재밀봉 조건은 계속 미확인이다. 이 단계에서 별도 모델 호출을 추가하지 않는다.

조건별로 올바르게 확인한 수, 잘못 충족 처리한 수, 중복 검사와 추가 조회 횟수를 기록한다. 모델 제안 없이도 같은 요구를 같은 비용 이하로 확인하면 별도 제안의 이점은 확인되지 않은 것으로 기록한다. 모의 입력으로 확인할 수 있는 것은 제안에 따른 서버 동작이다. 실제 모델이 얼마나 자주 도움이 되는지는 실측 때 비교한다.

### 공통 처리와 독립 검증

- **구성 격리**: 서로 다른 대화에서 기본 구성, 검증용 구성, 기본 구성 순서로 호출한 뒤 동시 요청도 비교한다. `TestModel`로 기본 검색·출력 스키마 및 지침 불변, 검증용 추가 요구와 단일 `final_result`를 확인한다. 두 구성에서 변화 검증 대기·검색과 최종 답변 동시 제출·마지막 요청의 도구 제한을 확인한다. HTTP 요청과 대화 이력으로 구성을 변경할 수 없어야 한다.
- **본문**: 추가 필수 조건을 유지한 채 검색 0건, 전부 불충족, 마지막 후보 철회, 조회 실패를 나눠 재현한다. `ask`·`reply` 또는 빈 선택으로 탈락한 상품을 권해도 표시·저장되지 않아야 한다. 실제 원인과 필요한 질문은 전달한다. 추가 필수 조건이 없는 경우는 기존 응답과 대조한다.
- **상태 변화**: [요구 관리](data-model.md#변화에-따른-처리)에 따라 같은 턴에 생략한 조건은 유지하고 변경 시도는 거절한다. 다음 발화에서 정정·철회할 때는 이전 요구를 시험에서 제공한 사실을 기록한다. 품목·옵션·근거 교체와 자료 잘림, 판매 단위·재고·총액 경계도 각각 확인한다.
- **표**: 기존에 없던 검토 상품과 보호자가 이미 선택한 상품을 구분한다. 새 제안이 통과해도 검토 전용 상품이 미리보기·최종 표·다시 연 표에 추가되거나 다음 발화에서 자동으로 권유 자격을 얻지 않아야 한다. 기존 상품은 같은 조건에서 기본 구성의 선택 보존 결과와 비교한다.
- **독립 실행**: 계산만 연결한 경우에는 규격과 프로필을, 근거 해석만 연결한 경우에는 설명과 출처를 바꾼다. 각각 기존 선택과 자유 문장을 비우고 유효한 새 제안만 보내도 해당 상품이 한 번만 표시돼야 한다. 근거 교체 뒤에는 이전 제안으로 권할 수 없어야 한다.
- **통합**: [응답별 예시](contracts/selection.md#이번-응답의-추천-확정)를 단일·다품목에서 실행한다. 재검증 자체로 권유 가능 ID와 표 후보가 바뀌지 않아야 한다. 제안 일부 오류 후 정정 성공, 정정 소진 후 허용된 질문 복구 또는 실패, 최종 시점의 자격 철회를 각각 확인한다. D1–D3 미결정 범위는 지원으로 보고하지 않는다.

### 평가 방법의 독립 확장 검증

[SC-005](spec.md#measurable-outcomes) · **기존 도구를 선택해 사용할 수 있는 구조를 검증했다.** 실제 모델의 자율 선택 정확도는 미측정이다. [연결 제안](#검증용-구성의-비교-결과)은 추가 검사를 실행하지 않았다. 아래 계산 실험은 개발자가 새 방법을 연결한 기록이다. 근거 해석·조합 실험은 이번 범위에서 제외한다.

1. 전용 판정 정책이 없는 상품과 미확인 필수 요구를 고정한다. `run_shopping_turn()`에서 AI가 요청한 검사, 실제 실행, 돌려받은 결과와 최종 본문·카드를 대조한다.
2. 검사 생략·오선택·자료 부족 시 미확인 조건을 통과시키지 않는지 확인한다. 기존 필수 검사는 항상 유지한다. 같은 자료로 확인된 결과는 중복 실행하지 않는다.
3. 상품군 전용 규칙이나 후보 탐색 변경 없이 처리했는지, 공통 실행부가 검사 규칙과 상태를 해석하는 곳이 없는지 기록한다.

각 경우의 기록 끝에 통과·실패·미검증 중 하나와 이유를 적는다. 기능 검사만 통과했거나 코드 대조 기록이 빠졌으면 구조 검증은 미완료다.

#### 전용 정책이 없는 상품군에서의 도구 선택 결과

`e146bd9e` 이후 검증용 `build_shopper(evaluate_conditions=True)`로 `run_shopping_turn()`을 실행했다. `FunctionModel`로 검사 선택과 생략을 통제했다. `living` 매트와 `food` 사료는 `suitability/categories/registry.py`의 전용 정책과 하네스 식별에 해당하지 않는다. DB에 존재하는 판매 카테고리 내에서 전용 판정 정책이 없다는 의미다.

- **등록 태그**: `test_selected_check_controls_review_without_category_policy`에서 처음에 미확인인 방수 조건을 유지했다. 방수 태그가 있는 매트에 `check_product_tags`를 요청했을 때만 본문과 카드에 남았다. 검사를 생략하거나 `check_ingredients`를 선택하거나, 태그가 없거나, `waterproof_cover` 및 `waterproof아님`만 있을 때는 같은 권유가 거절됐다. 6건 중 유효한 권유 1건, 오추천 0건. 저장 후 다시 읽은 본문·표도 대조했다.
- **포함 원료**: `test_selected_ingredient_check_uses_current_candidates_once`에서 같은 사료 품목의 `check_ingredients` 결과를 보고 연어가 확인된 상품만 권했다. 소고기 상품은 연어 미확인, 닭 혼합 상품은 기존 알레르기 검사에서 제외됐다. 도구를 두 번 호출했을 때 `has_required_ingredients()`는 공개된 두 상품에 각 한 번 실행됐다. `test_selected_checks_reuse_only_the_same_positive_fact`에서 기존 필수 검사로 확인된 원료는 별칭 재조회 없이 재사용하고 제외·포장 조건에 전용하지 않았다.
- **범위와 수명**: `test_selected_checks_are_scoped_to_item_and_publication`에서 같은 상품·같은 조건도 다른 품목에 결과가 전달되지 않았다. 잘못된 키와 중복 요청은 거절했고 상세 재조회 후 새 버전만 제출해도 재검사 없이 통과할 수 없었다. `test_ingredient_check_cannot_publish_after_source_replaced`에서는 원료 조회 중 교체된 근거의 결과를 반환하지 않았다.
- **발견한 문제**: 도구 연결 전 `Unknown tool name: 'check_ingredients'. Available tools: 'final_result', 'product_detail', 'record_pet_changes', 'search_products'`. 연결 후 `waterproof아님`만으로 `{'surface': 'met'}`이 반환돼, 기존 `validate_tags()`로 등록 코드와 충돌 여부를 확인한 후 `match_traits()`에 상품 태그만 전달했다. 원료 조회 중 교체 사례의 `AssertionError: assert 'error' in {'criterion_results': ...}`는 조회 후 공개 자료의 동일성을 확인해 해결했다.
- **당시 확인한 범위**: 조회 후 검사 도구의 실행과 실제 추천을 확인했다. 이후 기피 동의 등에서 입력 경로에 따른 차이를 발견해 [조건 확정과 사전 선택](#구매-조건과-검사-시점-비교)을 보완했다.

`backend/`에서 격리 DB와 모델 요청 차단 후 `tests/test_recommendations.py tests/test_situation_eval.py -k 'ingredient_check or selected_check or check_links or requirement_evaluation_is_an_isolated'` 12건 통과. 도구를 별도로 호출하면 해당 호출과 결과를 읽는 모델 요청이 추가될 수 있다. 첫 요구 해석의 정확성, 실제 호출 비용과 지연은 이 결과로 알 수 없다.

**사전 선택 도입 전**: `uv run --frozen pytest` 전체 2,232건 통과(114.03초). 직전 결과 2,222건 중 누락 0건, 추가 10건이다. `uv run --frozen ruff check .`, `uv run --frozen alembic check`, `git diff --check e146bd9e` 통과. 기본 구성의 도구·출력 4개와 지침 14개는 최초 원본과 같았다.

#### 구매 조건과 검사 시점 비교

`run_shopping_turn()`에 `FunctionModel`을 전달해 같은 반려견과 방수 태그가 있는 매트 한 개로 네 번의 독립 대화를 실행했다. 각 대화에서 “방수되는 매트 찾아줘”를 입력하고 `keywords="매트"`를 사용했다. 일반 구성은 `conditions`로 필수 태그를 걸었다. 검증용 구성은 `criteria`에 `key="surface"`, `subject="product_tag"`, `expected="waterproof"`를 지정하고 검사 시점만 바꿨다. 모두 같은 상품을 추천했다.

| 구성과 행동 | 모델 요청 | 모의 입력 토큰 추정 | 추가 태그 검사 실행 |
| --- | ---: | ---: | ---: |
| 기본 구성의 기존 필터 | 2 | 838 | 0 |
| 첫 검색에서 `check="check_product_tags"` 선택 | 2 | 872 | 1 |
| 첫 검색 결과를 보고 `check_product_tags` 선택 | 3 | 1,363 | 1 |
| 사전 선택 후 같은 검사를 다시 요청 | 3 | 1,365 | 1 |

`app.core.ai`의 요청별 `requests`, `input_tokens`와 `match_traits()` 호출을 대조했다. 입력량은 `FunctionModel`의 메시지 기반 근삿값이다. 실제 모델의 토큰·비용·응답 시간으로 사용하지 않는다. 같은 근거로 검사를 반복하지 않아도 모델이 별도 요청을 보내면 왕복은 발생한다. 원문 해석이나 추가 조회 필요성은 이 실험에서 통제했다.

- **조건 확정**: 수정 전 `criteria`만 보냈을 때 기피 특징 동의, 포함·제외 충돌, 미등록 원료 안내가 모두 빠졌다. `test_review_conditions_preserve_search_decisions`에서 기본 경로와 사전·사후 선택의 검색 차단 사유, 본문, 카드와 표를 대조했다. 세 사례 모두 차이 0건이다. `test_review_checks_cannot_override_exclusions_or_consent`는 제외를 포함 검사로 전달하거나 다른 검사를 지정하거나 동의와 새 조건을 섞는 입력을 차단한다.
- **검사 시점**: `test_planned_checks_finish_with_search_and_answer`에서 한 응답에 방수 매트와 연어 사료의 검색·검사를 요청했다. 두 번째 모델 요청으로 두 상품을 추천했다. 닭이 든 사료는 제외됐고 검토 상품은 표의 직접 선택 대상이 되지 않았다. `test_check_timing_does_not_change_filters_or_saved_conditions`에서는 조회 시점에 따라 소고기 사료가 검토 대상에서 빠지던 문제를 수정했다. 첫 조회와 재검색에서 검토 대상은 같고, 명시한 필수 원료 필터가 있으면 두 조회 모두 유지한다.
- **상태와 책임**: `test_review_tag_keeps_product_policy_but_not_table_permissions`에서 기존 필터를 유지하고 같은 턴의 재검색까지 상품군 판정에 요청 특징을 전달했다. 저장 직전 상태와 복원 상태를 비교해 임시 태그가 남지 않음을 확인했다. `policies/product_suitability.py`의 `evaluate_shopping_turn()`은 구매 이력과 상품군 판정에 쓸 범위를 `SearchScope.for_product_policy()`로 받는다. 검사별 실행·근거 재사용은 `PurchaseEvaluation._verify_features()`에 있다. `e146bd9e` 대비 `policies/candidate_retrieval.py`, `suitability/`, `policies/recommendation_selection/`, `policies/shopping_table/`, `pet_agent/`는 변경하지 않았다.

**최종 확인**: `backend/`에서 전용 DB를 사용하고 외부 모델 요청을 차단했다. `uv run --frozen pytest` 전체 2,239건 통과(137.93초). 직전 2,232건 중 누락 0건, 추가 7건이다. 중간에 임시 저장소 용량이 부족해 전용 DB를 옮긴 뒤 재실행했다. `uv run --frozen ruff check .`, `uv run --frozen alembic check`, `git diff --check e146bd9e` 통과. 기본 구성의 도구·출력 4개와 지침 14개는 원본과 일치했다.

### 계산 단독 검증

2027-01-02 · `e146bd9e` 기준. 검증용 `build_shopper(evaluate_conditions=True, verified_measurements=...)`와 `FunctionModel`로 `run_shopping_turn()`을 실행했다. `tests/test_recommendations.py`의 `requirement_turn`은 응답마다 저장 후 다시 읽은 본문과 표를 대조했다. `_mat_spec()`은 기존 `_sample_mat()`과 같은 합성 매트의 판매자 설명과 옵션에 한 장의 유효 폭과 나란히 합산 가능한 배치를 연결한다. [출처 계약](contracts/selection.md#동일-옵션의-규격과-구매-가능-수량)에 따라 모델이 제공한 숫자로 상품 규격을 채우지 않는다.

- **같은 매트, 다른 비교**: 변경 전 `test_measurement_turn_width_boundary`의 ‘이상’에서 카드가 비어 `AssertionError: assert [] == [UUID(...)]`가 발생했다. 계산 연결 후 40cm 두 장이 80cm 이상일 때 새 제안만으로 본문과 카드에 상품 하나가 남았다. 80cm 초과는 카드와 권유 문구가 모두 없었다. 기본 구성은 두 경우 모두 기존 차단을 유지했다.
- **값과 출처**: 20g 한 봉과 세 봉 합계 0.06kg을 확인했다. 내용량으로 단백질량을 주장하거나 질량과 부피를 섞은 경우, 12개를 2개로 줄이거나 목표 180을 80으로 바꾼 제안은 막았다. 합산 배치 미확인·불일치, 다른 옵션, 설명 변경·잘림, 규격 누락·충돌도 차단했다. 상세에서 완전한 자료를 새로 받으면 다시 계산했다. 프로필 갱신이나 40cm에서 35cm로 바뀐 설명을 조회한 뒤에는 직전 버전으로 권할 수 없었다.
- **구매 가능 여부**: 기본가 9,000원, 추가금 1,000원인 같은 옵션 두 개는 총 20,000원까지 허용했다. 총예산 19,999원 또는 재고 한 개이면 폭을 충족해도 차단했다. 다른 옵션의 재고를 더하지 않았다.
- **정정·철회**: 별도 요청에 앞선 품목 상태를 제공한 도구·정책 검사에서 42cm 두 장은 80cm 이상을 통과하고 90cm 초과로 정정하면 탈락했다. 폭만 철회하면 수량과 총예산을 다시 확인했다. 다른 선호와 다른 품목은 유지됐다. 이 두 검사는 저장된 대화에서 새 요구를 복원하는 능력을 검증하지 않는다.
- **오류 구별**: `test_measurement_first_interpretation_error_is_observable`은 ‘초과’를 첫 요청부터 ‘이상’으로 잘못 전달했다. 이때 서버가 ‘이상’을 적용해 원래 발화와 어긋난 추천이 1건 발생했다. 처음에 ‘초과’를 보낸 뒤 최종 제안에서 ‘이상’으로 바꾸면 거절했다. 전자는 의도적으로 주입한 최초 해석 오류이며 실제 모델의 오류율은 미측정이다.
- **호출 집계**: 전용 `related` DB에서 `-k 'measurement_turn or measurement_first_interpretation'`으로 대화 29건을 재생했다. 추천 6건(최초 해석 오류 주입 1건 포함), 권유 없음 23건. 모의 모델 요청 85회, `search_products` 30회, `product_detail` 2회, `record_pet_changes` 1회, `final_result` 52회였다. 잘못된 구매 제안을 정정하는 요청을 포함한다.

**전체 검사**: 격리 DB에서 `uv run --frozen pytest` 2,222건 통과(107.95초). 기존 2,186건 누락 없이 36건 추가(대화 29건, 정정·철회 2건, 규격·수량 입력 5건). `uv run --frozen ruff check .`, `uv run --frozen alembic check` 통과. 기본 구성의 도구·출력 4개와 지침 14개는 T010에 확보한 원본과 일치했다.

**구조 판정: 계산 단독 통과.** `git diff e146bd9e`와 변경 전후 함수·클래스 대조 결과, 후보 탐색과 상품군별 판정 수정은 각각 0건, 공통 실행부에서 계산 규칙·상태를 해석하는 곳은 0건이다. `find_candidates()`, `evaluate_shopping_turn()`, `suitability/`, `pet_agent/runtime/`, `resolve_turn_selection()`은 그대로다. 다음은 계산을 연결하면서 바꾼 범위다.

- `agent.py`의 `build_shopper()`와 `io/tool_definitions.py`의 `EvaluationTools`는 검증용 자료를 전달한다. 기본 도구와 `run_shopping_turn()`의 실행 순서는 유지했다. `io/structured_response.py`의 `CriterionEvidence`는 최초 요구와 대조할 수치 제안을 받는다.
- `policies/search_conditions/scope.py`는 비교 기준과 변경 입력을 검증한다. `turn_state.py`의 `ShoppingTurn.previous_evaluations`는 요청 시작 시 제공한 이전 상태다. `policies/search_conditions/items.py`의 `validate_search_args()`와 `search_target()`은 `_continued_evaluation()`으로 대상 품목의 변경을 확인하고 유효한 요구만 새 평가에 전달한다.
- `policies/requirement_evaluation.py`의 `PurchaseEvaluation`은 `PublishedProduct`의 최신 옵션과 `VerifiedMeasurement`를 대조하고 `_compare_measurement()`와 `_can_buy()`로 수치와 구매 가능 여부를 각각 판단한다. 기존 `invalidate()`·`replace_detail()`이 이전 공개 근거를 폐기하며, 최종 선택 시 같은 제안도 다시 계산한다. `tests/test_recommendations.py`에 경계·반례와 실제 경로 대조를 추가했다.

### 모의 검증 기록

기준 커밋·환경·입력·기대 근거와 실제 결과를 남긴다. 첫 요구부터 틀린 입력, 올바른 요구 뒤에 틀린 검사 선택, 올바른 선택을 잘못 판정한 경우를 분리한다. 의도적으로 넣은 해석 오류는 모델의 실제 오류율에 넣지 않는다.

F 완료에는 구조화된 요구에 대한 서버 처리, 검증 실패 시 우회 방지, [기존 검사 선택과 실행](#평가-방법의-독립-확장-검증) 확인이 필요하다. 실제 모델의 선택 정확성·본문 의미와 응답 시간은 실측 대기로 남긴다.

## 실측 승인 후

아래는 T001–T024 밖의 후속 절차다. 실측 전에는 일반 추천 5초 목표의 충족 여부를 판단하지 않는다.

1. **비교 조건**: 승인받은 비용·모델·반복 수를 기록한다. 동일 합성 상품·프로필·한도·호출 환경에서 변경 전 기준, R, F를 대조한다. 일반 추천과 신규 조건을 분리한다. 설계에 쓴 사례와 사전 미공개 사례를 나누고, 결과를 보기 전에 독립 정답을 고정한다.
2. **정확성**: 요청 → 첫 유효한 도구 인자 → 공개 근거 → 제안 → 서버 결과 → 본문·카드 → 재조회까지 추적한다. 최초 해석 오류는 전체 대상 발화, 이후 평가 오류는 최초 요구가 맞은 사례를 분모로 한다. 도구 호출 없이 필수 요구가 누락된 경우도 기록한다. 전체 오추천은 첫 단계의 오류도 포함해 별도 집계하고 한 턴을 원인별로 중복 합산하지 않는다.
3. **시간**: 일반 추천 요청이 백엔드에 도착한 시점부터 저장 후 최종 응답을 완성할 때까지 같은 경계로 측정한다. 스트리밍은 최종 응답과 첫 진행 이벤트를 구별한다. `run_shopping_turn()` 내부 로그와 `run_agent_guarded()`의 모델 실행 시간은 별도 구간이다. 요청 수, 성공·실패·시간 초과, 완료 턴의 중앙값·p95, 전체 요청 중 5초 초과 건수, 모델·도구 호출 수와 입력 토큰을 남긴다. 실패를 빠른 성공으로 세지 않는다.
4. **결론**: 서버 검증 결과와 실제 의미·지연의 전후 차이를 각각 기록한다. 같은 검증용 구성에서 기존 검사와 요구의 연결을 모델에 제안받을 때와 생략할 때를 비교해 추가로 확인한 요구, 오류, 중복 조회와 지연 차이를 남긴다. 안전·근거 검증 실패는 속도 향상으로 상쇄하지 않는다. 운영 적용은 D1–D3을 확정한 뒤 별도로 판단한다.
