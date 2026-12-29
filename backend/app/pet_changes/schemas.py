from datetime import date, datetime
from typing import Annotated, Literal, Self
from uuid import UUID

from pydantic import Field, StringConstraints, model_validator

from app.core.schemas import ApiModel
from app.pets.schemas import Positive, StrictModel

Measurement = Literal["neck_cm", "chest_cm", "back_cm", "weight_kg"]
Kind = Literal[
    "allergy", "neck_cm", "chest_cm", "back_cm", "weight_kg", "weight_loss", "weight_gain"
]
Words = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=500)]


class ChangeInput(StrictModel):
    """대화나 카드에서 확인한 변화. 짐작한 값("40쯤 될걸")은 보내지 않는다."""

    session_id: UUID
    kind: Kind
    value: Positive | None = None  # 치수와 몸무게에만
    name: Words | None = None  # 알레르기 원료에만
    quote: Words
    happened_on: date | None = None

    @model_validator(mode="after")
    def check_fields(self) -> Self:
        if (self.value is not None) != self.kind.endswith(("_cm", "_kg")):
            raise ValueError("치수와 몸무게에만 value를 보내야 합니다.")
        if (self.name is not None) != (self.kind == "allergy"):
            raise ValueError("알레르기에만 name을 보내야 합니다.")
        return self


class ChangeRead(ApiModel):
    change_id: UUID
    session_id: UUID
    kind: Kind
    before: float | None  # 저장하면 바뀌는 프로필의 지금 값. 저장한 줄과 치수가 아닌 줄은 null
    value: float | None
    name: str | None
    quote: str
    happened_on: date | None
    created_at: datetime
    is_saved: bool


class ChangesRead(ApiModel):
    changes: list[ChangeRead]
    remeasure: list[Measurement]  # 다시 재야 하는 치수


class SaveItem(StrictModel):
    change_id: UUID
    before: float | None = None  # 카드에 보여 준 프로필 값. 그 사이 바뀌었으면 저장하지 않는다


class SaveInput(StrictModel):
    session_id: UUID
    changes: Annotated[list[SaveItem], Field(min_length=1, max_length=20)]


class SaveResult(ApiModel):
    change_id: UUID
    status: Literal["saved", "failed"]
    message: str | None = None


class VoidInput(StrictModel):
    session_id: UUID
    release_allergy: bool = False  # 보호자가 알레르기 제한 풀기를 직접 확인했을 때만 true
