"""펫 에이전트에 넘기는 모임 정보. 기준은 docs/data-format/walk.md에 있다."""

import asyncio
from contextlib import nullcontext
from datetime import timedelta
from unittest.mock import AsyncMock
from uuid import uuid4

import pytest
from test_walk_api import Walker, later, move

from app.walks import context
from app.walks.weather import Weather

SNOW = Weather(sky="snow", strength=1, temperature_c=-3, is_day=True)


@pytest.fixture(autouse=True)
def forecast(db, monkeypatch):
    monkeypatch.setattr(context, "Session", lambda _engine: nullcontext(db))
    fake = AsyncMock(return_value=SNOW)
    monkeypatch.setattr(context, "get_forecast", fake)
    return fake


@pytest.fixture
def host(db, client):
    return Walker(db, "보리")


@pytest.fixture
def guest(db, client):
    return Walker(db, "콩이")


def read(walker, walk_id, pet_id=None):
    return asyncio.run(
        context.read_walk_context(walker.user_id, pet_id or walker.pet_id, walk_id)
    )


def test_host_and_guest_get_only_the_walk(host, guest, forecast):
    walk_id = host.opened(minutes=60, pace="fast")
    guest.join(walk_id)
    host.send(walk_id, "정문에서 봐요")
    for walker in (host, guest):
        found = read(walker, walk_id)
        assert (str(found.walk_id), found.pet_id) == (walk_id, walker.pet_id)
        assert (found.minutes, found.pace, found.meeting_spot) == (60, "fast", "visitor_center")
        assert found.starts_at.utcoffset() == timedelta(hours=9)
        assert found.weather == SNOW
        forecast.assert_awaited_with(found.starts_at)
    sent = read(guest, walk_id).model_dump_json()
    hidden = ("보리", "정문", str(host.pet_id), str(host.user_id))
    assert not [text for text in hidden if text in sent]


def test_unknown_weather_stays_unknown(host, forecast):
    forecast.return_value = None
    assert read(host, host.opened()).weather is None


def test_only_the_confirmed_dog_gets_it(host, guest, forecast):
    walk_id = host.opened()
    assert read(guest, walk_id) is None
    guest.join(walk_id)
    assert read(guest, walk_id, pet_id=host.pet_id) is None
    guest.leave(walk_id)
    assert read(guest, walk_id) is None
    assert read(host, uuid4()) is None
    forecast.assert_not_awaited()


def test_ended_or_cancelled_walk_is_gone(db, host, guest):
    ended = host.opened()
    move(db, ended, starts_at=later(minutes=-39))
    assert read(host, ended)  # 걷는 중
    move(db, ended, starts_at=later(minutes=-41))
    assert read(host, ended) is None
    cancelled = guest.opened()
    guest.cancel(cancelled)
    assert read(guest, cancelled) is None
