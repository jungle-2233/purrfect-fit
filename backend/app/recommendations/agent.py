"""펫 에이전트의 상품 검색과 추천 한 턴."""

from asyncio import to_thread
from dataclasses import dataclass
from typing import Literal
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field
from pydantic_ai import Agent
from sqlalchemy.orm import Session

from app.codes.models import CommonCode
from app.core.ai import resolve_model, run_agent_guarded
from app.core.db import engine
from app.pets.service import get_pet
from app.recommendations.schemas import (
    ClothingPurpose,
    ClothingTurnRequest,
    ClothingTurnResponse,
    EvaluatedProductView,
    RecommendationResultView,
)
from app.recommendations.service import evaluate_clothing_turn


class RequestedCategory(BaseModel):
    model_config = ConfigDict(extra="forbid")

    code: str = Field(description="발화에 나온 상품군의 카탈로그 코드. 예: clothes, snack.")
    quote: str = Field(description="상품군을 드러내는 연속된 원문. 예: '산책 옷'에서 '옷'.")


class RequestedCondition(BaseModel):
    model_config = ConfigDict(extra="forbid")

    kind: Literal["product_tag", "budget", "ingredient", "other"] = Field(
        description=(
            "용도와 상품 특징은 product_tag, 지출 금액은 budget, "
            "먹거리 원료는 ingredient, 나머지는 other."
        )
    )
    value: str | None = Field(
        description="정규화한 값. 예: 산책 → walking, 방수 → waterproof. 모르면 null."
    )
    priority: Literal["required", "preferred"] = Field(
        description="꼭 지켜야 하면 required, 가능하면 반영할 조건은 preferred."
    )
    negated: bool = Field(description="'산책용 말고'처럼 이 특징이나 원료를 빼 달라면 true.")
    quote: str = Field(description="'방수가 되는 옷만'처럼 조건과 강도를 드러내는 연속된 원문.")


class TurnInterpretation(BaseModel):
    """사용자 발화를 해석한 값. 추천 실행이나 사용자에게 보여 줄 답변을 포함하지 않는다."""

    model_config = ConfigDict(extra="forbid")

    intent: Literal["recommendation", "unclear", "not_recommendation"] = Field(
        description=(
            "지금 상품을 찾아 달라면 recommendation, 의도가 확실하지 않으면 unclear, "
            "질문·가정 등 상품 추천을 실행하지 말아야 하면 not_recommendation."
        )
    )
    category: RequestedCategory | None = Field(description="언급한 상품군과 원문. 모르면 null.")
    search_quote: str | None = Field(
        default=None,
        description="상품명·브랜드·구체적인 상품 종류나 검색어의 원문. 없으면 null.",
    )
    pet_name_quote: str | None = Field(
        description="발화 속 반려견 이름만 조사 없이 원문에서 복사. 언급이 없으면 null."
    )
    conditions: list[RequestedCondition] = Field(
        description="사용자가 명시한 조건 전부. 나중에 적용할 수 없을 것 같아도 생략하지 않는다."
    )


@dataclass(frozen=True)
class TurnContext:
    user_id: UUID
    pet_id: UUID
    pet_name: str
    message: str


def _read_owned_pet_name(user_id: UUID, pet_id: UUID) -> str:
    with Session(engine) as db:
        return get_pet(db, user_id, pet_id).name


def _read_clothing_result(
    context: TurnContext, purpose: ClothingPurpose, *, query: str = ""
) -> RecommendationResultView:
    with Session(engine) as db:
        return evaluate_clothing_turn(db, context.user_id, context.pet_id, purpose, query=query)


def _is_registered_category(category: str) -> bool:
    with Session(engine) as db:
        return db.get(CommonCode, ("CATEGORY", category)) is not None


def _clarification(context: TurnContext, reply: str) -> ClothingTurnResponse:
    return ClothingTurnResponse(status="clarification", pet_id=context.pet_id, reply=reply)


def _is_valid_quote(quote: str, message: str) -> bool:
    return bool(quote.strip()) and quote in message


def _check_pet_name(context: TurnContext, pet_name_quote: str | None) -> str | None:
    if pet_name_quote is None:
        return None
    if not _is_valid_quote(pet_name_quote, context.message):
        return "어느 아이의 상품을 찾으시는지 알려 주세요."
    if pet_name_quote.strip() != context.pet_name:
        return f"지금은 {context.pet_name} 기준으로 보고 있어요. 반려견을 확인해 주세요."
    return None


def _resolve_clothing_purpose(
    context: TurnContext, conditions: list[RequestedCondition]
) -> ClothingPurpose | ClothingTurnResponse:
    for condition in conditions:
        if not _is_valid_quote(condition.quote, context.message):
            return _clarification(context, "어떤 조건을 원하시는지 조금 더 알려 주세요.")
        if condition.kind != "product_tag" or condition.value != "walking" or condition.negated:
            return _clarification(
                context,
                f"‘{condition.quote.strip()}’ 조건은 지금 확인할 수 없어요. "
                "일반 의류와 산책용 의류를 찾을 수 있어요.",
            )

    # 명시된 산책 요청이 해석에서 누락되면 일반 의류로 조용히 넓히지 않는다.
    if "산책" in context.message and not any("산책" in condition.quote for condition in conditions):
        return _clarification(context, "산책할 때 입힐 옷을 찾으시나요?")
    return "walking" if conditions else "general"


def _has_actionable_clothing_check(item: EvaluatedProductView) -> bool:
    size = item.size
    if not item.needs_check_action:
        return False
    if size.status == "fit" or (size.status == "ambiguous" and size.closest_size_id):
        return True
    # A partial garment chart gives the owner a specific measurement to ask for.
    return not size.missing_dog_parts and 0 < len(size.missing_product_parts) < 3


async def _recommend_clothing(
    context: TurnContext, purpose: ClothingPurpose, *, query: str
) -> ClothingTurnResponse:
    result = await to_thread(_read_clothing_result, context, purpose, query=query)
    visible_checks = [item for item in result.needs_check if _has_actionable_clothing_check(item)]
    if result.recommended:
        reply = (
            f"{context.pet_name}에게 맞고 지금 살 수 있는 옷을 "
            f"{len(result.recommended)}개 찾았어요."
        )
        next_action = None
    else:
        reply = result.blocked_by_reason or "지금 추천할 수 있는 옷을 찾지 못했어요."
        if visible_checks:
            reply = visible_checks[0].reasons[0]
            next_action = visible_checks[0].needs_check_action
        elif result.needs_check:
            action = result.needs_check[0].needs_check_action
            if action:
                reply = f"{reply} {action}"
            next_action = None
        elif result.excluded:
            next_action = "아래에서 제외한 이유를 확인해 주세요."
        elif query:
            next_action = "다른 상품명이나 검색어를 알려 주세요."
        else:
            next_action = "다른 용도의 옷을 원하시면 알려 주세요."
    result = result.model_copy(update={"needs_check": visible_checks})

    conditions = ["의류"]
    if purpose == "walking":
        conditions.append("산책")
    if query:
        conditions.append(query)
        reply = f"‘{query}’ 검색 첫 페이지 기준이에요. {reply}"
    return ClothingTurnResponse(
        status="evaluated",
        pet_id=context.pet_id,
        reply=reply,
        conditions=conditions,
        result=result,
        next_action=next_action,
    )


async def _explain_unavailable_recommendation(
    context: TurnContext, interpretation: TurnInterpretation
) -> ClothingTurnResponse:
    if interpretation.conditions:
        condition = interpretation.conditions[0]
        if not _is_valid_quote(condition.quote, context.message):
            return _clarification(context, "어떤 조건을 원하시는지 조금 더 알려 주세요.")
        return _clarification(
            context, f"‘{condition.quote.strip()}’ 조건은 현재 확인할 수 없어요."
        )

    category = interpretation.category
    if category and not await to_thread(_is_registered_category, category.code):
        return _clarification(context, "어떤 종류의 상품을 찾으시는지 조금 더 알려 주세요.")

    return _clarification(
        context,
        f"이 요청에는 아직 {context.pet_name}에게 맞는 상품을 확인해 드릴 수 없어요. "
        "일반 상품은 상품 목록에서 찾아볼 수 있어요.",
    )


async def _respond_to_interpretation(
    context: TurnContext, interpretation: TurnInterpretation
) -> ClothingTurnResponse:
    if reply := _check_pet_name(context, interpretation.pet_name_quote):
        return _clarification(context, reply)
    if interpretation.intent == "not_recommendation":
        return _clarification(context, "찾고 싶은 상품이 있으면 이름이나 종류를 말해 주세요.")

    category = interpretation.category
    search_quote = interpretation.search_quote
    if interpretation.intent == "unclear" or not (category or search_quote):
        return _clarification(context, "어떤 상품을 찾으시는지 조금 더 알려 주세요.")
    if category is not None and (
        not category.code.strip() or not _is_valid_quote(category.quote, context.message)
    ):
        return _clarification(context, "어떤 상품을 찾으시는지 조금 더 알려 주세요.")
    if search_quote is not None and not _is_valid_quote(search_quote, context.message):
        return _clarification(context, "찾으시는 상품 이름이나 검색어를 알려 주세요.")

    query = search_quote.strip() if search_quote else ""
    if category is None or category.code != "clothes":
        return await _explain_unavailable_recommendation(context, interpretation)
    purpose = _resolve_clothing_purpose(context, interpretation.conditions)
    if isinstance(purpose, ClothingTurnResponse):
        return purpose
    return await _recommend_clothing(context, purpose, query=query)


turn_interpreter = Agent(
    output_type=TurnInterpretation,
    instructions=(
        "반려견 쇼핑 요청에서 의도, 상품군, 반려견 이름, 조건을 추출한다. "
        "명확한 상품군은 해당 서비스 코드로 표현한다: 의류 clothes, 사료 food, 간식 snack, "
        "영양제·건강 health, 산책·외출 용품 outdoor, 위생·배변·목욕 hygiene, "
        "리빙·식기 living, 장난감·훈련 toy. 확실하지 않으면 category를 null로 둔다. "
        "상품명, 브랜드, '패딩'·'노즈워크 매트' 같은 구체적인 종류나 검색어는 "
        "search_quote에 연속된 원문을 그대로 담는다. 넓은 상품군만 있거나 "
        "'추천해줘'처럼 찾을 상품이 특정되지 않으면 검색어를 만들지 않는다. "
        "산책 용도는 product_tag의 walking, 방수는 product_tag의 waterproof다. "
        "상품 이름과 별개로 적용해야 하는 예산·원료·재질·용도·안전·적합성 조건은 "
        "conditions에 넣고 search_quote와 바꾸지 않는다. '안전한 장난감'의 안전 요건은 other다. "
        "의류의 기본 '맞는 옷'은 치수 판정을 요청하는 것이므로 별도 조건으로 넣지 않는다. "
        "예: '콩이 방수 산책 옷만'은 clothes와 waterproof 및 walking 두 조건이다. "
        "이번 버전에서 처리할 수 없다고 생각되는 조건도 삭제하지 않는다. "
        "부정이나 필수 조건을 선호로 바꾸지 않고, 추측해서 조건을 추가하지 않는다. "
        "인용은 발화에서 연속된 원문을 그대로 가져오고, 반려견 이름은 조사 없이 복사한다. "
        "상품, 판정, 재고 또는 보호자에게 보여 줄 답변을 생성하지 않는다."
    ),
    retries=0,
)


async def run_clothing_turn(user_id: UUID, payload: ClothingTurnRequest) -> ClothingTurnResponse:
    pet_name = await to_thread(_read_owned_pet_name, user_id, payload.pet_id)
    context = TurnContext(user_id, payload.pet_id, pet_name, payload.message)
    model, _ = resolve_model()
    interpretation = await run_agent_guarded(
        turn_interpreter, payload.message, model=model, purpose="interpret_pet_agent_turn"
    )
    return await _respond_to_interpretation(context, interpretation.output)
