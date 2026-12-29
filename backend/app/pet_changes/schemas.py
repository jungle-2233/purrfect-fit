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
# no_allergy는 "알레르기가 없다"는 말이다. 원료 이름을 빠뜨린 것과 헷갈리지 않게 따로 둔다
ChangeKind = Literal[Kind, "no_allergy"]
Words = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=500)]


class ChangeInput(StrictModel):
    """대화나 카드에서 확인한 변화. 짐작한 값("40쯤 될걸")은 보내지 않는다."""

    session_id: UUID
    kind: ChangeKind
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
    kind: ChangeKind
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


class FollowUpRead(ApiModel):
    """시간이 지나 다시 물어볼 몸무게 변화"""

    change_id: UUID
    kind: Literal["weight_loss", "weight_gain"]
    said_on: date  # 변화를 본 날. 모르면 말한 날
    days: int  # said_on부터 오늘까지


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


RecheckVerdict = Literal[
    "safe", "has", "fit", "ambiguous", "unfit", "unknown", "not_applicable"
]


class RecheckTarget(StrictModel):
    product_id: UUID
    option_id: UUID


class RecheckInput(StrictModel):
    # 빠뜨리면 저장 전 알레르기를 놓치므로 꼭 보내게 한다. 대화가 없을 때만 null
    session_id: UUID | None
    items: Annotated[list[RecheckTarget], Field(max_length=100)] = []
    purchases: Literal["food", "clothes"] | None = None


class RecheckItem(ApiModel):
    product_id: UUID
    option_id: UUID
    name: str | None  # 산 상품은 살 때의 이름. 판매하지 않는 장바구니 상품은 null
    purchased_on: date | None  # 구매 이력에만 있다
    verdict: RecheckVerdict
    reason: str


class RecheckBasis(ApiModel):
    """판정에 쓴 강아지 정보"""

    allergy_status: Literal["none", "has", "unknown"]
    allergies: list[str]
    neck_cm: float | None
    chest_cm: float | None
    back_cm: float | None
    unsaved: list[ChangeKind]  # 아직 프로필에 저장하지 않은 변화
    remeasure: list[Measurement]  # 있으면 사이즈 판정이 옛 치수로 나온 것이다


class RecheckRead(ApiModel):
    items: list[RecheckItem]  # 보낸 순서 그대로
    purchases: list[RecheckItem]  # 문제가 있는 것부터, 같으면 최근에 산 것부터
    unchecked_count: int  # 개수 제한 때문에 확인하지 않은 구매 상품. 0이 아니면 꼭 알린다
    basis: RecheckBasis
