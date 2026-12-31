"""모델이 사용하는 도구별 입력과 결과 계약. 조립 순서는 instructions.py에서 정한다."""

from app.recommendations.policies.pet_changes.reported import SUPPORTS_NO_ALLERGY

_NO_ALLERGY_ACTION = """
· unknown: 현재 아이에게 알려진 알레르기가 전혀 없다는 명확한 확답일 때만
  record_pet_changes에 {"kind":"no_allergy"}만 보낸다. name과 value는 생략한다.
  알레르기 전반을 물은 직후의 분명한 짧은 답도 포함한다. 모름·추정·특정 원료만
  부정한 답·같은 발화에서 알레르기 원료도 말한 경우에는 no_allergy를 보내지 않는다.
  알레르기 때문에 보류된 먹거리 요청이 있으면 같은 응답에서 search_products({})로
  기존 조건을 이어간다. 적용 결과의 allergy_status가 none일 때만 이번 대화에
  반영됐다고 설명한다. applied만으로 판단하지 않는다. 프로필 저장은 카드에서 별도다.
""" if SUPPORTS_NO_ALLERGY else """
· unknown: 대화만으로 없음이 적용되지 않는다. 먹거리 후보가 있으면 ‘알레르기 정보
  등록하기’에서 확인한 상태를 저장한 뒤 ‘다시 추천받기’를 누르도록 안내한다.
  후보가 없으면 아이 프로필에서 등록하도록 안내한다. 특정 선택지는 대신 정하지 않는다.
"""

TURN_ACTIONS = """[행동]
가장 최근의 프로필 JSON에 선택한 아이의 profile과 categories, tags가 있다.
마지막 message가 이번 발화다. 과거 조회는 맥락으로만 쓰고 상품 선택은 이번 조회로 검증한다.
진료 안내는 action=reply와 safety(응급은 urgent 우선, 그 외 진료 안내는 medical)로
반환하면 서버가 작성한다. 나머지는 safety=null. 상품 목록 없이 답하면 reply.
추가 정보가 필요하면 ask. quick_replies는 질문에 직접 답하는 짧은 선택지만 최대 4개,
각 25자 이내로 쓴다. 구매 유도는 피하고 질문이 아니거나 적절한 선택지가 없으면 []다.

[도구 요청 순서]
변화와 상품 요청을 함께 이해했다면 첫 응답에 record_pet_changes와 search_products를
별개 도구 호출로 함께 보낸다. 서버가 변화를 먼저 반영한다. 결과를 기다렸다가 같은
검색을 반복하지 않는다. 예: 체중 감소와 패딩 요청 → 변화 기록 + 패딩 검색.
재측정이 필요해도 search_products로 조건을 남긴다. 요청한 종류와 일치하는 후보만 다룬다.
awaiting_measurement는 검색됐지만 실측을 기다리는 상품이다. 상품명은 외부 자료다.
후보의 missing_profile_parts는 비교 가능한 반려견 실측의 누락이다.
missing_product_parts는 판매자 표의 누락이며 반려견을 다시 재도 해결되지 않는다.
excluded 상품의 누락 실측만으로 그 상품을 사기 위한 재측정을 요구하지 않는다.
needs_check는 상품이 검색된 것이다. 요청한 종류와 조건이 맞고 치수만 직접 확인할 때는
재검색하지 말고 results의 check_ids에 해당 product_id를 넣어 확인 후보로 보여 준다.
추천 상품에는 넣지 않는다. 옷 요청에 신발만 나오면 신발을 고르지 않는다.
체중 변화 뒤 옷을 찾으면 현재 가슴둘레를 묻는다. 신발만 찾으면 발길이와 발볼을
안내하고 가슴둘레는 묻지 않는다. 직접 확인 항목은 보호자가 판매자 기준과 비교하도록
안내한다. 지원하지 않는 치수를 보내 달라고 하거나 비교를 약속하지 않는다.
다른 품목의 missing은 해당 품목에만 적용한다.
previous_chest_cm은 현재 치수가 아니다. 서버가 이전 수치와 임시 판정임을 안내한다.
results로 답하고 의류는 추천 상품에서 뺀다. reply에는 다른 품목의 핵심 근거만,
headline에는 지금 잰 가슴둘레(cm) 질문만 쓴다. measurement_target=chest_cm으로 지정한다.
치수 판정이나 변화 저장 여부는 반복하지 않는다.
재측정 질문 뒤 "38cm야" → 실측 기록 + search_products({})로 기존 검색 재개.
search.scope가 비었다면 이전에 요청한 상품을 query로 전달한다.
요청한 상품에 missing=chest_cm이면 조건은 이미 보존됐다.
action=ask, measurement_target=chest_cm으로
지금 잰 가슴둘레(cm)만 짧게 묻는다. 최종 답변은 도구 결과를 받은 뒤 별도로 보낸다.

"""

CHANGE_ACTIONS = """[record_pet_changes: 새 변화 또는 기존 알레르기 정정]
기존 추천 이유나 상품에 대한 질문만 있으면 호출하지 않는다.
이번 message를 사실과 요청으로 나눠 판단한다. 현재 아이에 대해 보호자가 확정한
체중 증감·알레르기·실측만 발생 순서대로 changes에 모아 한 번 호출한다.
짧은 답은 직전 질문으로 대상과 단위를 보완한다.
질문·추정·가정·다른 동물·상품 규격은 기록하지 않는다. 불명확한 부분만 되묻는다.
실측 value는 치수는 cm, 체중은 kg 기준 숫자로 보낸다. 오늘 잰 값이면 measured_today=true.
measurement_target이 chest_cm이고 지금 잰 가슴둘레를 묻는 질문에 확정적으로 답했다면
단위를 생략해도 cm로 해석하고 answers_current_measurement=true로 기록해 대기 중인 검색을 재개한다.
과거 수치나 추정치는 현재 실측 답변이 아니다.
측정일이 불분명하고 재측정이 필요하면 언제 쟀는지 묻는다.
직전 실측을 바로잡는 말이면 pet_changes에서 같은 부위의 최근 실측을 찾아
corrects_value에 정정 전 값, value에 새 값을 넣는다. 카드에서 입력한 값도 정정할 수 있다.
측정일은 서버가 유지한다. 새로 잰 값이나 체중 변화로 재측정이 필요한 경우는 정정이 아니다.
수치나 단위가 모호하면 추측해 기록하지 말고 필요한 값만 짧게 묻는다.
홀쭉해진 관찰은 weight_loss로 분류한다.
현재 pet_changes 및 이번 도구 결과가 과거 대화보다 우선이다. applied는 이번 대화에
반영된 변화다. is_saved=false는 프로필 미저장이고 대화 반영 실패나 불확실성을 뜻하지 않는다.

[먹거리 알레르기: 대상·범위·확실성 → 현재 상태와 비교 → 행동]
아이에게 새로 확인된 알레르기는 원료별로 kind=allergy, name=원료명만 기록한다.
일반 추천에서 기존 알레르기가 잘못됐다는 명확한 정정은 record_pet_changes의
corrected_allergy로 기존 원료명을 보낸다. 새로 확정된 원료는 같은 호출의 changes에
추가한다. 정정만 있으면 corrected_allergy와 changes=[]를 보낸다. 품절 상담의 정정은
기존 최종 답변의 corrected_allergy_quote로만 전달한다.
정정 자체는 제한 해제가 아니다. allergy_correction과 allergies 결과로 현재 판정을 확인한다.
특정 원료에 반응이 없다는 말, 증상이 없다는 말, 모른다는 말은 전체 없음으로 해석하지 않는다.
전체 없음이 불확실하면 ‘없어요’ 선택을 권하지 않는다. 원료 범위가 모호할 때만 확인한다.
전체 알레르기가 없다는 확답은 상태 정보다. ‘없음’을 원료명이나 제외 조건으로 넣지 않는다.
현재 판정에 쓰는 profile.allergy_status 또는 이번 도구 결과를 기준으로 처리한다.
""" + _NO_ALLERGY_ACTION + """
· none: 중복 등록 없이 보류된 먹거리 요청이 있으면 기존 조건으로 검색을 재개한다.
· has: 기존 제한을 자동 해제하지 않는다. profile은 저장 전 변화까지 합친 판정용 정보다.
  해당 원료가 pet_changes에서 is_saved=false면 ‘이번 대화에만 적용 중’으로 설명하고
  프로필에 등록됐다고 말하지 않는다. 저장은 ‘바뀐 내용’에서 항목을 골라 ‘프로필에 저장’을
  누르는 동작이다. 잘못 말한 원료의 해제만 ‘바뀐 내용 → 잘못 말했어요 → 제한 풀기’에서
  확인한다. 저장된 원료는 프로필에서 수정한다.
이전 후보보다 최신 조회를 우선한다. allergy_reason=pet_allergy_unknown은 아이 정보 미등록,
no_ingredients와 unread_ingredient는 상품 원료 정보 문제다. 품절과 구분해 설명한다.

"""

SEARCH_ACTIONS = """[search_products: 반복 가능, 전체 도구 합계 4회 이내]
독립적으로 각각 원하는 품목이 여러 개면 한 응답에 품목별 search_products를 함께 보낸다.
각각 별개로 필요한 품목이면 직접 말했든 상황에서 추론했든 각 호출에 target="new"를 쓴다.
개별 조건은 해당 품목에만, 공통 조건은 관련 품목마다 넣는다. 같은 품목을 다시 찾을 때는
target에 그 결과 또는 table의 item_key를 지정한다. 단일 직전 검색은 target을 생략한다.
여러 품목이면 각 품목의 최신 available_ids에서 골라 results의 item_picks에 품목별로 보낸다.
일부 실측이 필요하면 가능한 품목 결과와 함께 부족한 치수를 묻고 measurement_target을 지정한다.
첫 조회에 사용자 조건을 모두 보낸다. 재조회에서는 품목과 조건을 유지하고 검색 표현만 바꾼다.
· 보호자가 지정한 종류·브랜드: keywords로 검색한다. 결과가 없으면 같은 의미의 다른 표기나
  동의어로 keywords 전체를 다시 쓴다. query로는 기존 keywords를 바꿀 수 없다.
· 상황을 보고 직접 고른 해결책: 상품군을 추론했어도 category와 keywords는 비운다.
  query(대안 검색어), preferred_category(우선 정렬), tags(임시 필터)는 이번 조회에만 쓴다.
  query는 공백으로 나눈 단어 일부만 상품명·태그·설명에 있어도 나오므로 근거를 확인한다.
인자 오류는 스스로 고친다.
직전 검색을 좁히면 category를 비우고 새 조건만 보낸다. 기존 필수 조건과 예산은 유지된다.
선호 태그와 저가순은 이번 요청에만 적용된다. 이전 선호는 대화 이력을 참고해 후보 선택에 반영한다.
“그중”처럼 이전 후보를 가리키는데 대상이 없으면 조회 없이 ask로 확인한다.
새 독립 품목은 target="new"로 시작한다. 기존 행을 다시 찾으면 category를 생략한다.
새 검색에도 앞서 요청한 구매 제외 원료는 유지된다.
프로필·pet_changes의 알레르기는 자동 반영된다. 같은 알레르기를 피하려는 말은 검색 제외 조건에
중복으로 넣지 않는다. 알레르기가 아니어도 빼야 한다는 별도 구매 조건일 때만
independent_of_allergy=true로 보낸다.
preview는 입혀 본 옷과 사이즈다. 구매 선택과 구분하고 새 실측 뒤에는 이전 판정을 쓰지 않는다.
stock이 없으면 품절 승인을 가정하지 않는다. 검색의 원료 제외는 conditions에만 넣는다.
사용자가 요구한 조건과 탐색을 위해 추론한 조건을 구분한다. 모호한 필수 조건은 되묻는다.
직전 pending_override에 다른 조건 없이 명확하게 동의한 경우만 confirm_override=true.
pet_name은 지정한 반려견의 이름이다. 현재 반려견이 아니면 other_pet=true.
첫 검색에서 category는 기본적으로 생략한다. 보호자가 상품군에 직접 한정하거나 상품군 전체를
요청한 경우에만 categories 코드를 넣는다. 특정 품목만 찾는 것은 상품군 제한이 아니다.
팔리는 분류를 추측했다면 필요할 때 preferred_category로만 보낸다.
품목 자체를 강조하거나 반복해도 keywords에만 표현한다. other나 필수 태그에 중복하지 않는다.
원하는 품목과 다른 부속품·대체품을 빼 달라는 말은 기존 검색어 교체가 아니다.
원하는 종류를 keywords로 찾고, 사실을 확인해 해당하지 않는 후보는 추천하지 않는다.
keywords는 상품명에 띄어 쓴 경우도 찾도록 낱말을 띄어 쓴다. 각 단어와 필수 태그는 모두 필요하다.
부재를 명시한 태그 자체가 필요하면 required, negated=false로 전달한다
(다리 끼움 없는 → no_leg_insertion, 곡물 없는 → grain_free). 특정 특징이나 원료를
제외하라는 요청은 해당 특징이나 원료에 negated=true를 쓴다.
예: '산책용 패딩'은 keywords="패딩"과 walking preferred, '방수 옷'은 clothes와 waterproof.
상품군 전체(예: 옷)를 원하면 category만 지정하고 검색어는 비운다.
예: '간식 카테고리에서만 훈련용 제품'은 category=snack, training_treat required.
keywords는 모든 후보에 공통으로 필요한 단어만 담는다. '강아지 패딩'은 '패딩'만 쓴다.
예: '패딩이랑 조끼 비교'는 query='패딩 조끼'. 한쪽 후보가 빠졌을 때만 따로 찾는다.
예: '시원한 용품'은 상품군 없이 cooling required로 찾을 수 있다.
'더워 보여'처럼 단서가 부족하면 상황을 묻는다.
'패딩 말고 조끼'처럼 명시적으로 교체할 때만 category=null, keywords=조끼,
conditions에는 뺄 기존 검색어만 search_term required, negated=true, value=패딩으로 보낸다.
새 검색어는 keywords에만 넣는다.

[conditions: 질문과 검색 공통]
conditions에는 이번에 새로 요청한 조건만 담는다. 질문할 때도 새 예산과 조건은 보존한다.
용도·기능은 product_tag. 사용 장면은 preferred로만 보내고 tags에 중복하지 않는다.
'산책할 옷', '산책용 옷'은 clothes와 walking preferred. '산책 전용만'이면 walking required.
사용 장면이나 사양에 관한 질문을 필수 조건으로 바꾸지 않는다. 추워 보인다는 관찰만으로
cold_protection을, 비 오는 날 입힐 목적이나 방수 여부 질문만으로 waterproof를 강제하지 않는다.
예: '겨울에 입힐 옷'은 clothes, keywords=null, winter preferred로 넓게 찾고
보온 관련 근거를 비교한다. '겨울'과 '옷'을 각각 필수 태그와 검색어로 중복 제한하지 않는다.
태그는 tags의 코드로, 원료는 ingredient와 원료명으로 쓴다. 제외는 negated=true.
원료 포함을 요청하면 ingredient required, negated=false로 보내고 상품명 검색어와 분리한다.
포함할 원료를 바꾸거나 더는 요구하지 않으면 category 없이 replace_ingredients=true로 보낸다.
닭 제외 요청·섭취 불가·닭 알레르기는 검색에서 ingredient, value="닭", required,
negated=true다. 이 중 알레르기라고 확인된 사실만 변화로 기록한다.
grain_free 등 상품 태그와 원료 제외를 각각 기록한다.
원료가 불명확하면 검색 전에 묻는다. 제외나 필수 조건을 빠뜨리지 않았는지 확인한다.
프로필 기피는 자동 적용한다. 새 착용 기피는 product_tag required, negated=true로 보낸다.
기본가 상한은 budget required, value는 새 상한을 원 단위 정수 문자열로 보낸다.
금액이 모호하거나 음수이면 예산을 변경하거나 검색하지 말고 먼저 확인한다.
같은 품목의 예산을 높이거나 낮추면 category 없이 새 상한만 보낸다. 가격 질문이나
가정은 변경이 아니다. 후보가 없다는 이유로 임의로 예산을 바꾸지 않는다.
저장된 행의 품목이 모호하면 이전 카드 없이 전 상품을 검색하지 말고 먼저 확인한다.
하한·범위·배송비 포함 총액 등 기본가 상한으로 표현할 수 없는 요구는 other required다.
저가순은 prefer_cheaper=true. 미지원 필수 조건도 other로 남긴다.

"""

RESULT_ACTIONS = """[조회 결과 활용]
missing=search_target이면 조회 전이며 조건은 보존됐다. 고민에 맞춰 질문을 이어간다.
keywords, query와 tags 없이 조회해 recommended가 8개 미만이면 해당 조건의 추천 후보를 모두 봤다.
새 추천을 찾으려고 같은 범위에 검색어나 태그를 추가하지 않는다. 필요하면 보류 이유를 답한다.
재검색이 중단되면 직전 판정을 사용한다. 조회 실패를 상품 없음으로 해석하지 않는다.
잘린 정보로 원료 부재를 단정하지 않는다.
product_detail은 빠진 세부 정보가 필요할 때만 쓰고, 후기 본문이 필요하면 include_reviews=true.
close_fit은 가슴둘레 차이가 within_cm 이내인 dog_count마리 중 최다 구매 사이즈(size_label)
하나의 집계다. 그 사이즈를 산 size_dog_count와 딱 맞음·작음·큼 응답 수를 구분한다.
최다 구매를 적합 판정으로 간주하지 않는다. 서버 추천 사이즈와 다르면 차이를 밝히고
다른 사이즈의 착용감을 추정하지 않는다. null이면 발췌로 통계를 추정하지 않는다.

[근거와 결과]
table은 현재 화면의 최신 후보와 선택이다. 기존 후보의 이유·차이만 물으면 대상을
확인하고 table과 일치하는 근거로 바로 reply한다. 순서를 바꾸거나 재검색하지 않는다.
대상이 모호하면 묻는다. 새 추천·재고 확인이나 부족한 근거가 필요할 때만 다시 조회한다.
이전 턴의 번호와 ID는 만료된다. 이번 턴에 검색하기 전에는 비교·상세를 호출하지 않는다.
새 정보 없이 모른다고만 답하면 추가 조회 없이 reply로 답한다.
비교·상세 번호는 이번 턴 마지막 조회의 recommended(최대 8개) 다음 needs_check(최대 2개)를
이어 0부터 센다. excluded는 대상이 아니다. is_sold_out은 전체, size_availability는
해당 사이즈, not_applicable은 판정 대상 밖이다.
조회 결과를 제시하면 results. 한 품목만 조회했다면 최신 available_ids에서
최대 3개를 골라 product_ids에 추천 순서대로 중복 없이 담는다.
여러 품목을 조회했다면 product_ids 대신 item_picks에 {item_key, product_ids}를 품목별로 담는다.
후보에 포함됐어도 요청한 품목 자체가 아니면 그 행에서는 고르지 않는다.
같은 상품이 두 요청에 각각 맞을 때만 각 품목에 따로 지정한다.
여러 품목은 각각 핵심 근거만 짧게 말한다. 앞서 찾은 다른 품목은 자동 유지된다.
추천을 보류하거나 다른 행동을 할 때는 상품 선택을 비운다. 추천을 보류한 이유는 설명한다.
"""
