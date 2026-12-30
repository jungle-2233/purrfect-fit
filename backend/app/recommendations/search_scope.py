"""대화에서 인용한 조건을 검증하고 검색 범위를 확정한다."""

import re
from dataclasses import dataclass
from decimal import Decimal
from typing import Literal
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field

from app.codes.product_tags import PRODUCT_TAGS
from app.pets.schemas import PetRead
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

    kind: Literal["product_tag", "budget", "ingredient", "search_term", "other"] = Field(
        description=(
            "용도·기능·착용 방식은 product_tag. 찾는 상품 종류·브랜드는 태그가 아닌 "
            "search_quote로 검색한다. 지출 금액은 budget, "
            "먹거리 원료는 ingredient, 명시적으로 교체할 이전 단어는 search_term, 나머지는 other."
        )
    )
    value: str | None = Field(
        description="정규화한 값. 예: 산책 → walking, 방수 → waterproof. 모르면 null."
    )
    priority: Literal["required", "preferred"] = Field(
        description="사용 장면(산책용)은 preferred. 명시한 필수 조건(산책 전용만)은 required."
    )
    negated: bool = Field(description="'산책용 말고'처럼 이 특징이나 원료를 빼 달라면 true.")
    quote: str = Field(description="상품에 요구한 조건의 연속된 원문. 반려견 상태 관찰은 제외.")
    independent_of_allergy: bool = Field(
        default=False,
        description="알레르기가 아니어도 이 원료를 제외해 달라는 별도 구매 조건일 때만 true.",
    )


class UserRequirements(BaseModel):
    model_config = ConfigDict(extra="forbid")
    confirm_override: bool = False
    other_pet: bool = False
    prefer_cheaper: bool = False
    category: RequestedCategory | None = None
    search_quote: str | None = Field(
        default=None,
        description=(
            "모든 후보에 필요한 상품 종류·브랜드 원문. 대안별 검색어는 query로 전달한다. "
            "이 필드로 검색한다. 예: 새 패딩 찾아줘 → 패딩. 현재 쓰는 물건은 제외."
        ),
    )
    pet_name_quote: str | None = None
    replace_ingredients: bool = Field(
        default=False,
        description=(
            "이전에 포함하라고 한 원료를 더는 요구하지 않으면 true. "
            "예: '연어로 바꿔줘', '원료는 상관없어'. '연어도'처럼 더하면 false."
        ),
    )
    conditions: list[RequestedCondition] = Field(default_factory=list)


class SearchRequest(UserRequirements):
    item_quote: str | None = Field(
        default=None, min_length=1, max_length=MAX_QUERY_LENGTH,
        description="여러 품목 중 하나를 재조회할 때 해당 결과의 item_quote를 복사한다.",
    )
    query: str = Field(
        default="", max_length=MAX_QUERY_LENGTH,
        description="이번 조회에서만 찾을 관련어. 공백으로 구분",
    )
    preferred_category: str | None = Field(default=None, description="이번 조회의 우선 정렬 상품군")
    tags: list[str] = Field(
        default_factory=list,
        description="모두 있어야 통과하는 임시 필터. 사용 장면·선호는 넣지 않는다.",
    )

    def requirements(self) -> UserRequirements:
        return UserRequirements(**self.model_dump(
            exclude={"item_quote", "query", "preferred_category", "tags"},
        ))


class SearchScope(BaseModel):
    category_code: str = Field(max_length=500)
    query: str = Field(max_length=MAX_QUERY_LENGTH)
    category_inferred: bool = False
    query_inferred: bool = False
    exploration_query: str = Field(default="", exclude=True)
    exploration_tags: list[str] = Field(default_factory=list, exclude=True)
    traits: dict[str, bool] = Field(default_factory=dict)
    budget: int | None = None
    preferred_tags: list[str] = Field(default_factory=list)
    excluded_ingredients: list[str] = Field(default_factory=list)
    required_ingredients: list[str] = Field(default_factory=list)
    prefer_cheaper: bool = False

    @property
    def category_filter(self) -> str | None:
        """상품군을 명시한 경우에만 조회 범위를 제한한다."""
        return None if self.category_inferred else (self.category_code or None)

    @property
    def prefers_category(self) -> bool:
        return bool(self.category_code and self.category_inferred)


class SearchState(BaseModel):
    # 검색어와 별개로 같은 반려견의 대화에 유지한다. 이전 세션 형식도 읽는다.
    ingredient_limits: list[str] = Field(default_factory=list)

    unresolved_constraint: str = ""
    scope: SearchScope | None = None
    pending_override: SearchScope | None = None
    # 상품군을 되묻는 동안 기존 조건을 보존한다. 아직 지원 여부를 확정한 결과는 아니다.
    pending_conditions: list[RequestedCondition] = Field(default_factory=list)

    def inherited_scope(self, requirements: UserRequirements | None) -> SearchScope | None:
        """검색 조건과 탐색 목록이 같은 요청을 이어 가도록 기준을 공유한다."""
        if not requirements or requirements.category or requirements.confirm_override:
            return None
        return self.scope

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
    chest_cm: float | None = None
    session_pet: PetRead | None = None
    previous_chest_cm: float | None = None


def _is_valid_quote(quote: str, message: str) -> bool:
    return bool(quote.strip()) and quote in message


def _quotes_whole_search_term(message: str, quote: str, term: str) -> bool:
    # 인용문을 잘라 ‘롱패딩’의 일부를 ‘패딩’으로 제시하는 경우를 막는다.
    def boundary(char: str) -> bool:
        return char.isspace() or char in ".,!?…:;，。·()[]{}‘’“”\"'"

    start = message.find(quote)
    while start >= 0:
        end = start + len(quote)
        pos = message.find(term, start, end)
        while pos >= 0:
            after = pos + len(term)
            if ((pos == 0 or boundary(message[pos - 1]))
                    and (after == len(message) or boundary(message[after]))):
                return True
            pos = message.find(term, pos + 1, end)

        start = message.find(quote, start + 1)
    return False


def _check_pet_name(context: TurnContext, pet_name_quote: str | None) -> str | None:
    if pet_name_quote is None or pet_name_quote.strip() == context.pet_name:
        return None
    return f"지금은 {context.pet_name} 기준으로 보고 있어요. 반려견을 확인해 주세요."


def _verified_budget(condition: RequestedCondition) -> int | None:
    value = condition.value or ""
    if condition.negated or len(value) > 10 or not value.isascii() or not value.isdecimal():
        return None
    amount = int(value)
    if amount > 2147483647:
        return None

    # 상한을 바꾸려는 의도는 모델이 판단한다. 숫자로 인용한 금액만 원 단위로 대조한다.
    # '두 장 이내'처럼 숫자 표기가 없는 표현은 기존처럼 모델의 단위 해석을 사용한다.
    if re.search(r"[-−]\s*[0-9]", condition.quote):
        return None
    parts = re.findall(r"([0-9][0-9,]*(?:\.[0-9]+)?)\s*([만천백]?)", condition.quote)
    if not parts:
        return amount

    units = {"만": 10000, "천": 1000, "백": 100, "": 1}
    total = Decimal(0)
    previous_unit = None
    for number, suffix in parts:
        unit = units[suffix]
        if (previous_unit is not None and unit >= previous_unit) or len(number) > 20:
            return None
        if "," in number and not re.fullmatch(r"[0-9]{1,3}(?:,[0-9]{3})+(?:\.[0-9]+)?", number):
            return None
        total += Decimal(number.replace(",", "")) * unit
        previous_unit = unit
    return amount if total == amount else None


def _apply_conditions(
    scope: SearchScope, conditions: list[RequestedCondition], limits: list[str],
) -> str | None:
    """임시 범위에 검증한 조건을 적용한다. 실패하면 호출자는 임시 범위를 버린다."""
    for condition in conditions:
        code = condition.value
        if (condition.kind == "ingredient" and not condition.negated
                and condition.priority == "required"):
            if not code or not code.strip() or code not in condition.quote:
                return "포함할 원료명을 알려 주세요."
            if code not in scope.required_ingredients:
                scope.required_ingredients.append(code)
            continue
        if condition.kind == "ingredient" and condition.negated:
            if not code or not code.strip():
                return f"‘{condition.quote}’에서 제외할 원료를 확인해 주세요."
            if code not in limits:
                limits.append(code)
            continue
        if condition.kind == "budget":
            amount = _verified_budget(condition)
            if amount is None or condition.priority != "required":
                return "상품 기본가 상한을 원 단위로 알려 주세요."
            scope.budget = amount
            continue
        if condition.kind == "product_tag" and code in PRODUCT_TAGS:
            if condition.priority == "preferred":
                if not condition.negated and code not in scope.preferred_tags:
                    scope.preferred_tags.append(code)
                continue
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

    scope.preferred_tags = [tag for tag in scope.preferred_tags if tag not in scope.traits]
    return None


def condition_labels(scope: SearchScope | None, categories: dict[str, str]) -> list[str]:
    if scope is None:
        return []
    category = categories.get(scope.category_code, "전체 상품")
    labels = [f"{category} 우선" if scope.prefers_category else category]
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
    labels.extend(f"{name} 포함" for name in scope.required_ingredients)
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


def exploration_scope(
    scope: SearchScope, request: SearchRequest, categories: dict[str, str],
) -> SearchScope:
    """확정 조건을 복사해 이번 조회에서만 좁힌다."""
    plan = scope.model_copy(deep=True)
    if request.preferred_category:
        preferred = category_code(request.preferred_category, categories)
        if not scope.category_filter:
            plan.category_code = preferred
            plan.category_inferred = True
    terms = dict.fromkeys(request.query.split())
    # 반려견 쇼핑몰의 공통 수식어만 일치하는 상품이 대안으로 섞이지 않게 한다.
    specific = [t for t in terms if t not in {"강아지", "반려견", "애견"}]
    required = set(scope.query.split())
    plan.exploration_query = " ".join(t for t in specific or terms if t not in required)
    if len(f"{scope.query} {plan.exploration_query}".strip()) > MAX_QUERY_LENGTH:
        raise SearchArgumentError(f"검색어를 {MAX_QUERY_LENGTH}자 이내로 줄이세요.")
    for tag in request.tags:
        if tag not in PRODUCT_TAGS or scope.traits.get(tag) is False:
            raise SearchArgumentError("등록된 태그 중 제외 조건과 충돌하지 않는 코드만 사용하세요.")
    plan.exploration_tags = list(dict.fromkeys(request.tags))
    return plan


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
            or request.prefer_cheaper
        ):
            return SearchState(scope=previous.pending_override,
                               ingredient_limits=previous.ingredient_limits)
        return blocked("이번 검색에서만 프로필과 다른 조건을 적용할까요?")

    if previous.unresolved_constraint and not request.category:
        return previous

    category = request.category
    pending = previous.pending_conditions
    # 프로필·세션에서 이미 검사하는 제외 원료는 새 조건으로 저장하지 않는다.
    known = set(previous.retained_ingredients())
    if context.session_pet:
        known.update(a.name for a in context.session_pet.allergies)
    current = [
        item for item in request.conditions
        if item.quote in message or (
            item not in pending and not (
                item.kind == "ingredient" and item.negated and item.value in known
            )
        )
    ]
    quotes = [item.quote for item in current]
    if category:
        quotes.append(category.quote)
    if request.search_quote is not None:
        quotes.append(request.search_quote)
    if any(not _is_valid_quote(quote, message) for quote in quotes):
        raise SearchArgumentError(
            "quote는 이번 message에서만 연속된 원문을 복사하세요. "
            "이전 상품명은 search_quote가 아닌 query로만 탐색하세요. "
            "새 조건이나 조회 요청이 없으면 추가 검색 없이 reply로 답하세요."
        )

    code = category_code(category.code, context.categories) if category else None
    # 상품군을 새로 지정하면 독립 검색이다. 되묻는 동안 받은 조건은 첫 조회까지 유지한다.
    inherited = previous.inherited_scope(request)
    scope = (
        inherited.model_copy(deep=True) if inherited else SearchScope(category_code="", query="")
    )
    # 이전 형식의 세션에서 저장된 탐색어·우선순위를 필수 조건으로 승격하지 않는다.
    if scope.query_inferred:
        scope.query, scope.query_inferred = "", False
    if scope.category_inferred:
        scope.category_code, scope.category_inferred = "", False
    # 새 상황에서 상품군을 우선순위로만 제안했다면 직전 상품군만으로 후보를 제한하지 않는다.
    if (inherited and request.preferred_category and not scope.query
            and not scope.traits and scope.budget is None):
        scope.category_code = ""
    if code:
        scope.category_code = code

    if request.replace_ingredients:
        scope.required_ingredients = []
        pending = [item for item in pending if item.kind != "ingredient" or item.negated]

    terms = scope.query.split()
    conditions = [*pending, *current]
    for item in current:
        if item.kind == "search_term":
            # 인용문은 '패딩 말고'처럼 더 길 수 있다. 실제로 빼는 단어는 기존 검색어 하나다.
            if not (item.negated and item.value and item.value in terms
                    and _quotes_whole_search_term(message, item.quote, item.value)
                    and item.priority == "required" and request.search_quote
                    and item.value not in request.search_quote.split()):
                raise SearchArgumentError("교체할 기존 검색어와 새 상품 종류를 확인하세요.")
            terms.remove(item.value)
            conditions.remove(item)
    query = " ".join(dict.fromkeys([*terms, *(request.search_quote or "").split()]))
    if len(query) > MAX_QUERY_LENGTH:
        raise SearchArgumentError(f"검색어를 {MAX_QUERY_LENGTH}자 이내로 줄이세요.")
    scope.query = query
    # 정렬은 이번 요청에서 다시 정한다. 같은 턴의 추가 탐색은 이 범위를 공유한다.
    scope.preferred_tags = []
    scope.prefer_cheaper = request.prefer_cheaper
    limits = previous.retained_ingredients()
    if reason := _apply_conditions(scope, conditions, limits):
        return blocked(reason)
    if not scope.category_code and any(not wanted for wanted in scope.traits.values()):
        scope.category_code = "clothes"
    scope.excluded_ingredients = limits.copy() if scope.category_filter in EDIBLE else []
    if not (
        scope.category_code or query or inherited or scope.traits or request.query.strip()
        or request.preferred_category or request.tags
    ):
        return SearchState(ingredient_limits=limits, pending_conditions=conditions)
    conflicts = [
        TRAIT_LABELS[tag][1] for tag, wanted in scope.traits.items()
        if wanted and tag in context.dislikes and not (inherited and inherited.traits.get(tag))
    ]
    if conflicts:
        return SearchState(ingredient_limits=limits, pending_override=scope, unresolved_constraint=(
            f"{context.pet_name} 프로필에서 피하는 특징은 ‘{', '.join(conflicts)}’이에요. "
            "이번 검색에서만 이 특징이 있는 옷을 찾아볼까요?"
        ))
    return SearchState(scope=scope, ingredient_limits=limits)
