from datetime import datetime
from typing import Annotated, Literal
from uuid import UUID

from pydantic import AwareDatetime, Field, StringConstraints

from app.core.schemas import ApiModel

Greeting = Literal["friendly", "shy", "reactive", "unknown"]
Pace = Literal["slow", "normal", "fast"]
Minutes = Literal[20, 40, 60, 90]  # 90은 1시간 넘게
MeetingSpot = Literal["visitor_center", "horse_statue"]


class Temper(ApiModel):
    walk_greeting: Greeting
    walk_bite: Literal["no", "yes", "unknown"]
    walk_pace: Pace
    walk_minutes: Minutes


class TemperInput(Temper):
    pet_id: UUID


class JoinInput(ApiModel):
    pet_id: UUID
    is_adult: Literal[True]  # 열거나 신청할 때마다 받는다


class WalkPlan(ApiModel):
    starts_at: AwareDatetime
    pace: Pace
    minutes: Minutes
    capacity: int = Field(ge=2, le=5)  # 모임장의 강아지를 포함한 마릿수
    weight_limit: Literal["any", "up_to_5", "up_to_10", "from_10"]
    allows_reactive: bool


class OpenInput(WalkPlan, JoinInput):
    walk_id: UUID  # 화면이 만든다. 같은 번호로 다시 보내면 모임 하나만 저장된다
    meeting_spot: MeetingSpot


class NoticeInput(ApiModel):
    notice_id: UUID  # 화면이 만든다. 같은 번호로 다시 보내면 공지 하나만 저장된다
    # 앞뒤 빈칸을 지운 뒤 1~200자. DB가 저장하지 못하는 NUL 글자도 막는다
    body: Annotated[
        str, StringConstraints(strip_whitespace=True, max_length=200, pattern=r"^[^\x00]+$")
    ]


class DogRead(ApiModel):
    """누구에게나 보이는 참가 강아지. 이름, 사진, 정확한 몸무게, 입질 경험은 넣지 않는다."""

    weight_band_kg: int | None
    walk_greeting: Greeting


class MemberRead(DogRead):
    member_id: UUID  # 들판의 실시간 연결에서 누구인지 알아볼 때 쓴다
    name: str
    image_url: str | None
    is_host: bool
    custom_model_id: str | None  # 사진으로 만든 3D의 번호. 없거나 끝난 모임이면 null


class NoticeRead(ApiModel):
    notice_id: UUID
    body: str
    created_at: datetime


class ConfirmedRead(ApiModel):
    meeting_spot: str
    members: list[MemberRead]
    notices: list[NoticeRead]  # 새 공지부터


class WalkRead(WalkPlan):
    walk_id: UUID
    status: Literal["open", "ended", "cancelled"]
    role: Literal["host", "guest"] | None
    dogs: list[DogRead]  # 내 강아지는 뺀다
    confirmed: ConfirmedRead | None  # 확정된 사람에게만 보낸다


class WalkState(ApiModel):
    temper: Temper | None
    walks: list[WalkRead]


# 들판의 실시간 연결(live.py)에서 화면이 보내는 말
Meters = Annotated[float, Field(ge=-5000, le=5000, allow_inf_nan=False)]


class Step(ApiModel):
    """강아지가 있는 자리(m)와 보는 쪽(라디안). fast는 뛰는 중인지.

    auto는 보호자가 움직인 것이 아니라 강아지끼리 놀다가 옮겨 간 것인지.
    """

    type: Literal["move"]
    x: Meters
    z: Meters
    yaw: Annotated[float, Field(ge=-7, le=7, allow_inf_nan=False)]
    fast: bool
    auto: bool = False


class Throw(ApiModel):
    """공 던지기. yaw는 던지는 쪽(라디안)."""

    type: Literal["throw"]
    yaw: Annotated[float, Field(ge=-7, le=7, allow_inf_nan=False)]


class Tug(ApiModel):
    """가까운 강아지와 줄 당기기."""

    type: Literal["tug"]


class Say(ApiModel):
    type: Literal["say"]
    text: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=100)]


class Outfit(ApiModel):
    """강아지가 입은 옷. 상품이 정말 있는지는 받는 화면이 상품을 불러 확인한다."""

    product_id: UUID
    color: Annotated[str, Field(max_length=100)] | None
    size_label: Annotated[str, Field(min_length=1, max_length=50)]


class Wear(ApiModel):
    """입은 옷을 알린다. 벗었으면 outfit이 null이다."""

    type: Literal["wear"]
    outfit: Outfit | None


LiveInput = Annotated[Step | Say | Wear | Throw | Tug, Field(discriminator="type")]
