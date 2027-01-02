"""모델이 전달한 검색 조건을 기존 범위와 카탈로그 기준에 맞춰 적용한다."""

from dataclasses import dataclass, field
from enum import StrEnum
from typing import Literal
from uuid import UUID

from pydantic import AliasChoices, BaseModel, ConfigDict, Field, PrivateAttr, model_validator

from app.codes.product_tags import PRODUCT_TAGS
from app.pet_changes.schemas import Measurement
from app.pets.schemas import PetRead
from app.recommendations.policies.purchases import OrderLookup, PurchaseIntent
from app.snack_verdicts.service import EDIBLE

MAX_QUERY_LENGTH = 500
NEW_ITEM_TARGET = "new"
TRAITS_BY_CATEGORY = {
    "clothes": {
        "leg_insertion": ("다리 끼움 없음", "다리 끼우는 옷"),
        "rustling": ("바스락거리는 소재 제외", "바스락거리는 소재"),
        "thickness_thick": ("두꺼운 옷 제외", "두꺼운 옷"),
    },
}
TRAIT_LABELS = {key: labels for traits in TRAITS_BY_CATEGORY.values()
                for key, labels in traits.items()}


class RequestedCondition(BaseModel):
    model_config = ConfigDict(extra="forbid")

    kind: Literal["product_tag", "budget", "ingredient", "search_term", "other"] = Field(
        description=(
            "용도·기능·착용 방식은 product_tag. 찾는 상품 종류·브랜드는 태그가 아닌 "
            "keywords에만 담는다. 품목을 강조해도 other로 중복하지 않는다. 지출 금액은 budget, "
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
    label: str = Field(
        default="", description="지원하지 않는 조건을 안내할 때 쓸 짧은 설명.",
        validation_alias=AliasChoices("label", "quote"),  # 기존 세션의 pending_conditions
    )
    independent_of_allergy: bool = Field(
        default=False,
        description="알레르기가 아니어도 이 원료를 제외해 달라는 별도 구매 조건일 때만 true.",
    )


class UserRequirements(BaseModel):
    model_config = ConfigDict(extra="forbid")
    purchase: PurchaseIntent | None = Field(
        default=None,
        description=(
            "일반 추천 요청은 생략. 사용자가 재구매·추가·교체 의사를 명시한 경우에만 replace. "
            "기존 물건을 쓰기로 한 품목은 새 후보를 찾지 않아도 기존 target과 함께 reuse. "
            "과거 주문·옵션만 조회하면 품목 keywords와 함께 history."
        ),
    )
    confirm_override: bool = False
    other_pet: bool = False
    prefer_cheaper: bool = False
    category: str | None = Field(
        default=None,
        description="상품군 전체를 요청하거나 그 범위로 명시한 경우만 categories 코드.",
    )
    pet_name: str | None = Field(default=None, description="이름으로 지정한 대상 반려견.")
    replace_ingredients: bool = Field(
        default=False,
        description=(
            "이전에 포함하라고 한 원료를 더는 요구하지 않으면 true. "
            "예: '연어로 바꿔줘', '원료는 상관없어'. '연어도'처럼 더하면 false."
        ),
    )
    conditions: list[RequestedCondition] = Field(default_factory=list)

    def allows_retry(self, repeated: "UserRequirements") -> bool:
        """생략한 항목은 유지한다. 다시 보낸 조건은 확정한 값만 허용한다."""
        fields = repeated.model_dump(exclude_defaults=True, exclude={"conditions"})
        return all(getattr(self, key) == value for key, value in fields.items()) and all(
            condition in self.conditions for condition in repeated.conditions
        )

    def restores_replaced_term(self, keywords: str) -> bool:
        terms = set(keywords.split())
        return any(
            item.kind == "search_term" and item.negated and item.value in terms
            for item in self.conditions
        )


class SearchRequest(UserRequirements):
    target: str | None = Field(
        default=None, description="기존 품목은 표의 키를 재시도에도 유지한다. 새 독립 품목은 new.",
    )
    keywords: str | None = Field(
        default=None, max_length=MAX_QUERY_LENGTH,
        description="종류·브랜드 검색 표현. 낱말은 띄어 쓴다. 각 단어 필수. 동의어로 교체 가능.",
    )
    query: str = Field(
        default="", max_length=MAX_QUERY_LENGTH,
        description="보호자가 품목을 정하지 않은 상황의 임시 탐색어. keywords를 바꾸지 않는다.",
    )
    preferred_category: str | None = Field(
        default=None,
        description="추측한 상품군이 있다면 우선 정렬에만 사용. 다른 상품군을 제외하지 않는다.",
    )
    tags: list[str] = Field(
        default_factory=list,
        description="모두 있어야 통과하는 임시 필터. 사용 장면·선호는 넣지 않는다.",
    )

    @property
    def purchase_conditions(self) -> list[RequestedCondition]:
        return self.conditions

    def requirements(self) -> UserRequirements:
        # 품목 키와 이번 탐색 표현은 제외하고, 설명 문구가 달라도 같은 조건으로 비교한다.
        return UserRequirements(
            **self.model_dump(include=set(UserRequirements.model_fields) - {"conditions"}),
            conditions=[c.model_copy(update={"label": ""}) for c in self.purchase_conditions],
        )

    def validate_retry(self, confirmed: UserRequirements) -> None:
        if not confirmed.allows_retry(self.requirements()):
            raise SearchArgumentError(
                "이번 턴의 사용자 조건은 이미 확정됐어요. 탐색 인자만 보내세요."
            )
        if self.keywords and confirmed.restores_replaced_term(self.keywords):
            raise SearchArgumentError("이번 턴에 교체한 이전 검색어를 keywords에서 빼세요.")


class PurchaseCriterion(BaseModel):
    """이번 턴에 상품별 근거로 확인할 품목별 요구."""

    model_config = ConfigDict(extra="forbid", frozen=True, str_strip_whitespace=True)
    key: str = Field(pattern=r"^[\w-]{1,40}$", description="품목 안에서 중복 없는 조건 키")
    subject: str = Field(min_length=1, max_length=100)
    priority: Literal["required", "preferred"] = "required"
    negated: bool = False


FeatureSubject = Literal["product_tag", "ingredient"]


class FeatureCheck(StrEnum):
    TAGS = "check_product_tags"
    INGREDIENTS = "check_ingredients"

    @property
    def subject(self) -> FeatureSubject:
        return _CHECK_SUBJECTS[self]


_CHECK_SUBJECTS: dict[FeatureCheck, FeatureSubject] = {
    FeatureCheck.TAGS: "product_tag",
    FeatureCheck.INGREDIENTS: "ingredient",
}


class FeatureCriterion(PurchaseCriterion):
    expected: str = Field(
        min_length=1, max_length=200,
        description="subject가 product_tag면 등록 태그 코드, ingredient면 포함할 원료명.",
    )
    check: FeatureCheck | None = Field(
        default=None, description="첫 검색과 함께 실행할 포함 검사. 후보를 보고 고를 때만 생략.",
    )

    @model_validator(mode="after")
    def validate_check(self) -> "FeatureCriterion":
        if self.negated and self.subject in _CHECK_SUBJECTS.values():
            raise ValueError("특징·원료 제외는 conditions에 negated=true로 지정하세요.")
        if self.check and not self.accepts_check(self.check.subject):
            raise ValueError("검사와 일치하는 포함 조건을 지정하세요.")
        return self

    def accepts_check(self, subject: FeatureSubject) -> bool:
        return not self.negated and self.subject == subject

    def as_condition(self) -> RequestedCondition | None:
        for subject in _CHECK_SUBJECTS.values():
            if self.subject == subject:
                return RequestedCondition(
                    kind=subject, value=self.expected, priority=self.priority, negated=self.negated,
                )
        return None


MeasurementUnit = Literal["mm", "cm", "m", "g", "kg", "ml", "l"]


class MeasurementTarget(BaseModel):
    model_config = ConfigDict(extra="forbid", frozen=True)
    unit: MeasurementUnit
    comparison: Literal["gt", "gte", "lt", "lte", "eq"]
    threshold: float = Field(strict=True, ge=0, allow_inf_nan=False)


class MeasurementCriterion(PurchaseCriterion, MeasurementTarget):
    quantity: int = Field(strict=True, gt=0)
    arrangement: str = Field(min_length=1, max_length=80)
    total_budget: int | None = Field(default=None, strict=True, ge=0)


class MeasurementCorrection(MeasurementTarget):
    key: str


class MeasurementWithdrawal(BaseModel):
    model_config = ConfigDict(extra="forbid", frozen=True)
    key: str
    withdraw: Literal[True]


class RemainingQuantity(BaseModel):
    """측정 기준만 철회한 뒤에도 같은 판매 옵션에서 확인할 구매 조건."""

    model_config = ConfigDict(extra="forbid", frozen=True)
    key: str
    priority: Literal["required", "preferred"]
    quantity: int
    total_budget: int | None


class EvaluationRequest(SearchRequest):
    criteria: list[FeatureCriterion | MeasurementCriterion] = Field(
        default_factory=list, max_length=12,
        description="검사할 요구. conditions와 중복하지 않는다. 같은 품목 재검색 때는 생략.",
    )
    check_links: dict[str, Literal["ingredient", "excluded_trait"]] = Field(
        default_factory=dict, max_length=12,
        description="선택 사항. 조건 키(ingredient:원료명, excluded_trait:코드 등)와 검사.",
    )
    measurement_change: MeasurementCorrection | MeasurementWithdrawal | None = Field(
        default=None, description="이전 요청의 target과 조건 키를 지정해 측정 기준만 정정·철회.",
    )

    @property
    def purchase_conditions(self) -> list[RequestedCondition]:
        """검사 방법과 무관하게 기존 구매 정책에서 해석할 조건을 한 번씩 전달한다."""
        conditions = self.conditions.copy()
        for condition in self.review_conditions():
            if condition not in conditions:
                conditions.append(condition)
        return conditions

    def review_conditions(self) -> list[RequestedCondition]:
        return [
            condition for c in self.criteria
            if isinstance(c, FeatureCriterion) and (condition := c.as_condition())
        ]

    def candidate_filters(self, scope: "SearchScope", previous: "SearchState") -> "SearchScope":
        """검증을 통과한 새 포함 요구만 상품별로 확인한다. 기존 필터는 완화하지 않는다."""
        fixed = {(c.kind, c.value) for c in [*previous.pending_conditions, *self.conditions]
                 if c.priority == "required"}
        if inherited := previous.inherited_scope(self):
            fixed.update(("product_tag", tag) for tag in inherited.traits)
            fixed.update(("ingredient", name) for name in inherited.required_ingredients)

        review = {(c.kind, c.value) for c in self.review_conditions()
                  if c.priority == "required" and not c.negated} - fixed
        if not review:
            return scope
        return scope.model_copy(update={
            "traits": {k: v for k, v in scope.traits.items()
                       if not v or ("product_tag", k) not in review},
            "required_ingredients": [v for v in scope.required_ingredients
                                     if ("ingredient", v) not in review],
        })

    @model_validator(mode="after")
    def unique_criteria(self) -> "EvaluationRequest":
        if len({c.key for c in self.criteria}) != len(self.criteria):
            raise ValueError("추가 조건마다 서로 다른 키를 사용하세요.")
        quantities = {c.quantity for c in self.criteria if isinstance(c, MeasurementCriterion)
                      and c.priority == "required"}
        if len(quantities) > 1:
            raise ValueError("같은 옵션의 구매 수량을 일치시키세요.")
        if self.purchase == "history" and (
            self.criteria or self.check_links or self.measurement_change
        ):
            raise ValueError("주문 이력 조회와 구매 조건 확인을 분리하세요.")
        if self.confirm_override and (self.criteria or self.measurement_change):
            raise ValueError("기피 조건 동의와 새 조건 요청을 분리하세요.")
        return self


class SearchScope(BaseModel):
    purchase: PurchaseIntent | None = Field(default=None, exclude_if=lambda value: value is None)
    # 독립 품목은 0건이어도 이름을 기억한다. 추론한 이름을 재검색의 필수 조건으로 쓰지 않는다.
    item_label: str | None = Field(default=None, exclude_if=lambda value: value is None)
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
    # 탐색용 사본에만 설정한다. 표·복원용 범위에는 이번 턴의 추가 요구를 넣지 않는다.
    _review_tags: frozenset[str] = PrivateAttr(default=frozenset())

    def include_review_tags(self, requirements: UserRequirements) -> None:
        self._review_tags = frozenset(
            c.value for c in requirements.conditions if c.kind == "product_tag" and c.value
            and c.priority == "required" and not c.negated and c.value not in self.traits
        )

    def for_product_policy(self) -> "SearchScope":
        """후보를 넓게 조회해도 재사용·상품군 정책에는 요청한 특징을 모두 전달한다."""
        if not self._review_tags:
            return self
        traits = self.traits | dict.fromkeys(self._review_tags, True)
        return self.model_copy(update={"traits": traits})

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
    remeasure: tuple[Measurement, ...] = ()
    orders: OrderLookup = field(default_factory=OrderLookup, compare=False, repr=False)
    selected_ids: frozenset[UUID] = frozenset()


def _check_pet_name(context: TurnContext, pet_name: str | None) -> str | None:
    if pet_name is None or pet_name.strip() == context.pet_name:
        return None
    return f"지금은 {context.pet_name} 기준으로 보고 있어요. 반려견을 확인해 주세요."


def _verified_budget(condition: RequestedCondition) -> int | None:
    value = condition.value or ""
    if condition.negated or len(value) > 10 or not value.isascii() or not value.isdecimal():
        return None
    amount = int(value)
    return amount if amount <= 2147483647 else None


def _apply_conditions(
    scope: SearchScope, conditions: list[RequestedCondition], limits: list[str],
) -> str | None:
    """임시 범위에 검증한 조건을 적용한다. 실패하면 호출자는 임시 범위를 버린다."""
    for condition in conditions:
        code = condition.value
        if (condition.kind == "ingredient" and not condition.negated
                and condition.priority == "required"):
            if not code or not code.strip():
                return "포함할 원료명을 알려 주세요."
            if code not in scope.required_ingredients:
                scope.required_ingredients.append(code)
            continue
        if condition.kind == "ingredient" and condition.negated:
            if not code or not code.strip():
                return "제외할 원료를 확인해 주세요."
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
                label = condition.label.strip() or f"{PRODUCT_TAGS[code]} 제외"
                return f"‘{label}’ 여부는 태그가 없어도 확정할 수 없어요."
            wanted = not condition.negated
            if code in scope.traits and scope.traits[code] != wanted:
                return f"‘{PRODUCT_TAGS[code]}’ 조건이 충돌해요. 원하는 조건을 알려 주세요."
            scope.traits[code] = wanted
            continue
        if condition.priority == "preferred":
            continue
        label = f"‘{condition.label.strip()}’" if condition.label.strip() else "요청하신"
        return f"{label} 조건은 지금 확인할 수 없어요."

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
    # 저장된 품목을 키만으로 이어가도 전체 카탈로그로 넓어지지 않게 한다.
    # 기존 제목은 임시 탐색어로만 사용하고 새 필수 조건으로 저장하지 않는다.
    fallback = scope.item_label if request.target and not scope.query else None
    terms = dict.fromkeys((request.query.strip() or fallback or "").split())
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
    *, candidate_categories: set[str] | None = None,
) -> SearchState:
    """인자 오류는 모델에 돌려보내고, 실제 조건 충돌은 직전 범위를 보존해 안내한다."""
    def blocked(reason: str) -> SearchState:
        return previous.model_copy(update={
            "unresolved_constraint": reason, "pending_override": None,
        })

    requested = request.purchase_conditions
    if request.other_pet:
        return blocked("선물 받을 아이의 치수를 확인해 주세요.")
    if reason := _check_pet_name(context, request.pet_name):
        return blocked(reason)
    if request.confirm_override:
        if previous.pending_override and not (
            requested or request.category or request.keywords
            or request.replace_ingredients
            or request.prefer_cheaper or request.query or request.tags or request.preferred_category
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
        item for item in requested
        if not (item.kind == "ingredient" and item.negated and item.value in known
                and not item.independent_of_allergy)
    ]

    code = category_code(category, context.categories) if category is not None else None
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
    if (inherited and request.target is None and request.preferred_category and not scope.query
            and not scope.traits and scope.budget is None):
        scope.category_code = ""
    if code:
        scope.category_code = code

    if request.replace_ingredients:
        scope.required_ingredients = []
        pending = [item for item in pending if item.kind != "ingredient" or item.negated]

    terms = scope.query.split()
    new_terms = (request.keywords or "").split()
    # 되묻는 동안 예산을 바꿨다가 되돌릴 수 있으므로 새 조건을 마지막에 적용한다.
    conditions = list(pending)
    for item in current:
        if item.kind != "search_term":
            conditions.append(item)
            continue
        if not (item.negated and item.value and item.value in terms
                and item.priority == "required" and new_terms and item.value not in new_terms):
            raise SearchArgumentError("교체할 기존 검색어와 새 상품 종류를 확인하세요.")
        terms.remove(item.value)
    query = " ".join(dict.fromkeys([*terms, *new_terms]))
    if len(query) > MAX_QUERY_LENGTH:
        raise SearchArgumentError(f"검색어를 {MAX_QUERY_LENGTH}자 이내로 줄이세요.")
    scope.query = query
    if request.purchase or any(term not in terms for term in new_terms):
        scope.purchase = request.purchase
    # 정렬은 이번 요청에서 다시 정한다. 같은 턴의 추가 탐색은 이 범위를 공유한다.
    scope.preferred_tags = []
    scope.prefer_cheaper = request.prefer_cheaper
    limits = previous.retained_ingredients()
    if reason := _apply_conditions(scope, conditions, limits):
        return blocked(reason)
    excluded = {tag for tag, wanted in scope.traits.items() if not wanted}
    if excluded:
        matching = [category for category, traits in TRAITS_BY_CATEGORY.items()
                    if excluded <= traits.keys()]
        # 명시한 상품군이 우선이다. 혼합 후보는 호환되는 상품군으로 좁힐 수 있다.
        categories = {scope.category_code} if scope.category_code else (
            candidate_categories if inherited else None
        )
        if categories and categories.isdisjoint(matching):
            raise SearchArgumentError(
                "이 품목에는 해당 제외 태그를 적용할 수 없어요. 다른 상품군으로 바꾸지 말고 "
                "확인할 수 없는 필수 조건은 other로 전달하세요."
            )
        if categories == set() and not (query or request.query.strip()):
            raise SearchArgumentError("후보가 없는 품목은 target을 유지하고 품목명도 보내세요.")
        if not scope.category_code and len(matching) != 1:
            return blocked("제외 조건을 적용할 상품 종류를 알려 주세요.")
        if not scope.category_code:
            scope.category_code = matching[0]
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
