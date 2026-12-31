from datetime import datetime
from typing import Annotated, Literal
from uuid import UUID

from pydantic import AfterValidator, Field, StringConstraints, model_validator

from app.core.schemas import ApiModel


def _written(text: str) -> str:
    # 널 문자는 PostgreSQL에 저장할 수 없어 500이 된다
    if not text.strip() or "\x00" in text:
        raise ValueError("글을 확인해 주세요.")
    return text


Body = Annotated[str, Field(max_length=500), AfterValidator(_written)]
Detail = Annotated[
    str, StringConstraints(strip_whitespace=True, max_length=200), AfterValidator(_written)
]


class JoinInput(ApiModel):
    is_adult: bool | None = None  # 처음 켤 때는 꼭 true


class LetterInput(ApiModel):
    letter_id: UUID  # 화면이 만든다. 같은 번호로 다시 보내면 한 통만 저장된다
    body: Body


class FirstLetterInput(LetterInput):
    pet_id: UUID


class ReadInput(ApiModel):
    letter_id: UUID


class ReportInput(ApiModel):
    reason: Literal["abuse", "sexual", "contact", "spam", "other"]
    detail: Detail | None = None

    @model_validator(mode="after")
    def detail_only_for_other(self) -> "ReportInput":
        if (self.reason == "other") != (self.detail is not None):
            raise ValueError("그 밖의 이유일 때만 이유를 적어 주세요.")
        return self


class DogRead(ApiModel):
    """상대에게 보이는 강아지. 보호자 이름, 이메일, 정확한 몸무게는 넣지 않는다."""

    pet_id: UUID
    name: str
    breed: str | None
    age_months: int | None
    weight_band_kg: int | None
    image_url: str | None
    custom_model_id: str | None  # 지금 사진으로 만든 3D의 번호


class DrawnRead(ApiModel):
    dog: DogRead
    reason: Literal["breed", "weight", "random"]


class LastLetterRead(ApiModel):
    letter_id: UUID
    is_mine: bool
    is_read: bool  # 내가 보낸 편지는 언제나 true. 상대가 읽었는지는 알려 주지 않는다
    created_at: datetime


class ThreadRead(ApiModel):
    penpal_id: UUID
    status: Literal["waiting", "active", "ended"]
    is_first_mine: bool
    dog: DogRead
    reply_due_at: datetime
    viewable_until: datetime | None
    last_letter: LastLetterRead


class PenpalState(ApiModel):
    is_on: bool
    drawn: DrawnRead | None
    redraws_left: int
    reply_limit_minutes: int
    next_first_letter_at: datetime | None
    threads: list[ThreadRead]


class LetterRead(ApiModel):
    letter_id: UUID
    is_mine: bool
    body: str
    created_at: datetime


class UnreadRead(ApiModel):
    has_unread: bool
