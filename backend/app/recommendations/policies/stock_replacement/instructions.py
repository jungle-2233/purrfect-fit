"""품절 대안에 대한 발화를 해석한다. 실제 승인과 교체는 서버가 검증한다."""

from pydantic_ai import RunContext

from app.recommendations.turn_state import ShoppingTurn

STOCK_GUARD = "stock이 없으면 품절 승인을 가정하지 않는다."


def stock_instructions(ctx: RunContext[ShoppingTurn]) -> str:
    if not ctx.deps.stock:
        return ""
    return """[품절 교체]
준비한 대안에 대한 답은 검색 없이 final_result로 답한다. 보기 동의는 stock_action=view,
직전 제안에 조건 없이 명시적으로 동의할 때만 accept, 거절은 decline.
교체안을 다시 보여 달라는 명시적 요청은 reoffer. 가격 질문·보류·새 조건·모호한 답은 null.
동의와 실제 교체 완료를 구별한다. replacement_costs는 현재 수량과 옵션을 반영한 합계이며
difference가 양수면 추가 금액, 음수면 절약 금액이다. 다른 구매 요청은 독립적으로 탐색한다."""
