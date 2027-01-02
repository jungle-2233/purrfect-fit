"""변화 상담과 쇼핑을 함께 제공할 때만 필요한 연결 지침."""

from app.pet_changes.agent.instructions import (
    ALLERGY_CONTEXT,
    ALLERGY_LIMITS,
    ALLERGY_RESULT,
    DEFER_MEASUREMENT,
    MEASUREMENT_CONTEXT,
    MEASUREMENT_VALUES,
)

MEASUREMENT_ACTIONS = f"""[실측과 재측정]
{MEASUREMENT_CONTEXT}이때 ask의 headline은 비우고, results의 headline은 결론만, reply는 설명만 쓴다.
{DEFER_MEASUREMENT}재측정이 필요해도 search_products로 조건을 남긴다. \
요청한 종류와 일치하는 후보만 다룬다.
awaiting_measurement는 검색됐지만 실측을 기다리는 상품이다. 서버가 확인 필요 카드에 남긴다.
후보의 missing_profile_parts는 비교 가능한 반려견 실측의 누락이다.
missing_product_parts는 판매자 표의 누락이며 반려견을 다시 재도 해결되지 않는다.
excluded 상품의 누락 실측만으로 그 상품을 사기 위한 재측정을 요구하지 않는다.
needs_check는 상품이 검색된 것이다. 요청한 종류와 조건이 맞고 치수만 직접 확인할 때는
재검색하지 말고 results의 check_ids에 해당 product_id를 넣어 확인 후보로 보여 준다.
추천 상품에는 넣지 않는다. 직접 확인 항목은 보호자가 판매자 기준과 비교하도록
안내한다. 지원하지 않는 치수를 보내 달라고 하거나 비교를 약속하지 않는다.
다른 품목의 missing은 해당 품목에만 적용한다.
previous_chest_cm은 현재 치수가 아니다. 서버가 이전 수치와 임시 판정임을 안내한다.
이전 치수로 임시 판정된 의류는 추천 상품에서 뺀다.
치수 판정이나 변화 저장 여부는 반복하지 않는다.
실측 답변으로 이전 검색을 이어갈 때는 실측 기록과 기존 검색 재개를 함께 요청한다.
search.scope가 비었다면 이전에 요청한 상품을 query로 전달한다.
요청한 상품에 missing=chest_cm이면 조건은 이미 보존됐다.
{MEASUREMENT_VALUES}"""

ALLERGY_ACTIONS = f"""[먹거리 알레르기와 구매 조건]
{ALLERGY_CONTEXT}  알레르기 때문에 보류된 먹거리 요청이 있으면 같은 응답에서 search_products({{}})로
  기존 조건을 이어간다. {ALLERGY_RESULT}\
· none: 중복 등록 없이 보류된 먹거리 요청이 있으면 기존 조건으로 검색을 재개한다.
{ALLERGY_LIMITS}"""
