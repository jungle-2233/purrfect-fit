"""모델에 공개할 추천 후보와 최종 선택 범위. 조회·저장·모델 재시도는 호출자가 맡는다."""

from typing import Literal
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field, field_validator

from app.recommendations.schemas import EvaluatedProductView, RecommendationResultView
from app.recommendations.search_scope import RequestedCondition

MAX_TURN_TOOLS = 4
MAX_ITEM_PICKS = 3


class ShoppingAnswer(BaseModel):
    model_config = ConfigDict(extra="forbid")
    action: Literal["ask", "reply", "results"]
    safety: Literal["urgent", "medical"] | None = Field(
        default=None,
        description="응급 신호는 urgent, 진단·치료·투약 요청은 medical. 건강 배경만 있으면 null.",
    )
    reply: str = Field(default="", max_length=500)
    quick_replies: list[str] = Field(default_factory=list)
    product_ids: list[UUID] = Field(
        default_factory=list, max_length=MAX_TURN_TOOLS * MAX_ITEM_PICKS,
        description="이번 턴에서 조회한 품목당 최대 3개. 기존 화면의 다른 품목은 자동 유지된다.",
    )
    conditions: list[RequestedCondition] = Field(default_factory=list)
    stock_action: Literal["view", "reoffer", "accept", "decline"] | None = None
    measurement_target: Literal["chest_cm"] | None = Field(
        default=None, description="가슴둘레 실측을 직접 요청할 때만 chest_cm. 그 외에는 null.",
    )
    corrected_allergy_quote: str | None = Field(
        default=None, description="알레르기 정정 시 이번 원문에서 잘못 말했던 이전 원료명만 "
        "인용. 새 원료는 record_pet_changes로 전달한다. 추가·모호한 정정은 null.",
    )

    def is_unconditional_acceptance(self) -> bool:
        """추가 조건이나 질문이 섞인 답으로 이전 제안을 실행하지 않는다."""
        return (
            self.action == "reply" and self.stock_action == "accept"
            and not self.safety and not self.conditions and not self.product_ids
            and self.corrected_allergy_quote is None and self.measurement_target is None
        )

    @field_validator("quick_replies", mode="before")
    @classmethod
    def validate_quick_replies(cls, value: object) -> list[str]:
        # 선택지만 잘못된 경우에는 질문 전체를 재생성하지 않는다.
        if not isinstance(value, list) or len(value) > 4:
            return []

        replies: list[str] = []
        for item in value:
            if not isinstance(item, str):
                return []
            text = item.strip()
            if not text or len(text) > 25 or text in replies or not text.isprintable():
                return []
            replies.append(text)
        return replies


class InvalidProductSelection(ValueError):
    """모델이 현재 추천 범위에서 다시 선택해야 한다."""


def recommendation_candidates(result: RecommendationResultView) -> list[EvaluatedProductView]:
    # 상위 세 후보의 치수 판정이 한쪽에 몰리면 비교할 다른 판정 한 건도 공개한다.
    candidates = result.recommended[:3]
    if len(result.recommended) <= 3:
        return candidates

    missing = {"fit", "ambiguous"} - {item.size.status for item in candidates}
    if len(missing) == 1:
        for item in result.recommended[3:]:
            if item.size.status in missing:
                candidates.append(item)
                break
    # 첫 세 후보와 치수 비교 대상의 번호를 유지하고, 추가 후보는 간략 정보만 공개한다.
    for item in result.recommended[3:8]:
        if item not in candidates and len(candidates) < 8:
            candidates.append(item)
    return candidates


def update_candidates(
    allowed: dict[UUID, EvaluatedProductView], result: RecommendationResultView,
) -> None:
    """이번 턴에서 공개한 후보만 유지하고, 재판정된 상품은 최신 결과를 따른다."""
    for item in result.needs_check + result.excluded:
        allowed.pop(item.product_id, None)
    for item in result.recommended:
        if item.product_id in allowed:
            allowed[item.product_id] = item
    allowed.update((item.product_id, item) for item in recommendation_candidates(result))


def resolve_recommendations(
    allowed: dict[UUID, EvaluatedProductView], product_ids: list[UUID], *, has_explanation: bool,
) -> list[EvaluatedProductView]:
    """현재 공개한 후보에서만 모델의 순서대로 서버 상품을 돌려준다."""
    if allowed and not product_ids and not has_explanation:
        raise InvalidProductSelection("추천할 상품을 선택하거나 추천을 보류한 이유를 설명하세요.")

    selected = set(product_ids)
    if len(selected) != len(product_ids) or not selected <= allowed.keys():
        raise InvalidProductSelection("이번 턴의 최신 available_ids에서 중복 없이 선택하세요.")

    return [allowed[key] for key in product_ids]
