"""상품 등록과 사이즈 확인의 요청·응답 모양"""

from datetime import datetime
from typing import Annotated, Literal, Self
from uuid import UUID

from pydantic import Field, StringConstraints, model_validator

from app.core.schemas import ApiModel
from app.pets.schemas import StrictModel

MeasureType = Literal["garment", "body"]  # 옷을 잰 치수 / 맞는 강아지 몸 치수. 모르면 null
# reading 읽을 차례를 기다림, needs_check AI가 확인을 부탁함, by_hand 직접 적어야 함, saved 저장됨
SizeStatus = Literal["reading", "needs_check", "by_hand", "saved"]


def _text(max_length: int, min_length: int = 1) -> StringConstraints:
    # PostgreSQL은 NUL 문자를 저장하지 못한다
    return StringConstraints(
        strip_whitespace=True,
        min_length=min_length,
        max_length=max_length,
        pattern=r"^[^\x00]*$",
    )


class SizeInput(StrictModel):
    """사이즈 하나의 치수(cm). "34"나 "28~32"처럼 적고, 모르면 비운다."""

    label: Annotated[str, _text(100)]  # 전에 등록한 긴 옵션 이름도 받는다
    neck: Annotated[str, _text(20, 0)] = ""
    chest: Annotated[str, _text(20, 0)] = ""
    back: Annotated[str, _text(20, 0)] = ""
    # 신발만 적는다
    foot_length: Annotated[str, _text(20, 0)] = ""
    foot_width: Annotated[str, _text(20, 0)] = ""


class SizeTableInput(StrictModel):
    measure_type: MeasureType | None
    rows: Annotated[list[SizeInput], Field(min_length=1, max_length=20)]


Stock = Annotated[int, Field(ge=0, le=100_000)]


class OptionInput(StrictModel):
    name: Annotated[str, _text(20)]
    stock: Stock


class ProductCreate(StrictModel):
    product_id: UUID  # 화면이 만든다. 같은 번호로 다시 보내면 새 상품이 생기지 않는다
    name: Annotated[str, _text(100)]
    brand: Annotated[str, _text(50)]
    category: str
    price: Annotated[int, Field(ge=100, le=100_000_000)]
    sale_status: Literal["on_sale", "pending_review"]
    options: Annotated[list[OptionInput], Field(min_length=1, max_length=20)]
    search_keywords: Annotated[list[Annotated[str, _text(20)]], Field(max_length=10)] = []
    raw_ingredients: Annotated[str, _text(3000, 0)] = ""
    is_shoes: bool = False  # 의류·패션 중 신발
    sizes: SizeTableInput | None = None  # 옷이나 신발의 치수를 직접 적었을 때만
    tags: Annotated[list[str], Field(max_length=20)] = []  # 공통코드 PRODUCT_TAG
    is_stretchy: bool | None = None  # 옷만. 모르면 null

    @model_validator(mode="after")
    def check_names(self) -> Self:
        names = [option.name for option in self.options]
        if len(set(names)) != len(names):
            raise ValueError("같은 옵션 이름이 두 번 있습니다.")
        return self


class FeatureChoice(ApiModel):
    code: str
    name: str


class CategoryChoice(FeatureChoice):
    features: list[FeatureChoice]


class ProductChoices(ApiModel):
    categories: list[CategoryChoice]
    shoe_features: list[FeatureChoice]  # 의류·패션 중 신발일 때 features 대신 쓴다
    conflicts: list[tuple[str, str]]  # 함께 고를 수 없는 특징


class ProductCreated(ApiModel):
    product_id: UUID
    size_status: SizeStatus | None  # 옷이 아니면 null


class SaleStatusUpdate(StrictModel):
    sale_status: Literal["on_sale", "sold_out", "pending_review"]


class StockUpdate(StrictModel):
    stock: Stock
    seen_stock: int  # 판매자가 화면에서 본 재고. 그사이 주문으로 줄었으면 덮어쓰지 않는다


class SizeRead(ApiModel):
    label: str
    neck: str
    chest: str
    back: str
    foot_length: str
    foot_width: str


class SizeReview(ApiModel):
    product_id: UUID
    name: str
    is_shoes: bool  # true면 발길이와 발볼만, 아니면 목·가슴·등만 쓴다
    status: SizeStatus
    reason: str | None  # AI가 확인을 부탁한 까닭이나 직접 적어야 하는 까닭
    photos: list[str]  # 대표 사진, 상세 사진 순서
    measure_type: MeasureType | None
    rows: list[SizeRead]  # AI가 읽었거나 저장된 값. 모르는 칸은 빈 글자


class FitCorrection(ApiModel):
    """확인을 기다리는 치수 보정 제안 하나"""

    correction_id: UUID
    product_id: UUID
    product_name: str
    is_shoes: bool
    evidence: str
    row: SizeRead  # 지금 저장된 치수
    part: Literal["neck", "chest", "back"] | None  # null이면 어느 치수인지 모르는 제안
    proposed: str | None  # 제안하는 치수. part가 null이면 이것도 null


class ResolvedCorrection(ApiModel):
    correction_id: UUID
    product_id: UUID
    product_name: str
    size_label: str | None
    status: Literal["approved", "modified", "rejected"]
    before: str | None
    after: str | None  # 그대로 뒀으면 null
    resolved_at: datetime | None


class FitIssue(ApiModel):
    """작거나 컸다는 후기 수. 제안이 없는 상품을 안내할 때 쓴다."""

    product_id: UUID
    small: int
    large: int


class FitCorrectionList(ApiModel):
    corrections: list[FitCorrection]
    resolved: list[ResolvedCorrection]
    issues: list[FitIssue]


class CorrectionDecision(StrictModel):
    row: SizeInput | None  # 바꿀 치수. null이면 그대로 둔다
