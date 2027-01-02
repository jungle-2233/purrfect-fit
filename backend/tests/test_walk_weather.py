"""산책 모임 장소의 날씨. 진짜 날씨 서버는 부르지 않는다."""

import asyncio
import io
import json
from datetime import UTC, datetime, timedelta
from http.client import BadStatusLine, IncompleteRead
from urllib.error import URLError

import pytest
from fastapi.testclient import TestClient

from app.main import app
from app.walks import weather

URL = "/api/walks/weather"
NOON = datetime(2027, 1, 2, 12, tzinfo=UTC)


@pytest.fixture
def sky(monkeypatch):
    """날씨 서버 흉내. code를 바꾸면 날씨가 바뀌고, None이면 연결되지 않는다."""

    class Sky:
        code: int | None = 63
        now = 10_000.0
        calls = 0
        broken = {}  # 답에서 바꿔 끼울 부분

        def open(self, url, timeout):
            self.calls += 1
            if self.code is None:
                raise URLError("끊김")
            current = {"weather_code": self.code, "temperature_2m": 7.3, "is_day": 1}
            noon = int(NOON.timestamp())
            hourly = {
                "time": [noon, noon + 3600, noon + 7200], "weather_code": [71, 1234, 0],
                "temperature_2m": [-3.0, 1.0, None], "is_day": [1, 1, 1],
            }  # fmt: skip
            reply = {"current": current, "hourly": hourly} | self.broken
            return io.BytesIO(json.dumps(reply).encode())

    fake = Sky()
    monkeypatch.setattr(weather, "kept", weather.Kept())
    monkeypatch.setattr(weather, "urlopen", fake.open)
    monkeypatch.setattr(weather, "monotonic", lambda: fake.now)
    return fake


def test_everyone_gets_the_same_weather_from_one_request(client, sky):
    first = client.get(URL).json()
    assert first["weather"] == {
        "sky": "rain", "strength": 2, "temperatureC": 7.3, "isDay": True
    }  # fmt: skip
    sky.code = 0
    sky.now += weather.KEEP - 1
    second = client.get(URL).json()
    assert second["weather"] == first["weather"] and sky.calls == 1
    sky.now += second["checkAfterSeconds"]
    assert client.get(URL).json()["weather"]["sky"] == "clear"


def test_failure_keeps_recent_weather_then_gives_none(client, sky):
    client.get(URL)
    sky.code = None
    sky.now += weather.KEEP
    failed = client.get(URL)
    assert failed.status_code == 200 and failed.json()["weather"]["sky"] == "rain"
    assert client.get(URL).json() == failed.json() and sky.calls == 2  # 바로 다시 받지 않는다
    sky.now += weather.TOO_OLD
    assert client.get(URL).json()["weather"] is None
    sky.code = 71
    sky.now += weather.RETRY
    assert client.get(URL).json()["weather"]["sky"] == "snow"


@pytest.mark.parametrize("error", [IncompleteRead(b"{"), BadStatusLine("?")])
def test_broken_reply_is_a_failure_too(client, sky, monkeypatch, error):
    client.get(URL)
    sky.now += weather.KEEP

    def broken(url, timeout):
        sky.calls += 1
        raise error

    monkeypatch.setattr(weather, "urlopen", broken)
    for _ in range(2):  # 마지막 날씨를 쓰고, 바로 다시 받지 않는다
        reply = client.get(URL)
        assert reply.status_code == 200 and reply.json()["weather"]["sky"] == "rain"
    assert sky.calls == 2


def test_unknown_code_is_not_guessed(client, sky):
    sky.code = 1234
    assert client.get(URL).json()["weather"] is None


def test_needs_login(sky):
    assert TestClient(app).get(URL).status_code == 401
    assert sky.calls == 0


def forecast(**after):
    return asyncio.run(weather.get_forecast(NOON + timedelta(**after)))


def test_forecast_of_the_hour_shares_one_request(client, sky):
    client.get(URL)
    found = forecast(minutes=59)
    assert (found.sky, found.strength, found.temperature_c) == ("snow", 1, -3.0)
    assert sky.calls == 1


def test_missing_forecast_is_not_guessed(sky):
    # 모르는 번호, 빈 기온, 예보에 없는 시각
    assert [forecast(hours=hours) for hours in (1, 2, 200)] == [None] * 3


def test_old_forecast_is_dropped_when_server_stays_down(sky):
    assert forecast()
    sky.code = None
    sky.now += weather.KEEP
    assert forecast()
    sky.now += weather.TOO_OLD
    assert forecast() is None


@pytest.mark.parametrize("hourly", [None, {}, [], {
    "time": [0, 3600], "weather_code": [0], "temperature_2m": [1.0], "is_day": [1],
}])  # fmt: skip
def test_broken_forecast_keeps_current_weather(client, sky, hourly):
    assert forecast()
    sky.broken = {"hourly": hourly}
    sky.code = 0
    sky.now += weather.KEEP
    assert client.get(URL).json()["weather"]["sky"] == "clear"
    assert forecast() is None and sky.calls == 2
