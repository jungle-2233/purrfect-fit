"""산책 모임 장소(서울숲)의 지금 날씨와 예보.

지금 날씨는 들판에 비, 눈, 햇빛을 그릴 때, 예보는 펫 에이전트가 산책 준비물을 고를 때 쓴다.

Open-Meteo(https://open-meteo.com)에서 받는다.
열쇠가 필요 없고, 비상업용으로 하루 1만 번까지 무료다.
서버가 한 번 받은 것을 모두에게 돌려주어, 같은 들판에 있는 사람은 같은 날씨를 본다.
"""

import asyncio
import json
import logging
from dataclasses import dataclass, field
from datetime import datetime
from http.client import HTTPException
from time import monotonic
from typing import Literal
from urllib.parse import urlencode
from urllib.request import urlopen

from fastapi import APIRouter, Depends, Response

from app.auth.dependencies import get_current_claims
from app.core.schemas import ApiModel

logger = logging.getLogger(__name__)

# 만남 위치 두 곳(schemas.py의 MeetingSpot)이 모두 서울숲 안이다.
# 다른 동네가 생기면 위치마다 따로 받아야 한다
SEOUL_FOREST = {"latitude": 37.5444, "longitude": 127.0374}
VALUES = "weather_code,temperature_2m,is_day"
NAMES = VALUES.split(",")
URL = "https://api.open-meteo.com/v1/forecast?" + urlencode(
    {
        **SEOUL_FOREST, "current": VALUES, "hourly": VALUES, "timezone": "Asia/Seoul",
        "timeformat": "unixtime",
        "forecast_days": 8,  # 오늘부터. 모임은 7일 뒤까지 연다(service.py의 LAST_DAY)
    }
)  # fmt: skip
KEEP = 600  # 받은 날씨를 이만큼(초) 쓴다. 자료는 15분마다 바뀐다
RETRY = 60  # 못 받으면 이만큼(초) 뒤에 다시 받는다
TOO_OLD = 3600  # 새로 못 받는 동안 옛 날씨를 보여 주는 한계(초)
TIMEOUT = 4

Sky = Literal["clear", "partly", "cloudy", "fog", "rain", "snow"]

# WMO 날씨 번호 → (하늘, 세기 1~3). 번호의 뜻은 https://open-meteo.com/en/docs 에 있다
SKIES: dict[int, tuple[Sky, int]] = {
    0: ("clear", 1), 1: ("clear", 1), 2: ("partly", 1), 3: ("cloudy", 1),
    45: ("fog", 1), 48: ("fog", 1),
    51: ("rain", 1), 53: ("rain", 1), 55: ("rain", 2), 56: ("rain", 1), 57: ("rain", 2),
    61: ("rain", 1), 63: ("rain", 2), 65: ("rain", 3), 66: ("rain", 1), 67: ("rain", 3),
    71: ("snow", 1), 73: ("snow", 2), 75: ("snow", 3), 77: ("snow", 1),
    80: ("rain", 1), 81: ("rain", 2), 82: ("rain", 3), 85: ("snow", 1), 86: ("snow", 3),
    95: ("rain", 3), 96: ("rain", 3), 97: ("rain", 3), 99: ("rain", 3),
}  # fmt: skip


class Weather(ApiModel):
    sky: Sky
    strength: int  # 비와 눈의 세기. 1 약함, 2 보통, 3 강함
    temperature_c: float
    is_day: bool


class WeatherRead(ApiModel):
    weather: Weather | None  # 받지 못했으면 null. 들판은 평소 모습으로 열린다
    check_after_seconds: int  # 이만큼 뒤에 다시 물으면 새 날씨가 있다


@dataclass
class Kept:
    weather: Weather | None = None
    hours: dict[int, Weather] = field(default_factory=dict)  # 1970년부터 센 시간 → 예보
    got_at: float = 0  # weather를 받은 때
    until: float = 0  # 이때까지는 다시 받지 않는다


kept = Kept()
_fetching = asyncio.Lock()


def _to_weather(code: int, temperature_c: float, is_day: int) -> Weather:
    sky, strength = SKIES[code]
    return Weather(sky=sky, strength=strength, temperature_c=temperature_c, is_day=bool(is_day))


def _to_hours(hourly: dict) -> dict[int, Weather]:
    return {
        time // 3600: _to_weather(*values)
        for time, *values in zip(hourly["time"], *(hourly[name] for name in NAMES), strict=True)
        # 모르는 번호나 빈 값이 있는 시간은 추측하지 않고 뺀다
        if values[0] in SKIES and None not in values
    }


def _fetch() -> tuple[Weather, dict[int, Weather]]:
    with urlopen(URL, timeout=TIMEOUT) as response:  # noqa: S310 - 주소가 정해져 있다
        reply = json.load(response)
    now = _to_weather(*(reply["current"][name] for name in NAMES))
    try:
        hours = _to_hours(reply["hourly"])
    # 예보만 잘못됐으면 지금 날씨는 쓰고, 예보는 없는 것으로 둔다
    except (ValueError, KeyError, TypeError) as error:
        logger.warning("시간별 예보를 읽지 못했다: %r", error)
        hours = {}
    return now, hours


async def _refresh() -> None:
    try:
        kept.weather, kept.hours = await asyncio.to_thread(_fetch)
    # 연결 실패, 중간에 끊긴 답, 모르는 답
    except (OSError, HTTPException, ValueError, KeyError, TypeError) as error:
        logger.warning("날씨를 받지 못했다: %r", error)
        if monotonic() - kept.got_at > TOO_OLD:
            kept.weather, kept.hours = None, {}
        kept.until = monotonic() + RETRY
    else:
        kept.got_at = monotonic()
        kept.until = kept.got_at + KEEP


async def _keep_fresh() -> None:
    async with _fetching:  # 여럿이 한꺼번에 물어도 한 번만 받는다
        if monotonic() >= kept.until:
            await _refresh()


async def get_forecast(at: datetime) -> Weather | None:
    """그 시각이 든 한 시간의 예보. 예보가 없거나 받지 못했으면 None."""
    await _keep_fresh()
    return kept.hours.get(int(at.timestamp()) // 3600)


router = APIRouter(prefix="/walks", tags=["walks"], dependencies=[Depends(get_current_claims)])


@router.get("/weather")
async def get_weather(response: Response) -> WeatherRead:
    """산책 모임 장소의 지금 날씨."""
    response.headers["Cache-Control"] = "no-store"
    await _keep_fresh()
    left = max(1, round(kept.until - monotonic()) + 1)
    return WeatherRead(weather=kept.weather, check_after_seconds=left)
