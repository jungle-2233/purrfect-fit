"""대화에서 인용한 조건을 검증하고 검색 범위를 확정한다."""

import re
from dataclasses import dataclass
from typing import Literal
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field

from app.codes.product_tags import PRODUCT_TAGS
from app.recommendations.schemas import SearchPurpose
from app.snack_verdicts.service import EDIBLE

MAX_QUERY_LENGTH = 500
TRAIT_LABELS = {
    "leg_insertion": ("다리 끼움 없음", "다리 끼우는 옷"),
    "rustling": ("바스락거리는 소재 제외", "바스락거리는 소재"),
    "thickness_thick": ("두꺼운 옷 제외", "두꺼운 옷"),
}
TRAIT_WORDS = {
    "leg_insertion": ("다리", "앞발", "소매"),
    "rustling": ("바스락",),
    "thickness_thick": ("두꺼", "두껍", "두툼"),
}
SEARCH_WORDS = {
    **TRAIT_WORDS,
    "walking": ("산책", "산책용"), "waterproof": ("방수",), "windproof": ("방풍",),
    "cold_protection": ("방한", "따뜻", "보온"), "lightweight": ("가벼", "가볍", "경량"),
    "thickness_thin": ("얇",), "back_zipper": ("등판 지퍼", "등지퍼", "등 지퍼"),
    "all_in_one": ("올인원",), "velcro": ("벨크로", "찍찍이"),
    "harness_compatible": ("하네스 호환",), "pullover": ("머리 통과",),
    "soft_texture": ("부드러", "부드럽", "부드러운"),
}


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
    quote: str = Field(description="상품에 요구한 조건의 연속된 원문. 반려견 상태 관찰은 제외.")


class SearchRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")
    follow_up: bool = False
    confirm_override: bool = False
    situation_quote: str | None = None
    proposed_category: str | None = None
    proposed_query: str = ""
    proposed_exclusion: str | None = None
    other_pet: bool = False
    prefer_cheaper: bool = False
    category: RequestedCategory | None = None
    search_quote: str | None = None
    pet_name_quote: str | None = None
    conditions: list[RequestedCondition] = Field(default_factory=list)


class SearchScope(BaseModel):
    category_code: str = Field(max_length=500)
    query: str = Field(max_length=MAX_QUERY_LENGTH)
    purpose: SearchPurpose = "general"
    traits: dict[str, bool] = Field(default_factory=dict)
    budget: int | None = None
    preferred_tags: list[str] = Field(default_factory=list)
    excluded_ingredients: list[str] = Field(default_factory=list)
    prefer_cheaper: bool = False


class SearchState(BaseModel):
    unresolved_constraint: str = ""
    scope: SearchScope | None = None
    pending_override: SearchScope | None = None
    awaiting_situation: bool = False
    awaiting_product: bool = False
    # 상품군을 되묻는 동안 기존 조건을 보존한다. 아직 지원 여부를 확정한 결과는 아니다.
    pending_conditions: list[RequestedCondition] = Field(default_factory=list)


@dataclass(frozen=True)
class TurnContext:
    user_id: UUID
    pet_id: UUID
    pet_name: str
    message: str
    dislikes: set[str]
    categories: dict[str, str]


def _is_valid_quote(quote: str, message: str) -> bool:
    return bool(quote.strip()) and quote in message


def _check_pet_name(context: TurnContext, pet_name_quote: str | None) -> str | None:
    # 모델이 프로필의 이름을 반복해도 조회 대상은 소유권을 확인한 pet_id로 고정한다.
    if pet_name_quote is None or pet_name_quote.strip() in (
        context.pet_name, f"{context.pet_name}가", f"{context.pet_name}이",
    ):
        return None
    if not _is_valid_quote(pet_name_quote, context.message):
        return "어느 아이의 상품을 찾으시는지 알려 주세요."
    if pet_name_quote.strip() != context.pet_name:
        return f"지금은 {context.pet_name} 기준으로 보고 있어요. 반려견을 확인해 주세요."
    return None


def _verified_budget(condition: RequestedCondition) -> int | None:
    text = "".join(condition.quote.split())
    match = re.fullmatch(
        r"(?:예산은?|최대)?([0-9]{1,9}|[0-9]{1,3}(?:,[0-9]{3}){1,2})(만)?원"
        r"(?:이하|까지|이내)?만?(?:쓸수있어(?:요)?)?",
        text,
    )
    if not match or condition.negated:
        return None
    amount = int(match[1].replace(",", "")) * (10000 if match[2] else 1)
    return amount if str(amount) == condition.value and amount <= 2147483647 else None


def _missing_constraint(
    message: str, conditions: list[RequestedCondition],
) -> str | None:
    for match in re.finditer(r"([가-힣A-Za-z]+?)\s*(?:제외|빼고|없는(?=\s|$))", message):
        if not any(
            item.negated and item.priority == "required"
            and (match[1] in item.quote or item.quote in match[0])
            for item in conditions
        ):
            return f"‘{match[0]}’ 조건에서 어떤 항목을 빼야 하는지 알려 주세요."
    prices = re.findall(r"[\d,]+\s*만?\s*원", message)
    budgets = [item for item in conditions if item.kind == "budget"]
    if prices and (
        len(prices) != 1 or re.search(r"원\s*(이상|초과|미만|부터|대|정도|쯤)", message)
        or re.search(r"배송비|총액|쿠폰|추가금", message)
        or len(budgets) != 1 or prices[0].lstrip(",") not in budgets[0].quote
    ):
        return "상품 기본가 기준으로 얼마까지 찾을까요?"
    # 관찰한 장면은 필수 용도가 아니다. "산책용"과 "산책 옷"은 누락을 검사한다.
    walking_request = re.search(r"산책(?:용|\s*(?:옷|의류|패딩|조끼|우비))", message)
    for code, words in SEARCH_WORDS.items():
        required = any(re.search(re.escape(word) + r"\s*(?:만|필수)", message) for word in words)
        if (required or (code == "walking" and walking_request)) and not any(
            item.kind == "product_tag" and item.value == code for item in conditions
        ):
            return f"‘{PRODUCT_TAGS[code]}’이 필수 조건인가요?"
    return None


def _apply_conditions(
    scope: SearchScope, conditions: list[RequestedCondition], message: str,
) -> str | None:
    """임시 범위에 검증한 조건을 적용한다. 실패하면 호출자는 임시 범위를 버린다."""
    for condition in conditions:
        code = condition.value
        if condition.kind == "ingredient" and condition.negated:
            if not code or code not in condition.quote or scope.category_code not in EDIBLE:
                return f"‘{condition.quote}’에서 제외할 원료와 먹거리 종류를 확인해 주세요."
            if code not in scope.excluded_ingredients:
                scope.excluded_ingredients.append(code)
            continue
        if condition.kind == "budget":
            amount = _verified_budget(condition)
            if amount is None or condition.priority != "required":
                return "상품 기본가 상한을 원 단위로 알려 주세요."
            if scope.budget is not None and amount > scope.budget:
                return "기존 예산을 바꾸시려면 새 요청으로 알려 주세요."
            scope.budget = amount
            continue
        if condition.kind == "product_tag" and code in PRODUCT_TAGS and any(
            word in condition.quote for word in SEARCH_WORDS.get(code, (PRODUCT_TAGS[code],))
        ):
            if condition.priority == "preferred" and not (
                condition.quote.endswith(("만", "필수"))
                or re.search(re.escape(condition.quote) + r"\s*(?:만|필수)", message)
            ):
                if not condition.negated and code not in scope.preferred_tags:
                    scope.preferred_tags.append(code)
                continue
            if code == "walking" and not condition.negated:
                scope.purpose = "walking"
                continue
            if code != "walking":
                if condition.negated and code not in TRAIT_LABELS:
                    return f"‘{condition.quote}’ 여부는 태그가 없어도 확정할 수 없어요."
                wanted = not condition.negated
                if code in scope.traits and scope.traits[code] != wanted:
                    return f"‘{PRODUCT_TAGS[code]}’ 조건이 충돌해요. 원하는 조건을 알려 주세요."
                scope.traits[code] = wanted
                continue
        if condition.priority == "preferred":
            continue
        return f"‘{condition.quote.strip()}’ 조건은 지금 확인할 수 없어요."

    scope.preferred_tags = [
        tag for tag in scope.preferred_tags if tag not in scope.traits
        and not (tag == "walking" and scope.purpose == "walking")
    ]
    return None


def condition_labels(scope: SearchScope | None, categories: dict[str, str]) -> list[str]:
    if scope is None:
        return []
    labels = [categories.get(scope.category_code, "전체 상품")]
    if scope.purpose == "walking":
        labels.append("산책")
    if scope.query:
        labels.append(scope.query)
    if scope.budget is not None:
        labels.append(f"기본가 {scope.budget:,}원 이하")
    if scope.prefer_cheaper:
        labels.append("낮은 기본가 선호")
    for code, wanted in scope.traits.items():
        if code in TRAIT_LABELS:
            labels.append(TRAIT_LABELS[code][wanted])
        else:
            labels.append(PRODUCT_TAGS[code] + ("" if wanted else " 태그 제외"))
    labels.extend(f"{PRODUCT_TAGS[tag]} 선호" for tag in scope.preferred_tags)
    labels.extend(f"{name} 제외" for name in scope.excluded_ingredients)
    return labels


def can_change_query(
    request: SearchRequest, previous: SearchState, scope: SearchScope, message: str,
) -> bool:
    """검색어 전체가 이번 상황에서 추론한 경우에만 교체할 수 있다."""
    if request.confirm_override or request.search_quote or not request.situation_quote:
        return False
    if previous.scope and previous.scope.query and scope.query == previous.scope.query:
        return False
    if request.proposed_category and not request.category:
        return not re.search(r"[가-힣A-Za-z]+\s*만(?:\s|[,.!?]|$)", message.replace("까지만", ""))
    return not any(term in message for term in scope.query.split())


def prepare_search(
    context: TurnContext, request: SearchRequest, previous: SearchState,
) -> SearchState:
    """조회 전 검증. 검증 실패 시 직전 범위를 보존하고 이유를 모델과 사용자에게 전달한다."""
    def blocked(reason: str) -> SearchState:
        return previous.model_copy(update={"unresolved_constraint": reason})

    message = context.message
    if request.other_pet:
        return blocked("선물 받을 아이의 치수를 확인해 주세요.")
    if reason := _check_pet_name(context, request.pet_name_quote):
        return blocked(reason)
    if request.confirm_override:
        if previous.pending_override and re.fullmatch(
            r"(?:응|네|예|좋아|그래|맞아|동의해)(?:요)?[.! ]*", message,
        ):
            return SearchState(scope=previous.pending_override)
        return blocked("이번 검색에서만 프로필과 다른 조건을 적용할까요?")

    follow_up = request.follow_up or message.startswith(("그중", "그 중", "거기서"))
    if follow_up and previous.unresolved_constraint:
        return previous
    if follow_up and not (
        previous.scope or previous.awaiting_product or previous.awaiting_situation
    ):
        return blocked("이어서 볼 검색이 없어요. 찾을 상품과 조건을 다시 알려 주세요.")

    category = request.category
    pending = previous.pending_conditions if follow_up else []
    # 이전 질문에서 이미 검증한 조건을 모델이 그대로 반복할 수 있다.
    current = [
        item for item in request.conditions if item not in pending or item.quote in message
    ]
    quotes = [item.quote for item in current]
    if category:
        quotes.append(category.quote)
    for quote in (request.search_quote, request.situation_quote):
        if quote is not None:
            quotes.append(quote)
    if any(not _is_valid_quote(quote, message) for quote in quotes):
        return blocked("찾을 상품과 조건을 다시 알려 주세요.")
    if missing := _missing_constraint(message, current):
        return blocked(missing)

    inherited = previous.scope if follow_up else None
    exclusion = request.proposed_exclusion
    situation = request.situation_quote or next((
        item.quote for item in current if item.negated and item.value == exclusion
    ), "")
    if exclusion and not any(word in situation for word in TRAIT_WORDS.get(exclusion, ())):
        return blocked("피해야 할 옷의 특징을 알려 주세요.")
    if request.proposed_query and not (situation or category or request.search_quote):
        return blocked("찾을 상품의 종류를 알려 주세요.")
    if not (category or request.search_quote or inherited or situation):
        return SearchState(
            awaiting_product=True, pending_conditions=[*pending, *current],
        )

    if request.proposed_category and not situation:
        return blocked("어떤 상황에 쓸 상품인지 알려 주세요.")
    code = category.code if category else inherited.category_code if inherited else (
        request.proposed_category or ""
    )
    if (category or code) and code not in context.categories:
        return blocked("어떤 종류의 상품을 찾으시는지 조금 더 알려 주세요.")
    if not code and (exclusion or request.proposed_query in ("옷", "의류")):
        code = "clothes"
    scope = inherited.model_copy(deep=True) if inherited else SearchScope(
        category_code=code, query="",
    )
    if scope.category_code != code:
        return blocked("이전 검색과 상품 종류가 달라요. 어떤 상품을 찾을까요?")

    proposed = request.proposed_query.strip()
    if not situation and proposed not in message:
        proposed = ""
    query = request.search_quote or (proposed if not inherited else "")
    if query in ("옷", "의류") and code == "clothes":
        query = ""
    for term in re.findall(r"(패딩|조끼|우비|티셔츠|후드|니트|코트|점퍼|원피스)\s*만", message):
        if term not in query and term not in scope.query:
            return blocked(f"‘{term}’만 찾으시는지 확인해 주세요.")
    query = " ".join(dict.fromkeys(f"{scope.query} {query}".split()))
    if len(query) > MAX_QUERY_LENGTH:
        return blocked("검색어가 너무 길어요. 필요한 조건을 알려 주세요.")
    scope.query = query
    scope.prefer_cheaper |= request.prefer_cheaper
    if exclusion:
        if scope.traits.get(exclusion):
            return blocked("앞서 요청한 특징과 충돌해요. 원하는 조건을 알려 주세요.")
        scope.traits[exclusion] = False

    if reason := _apply_conditions(scope, [*pending, *current], message):
        return blocked(reason)
    conflicts = [
        TRAIT_LABELS[tag][1] for tag, wanted in scope.traits.items()
        if wanted and tag in context.dislikes and not (inherited and inherited.traits.get(tag))
    ]
    if conflicts:
        return SearchState(pending_override=scope, unresolved_constraint=(
            f"{context.pet_name} 프로필에서 피하는 특징은 ‘{', '.join(conflicts)}’이에요. "
            "이번 검색에서만 이 특징이 있는 옷을 찾아볼까요?"
        ))
    return SearchState(scope=scope)
