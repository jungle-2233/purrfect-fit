"""상품 조회 후 확인할 구매 조건을 선택한다. 반려견 적합성 판정과 별개다."""

from collections.abc import Callable
from dataclasses import dataclass, field
from typing import Literal
from uuid import UUID, uuid4

from app.codes.product_tags import PRODUCT_TAGS
from app.products.schemas import ProductDetail
from app.recommendations.io.structured_response import PurchaseProposal
from app.recommendations.policies.search_conditions.scope import (
    EvaluationRequest,
    FeatureCriterion,
    MeasurementCriterion,
    SearchArgumentError,
    SearchScope,
)
from app.recommendations.schemas import EvaluatedProductView
from app.recommendations.suitability.categories import registry
from app.recommendations.suitability.checks.ingredients import has_required_ingredients
from app.recommendations.suitability.contracts import ProductRecord

EVALUATION_GUIDANCE = """[구매 조건 검증]
첫 조회에서 기존 조건으로 확인할 수 있는 요구는 conditions에 유지한다. 조회 후 확인할
구체적인 추가 요구는 other 대신 criteria로 보낸다. check_links는 검사 연결 제안일 뿐이다.
criterion_results에서 met인 조건만 확인됐다. 다른 조건을 대신하지 않는다.
이 구성에서는 recommended와 review_candidates를 합쳐 공개 한도를 적용한다.
직전 review_candidates도 상세 조회할 수 있지만 기존 추천 ID로 고르지 않는다. 최종 응답의
proposals에 최신 근거로 확인한 조건을 연결하고 모르는 사실은 insufficient로 보고한다.
추가 필수 조건이 있으면 자유 문장으로 구매를 권하지 않는다."""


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


class InvalidProposal(ValueError):
    """현재 공개 자료로 제출 형식이나 선택을 정정할 수 있다."""


@dataclass
class PurchaseEvaluation:
    """이번 턴의 한 품목에만 적용한다. 표와 대화 메타데이터에는 저장하지 않는다."""

    criteria: tuple[FeatureCriterion | MeasurementCriterion, ...]
    check_links: dict[str, str]
    published: dict[UUID, PublishedProduct] = field(default_factory=dict)
    unavailable: set[UUID] = field(default_factory=set)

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
        if "criteria" in request.model_fields_set and tuple(request.criteria) != self.criteria:
            raise SearchArgumentError("같은 품목의 추가 조건을 바꾸거나 철회할 수 없어요.")

    @property
    def requires_review(self) -> bool:
        return any(c.priority == "required" for c in self.criteria)

    def confirmed_links(self, product: PublishedProduct) -> list[str]:
        # 검사 실행과 별개로 연결 제안만 대조한다. 원료 확인은 포장을 입증할 수 없다.
        return [key for key in product.checked.checks
                if self.check_links.get(key) == key.partition(":")[0]]

    def criterion_results(
        self, product: PublishedProduct, proposal: PurchaseProposal | None = None,
    ) -> dict[str, Literal["met", "unmet", "insufficient"]]:
        # 최초 요구 전체에서 출발한다. 새 해석·계산을 연결하기 전에는 미확인으로 남긴다.
        results: dict[str, Literal["met", "unmet", "insufficient"]] = dict.fromkeys(
            product.checked.checks, "met",
        )
        results.update((c.key, "insufficient") for c in self.criteria)
        return results

    def assess_proposal(self, proposal: PurchaseProposal) -> EvaluatedProductView | None:
        product = self.published.get(proposal.product_id)
        if not self.requires_review or not product or product.revision != proposal.revision:
            raise InvalidProposal("해당 품목의 최신 검토 상품과 공개 버전을 사용하세요.")
        if proposal.option_id is not None and not any(
            option.option_id == proposal.option_id and option.stock > 0
            for option in product.checked.detail.options
        ):
            raise InvalidProposal("해당 상품에서 구매할 수 있는 옵션을 지정하세요.")

        keys = [entry.key for entry in proposal.evidence]
        if len(set(keys)) != len(keys) or not set(keys) <= {c.key for c in self.criteria}:
            raise InvalidProposal("이 품목의 조건 키를 중복 없이 사용하세요.")
        if proposal.decision != "recommend":
            # 불충족·자료 부족 보고를 검증된 사실로 저장하거나 반복해서 묻지 않는다.
            return None

        results = self.criterion_results(product, proposal)
        if any(results[c.key] != "met" for c in self.criteria if c.priority == "required"):
            raise InvalidProposal("필수 조건이 입증되지 않은 상품은 구매 제안에서 빼세요.")
        return product.card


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
