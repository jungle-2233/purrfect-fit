"""대화에서 인용한 조건을 검증하고 검색 범위를 확정한다."""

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


class RequestedCategory(BaseModel):
    model_config = ConfigDict(extra="forbid")

    code: str = Field(description="발화에 나온 상품군의 카탈로그 코드. 예: clothes, snack.")
    quote: str = Field(description="상품군을 드러내는 연속된 원문. 예: '산책 옷'에서 '옷'.")


class RequestedCondition(BaseModel):
    model_config = ConfigDict(extra="forbid")

    kind: Literal["product_tag", "budget", "ingredient", "other"] = Field(
        description=(
            "용도·기능·착용 방식은 product_tag. 찾는 상품 종류·브랜드는 태그가 아닌 "
            "search_quote로 검색한다. 지출 금액은 budget, "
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
    replaced_query_quote: str | None = Field(
        default=None, description="이전 상품 종류를 명시적으로 바꿀 때만 이번 발화의 기존 종류. "
        "예: 패딩 말고 조끼는? → follow_up=true, replaced_query_quote=패딩, search_quote=조끼.",
    )
    confirm_override: bool = False
    situation_quote: str | None = None
    proposed_category: str | None = Field(
        default=None, description="근거가 충분할 때만 우선 정렬할 상품군 코드. 생략 가능.",
    )
    proposed_query: str = ""
    proposed_exclusion: str | None = Field(
        default=None, description="이번 발화에서 추론한 기피 코드 하나. 프로필 기피는 null.",
    )
    other_pet: bool = False
    prefer_cheaper: bool = False
    category: RequestedCategory | None = None
    search_quote: str | None = Field(
        default=None,
        description=(
            "찾아 달라고 직접 지정한 상품 종류·브랜드의 원문. 같은 이름의 태그가 있어도 "
            "이 필드로 검색한다. 예: 새 패딩 찾아줘 → 패딩. 현재 쓰는 물건은 제외."
        ),
    )
    pet_name_quote: str | None = None
    conditions: list[RequestedCondition] = Field(default_factory=list)


class SearchScope(BaseModel):
    category_code: str = Field(max_length=500)
    query: str = Field(max_length=MAX_QUERY_LENGTH)
    category_inferred: bool = False
    query_inferred: bool = False
    purpose: SearchPurpose = "general"
    traits: dict[str, bool] = Field(default_factory=dict)
    budget: int | None = None
    preferred_tags: list[str] = Field(default_factory=list)
    excluded_ingredients: list[str] = Field(default_factory=list)
    prefer_cheaper: bool = False

    @property
    def category_filter(self) -> str | None:
        """상품군을 명시한 경우에만 조회 범위를 제한한다."""
        return None if self.category_inferred else (self.category_code or None)

    @property
    def can_change_category(self) -> bool:
        return self.category_filter is None

    @property
    def prefers_category(self) -> bool:
        return bool(self.category_code and self.category_inferred)


class SearchState(BaseModel):
    # 검색어와 별개로 같은 반려견의 대화에 유지한다. 이전 세션 형식도 읽는다.
    ingredient_limits: list[str] = Field(default_factory=list)

    unresolved_constraint: str = ""
    scope: SearchScope | None = None
    pending_override: SearchScope | None = None
    awaiting_situation: bool = False
    awaiting_product: bool = False
    # 상품군을 되묻는 동안 기존 조건을 보존한다. 아직 지원 여부를 확정한 결과는 아니다.
    pending_conditions: list[RequestedCondition] = Field(default_factory=list)

    def retained_ingredients(self) -> list[str]:
        names = self.ingredient_limits.copy()
        if self.scope:
            names.extend(self.scope.excluded_ingredients)
        names.extend(item.value for item in self.pending_conditions
                     if item.kind == "ingredient" and item.negated and item.value)
        return list(dict.fromkeys(names))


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
    if pet_name_quote is None or pet_name_quote.strip() == context.pet_name:
        return None
    return f"지금은 {context.pet_name} 기준으로 보고 있어요. 반려견을 확인해 주세요."


def _verified_budget(condition: RequestedCondition) -> int | None:
    value = condition.value or ""
    if condition.negated or len(value) > 10 or not value.isascii() or not value.isdecimal():
        return None
    amount = int(value)
    return amount if amount <= 2147483647 else None


def _apply_conditions(
    scope: SearchScope, conditions: list[RequestedCondition],
) -> str | None:
    """임시 범위에 검증한 조건을 적용한다. 실패하면 호출자는 임시 범위를 버린다."""
    for condition in conditions:
        code = condition.value
        if condition.kind == "ingredient" and condition.negated:
            if not code or not code.strip() or scope.category_code not in EDIBLE:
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
        if condition.kind == "product_tag" and code in PRODUCT_TAGS:
            if condition.priority == "preferred":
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
    category = categories.get(scope.category_code, "전체 상품")
    labels = [f"{category} 우선" if scope.prefers_category else category]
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
    return list(dict.fromkeys(labels))  # 상품 종류와 검색어가 둘 다 "간식"이면 한 번만 보여 준다


class SearchArgumentError(ValueError):
    """보호자의 추가 정보 없이 모델이 수정할 수 있는 검색 인자 오류."""


def category_code(value: str, categories: dict[str, str]) -> str:
    if value in categories:
        return value

    # 같은 표시명을 쓰는 코드가 여럿이면 임의로 하나를 선택하지 않는다.
    matches = [code for code, label in categories.items() if label == value]
    if len(matches) == 1:
        return matches[0]
    raise SearchArgumentError(f"상품군은 categories의 코드만 사용하세요: {', '.join(categories)}")


def can_change_query(
    request: SearchRequest, previous: SearchState, scope: SearchScope,
) -> bool:
    """검색어 전체가 이번 상황에서 추론한 경우에만 교체할 수 있다."""
    if request.confirm_override or request.search_quote or not request.situation_quote:
        return False
    if previous.scope and previous.scope.query and scope.query == previous.scope.query:
        return False
    return scope.query_inferred or not scope.query


def prepare_search(
    context: TurnContext, request: SearchRequest, previous: SearchState,
) -> SearchState:
    """인자 오류는 모델에 돌려보내고, 실제 조건 충돌은 직전 범위를 보존해 안내한다."""
    def blocked(reason: str) -> SearchState:
        return previous.model_copy(update={
            "unresolved_constraint": reason, "pending_override": None,
        })

    message = context.message
    if request.other_pet:
        return blocked("선물 받을 아이의 치수를 확인해 주세요.")
    if reason := _check_pet_name(context, request.pet_name_quote):
        return blocked(reason)
    if request.confirm_override:
        if previous.pending_override and not (
            request.conditions or request.category or request.search_quote
            or request.situation_quote or request.replaced_query_quote
            or request.proposed_category or request.proposed_query or request.proposed_exclusion
            or request.prefer_cheaper
        ):
            return SearchState(scope=previous.pending_override,
                               ingredient_limits=previous.ingredient_limits)
        return blocked("이번 검색에서만 프로필과 다른 조건을 적용할까요?")

    follow_up = request.follow_up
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
    for quote in (request.search_quote, request.situation_quote, request.replaced_query_quote):
        if quote is not None:
            quotes.append(quote)
    if any(not _is_valid_quote(quote, message) for quote in quotes):
        raise SearchArgumentError("quote는 이번 message에서만 연속된 원문을 복사하세요.")

    inherited = previous.scope if follow_up else None
    if request.replaced_query_quote and not (inherited and request.search_quote):
        raise SearchArgumentError("교체할 기존 검색어와 새 상품 종류를 확인하세요.")
    exclusion = request.proposed_exclusion
    situation = request.situation_quote or next((
        item.quote for item in current if item.negated and item.value == exclusion
    ), "")
    if exclusion and (not situation or exclusion not in TRAIT_LABELS):
        raise SearchArgumentError(
            "proposed_exclusion은 이번 situation_quote에 근거가 있는 기피 코드 하나입니다. "
            "프로필 비선호는 자동 적용하므로 null로 고쳐 다시 검색하세요."
        )
    if request.proposed_query and not (situation or category or request.search_quote):
        raise SearchArgumentError("proposed_query의 근거를 situation_quote에 넣으세요.")
    # 상황을 근거로 전체 상품을 탐색할 때만 필수 태그 자체를 검색 대상으로 쓴다.
    has_tag_target = request.situation_quote and any(
        item.kind == "product_tag" and item.priority == "required" and not item.negated
        for item in (*pending, *current)
    )
    if not (category or request.search_quote or inherited or request.proposed_category
            or request.proposed_query.strip() or exclusion or has_tag_target):
        return SearchState(
            ingredient_limits=previous.retained_ingredients(),
            awaiting_product=True, pending_conditions=[*pending, *current],
        )

    if request.proposed_category and not situation and not category:
        raise SearchArgumentError("proposed_category의 근거를 situation_quote에 넣으세요.")
    scope = (
        inherited.model_copy(deep=True) if inherited else SearchScope(category_code="", query="")
    )
    if old := request.replaced_query_quote:
        terms = scope.query.split()
        if old not in terms or old == request.search_quote:
            raise SearchArgumentError("교체할 기존 검색어와 새 상품 종류를 확인하세요.")
        terms.remove(old)
        scope.query = " ".join(terms)

    can_replace_category = scope.can_change_category
    code = scope.category_code
    if category:
        code = category.code
    elif can_replace_category and request.proposed_category:
        code = request.proposed_category
    if category or code:
        code = category_code(code, context.categories)
    if scope.category_code != code and not can_replace_category:
        return blocked("이전 검색과 상품 종류가 달라요. 어떤 상품을 찾을까요?")
    # 착용 기피만으로 검색하는 경우에는 의류 전용 판정을 사용한다.
    scope.category_code = code or ("clothes" if exclusion else "")
    if category or can_replace_category:
        scope.category_inferred = bool(code and not category)

    proposed = request.proposed_query.strip()
    if proposed and scope.query_inferred and not request.search_quote:
        scope.query = ""
    query = request.search_quote or (proposed if not scope.query else "")
    if query:
        scope.query_inferred = not request.search_quote and bool(situation)
    query = " ".join(dict.fromkeys(f"{scope.query} {query}".split()))
    if len(query) > MAX_QUERY_LENGTH:
        raise SearchArgumentError(f"검색어를 {MAX_QUERY_LENGTH}자 이내로 줄이세요.")
    scope.query = query
    scope.prefer_cheaper |= request.prefer_cheaper
    if exclusion:
        if scope.traits.get(exclusion):
            return blocked("앞서 요청한 특징과 충돌해요. 원하는 조건을 알려 주세요.")
        scope.traits[exclusion] = False

    limits = previous.retained_ingredients()
    scope.excluded_ingredients = limits.copy() if scope.category_filter in EDIBLE else []

    if reason := _apply_conditions(scope, [*pending, *current]):
        return blocked(reason)
    conflicts = [
        TRAIT_LABELS[tag][1] for tag, wanted in scope.traits.items()
        if wanted and tag in context.dislikes and not (inherited and inherited.traits.get(tag))
    ]
    if conflicts:
        return SearchState(ingredient_limits=limits, pending_override=scope, unresolved_constraint=(
            f"{context.pet_name} 프로필에서 피하는 특징은 ‘{', '.join(conflicts)}’이에요. "
            "이번 검색에서만 이 특징이 있는 옷을 찾아볼까요?"
        ))
    limits = list(dict.fromkeys([*limits, *scope.excluded_ingredients]))
    return SearchState(scope=scope, ingredient_limits=limits)
