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
