from datetime import date, datetime
from typing import Annotated, Literal
from uuid import UUID

from pydantic import ConfigDict, Field, StringConstraints

from app.core.schemas import ApiModel

Text = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1)]
Angle = Literal["front", "left", "right", "back", "belly", "unknown"]  # 강아지 기준 방향
Positive = Annotated[float, Field(gt=0, allow_inf_nan=False)]


class StrictModel(ApiModel):
    """칸 이름을 잘못 보내면 조용히 버리지 않고 422로 알린다."""

    model_config = ConfigDict(extra="forbid")


class Allergy(StrictModel):
    code: str | None = None  # 공통코드 INGREDIENT. 안 보내면 이름으로 찾고, 사전에 없으면 null
    name: Text


class Preferences(StrictModel):
    like: list[Text] = []
    dislike: list[Text] = []


class PetCreate(StrictModel):
    name: Text
    breed: str | None = None  # 공통코드 BREED. 모르면 null
    birth_date: date | None = None
    is_birth_date_estimated: bool = False
    gender: Literal["male", "female", "unknown"] = "unknown"
    neuter_status: Literal["neutered", "intact", "unknown"] = "unknown"
    weight_kg: Positive | None = None
    neck_cm: Positive | None = None
    chest_cm: Positive | None = None
    back_cm: Positive | None = None
    allergy_status: Literal["unknown", "none", "has"] = "unknown"
    allergies: list[Allergy] = []
    preferences: Preferences = Preferences()


class PetUpdate(PetCreate):
    """보낸 값만 고친다. 모르는 값으로 되돌리려면 null을 보낸다.

    allergies는 보낸 목록으로 전부 바뀐다. 하나만 더할 때는 POST /pets/{petId}/allergies를 쓴다.
    """

    name: Text = ""  # 안 보내도 되게 할 뿐, 이 빈 값은 저장하지 않는다


class PetImageRead(StrictModel):
    angle: Angle
    image_url: str  # 잠깐만 열리는 주소라 저장해 두지 않고 강아지를 다시 조회해 받는다


class PetRead(PetCreate):
    pet_id: UUID
    images: list[PetImageRead] = []
    photos_locked_until: datetime | None = None  # 이때까지 사진을 바꿀 수 없다. 지금 되면 null
