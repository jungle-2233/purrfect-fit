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
from app.products.schemas import ProductPage
from app.products.service import list_products
from app.recommendations.continuation import (
    MAX_QUERY_LENGTH,
    PreviousTurn,
    SearchScope,
    issue_continuation,
    read_continuation,
)
from app.recommendations.schemas import (
    ClothingPurpose,
    ClothingTurnRequest,
    ClothingTurnResponse,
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

    intent: Literal["recommendation", "follow_up", "unclear", "not_recommendation"] = Field(
        description=(
            "새 상품 요청은 recommendation, 앞 질문의 답이나 직전 검색 좁히기는 follow_up, "
            "의도가 불확실하면 unclear, 질문·가정·상품 순번 참조는 not_recommendation."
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


def _read_catalog_matches(category: str, query: str) -> ProductPage | None:
    with Session(engine) as db:
        if category and db.get(CommonCode, ("CATEGORY", category)) is None:
            return None
        return list_products(db, page=1, query=query, category=category, sort="latest")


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


async def _recommend_clothing(
    context: TurnContext, purpose: ClothingPurpose, *, query: str
) -> ClothingTurnResponse:
    result = await to_thread(_read_clothing_result, context, purpose, query=query)
    if result.recommended:
        reply = (
            f"{context.pet_name}에게 맞고 지금 살 수 있는 옷을 "
            f"{len(result.recommended)}개 찾았어요."
        )
        next_action = None
    else:
        reply = result.blocked_by_reason or "지금 추천할 수 있는 옷을 찾지 못했어요."
        if result.needs_check:
            next_action = result.needs_check[0].needs_check_action
        elif result.excluded:
            next_action = "아래에서 제외한 이유를 확인해 주세요."
        elif query:
            next_action = "다른 상품명이나 검색어를 알려 주세요."
        else:
            next_action = "다른 용도의 옷을 원하시면 알려 주세요."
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


async def _search_catalog(
    context: TurnContext, scope: SearchScope, conditions: list[RequestedCondition]
) -> ClothingTurnResponse:
    if conditions:
        condition = conditions[0]
        if not _is_valid_quote(condition.quote, context.message):
            return _clarification(context, "어떤 조건을 원하시는지 조금 더 알려 주세요.")
        return _clarification(
            context, f"‘{condition.quote.strip()}’ 조건은 현재 확인할 수 없어요."
        )

    page = await to_thread(_read_catalog_matches, scope.category_code, scope.query)
    if page is None:
        return _clarification(context, "어떤 종류의 상품을 찾으시는지 조금 더 알려 주세요.")

    labels = [scope.category_label] if scope.category_label else []
    if scope.query and scope.query not in labels:
        labels.append(scope.query)
    reply = (
        "검색 조건에 맞는 상품이에요. 반려견 적합성이나 알레르기는 판정하지 않았어요."
        if page.items
        else "검색 조건에 맞는 상품을 찾지 못했어요."
    )
    return ClothingTurnResponse(
        status="searched",
        pet_id=context.pet_id,
        reply=reply,
        conditions=labels,
        catalog_matches=page,
        next_action=None if page.items else "다른 상품명이나 검색어를 알려 주세요.",
    )


def _resolve_search_scope(
    context: TurnContext, interpretation: TurnInterpretation, previous: PreviousTurn | None
) -> SearchScope | ClothingTurnResponse:
    if reply := _check_pet_name(context, interpretation.pet_name_quote):
        return _clarification(context, reply)
    if interpretation.intent == "not_recommendation":
        return _clarification(context, "찾고 싶은 상품이 있으면 이름이나 종류를 말해 주세요.")

    explicitly_relative = context.message.startswith(("그중", "그 중", "그 가운데"))
    is_follow_up = interpretation.intent == "follow_up" or explicitly_relative
    if is_follow_up and (previous is None or (explicitly_relative and previous.search is None)):
        return _clarification(
            context, "이어서 볼 검색이 없어요. 찾을 상품과 조건을 다시 알려 주세요."
        )

    inherited = previous.search if is_follow_up and previous else None
    category = interpretation.category
    search_quote = interpretation.search_quote
    if category is not None and (
        not category.code.strip()
        or len(category.code) > 500
        or not _is_valid_quote(category.quote, context.message)
    ):
        return _clarification(context, "어떤 상품을 찾으시는지 조금 더 알려 주세요.")
    if search_quote is not None and not _is_valid_quote(search_quote, context.message):
        return _clarification(context, "찾으시는 상품 이름이나 검색어를 알려 주세요.")

    if interpretation.intent == "unclear" or not (category or search_quote or inherited):
        answer = _clarification(context, "어떤 상품을 찾으시는지 조금 더 알려 주세요.")
        if not (inherited or category or search_quote or interpretation.conditions):
            answer.continuation = issue_continuation(
                context.user_id, context.pet_id, PreviousTurn(search=None)
            )
        return answer

    if inherited and not (search_quote or interpretation.conditions):
        return _clarification(context, "앞 검색에서 어떤 상품이나 브랜드로 좁힐까요?")

    category_code = category.code if category else ""
    category_label = category.quote.strip() if category else ""
    query = search_quote.strip() if search_quote else ""
    if inherited:
        if category_code and inherited.category_code and category_code != inherited.category_code:
            return _clarification(context, "앞 검색과 다른 상품군이에요. 새 요청으로 알려 주세요.")
        category_code = category_code or inherited.category_code
        category_label = category_label or inherited.category_label
        terms = f"{inherited.query} {query}".split()
        query = " ".join(dict.fromkeys(terms))
        if len(query) > MAX_QUERY_LENGTH:
            return _clarification(
                context, "검색어가 너무 길어요. 필요한 조건을 새 요청으로 알려 주세요."
            )

    # 경로를 바꾸기 전에 현재 턴의 근거를 검증하고, 이전 산책 조건은 그대로 이어받는다.
    purpose: ClothingPurpose = "general"
    if category_code == "clothes":
        current_purpose = _resolve_clothing_purpose(context, interpretation.conditions)
        if isinstance(current_purpose, ClothingTurnResponse):
            return current_purpose
        if current_purpose == "walking" or (inherited and inherited.purpose == "walking"):
            purpose = "walking"

    return SearchScope(
        category_code=category_code, category_label=category_label, query=query, purpose=purpose
    )


async def _respond_to_interpretation(
    context: TurnContext, interpretation: TurnInterpretation, previous: PreviousTurn | None
) -> ClothingTurnResponse:
    scope = _resolve_search_scope(context, interpretation, previous)
    if isinstance(scope, ClothingTurnResponse):
        return scope

    if scope.category_code == "clothes":
        answer = await _recommend_clothing(context, scope.purpose, query=scope.query)
    else:
        answer = await _search_catalog(context, scope, interpretation.conditions)
    if answer.status != "clarification":
        answer.continuation = issue_continuation(
            context.user_id, context.pet_id, PreviousTurn(search=scope)
        )
    return answer


turn_interpreter = Agent(
    output_type=TurnInterpretation,
    instructions=(
        "반려견 쇼핑 요청에서 의도, 상품군, 반려견 이름, 조건을 추출한다. "
        "상품 종류를 되묻고 나서 '산책 옷'처럼 답하거나, "
        "'그중 도그아이만'처럼 직전 검색의 조건을 좁히는 말은 follow_up이다. "
        "직전 조건을 그대로 복사하지 말고 이번 발화에 나온 정보만 추출한다. "
        "새 요청은 이전 상태가 있어도 recommendation이다. "
        "'그중 첫 번째'처럼 순번으로 이전 상품을 가리키면 not_recommendation이다. "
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
    previous = (
        read_continuation(payload.continuation, user_id, payload.pet_id)
        if payload.continuation else None
    )
    prompt = payload.message
    if previous:
        prior_status = "직전 검색 있음" if previous.search else "상품 종류를 물어봤음"
        prompt = f"이전 상태: {prior_status}\n이번 발화:\n{payload.message}"

    model, _ = resolve_model()
    interpretation = await run_agent_guarded(
        turn_interpreter, prompt, model=model, purpose="interpret_pet_agent_turn"
    )
    return await _respond_to_interpretation(context, interpretation.output, previous)
