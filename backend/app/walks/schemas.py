from typing import Annotated, Literal
from uuid import UUID

from pydantic import AwareDatetime, Field, StringConstraints

from app.core.schemas import ApiModel

Greeting = Literal["friendly", "shy", "reactive", "unknown"]
Pace = Literal["slow", "normal", "fast"]
Minutes = Literal[20, 40, 60, 90]  # 90은 1시간 넘게
# 후보 2곳의 임시 코드. 서울숲에 확인한 뒤 화면을 연결하기 전에 확정한다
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


class ConfirmedRead(ApiModel):
    meeting_spot: str
    members: list[MemberRead]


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
    """강아지가 있는 자리(m)와 보는 쪽(라디안). fast는 뛰는 중인지."""

    type: Literal["move"]
    x: Meters
    z: Meters
    yaw: Annotated[float, Field(ge=-7, le=7, allow_inf_nan=False)]
    fast: bool


class Say(ApiModel):
    type: Literal["say"]
    text: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=100)]


LiveInput = Annotated[Step | Say, Field(discriminator="type")]
