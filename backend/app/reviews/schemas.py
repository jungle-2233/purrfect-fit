from datetime import datetime
from typing import Annotated, Literal
from uuid import UUID

from pydantic import ConfigDict, Field, StringConstraints

from app.core.schemas import ApiModel

Text = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1)]
Rating = Annotated[int, Field(ge=1, le=5)]


class StrictModel(ApiModel):
    """칸 이름을 잘못 보내면 조용히 버리지 않고 422로 알린다."""

    model_config = ConfigDict(extra="forbid")


class ReviewCreate(StrictModel):
    order_item_id: UUID
    pet_id: UUID
    source: Literal["form", "agent"] = "form"  # agent는 에이전트 초안을 확인하고 올린 후기
    answers: dict[str, str]  # 속성 이름과 공통코드. 예: {"size": "just_right"}
    rating: Rating
    content: Text | None = None


class ReviewUpdate(StrictModel):
    """보낸 값만 고친다. 상품, 강아지, 구매는 바꿀 수 없다. content만 null로 지울 수 있다."""

    answers: dict[str, str] | None = None
    rating: Rating | None = None
    content: Text | None = None


class ReviewRead(ApiModel):
    review_id: UUID
    product_id: UUID
    source: str
    created_at: datetime
    pet_id: UUID | None
    order_item_id: UUID | None
    answers: dict[str, str] | None
    rating: int | None
    content: str | None
    # 후기를 쓸 때의 강아지 정보. 보호자 이름과 이메일은 보내지 않는다
    breed: str | None
    weight_kg: float | None
    chest_cm: float | None
    size_label: str | None
    aspects: list[dict[str, str]] | None
    image_urls: list[str]
    image_ids: list[UUID]  # image_urls와 같은 순서의 사진 번호. 사진을 지울 때 쓴다


class ReviewList(ApiModel):
    total_count: int
    rating_average: float | None  # 별점이 있는 후기만으로 낸 평균. 하나도 없으면 null
    reviews: list[ReviewRead]


# 비슷한 아이를 어디까지 좁혀 묶었는지. 3마리가 안 모였으면 null이다
Stage = Literal["breed_weight_chest", "breed_weight", "weight"]


class SummarySentence(ApiModel):
    text: str
    review_ids: list[UUID]  # 그 말이 나온 후기


class AnswerConflict(ApiModel):
    """보호자가 고른 답(answer)과 AI가 글에서 뽑은 값(value)이 다른 후기."""

    review_id: UUID
    aspect: str
    answer: str
    value: str
    quote: str  # 후기 글에 있는 문장 그대로


class CloseFit(ApiModel):
    """가슴둘레가 within_cm 이내인 아이들이 가장 많이 산 사이즈."""

    within_cm: float
    dog_count: int  # 가슴둘레가 가까운 아이 수
    size_label: str
    size_dog_count: int  # 그중 이 사이즈를 산 아이 수
    just_right_dog_count: int  # 이 사이즈를 사고 "딱 맞았어요"라고 답한 아이 수
    small_dog_count: int  # 이 사이즈를 사고 "작았어요"라고 답한 아이 수
    large_dog_count: int  # 이 사이즈를 사고 "컸어요"라고 답한 아이 수


class ReviewSummaryRead(ApiModel):
    product_id: UUID
    pet_id: UUID
    stage: Stage | None
    sample_count: int  # 비슷한 아이 수. stage가 null이면 몸무게만 비슷한 아이 수
    source_review_ids: list[UUID]
    # AI가 쓴 요약. 3마리가 안 모였거나 아직 만들지 않았으면 null
    pros: list[SummarySentence] | None = None
    cons: list[SummarySentence] | None = None
    size_opinion: str | None = None
    # 질문마다 답별 마리 수. 예: {"size": {"just_right": 4, "small": 1}}
    counts: dict[str, dict[str, int]]  # 비슷한 아이만. stage가 null이면 비어 있다
    overall_counts: dict[str, dict[str, int]]  # 상품의 전체 후기
    conflicts: list[AnswerConflict]
    close_fit: CloseFit | None  # 사이즈가 있는 상품만
