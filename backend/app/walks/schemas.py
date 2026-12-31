from typing import Literal
from uuid import UUID

from pydantic import AwareDatetime, Field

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
    name: str
    image_url: str | None
    is_host: bool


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
