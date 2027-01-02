from datetime import datetime
from typing import Annotated, Literal
from uuid import UUID

from pydantic import AwareDatetime, Field, StringConstraints, model_validator

from app.core.schemas import ApiModel
from app.penpals.schemas import Detail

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


class ReportInput(ApiModel):
    reason: Literal["abuse", "sexual", "contact", "spam", "danger", "false_temper", "other"]
    detail: Detail | None = None  # 채팅이 남지 않아 어떤 이유든 적을 수 있다

    @model_validator(mode="after")
    def other_needs_detail(self) -> "ReportInput":
        if self.reason == "other" and self.detail is None:
            raise ValueError("그 밖의 이유는 어떤 일인지 적어 주세요.")
        return self


class DogRead(ApiModel):
    """누구에게나 보이는 참가 강아지. 이름, 사진, 정확한 몸무게, 입질 경험은 넣지 않는다."""

    weight_band_kg: int | None
    walk_greeting: Greeting


class FriendRead(ApiModel):
    """차단하고 신고할 수 있는 다른 참가자"""

    member_id: UUID  # 들판의 실시간 연결에서도 누구인지 알아볼 때 쓴다
    name: str
    image_url: str | None
    is_blocked: bool  # 내가 차단했는지. 상대가 나를 차단한 것은 알려 주지 않는다
    is_reported: bool  # 이 모임에서 내가 신고했는지


class MemberRead(FriendRead, DogRead):
    is_host: bool
    custom_model_id: str | None  # 사진으로 만든 3D의 번호. 없거나 끝난 모임이면 null


class NoticeRead(ApiModel):
    notice_id: UUID
    body: str
    created_at: datetime


class ConfirmedRead(ApiModel):
    meeting_spot: str
    members: list[MemberRead]
    left_members: list[FriendRead]  # 나와 함께 확정됐다가 참가를 취소한 사람
    notices: list[NoticeRead]  # 새 공지부터


class WalkRead(WalkPlan):
    walk_id: UUID
    status: Literal["open", "ended", "cancelled"]
    role: Literal["host", "guest"] | None
    dogs: list[DogRead]  # 내 강아지는 뺀다
    confirmed: ConfirmedRead | None  # 확정된 사람에게만 보낸다


class LeftWalkRead(ApiModel):
    """내가 참가를 취소한 모임. 만남 위치와 공지, 내가 나간 뒤에 온 사람은 보내지 않는다."""

    walk_id: UUID
    starts_at: datetime
    friends: list[FriendRead]  # 나와 함께 확정됐던 사람


class WalkState(ApiModel):
    temper: Temper | None
    walks: list[WalkRead]
    left_walks: list[LeftWalkRead]


class ReportSummary(ApiModel):
    """관리자가 보는 신고 한 줄. 이메일, 표시 이름, 회원 번호는 넣지 않는다."""

    report_id: UUID
    status: Literal["received", "handled"]
    reason: str
    detail: str | None
    created_at: datetime
    reported_dog_name: str  # 신고할 때의 이름
    report_count: int  # 이 신고를 넣어 지금까지 산책에서 신고당한 횟수


class ReportList(ApiModel):
    items: list[ReportSummary]
    page: int
    has_more: bool


class ReportedNotice(ApiModel):
    body: str
    created_at: datetime


class ReportDetail(ReportSummary):
    """모임과 성향은 모두 신고할 때 복사해 둔 것이다."""

    reporter_dog_name: str | None  # 강아지를 지웠으면 null
    handled_at: datetime | None
    starts_at: datetime
    meeting_spot: str
    notices: list[ReportedNotice]  # 먼저 보낸 공지부터
    is_reported_host: bool
    walk_greeting: str | None
    walk_bite: str | None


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
