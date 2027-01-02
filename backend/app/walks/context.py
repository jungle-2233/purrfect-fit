"""펫 에이전트가 산책 준비물을 고를 때 보는 모임 정보."""

from asyncio import to_thread
from datetime import datetime
from uuid import UUID

from pydantic import BaseModel
from sqlalchemy.orm import Session

from app.core.db import engine
from app.pets.service import KST
from app.walks.schemas import MeetingSpot, Minutes, Pace
from app.walks.service import find_my_walk
from app.walks.weather import Weather, get_forecast


class WalkContext(BaseModel):
    """다른 보호자와 강아지의 정보, 모임장 공지는 넣지 않는다."""

    walk_id: UUID
    pet_id: UUID  # 모임에 참가한 내 강아지
    starts_at: datetime  # 한국 시각
    minutes: Minutes  # 90은 1시간 넘게
    pace: Pace
    meeting_spot: MeetingSpot
    place_features: list[str] = []  # 흙길, 잔디 등. 아직 자료가 없어 비어 있다
    weather: Weather | None = None  # 시작 시각의 예보. 모르면 None이고 추측하지 않는다


def _read(user_id: UUID, pet_id: UUID, walk_id: UUID) -> WalkContext | None:
    with Session(engine) as db:
        walk = find_my_walk(db, user_id, pet_id, walk_id)
        return walk and WalkContext(
            walk_id=walk.id, pet_id=pet_id, starts_at=walk.starts_at.astimezone(KST),
            minutes=walk.minutes, pace=walk.pace, meeting_spot=walk.meeting_spot,
        )  # fmt: skip


async def read_walk_context(user_id: UUID, pet_id: UUID, walk_id: UUID) -> WalkContext | None:
    """이 강아지로 확정된, 끝나지 않은 모임의 정보. 아니면 None.

    참가를 취소하거나 모임이 끝날 수 있으므로 대화 한 턴마다 다시 부른다.
    """
    context = await to_thread(_read, user_id, pet_id, walk_id)
    if context:
        context.weather = await get_forecast(context.starts_at)
    return context
