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
from app.recommendations.chat_store import load_chat, store_turn
from app.recommendations.schemas import (
    ChatSessionView,
    ClothingPurpose,
    ClothingTurnRequest,
    ClothingTurnResponse,
    EvaluatedProductView,
    RecommendationResultView,
)
from app.recommendations.service import evaluate_clothing_turn

MAX_QUERY_LENGTH = 500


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


class SearchScope(BaseModel):
    category_code: str = Field(max_length=500)
    category_label: str = Field(max_length=500)
    query: str = Field(max_length=MAX_QUERY_LENGTH)
    purpose: ClothingPurpose = "general"


class SearchState(BaseModel):
    scope: SearchScope | None = None
    awaiting_product: bool = False
    # 상품군을 되묻는 동안 기존 조건을 보존한다. 아직 지원 여부를 확정한 결과는 아니다.
    pending_conditions: list[RequestedCondition] = Field(default_factory=list)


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
    context: TurnContext,
    current_conditions: list[RequestedCondition],
    pending_conditions: list[RequestedCondition],
) -> ClothingPurpose | ClothingTurnResponse:
    conditions = [*pending_conditions, *current_conditions]
    for condition in conditions:
        if condition.kind != "product_tag" or condition.value != "walking" or condition.negated:
            return _clarification(
                context,
                f"‘{condition.quote.strip()}’ 조건은 지금 확인할 수 없어요. "
                "일반 의류와 산책용 의류를 찾을 수 있어요.",
            )

    # 명시된 산책 요청이 해석에서 누락되면 일반 의류로 조용히 넓히지 않는다.
    if "산책" in context.message and not any(
        "산책" in condition.quote for condition in current_conditions
    ):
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


def _clothing_condition_labels(purpose: ClothingPurpose, query: str) -> list[str]:
    labels = ["의류"]
    if purpose == "walking":
        labels.append("산책")
    if query:
        labels.append(query)
    return labels


def _active_condition_labels(state: SearchState) -> list[str]:
    if state.scope is None or state.scope.category_code != "clothes":
        return []
    return _clothing_condition_labels(state.scope.purpose, state.scope.query)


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

    if query:
        reply = f"‘{query}’ 검색 첫 페이지 기준이에요. {reply}"
    return ClothingTurnResponse(
        status="evaluated",
        pet_id=context.pet_id,
        reply=reply,
        conditions=_clothing_condition_labels(purpose, query),
        result=result,
        next_action=next_action,
    )


async def _explain_unavailable_recommendation(
    context: TurnContext, category: str
) -> ClothingTurnResponse:
    if category and not await to_thread(_is_registered_category, category):
        return _clarification(context, "어떤 종류의 상품을 찾으시는지 조금 더 알려 주세요.")

    return _clarification(
        context,
        f"이 요청에는 아직 {context.pet_name}에게 맞는 상품을 확인해 드릴 수 없어요. "
        "일반 상품은 상품 목록에서 찾아볼 수 있어요.",
    )


def _resolve_search_scope(
    context: TurnContext, interpretation: TurnInterpretation, previous: SearchState
) -> tuple[SearchScope | ClothingTurnResponse, SearchState]:
    empty_state = SearchState()
    if reply := _check_pet_name(context, interpretation.pet_name_quote):
        return _clarification(context, reply), empty_state
    if interpretation.intent == "not_recommendation":
        return (
            _clarification(context, "찾고 싶은 상품이 있으면 이름이나 종류를 말해 주세요."),
            empty_state,
        )

    explicitly_relative = context.message.startswith(("그중", "그 중", "그 가운데"))
    is_follow_up = interpretation.intent == "follow_up" or explicitly_relative
    can_answer_question = previous.awaiting_product and not explicitly_relative
    can_follow_up = previous.scope is not None or can_answer_question
    if is_follow_up and not can_follow_up:
        return (
            _clarification(
                context, "이어서 볼 검색이 없어요. 찾을 상품과 조건을 다시 알려 주세요."
            ),
            empty_state,
        )

    inherited = previous.scope if is_follow_up else None
    pending = previous.pending_conditions if is_follow_up and previous.awaiting_product else []
    category = interpretation.category
    search_quote = interpretation.search_quote
    conditions = interpretation.conditions
    if category is not None and (
        not category.code.strip()
        or len(category.code) > 500
        or not _is_valid_quote(category.quote, context.message)
    ):
        return _clarification(context, "어떤 상품을 찾으시는지 조금 더 알려 주세요."), empty_state
    if search_quote is not None and not _is_valid_quote(search_quote, context.message):
        return _clarification(context, "찾으시는 상품 이름이나 검색어를 알려 주세요."), empty_state
    if any(not _is_valid_quote(item.quote, context.message) for item in conditions):
        return _clarification(context, "어떤 조건을 원하시는지 조금 더 알려 주세요."), empty_state

    if interpretation.intent == "unclear" or not (category or search_quote or inherited):
        answer = _clarification(context, "어떤 상품을 찾으시는지 조금 더 알려 주세요.")
        if not (inherited or category or search_quote):
            return answer, SearchState(
                awaiting_product=True, pending_conditions=[*pending, *conditions],
            )
        return answer, empty_state

    if inherited and not (search_quote or conditions):
        return _clarification(context, "앞 검색에서 어떤 상품이나 브랜드로 좁힐까요?"), previous

    category_code = category.code if category else ""
    category_label = category.quote.strip() if category else ""
    query = search_quote.strip() if search_quote else ""
    if inherited:
        if category_code and inherited.category_code and category_code != inherited.category_code:
            return (
                _clarification(context, "앞 검색과 다른 상품군이에요. 새 요청으로 알려 주세요."),
                empty_state,
            )
        category_code = category_code or inherited.category_code
        category_label = category_label or inherited.category_label
        terms = f"{inherited.query} {query}".split()
        query = " ".join(dict.fromkeys(terms))
        if len(query) > MAX_QUERY_LENGTH:
            return (
                _clarification(
                    context, "검색어가 너무 길어요. 필요한 조건을 새 요청으로 알려 주세요."
                ),
                empty_state,
            )

    # 경로를 바꾸기 전에 현재 턴의 근거를 검증하고, 이전 산책 조건은 그대로 이어받는다.
    purpose: ClothingPurpose = "general"
    if category_code == "clothes":
        current_purpose = _resolve_clothing_purpose(context, conditions, pending)
        if isinstance(current_purpose, ClothingTurnResponse):
            return current_purpose, empty_state
        if current_purpose == "walking" or (inherited and inherited.purpose == "walking"):
            purpose = "walking"
    elif pending or conditions:
        condition = (pending or conditions)[0]
        return (
            _clarification(context, f"‘{condition.quote.strip()}’ 조건은 현재 확인할 수 없어요."),
            empty_state,
        )

    scope = SearchScope(
        category_code=category_code, category_label=category_label, query=query, purpose=purpose
    )
    return scope, SearchState(scope=scope)


async def _respond_to_interpretation(
    context: TurnContext, interpretation: TurnInterpretation, previous: SearchState
) -> tuple[ClothingTurnResponse, SearchState]:
    scope, state = _resolve_search_scope(context, interpretation, previous)
    if isinstance(scope, ClothingTurnResponse):
        return scope, state

    if scope.category_code == "clothes":
        answer = await _recommend_clothing(context, scope.purpose, query=scope.query)
    else:
        answer = await _explain_unavailable_recommendation(context, scope.category_code)
    return answer, state if answer.status != "clarification" else SearchState()


turn_interpreter = Agent(
    output_type=TurnInterpretation,
    instructions=(
        "반려견 쇼핑 요청에서 의도, 상품군, 반려견 이름, 조건을 추출한다. "
        "상품 종류를 되묻고 나서 '산책 옷'처럼 답하거나, "
        "'그중 도그아이만'처럼 직전 검색의 조건을 좁히는 말은 follow_up이다. "
        "앞에서 산책용 상품의 종류를 물었고 이번 답이 '옷'이면 follow_up이다. "
        "직전 조건을 그대로 복사하지 말고 이번 발화에 나온 정보만 추출한다. "
        "새 요청은 이전 상태가 있어도 recommendation이다. "
        "'그중 첫 번째'처럼 순번으로 이전 상품을 가리키면 not_recommendation이다. "
        "명확한 상품군은 해당 서비스 코드로 표현한다: 의류 clothes, 사료 food, 간식 snack, "
        "영양제·건강 health, 산책·외출 용품 outdoor, 위생·배변·목욕 hygiene, "
        "리빙·식기 living, 장난감·훈련 toy. 확실하지 않으면 category를 null로 둔다. "
        "상품 종류를 말하지 않고 용도만 말하면 용도를 상품군으로 추측하지 않는다. "
        "'산책할 때 쓸 거 찾아줘'는 recommendation, category와 search_quote는 null, "
        "conditions는 산책 용도 walking이다. '산책 용품 찾아줘'는 outdoor다. "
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
    chat = await load_chat(user_id, payload.pet_id, payload.session_id)
    previous = SearchState.model_validate(chat.metadata)
    prompt = payload.message
    if previous.scope or previous.awaiting_product:
        prompt = (
            f"서버의 현재 검색 상태: {previous.model_dump_json()}\n"
            f"이번 발화:\n{payload.message}"
        )

    model, _ = resolve_model()
    interpretation = await run_agent_guarded(
        turn_interpreter, prompt, message_history=chat.conversation.messages,
        model=model, purpose="interpret_pet_agent_turn",
    )
    answer, state = await _respond_to_interpretation(context, interpretation.output, previous)
    await store_turn(chat, payload.message, answer.reply, state.model_dump(mode="json"))
    return answer.model_copy(update={
        "session_id": chat.session_id,
        "active_conditions": _active_condition_labels(state),
    })


async def read_chat_session(user_id: UUID, pet_id: UUID, session_id: UUID) -> ChatSessionView:
    await to_thread(_read_owned_pet_name, user_id, pet_id)
    chat = await load_chat(user_id, pet_id, session_id)
    return ChatSessionView(
        session_id=session_id,
        pet_id=pet_id,
        messages=chat.visible_messages(),
        active_conditions=_active_condition_labels(SearchState.model_validate(chat.metadata)),
    )
