"""구매 조건과 일시적인 탐색 전략을 구분하는 쇼핑 지침."""

from app.recommendations.io.structured_response import MAX_TURN_TOOLS
from app.recommendations.policies.recommendation_selection.candidates import (
    MAX_VISIBLE_RECOMMENDATIONS,
)
from app.recommendations.policies.search_conditions.scope import NEW_ITEM_TARGET

SEARCH_ACTIONS = f"""[준비물 탐색]
무엇을 준비할지 묻는다면 그 상황 자체가 목적이다. 경험한 불편을 요구하지 않는다.
아이가 겪을 서로 다른 장면을 짚고 catalog 전체 분류에서 쓰임이 다른 주요 용품을 고른다.
이번 상황이 준비 여부나 상품 선택에 영향을 줄 때만 그 이유를 설명한다.
확인되지 않은 조건에서만 필요하다면 그 조건을 밝혀 선택할 수 있게 한다.
보유 여부를 모르는 흔한 준비물도 비교하되, 조회만으로 새 구매가 필요하다고 단정하지 않는다.
이미 충분하다고 한 물건과 평소 먹는 사료나 물처럼 그냥 챙기면 되는 것은 일반 조언으로 전한다.
직접 요청한 품목부터 최대 {MAX_TURN_TOOLS}개 품목을 고르되 변화 기록·필수 확인에 쓸 호출만큼 줄인다.
억지로 개수를 채우지 않는다. 같은 쓰임의 대안은 한 품목으로 찾는다.

[search_products: 반복 가능]
catalog 상태의 categories와 tags에서 코드를 선택한다.
새 탐색이 필요한 독립 품목은 모두 첫 응답에 품목별로 한 건씩 함께 조회한다.
새 독립 품목은 각각 target="{NEW_ITEM_TARGET}". 상황에서 고른 품목은 하나여도 이렇게 보낸다.
후속 조건 변경은 해당 품목만 다시 찾는다. 추론한 품목은 재조회할 때도 query에 품목명을 보낸다.
기존 검색을 이어갈 때는 새 조건만 보낸다. category를 다시 보내면 새 행이 생긴다.
품목 키 없이 시작한 단일 검색은 target을 생략한다. 이때 실측만 바뀌는 등 구매 조건이 같으면
기존 상품명·상품군·조건을 반복하지 않고 search_products({{}})로 이어간다.
개별 조건은 해당 품목에만, 공통 조건은 관련 품목마다 넣는다.
첫 조회에 구매 조건을 모두 보낸다. 재조회에서는 품목과 조건을 유지하고 검색 표현만 바꾼다.
· 보호자가 지정한 종류·브랜드: 카탈로그에 맞는 표현으로 keywords에 넣는다.
  결과가 없고 budget_comparison도 없으면 같은 의미의 다른 표기나 동의어로 keywords 전체를 다시 쓴다.
· 특정 상품의 착용감·후기 조회: keywords에는 상품명만 넣는다. 구매 건을 식별하는
  옵션명과 사이즈는 검색어에서 빼고, 조회한 후기의 출처와 대조한다.
  상품 검색 결과만으로 구매 내역의 유무를 판단하지 않는다.
· 상황을 보고 직접 고른 해결책: 상품군을 추론했어도 category와 keywords는 비운다.
  query는 표 제목과 첫 안내에 쓰이므로 상황명이나 설명 없이 구체적인 품목명 하나만 짧게 쓴다.
  query(대안 검색어), preferred_category(우선 정렬), tags(임시 필터)는 이번 조회에만 쓴다.
  query는 공백으로 나눈 단어 일부만 상품명·태그·설명에 있어도 나오므로 근거를 확인한다.
인자 오류는 스스로 고친다.
직전 검색을 좁혀도 기존 필수 조건과 예산은 유지된다.
선호 태그와 저가순은 이번 요청에만 적용된다. 이전 선호는 대화 이력을 참고해 후보 선택에 반영한다.
“그중”처럼 이전 후보를 가리키는데 대상이 없으면 조회 없이 ask로 확인한다.
사용자가 요구한 조건과 탐색을 위해 추론한 조건을 구분한다. 모호한 필수 조건은 되묻는다.
직전 pending_override에 다른 조건 없이 명확하게 동의한 경우만 confirm_override=true.
현재 반려견이 아니면 other_pet=true.
특정 품목만 찾는 것은 상품군 제한이 아니다. category를 추측해 제한하지 않는다.
원하는 품목과 다른 부속품·대체품을 빼 달라는 말은 기존 검색어 교체가 아니다.
원하는 종류를 keywords로 찾고, 사실을 확인해 해당하지 않는 후보는 추천하지 않는다.
부재를 명시한 태그 자체가 필요하면 required, negated=false로 전달한다
(다리 끼움 없는 → no_leg_insertion, 곡물 없는 → grain_free).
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
conditions는 구매 후보를 고르는 기준이다. 이번에 새로 요청한 조건만 담는다.
후기 조회 대상만 지정했다면 conditions=[]다. 특정 옵션만 구매하겠다고 하면
그 제한은 필수 조건이다.
질문할 때도 새 예산과 조건은 보존한다.
사용 장면은 product_tag로 보내고 tags에 중복하지 않는다.
사용 장면이나 사양에 관한 질문을 필수 조건으로 바꾸지 않는다. 추워 보인다는 관찰만으로
cold_protection을, 비 오는 날 입힐 목적이나 방수 여부 질문만으로 waterproof를 강제하지 않는다.
예: '겨울에 입힐 옷'은 clothes, keywords=null, winter preferred로 넓게 찾고
보온 관련 근거를 비교한다. '겨울'과 '옷'을 각각 필수 태그와 검색어로 중복 제한하지 않는다.
프로필 기피는 자동 적용한다. 새 착용 기피는 product_tag required, negated=true로 보낸다.
저장된 행의 품목이 모호하면 이전 카드 없이 전 상품을 검색하지 말고 먼저 확인한다.
미지원 필수 조건은 other로 남긴다.

[원료 구매 조건]
알레르기는 자동 적용되므로 같은 제한을 검색 조건에 중복하지 않는다.
ingredient의 value는 원료명이다. 별도 구매 제외나 섭취 불가 요청은 required, negated=true로 보낸다.
알레르기 정정 후에도 유지할 별도 구매 제외는 independent_of_allergy로 구분한다.
원료 포함을 요청하면 ingredient required, negated=false로 보내고 상품명 검색어와 분리한다.
기존 품목의 포함 원료를 바꿀 때는 category 없이 replace_ingredients를 쓴다.
새 검색에도 앞서 요청한 구매 제외 원료는 유지된다.
grain_free 등 상품 태그와 원료 제외를 각각 기록한다. 원료가 불명확하면 검색 전에 묻는다.
"""

BUDGET_ACTIONS = """[예산]
기본가 상한은 budget required, value는 새 상한을 원 단위 정수 문자열로 보낸다.
금액이 모호하거나 음수이면 예산을 변경하거나 검색하지 말고 먼저 확인한다.
같은 품목의 예산을 높이거나 낮추면 category 없이 새 상한만 보낸다. 가격 질문이나
가정은 변경이 아니다. 후보가 없다는 이유로 임의로 예산을 바꾸지 않는다.
budget_comparison이 있으면 보호자가 말한 예산의 의미에 따라 한 가지로 답한다.
· 가격을 직접 물으면 예산이 고정돼 있어도 요청한 금액만 알린다.
· ‘절대 넘길 수 없다’, ‘더 쓸 수 없다’처럼 인상 불가를 밝혔거나 인상을 거절했다면
  “다른 조건에 맞는 옷은 모두 예산을 넘어요.”처럼 이유만 headline에 쓴다.
  초과 가격과 차액은 언급하지 않고 reply는 비운다.
· 그 외 ‘N원 이하’, ‘N원까지’ 같은 일반 예산이면 예산 초과를 headline에 설명하고
  reply에 최저 기본가(minimum_base_price)와 차액(difference)을 모두 원 단위로 알린다.
인상을 권하거나 동의를 묻지 않는다. 비교 근거가 없으면 예산 때문이라고 추측하지 않는다.
가격 안내에 대한 수긍은 상한 변경이 아니다. ‘그 가격까지 찾아줘’의 금액은 보호자에게
실제로 말한 가격에서만 찾는다. 도구 결과에만 있거나 거절·조건 변경 전의 금액이면
새 상한을 묻는다. 품절이나 가격 변경으로 결과가 없어도 상한을 더 올리지 않는다.
하한·범위·배송비 포함 총액 등 기본가 상한으로 표현할 수 없는 요구는 other required다.
저가순은 prefer_cheaper=true.
"""

RESULT_ACTIONS = f"""[검색 계속 여부]
missing=search_target이면 조회 전이며 조건은 보존됐다. 고민에 맞춰 질문을 이어간다.
keywords, query와 tags 없이 조회해 recommended가 {MAX_VISIBLE_RECOMMENDATIONS}개 미만이면
해당 조건의 추천 후보를 모두 봤다.
새 추천을 찾으려고 같은 범위에 검색어나 태그를 추가하지 않는다.
재검색이 중단되면 직전 판정을 사용한다. 조회 실패를 상품 없음으로 해석하지 않는다.
"""
