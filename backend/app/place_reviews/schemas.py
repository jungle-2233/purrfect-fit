from datetime import datetime
from typing import Annotated, Literal
from uuid import UUID

from pydantic import ConfigDict, Field, StringConstraints

from app.core.schemas import ApiModel

ServiceType = Literal["grooming", "hotel"]
ReviewSort = Literal["recent", "high", "low"]


class ReviewCreate(ApiModel):
    model_config = ConfigDict(extra="forbid")
    rating: int = Field(strict=True, ge=1, le=5)
    content: Annotated[
        str,
        StringConstraints(
            strip_whitespace=True, min_length=1, max_length=1000, pattern=r"^[^\x00]+$"
        ),
    ]


class PublicReview(ApiModel):
    place_review_id: UUID
    service_name: str
    service_type: ServiceType
    rating: int
    content: str
    created_at: datetime


class MyReview(PublicReview):
    reservation_id: UUID
    place_id: UUID
    place_name: str
    pet_name: str


class MyReviews(ApiModel):
    review_count: int
    reviews: list[MyReview]


class PlaceReviews(ApiModel):
    place_id: UUID
    average_rating: float | None
    review_count: int
    rating_distribution: dict[int, int]
    page: int
    page_size: int
    reviews: list[PublicReview]
