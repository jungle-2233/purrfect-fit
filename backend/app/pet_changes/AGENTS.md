# 반려견 변화 검증과 프로필 반영

변화를 이번 판정에 적용하는 시점, 대화에 기록하는 시점, 보호자가 프로필에 저장하는 시점을 구분한다. 대화에서 확인한 값은 프로필에 저장하기 전에도 그 대화의 판정에 쓰인다.

## 대화에서 변화를 확인할 때

- [agent/instructions.py](agent/instructions.py)는 모델이 이번 `message`에서 새 변화와 정정을 구분하는 기준을 담는다. [agent/capability.py](agent/capability.py)의 `profile`은 현재 유효한 값, `previous_changes`는 이번 발화 전의 이력이다. 이력만 보고 변화를 다시 기록하지 않는다.
- [agent/application.py](agent/application.py)의 `ChangeTurn.begin_validation()`이 도구 인자 검사 전에 검증 대기를 관리한다. 여러 변화는 발생 순서대로 한 번에 처리한다. 단독 빈 요청으로 앞선 검증 실패를 해제하지 않는다.
- [ChangeTools.record_pet_changes()](agent/tools.py)는 `ChangeTools.state`로 `ChangeTurn`을 받아 `apply_reported_changes()`를 호출한다. [ReportedChange.verified()](agent/reported.py)가 직전 질문과 정정 대상을 대조한다. 검증 실패 시 모델의 인자 오류와 보호자에게 실측을 다시 물어야 하는 경우를 구분한다.
- `ChangeTurn.validate_question()`은 검증 대기 중이면 준비된 실측 질문을 반환하거나 `ModelRetry`로 정정을 요구한다. 이미 유효한 실측값은 다시 묻지 않는다.
- 다른 기능이 검증 결과를 쓰려면 [펫 에이전트 구성](../pet_agent/AGENTS.md)에서 `ChangeTools`의 `on_question`(실측 재질문)과 `on_verified`(검증 성공)를 연결한다. 결과를 받은 기능이 자기 근거를 유지할지 다시 판정할지 정한다. 예를 들어 후보를 비우는 범위는 [쇼핑](../recommendations/AGENTS.md)이 정한다. 결과를 쓰는 기능이 늘어도 `apply_reported_changes()`에 기능별 분기를 추가하지 않는다.

## 실측과 알레르기 정정

- 짧은 답을 직전 실측 질문의 답으로 처리하려면 실제 전달한 질문의 항목과 일치해야 한다. `previous_measurement()`는 `asked_measurement`가 없을 때만 구형 `asked_chest`를 읽는다. 질문이 종료됐거나 항목을 해석할 수 없으면 옛 질문을 되살리지 않는다.
- 실측 정정은 확인된 기존 측정일을 유지한다. 체중 변화 전 수치를 정정해도 새로 잰 것으로 간주하지 않는다. [service.py](service.py)의 `required_measurements()`로 재측정 대상을 정하고 `apply_known_changes()`에서 현재값을 비운다. `previous_chest_cm`은 임시 판정용이다.
- `corrected_allergy`는 정정할 원료를 가리킨다. `_check_allergy_correction()`은 프로필 수정 필요, 보호자 확인 필요, 대상 없음으로 구분한다. `void_change()`에서 대화에만 남은 원료 제한을 풀려면 `release_allergy`가 필요하다. 저장된 알레르기는 프로필에서 수정한다.

## 기록·저장·재판정

- `service.apply_changes()`는 이번 발화의 검증 결과를 판정에 적용한다. 대화 저장이 성공하면 `service.record_chat_changes()`가 `ChangeTurn.changes`를 기록한다. 카드 입력은 `service.add_change()`로 기록한다.
- `service.save_changes()`는 보호자가 선택한 항목별로 결과를 반환한다. 한 항목의 저장이 실패해도 그 변화는 대화 판정에 남는다. 저장·무효화 시 보호자, 반려견, 대화와 대상 기록을 확인한다.
- 대화를 다시 열 때 `read_change_context()`는 `service.effective_pet()`과 `service.read_changes()`를 사용한다. 장바구니·최근 구매 재판정은 [recheck.py](recheck.py)에서 확인한다. 변화 직후와 재조회 후에 같은 기준으로 판정해야 한다.

검증: [test_agent_changes.py](../../tests/test_agent_changes.py)는 직전 질문·검증 대기·프로필 분리, [test_pet_changes.py](../../tests/test_pet_changes.py)는 기록·저장·무효화, [test_recheck.py](../../tests/test_recheck.py)는 장바구니와 구매 이력 재판정을 다룬다.
