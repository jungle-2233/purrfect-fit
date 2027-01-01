"""판정 입력과 검사 결과. 상품군 정책은 최종 분류를 결정하지 않는다."""

from collections.abc import Callable
from dataclasses import dataclass, field
from typing import Literal
from uuid import UUID

from app.pets.schemas import PetRead
from app.products.schemas import ProductDetail
from app.recommendations.schemas import (
    AllergyStatus,
    PreferenceChecks,
    SizeAvailability,
    SizeStatus,
)
from app.snack_verdicts.schemas import Reason


@dataclass(frozen=True)
class ProductRecord:
    detail: ProductDetail
    category_detail: str | None = None
    search_keywords: tuple[str, ...] = ()


@dataclass(frozen=True)
class SizeResult:
    status: SizeStatus
    recommended_size_id: UUID | None = None
    recommended_size_label: str | None = None
    closest_size_id: UUID | None = None
    closest_size_label: str | None = None
    reason: str = ""
    is_recommended_size_sold_out: bool = False
    availability: SizeAvailability | None = None
    missing_dog_parts: list[str] = field(default_factory=list)
    missing_product_parts: list[str] = field(default_factory=list)
    limiting_part: Literal["neck", "chest", "back"] | None = None
    slack_cm: float | None = None
    chest_slack_cm: float | None = None
    loose_only: bool = False
    requires_manual_check: bool = False
    missing_profile_parts: tuple[str, ...] = ()
    used_previous_measurement: bool = False


@dataclass(frozen=True)
class AllergyResult:
    status: AllergyStatus
    matched_ingredients: list[str] = field(default_factory=list)
    unknown_ingredients: list[str] = field(default_factory=list)
    reason: str = ""
    reason_code: Reason | None = None


@dataclass(frozen=True)
class SizeOptions:
    check_purchase_option: bool = False
    check_boundary_option: bool = False
    previous_chest_cm: float | None = None


@dataclass(frozen=True)
class CategoryEvidence:
    """확인 사유는 추천을 보류한다. 추가 근거는 제외되지 않은 상품에만 노출한다."""

    checks: PreferenceChecks = field(default_factory=dict)
    check_reasons: list[str] = field(default_factory=list)
    allows_boundary: bool = False
    reasons: list[str] = field(default_factory=list)
    verified_feeding_purpose: Literal["training_treat"] | None = None


CategoryInspection = Callable[
    [ProductRecord, SizeResult, list[str], frozenset[str]], CategoryEvidence
]


@dataclass(frozen=True)
class CategoryPolicy:
    judge_size: Callable[[ProductRecord, PetRead | None, SizeOptions], SizeResult] | None = None
    inspect: CategoryInspection | None = None
    passes_exclusions: Callable[[ProductRecord, list[str]], bool] | None = None
    dislike_codes: Callable[[list[str]], set[str]] | None = None
    prefer_sized_products: bool = False
