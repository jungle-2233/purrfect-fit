"""상품 조회 후 확인할 구매 조건을 선택한다. 반려견 적합성 판정과 별개다."""

import operator
from collections.abc import Awaitable, Callable
from dataclasses import dataclass, field
from fractions import Fraction
from math import isfinite
from typing import Literal
from uuid import UUID, uuid4

from app.codes.product_tags import PRODUCT_TAGS
from app.products.schemas import Option, ProductDetail
from app.products.tags import validate_tags
from app.recommendations.io.structured_response import CriterionEvidence, PurchaseProposal
from app.recommendations.policies.search_conditions.scope import (
    EvaluationRequest,
    FeatureCheck,
    FeatureCriterion,
    FeatureSubject,
    MeasurementCriterion,
    MeasurementUnit,
    RemainingQuantity,
    SearchArgumentError,
    SearchScope,
)
from app.recommendations.schemas import EvaluatedProductView
from app.recommendations.suitability.categories import registry
from app.recommendations.suitability.checks.ingredients import has_required_ingredients
from app.recommendations.suitability.checks.traits import match_traits
from app.recommendations.suitability.contracts import ProductRecord
from app.snack_verdicts.service import EDIBLE

EVALUATION_GUIDANCE = f"""[구매 조건 검증]
검색 필터와 안전·제외 조건은 conditions에 유지한다. 상품군 전용 판정이 없어도
추가로 확인할 요구는 첫 검색의 criteria에 한 번만 기록하고 check로 검사를 함께 선택한다.
등록 특징은 {FeatureCheck.TAGS}, 먹거리 포함 원료는 {FeatureCheck.INGREDIENTS}로 확인한다.
다른 의미를 태그나 원료로 바꾸지 않는다. check_links는 기존 검사 연결 제안일 뿐이다.
후보를 봐야 결정할 수 있는 경우에만 check를 생략하고 검색 뒤 미확인 조건의 key들을
검사별로 모아 도구를 호출한다. 검색에 item_key가 있으면 그대로 지정한다.
검사 결과를 받은 뒤 최신 revision으로 proposals를 제출한다. 상세 재조회 후에는 다시 검사한다.
criterion_results에서 met인 조건만 확인됐다. 다른 조건을 대신하지 않는다.
이 구성에서는 recommended와 review_candidates를 합쳐 공개 한도를 적용한다.
직전 review_candidates도 상세 조회할 수 있지만 기존 추천 ID로 고르지 않는다. 최종 응답의
proposals에 최신 근거로 확인한 조건을 연결하고 모르는 사실은 insufficient로 보고한다.
수치 조건은 같은 판매 옵션의 option_id를 지정하고 evidence에 fields=["description"]과
measurement를 보낸다. 판매 단위와 합산 배치가 불명확하면 합산하지 않는다.
추가 필수 조건이 있으면 자유 문장으로 구매를 권하지 않는다."""


@dataclass(frozen=True)
class VerifiedMeasurement:
    """판매 옵션 한 개에 대해 서버가 확보한 규격과 이를 확인한 설명 전체."""

    product_id: UUID
    option_id: UUID
    description: str
    subject: str
    value: float
    unit: MeasurementUnit
    arrangement: str | None  # None이면 여러 개의 유효 값을 더할 수 있는지 미확인

    def __post_init__(self) -> None:
        if (self.unit not in _UNITS or type(self.value) not in (int, float)
                or not isfinite(self.value) or self.value <= 0):
            raise ValueError("규격에는 지원하는 단위와 유한한 양수가 필요합니다.")


_UNITS = {
    "mm": ("length", 1), "cm": ("length", 10), "m": ("length", 1000),
    "g": ("mass", 1), "kg": ("mass", 1000),
    "ml": ("volume", 1), "l": ("volume", 1000),
}
_COMPARE = {
    "gt": operator.gt, "gte": operator.ge, "lt": operator.lt, "lte": operator.le, "eq": operator.eq,
}
CriterionResult = Literal["met", "unmet", "insufficient"]


def _compare_measurement(
    criterion: MeasurementCriterion, fact: VerifiedMeasurement,
) -> CriterionResult:
    dimension, scale = _UNITS[fact.unit]
    target_dimension, target_scale = _UNITS[criterion.unit]
    if dimension != target_dimension:
        return "insufficient"
    if criterion.quantity > 1 and (
        not fact.arrangement or fact.arrangement != criterion.arrangement
    ):
        return "insufficient"

    # 소수 규격도 경계에서 반올림하지 않고 동일한 최소 단위로 비교한다.
    actual = Fraction(str(fact.value)) * scale * criterion.quantity
    target = Fraction(str(criterion.threshold)) * target_scale
    matches = _COMPARE[criterion.comparison](actual, target)
    return "met" if matches != criterion.negated else "unmet"


@dataclass(frozen=True)
class CheckedProduct:
    detail: ProductDetail
    checks: tuple[str, ...]

    def still_matches(self, detail: ProductDetail) -> bool:
        # 판매자 설명은 별도 공개한다. 판정에 쓰인 카탈로그 자체가 바뀌면 재검색이 필요하다.
        return all(getattr(self.detail, name) == getattr(detail, name) for name in (
            "product_id", "price", "category", "is_sold_out", "tags", "options", "sizes",
            "ingredients", "raw_ingredients", "size_measure_type", "is_stretchy",
        ))


@dataclass(frozen=True)
class PublishedProduct:
    card: EvaluatedProductView
    checked: CheckedProduct
    source: Literal["search", "detail"]
    fields: dict
    revision: UUID = field(default_factory=uuid4)
    # 같은 공개 버전 안에서만 동일한 검사를 재사용한다. 새 조회에는 전달하지 않는다.
    feature_results: dict[tuple[str, str], CriterionResult] = field(default_factory=dict)

    def known_feature_result(self, criterion: FeatureCriterion) -> CriterionResult | None:
        # 포함 여부 검사를 통과하지 못해도 부재의 증거로 쓸 수 없다.
        if criterion.negated:
            return "insufficient"
        if (criterion.subject == "ingredient"
                and f"ingredient:{criterion.expected}" in self.checked.checks):
            return "met"
        return self.feature_results.get((criterion.subject, criterion.expected))

    def review_options(self) -> list[Option]:
        """공개와 제안 검증 모두 카드의 기존 판정에 해당하는 판매 옵션만 사용한다."""
        size = self.card.size
        if size.status == "not_applicable":
            size_id = None
        elif size.status == "fit" and size.recommended_size_id:
            size_id = size.recommended_size_id
        elif size.status == "ambiguous" and size.closest_size_id:
            size_id = size.closest_size_id
        else:
            return []

        return [
            option for option in self.checked.detail.options
            if option.size_id == size_id and option.stock > 0
        ]

    def option_for(self, proposal: PurchaseProposal) -> Option | None:
        if self.card.product_id != proposal.product_id or self.revision != proposal.revision:
            raise InvalidProposal("해당 품목의 최신 검토 상품과 공개 버전을 사용하세요.")
        if proposal.option_id is None:
            return None
        for option in self.review_options():
            if option.option_id == proposal.option_id:
                return option
        raise InvalidProposal("현재 검토 상품에 공개된 구매 가능 옵션을 지정하세요.")


class InvalidProposal(ValueError):
    """현재 공개 자료로 제출 형식이나 선택을 정정할 수 있다."""


@dataclass
class PurchaseEvaluation:
    """이번 턴의 한 품목에만 적용한다. 표와 대화 메타데이터에는 저장하지 않는다."""

    criteria: tuple[FeatureCriterion | MeasurementCriterion | RemainingQuantity, ...]
    check_links: dict[str, str]
    published: dict[UUID, PublishedProduct] = field(default_factory=dict)
    unavailable: set[UUID] = field(default_factory=set)
    verified_measurements: tuple[VerifiedMeasurement, ...] = ()

    def invalidate(self) -> None:
        self.published.clear()
        self.unavailable.clear()

    def replace_search(
        self, cards: tuple[EvaluatedProductView, ...], checked: dict[UUID, CheckedProduct],
        evidence: dict[UUID, dict],
    ) -> None:
        self.invalidate()
        for card in cards:
            pid = card.product_id
            if pid in checked:
                self.published[pid] = PublishedProduct(
                    card, checked[pid], "search", evidence.get(pid, {}),
                )

    def replace_detail(self, pid: UUID, detail: ProductDetail | None, fields: dict) -> bool:
        prior = self.published.pop(pid, None)
        if prior is None or not detail or not prior.checked.still_matches(detail):
            self.unavailable.add(pid)
            return False
        self.published[pid] = PublishedProduct(prior.card, prior.checked, "detail", fields)
        return True

    def validate_retry(self, request: EvaluationRequest) -> None:
        if request.measurement_change:
            raise SearchArgumentError("같은 요청에서 측정 기준을 바꾸거나 철회할 수 없어요.")
        if "criteria" in request.model_fields_set and tuple(request.criteria) != self.criteria:
            raise SearchArgumentError("같은 품목의 추가 조건을 바꾸거나 철회할 수 없어요.")

    @property
    def requires_review(self) -> bool:
        return any(c.priority == "required" for c in self.criteria)

    def confirmed_links(self, product: PublishedProduct) -> list[str]:
        # 검사 실행과 별개로 연결 제안만 대조한다. 원료 확인은 포장을 입증할 수 없다.
        return [key for key in product.checked.checks
                if self.check_links.get(key) == key.partition(":")[0]]

    async def run_planned_checks(
        self, read_aliases: Callable[[], Awaitable[dict[str, str]]],
    ) -> dict:
        """첫 요청에 고른 검사를 새 공개 버전마다 실행한다. 후보가 없으면 검사하지 않는다."""
        groups: dict[FeatureSubject, list[str]] = {}
        for criterion in self.criteria:
            if isinstance(criterion, FeatureCriterion) and criterion.check:
                groups.setdefault(criterion.check.subject, []).append(criterion.key)

        if self.published:
            for subject, keys in groups.items():
                if reason := await self._verify_features(subject, keys, read_aliases):
                    return {"error": reason}
        return {"criterion_results": self._published_results()}

    def _published_results(self) -> dict[str, dict[str, CriterionResult]]:
        return {str(pid): self.criterion_results(p) for pid, p in self.published.items()}

    async def check_features(
        self, subject: FeatureSubject, keys: list[str],
        read_aliases: Callable[[], Awaitable[dict[str, str]]],
    ) -> dict:
        if reason := await self._verify_features(subject, keys, read_aliases):
            return {"error": reason}
        return {
            "criterion_results": self._published_results(),
            "revisions": {str(pid): str(p.revision) for pid, p in self.published.items()},
        }

    async def _verify_features(
        self, subject: FeatureSubject, keys: list[str],
        read_aliases: Callable[[], Awaitable[dict[str, str]]],
    ) -> str | None:
        """모델은 검사와 조건 키만 고른다. 대상과 비교할 값은 최초 요구에서 가져온다."""
        criteria = [
            c for c in self.criteria if c.key in keys and isinstance(c, FeatureCriterion)
            and c.accepts_check(subject)
        ]
        if not keys or len(criteria) != len(keys):
            return f"이 품목의 {subject} 포함 조건 키를 중복 없이 지정하세요."
        if not self.published:
            return "현재 검사할 수 있는 공개 상품이 없어요."

        products = tuple(self.published.values())
        pending = [
            (p, {c.expected for c in criteria if p.known_feature_result(c) is None})
            for p in products
        ]
        aliases = {}
        if subject == "ingredient" and any(
            values and p.checked.detail.category in EDIBLE for p, values in pending
        ):
            aliases = await read_aliases()
            if any(self.published.get(p.card.product_id) is not p for p in products):
                return "검사 중 상품 자료가 바뀌었어요. 다시 확인하세요."

        for product, values in pending:
            if not values:
                continue
            record = ProductRecord(product.checked.detail)
            if subject == "product_tag":
                matched = _matching_registered_tags(record, values)
            elif subject == "ingredient":
                matched = {v for v in values if has_required_ingredients(record, [v], aliases)}
            else:
                return "지원하는 검사를 선택하세요."
            for value in values:
                product.feature_results[subject, value] = (
                    "met" if value in matched else "insufficient"
                )

        return None

    def _measurement_result(
        self, product: PublishedProduct, option: Option, criterion: MeasurementCriterion,
        evidence: CriterionEvidence | None,
    ) -> CriterionResult:
        if not evidence or not evidence.measurement:
            return "insufficient"
        if evidence.measurement != criterion or evidence.fields != ["description"]:
            raise InvalidProposal("처음 확인한 수치 조건과 공개 자료의 출처를 유지하세요.")

        fields = product.fields
        if (not fields.get("description") or fields.get("description_truncated")
                or "description" in fields.get("truncated_fields", ())):
            return "insufficient"
        # 모델이 발췌한 숫자나 다른 옵션의 값으로 판매 단위·합산 가능성을 추정하지 않는다.
        facts = [f for f in self.verified_measurements
                 if f.product_id == product.card.product_id and f.option_id == option.option_id
                 and f.description == fields["description"] and f.subject == criterion.subject]
        if len(facts) != 1:
            return "insufficient"
        return _compare_measurement(criterion, facts[0])

    def criterion_results(
        self, product: PublishedProduct, proposal: PurchaseProposal | None = None,
    ) -> dict[str, CriterionResult]:
        results: dict[str, CriterionResult] = dict.fromkeys(product.checked.checks, "met")
        for criterion in self.criteria:
            known = (product.known_feature_result(criterion)
                     if isinstance(criterion, FeatureCriterion) else None)
            results[criterion.key] = known or "insufficient"
        if not proposal:
            return results
        if self.published.get(proposal.product_id) is not product:
            raise InvalidProposal("해당 품목의 최신 검토 상품과 공개 버전을 사용하세요.")

        option = product.option_for(proposal)
        if option is None:
            return results

        evidence = {entry.key: entry for entry in proposal.evidence}
        for criterion in self.criteria:
            if isinstance(criterion, MeasurementCriterion):
                results[criterion.key] = self._measurement_result(
                    product, option, criterion, evidence.get(criterion.key),
                )
            elif isinstance(criterion, RemainingQuantity):
                can_buy = _can_buy(product.checked.detail, option, criterion)
                results[criterion.key] = "met" if can_buy else "unmet"
        return results

    def assess_proposal(self, proposal: PurchaseProposal) -> EvaluatedProductView | None:
        product = self.published.get(proposal.product_id)
        if not self.requires_review or not product:
            raise InvalidProposal("해당 품목의 최신 검토 상품과 공개 버전을 사용하세요.")
        option = product.option_for(proposal)

        keys = [entry.key for entry in proposal.evidence]
        if len(set(keys)) != len(keys) or not set(keys) <= {c.key for c in self.criteria}:
            raise InvalidProposal("이 품목의 조건 키를 중복 없이 사용하세요.")
        if proposal.decision != "recommend":
            # 불충족·자료 부족 보고를 검증된 사실로 저장하거나 반복해서 묻지 않는다.
            return None

        results = self.criterion_results(product, proposal)
        if any(results[c.key] != "met" for c in self.criteria if c.priority == "required"):
            raise InvalidProposal("필수 조건이 입증되지 않은 상품은 구매 제안에서 빼세요.")

        # 80cm를 충족해도 두 장을 살 수 있는지는 별도로 판정한다.
        if any(
            isinstance(c, MeasurementCriterion) and c.priority == "required"
            and (not option or not _can_buy(product.checked.detail, option, c))
            for c in self.criteria
        ):
            raise InvalidProposal("같은 옵션의 구매 수량과 총예산을 확인하세요.")
        return product.card


def _matching_registered_tags(record: ProductRecord, values: set[str]) -> set[str]:
    # 취향 비교에서 허용하는 옛 한글 표기의 부분 일치는 필수 조건의 근거로 쓸 수 없다.
    try:
        validate_tags(record.detail.tags)
    except ValueError:
        return set()
    return set(match_traits(record, [value for value in values if value in PRODUCT_TAGS]))


def _can_buy(
    detail: ProductDetail, option: Option, criterion: MeasurementCriterion | RemainingQuantity,
) -> bool:
    total = (detail.price + option.extra_price) * criterion.quantity
    return (option.stock >= criterion.quantity
            and (criterion.total_budget is None or total <= criterion.total_budget))


@dataclass(frozen=True)
class RequirementResult:
    products: list[ProductRecord]
    blocked_by_reason: str | None = None
    verified: tuple[str, ...] = ()


def evaluate_requirements(
    products: list[ProductRecord], scope: SearchScope, *,
    load_aliases: Callable[[], dict[str, str]],
    check_deadline: Callable[[], None] | None = None,
) -> RequirementResult:
    """필수 원료 → 제외 특징 순으로 좁히고 처음 후보가 사라진 이유를 유지한다."""
    verified = []
    if scope.required_ingredients:
        checked = _check_required_ingredients(products, scope.required_ingredients, load_aliases())
        if checked.blocked_by_reason:
            return checked
        products = checked.products
        verified.extend(f"ingredient:{name}" for name in scope.required_ingredients)

    if check_deadline:
        check_deadline()

    excluded_tags = [code for code, wanted in scope.traits.items() if not wanted]
    if excluded_tags:
        checked = _check_excluded_traits(products, excluded_tags)
        if checked.blocked_by_reason:
            return checked
        products = checked.products
        verified.extend(f"excluded_trait:{tag}" for tag in excluded_tags)

    return RequirementResult(products, verified=tuple(verified))


def _check_required_ingredients(
    products: list[ProductRecord], names: list[str], aliases: dict[str, str],
) -> RequirementResult:
    matches = [product for product in products if has_required_ingredients(product, names, aliases)]
    if not matches:
        return RequirementResult([], "요청한 원료가 확인된 상품이 없어요.")
    return RequirementResult(matches)


def _check_excluded_traits(
    products: list[ProductRecord], excluded_tags: list[str],
) -> RequirementResult:
    matches = [
        product for product in products if registry.passes_exclusions(product, excluded_tags)
    ]
    if not matches:
        labels = ", ".join(PRODUCT_TAGS[code] for code in excluded_tags)
        return RequirementResult([], f"‘{labels}’ 제외 조건을 적용하면 후보가 없어요.")
    return RequirementResult(matches)
