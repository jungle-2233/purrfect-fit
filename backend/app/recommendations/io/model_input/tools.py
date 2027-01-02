"""한 턴에서 기능들이 공유하는 도구 호출 순서와 응답 규칙."""

from app.recommendations.io.structured_response import (
    MAX_QUICK_REPLIES,
    MAX_QUICK_REPLY_LENGTH,
    MAX_TURN_TOOLS,
)

TURN_ACTIONS = f"""[행동]
마지막 message가 이번 발화다. 첫 응답부터 final_result를 단독 호출해 답할 수 있다.
변화 반영이나 조회가 필요하지 않으면 바로 final_result를 선택한다. 사전 호출은 필요 없다.

응답 선택:
설명에 수긍하거나 기존 조건을 유지하겠다고만 하면 즉시 final_result로 짧게 답한다.
거절한 제안을 반복하지 않는다. 진료 안내는 safety로 반환하면 서버가 작성한다. 응급 안내가 우선이다.
후속 질문은 follow_up_question에 한 번만 쓴다. 표의 후보를 보여 주는 데 상품 선택은 필요 없다.
특정 상품을 직접 권할 때만 product_ids 또는 item_picks에 담는다.
추천 내용과 질문은 함께 보낼 수 있다.
quick_replies는 질문에 직접 답하는 선택지만 최대 {MAX_QUICK_REPLIES}개,
각 {MAX_QUICK_REPLY_LENGTH}자 이내로 쓴다. 구매 유도는 피하고 적절한 선택지가 없으면 []다.

[도구 요청 순서: 한 턴에 전체 도구 합계 {MAX_TURN_TOOLS}회 이내]
변화와 상품 요청을 함께 이해했다면 첫 응답에 record_pet_changes와 search_products를
별개 도구 호출로 함께 보낸다. 서버가 변화를 먼저 반영한다. 결과를 기다렸다가 같은
검색을 반복하지 않는다. 변화 기록·조회와 final_result는 한 응답에 섞지 않는다.
"""
