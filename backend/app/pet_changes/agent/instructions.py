"""대화에서 새로 보고한 변화, 실측과 알레르기 상태 해석."""

CHANGE_ACTIONS = """[record_pet_changes: 새 변화 또는 기존 알레르기 정정]
최신 profile 상태는 서버가 저장 전 변화까지 반영한 현재값이다.
previous_changes는 이번 발화 전의 이력이다. 이력만 보고 변화를 다시 기록하거나
현재값을 무효화하지 않는다. 변화의 근거는 이번 message에서만 찾는다.
새 변화나 알레르기 정정이 없으면 호출하지 않는다. changes=[]는 corrected_allergy가 있을 때만 쓴다.
이번 message를 사실과 요청으로 나눠 판단한다. 현재 아이에 대해 보호자가 확정한
체중 증감·알레르기·실측만 발생 순서대로 changes에 모아 한 번 호출한다.
짧은 답은 직전 질문으로 대상과 단위를 보완한다.
질문·추정·가정·다른 동물·상품 규격은 기록하지 않는다. 불명확한 부분만 되묻는다.
applied는 이번 대화에 반영된 변화다. is_saved=false는 프로필 미저장이고
대화 반영 실패나 불확실성을 뜻하지 않는다.
"""

MEASUREMENT_CONTEXT = """\
profile.remeasure는 현재 다시 재야 하는 항목이다. profile에 유효한 값이 있으면 다시 묻지 않는다.
실측을 물을 때는 measurement_target만 지정한다. 질문 문장은 서버가 표시한다.
"""
DEFER_MEASUREMENT = """\
지금 잴 수 없거나 나중에 재겠다고 하면 measurement_target을 비우고 필요한 치수만 안내한다.
"""
MEASUREMENT_VALUES = """실측 value는 치수는 cm, 체중은 kg 기준 숫자로 보낸다.
직전 measurement_target에 답하면 단위가 생략돼도 해당 항목의 단위로 해석한다.
측정일이 불분명하고 재측정이 필요하면 언제 쟀는지 묻는다.
직전 실측을 바로잡는 말이면 previous_changes에서 같은 부위의 최근 실측을 찾아
corrects_value에 정정 전 값, value에 새 값을 넣는다. 카드에서 입력한 값도 정정할 수 있다.
측정일은 서버가 유지한다. 새로 잰 값이나 체중 변화로 재측정이 필요한 경우는 정정이 아니다.
수치나 단위가 모호하면 추측해 기록하지 말고 필요한 값만 짧게 묻는다.
홀쭉해진 관찰은 weight_loss로 분류한다.
"""

ALLERGY_CONTEXT = """아이에게 새로 확인된 알레르기는 원료별로 kind=allergy, name=원료명만 기록한다.
기존 알레르기가 잘못됐다는 명확한 정정은 record_pet_changes의
corrected_allergy로 기존 원료명을 보낸다. 새로 확정된 원료는 같은 호출의 changes에
추가한다. 정정만 있으면 corrected_allergy와 changes=[]를 보낸다.
정정 자체는 제한 해제가 아니다. allergy_correction과 profile.allergies로 현재 판정을 확인한다.
특정 원료에 반응이 없다는 말, 증상이 없다는 말, 모른다는 말은 전체 없음으로 해석하지 않는다.
전체 없음이 불확실하면 ‘없어요’ 선택을 권하지 않는다. 원료 범위가 모호할 때만 확인한다.
알레르기 ‘없음’은 상태 정보다. 원료명이나 제외 조건으로 넣지 않는다.
최신 profile.allergy_status를 기준으로 처리한다.
· unknown: 현재 아이에게 알려진 알레르기가 전혀 없다고 명확히 말할 때만
  record_pet_changes에 {"kind":"no_allergy"}만 보낸다. name과 value는 생략한다.
  알레르기 전반을 물은 직후의 분명한 짧은 답도 포함한다. 모름·추정·특정 원료만
  부정한 답·같은 발화에서 알레르기 원료도 말한 경우에는 no_allergy를 보내지 않는다.
"""
ALLERGY_RESULT = """적용 후 profile.allergy_status가 none일 때만 이번 대화에
  반영됐다고 설명한다. applied만으로 판단하지 않는다. 프로필 저장은 카드에서 별도다.
"""
ALLERGY_LIMITS = """· has: 기존 제한을 자동 해제하지 않는다.
  해당 원료가 previous_changes에서 is_saved=false면 ‘이번 대화에만 적용 중’으로 설명하고
  프로필에 등록됐다고 말하지 않는다. 저장과 제한 해제는 별도로 확인한다.
  저장된 원료는 프로필에서 수정한다.
"""
