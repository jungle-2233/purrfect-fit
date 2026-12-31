"""산책 모임 장소의 날씨. 진짜 날씨 서버는 부르지 않는다."""

import io
import json
from http.client import BadStatusLine, IncompleteRead
from urllib.error import URLError

import pytest
from fastapi.testclient import TestClient

from app.main import app
from app.walks import weather

URL = "/api/walks/weather"


@pytest.fixture
def sky(monkeypatch):
    """날씨 서버 흉내. code를 바꾸면 날씨가 바뀌고, None이면 연결되지 않는다."""

    class Sky:
        code: int | None = 63
        now = 10_000.0
        calls = 0

        def open(self, url, timeout):
            self.calls += 1
            if self.code is None:
                raise URLError("끊김")
            current = {"weather_code": self.code, "temperature_2m": 7.3, "is_day": 1}
            return io.BytesIO(json.dumps({"current": current}).encode())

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
