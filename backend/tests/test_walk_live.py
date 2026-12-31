"""산책 모임 들판의 실시간 연결. 약속은 docs/data-format/walk.md에 있다."""

from contextlib import contextmanager
from datetime import UTC, datetime, timedelta

import pytest
from anyio.from_thread import start_blocking_portal
from fastapi import WebSocketDisconnect
from fastapi.testclient import TestClient
from test_walk_api import Walker, later, move

from app.core.storage import image_url
from app.penpals.models import UserBlock
from app.pet_models.models import PetModel
from app.pet_models.photo_key import photo_key_of
from app.walks import live

STEP = {"type": "move", "x": 1.5, "z": -2.0, "yaw": 0.5, "fast": True}


@pytest.fixture(autouse=True)
def same_db(db, monkeypatch):
    """실시간 연결도 되돌릴 수 있는 테스트 DB를 쓰게 한다."""

    @contextmanager
    def session(_engine):
        db.expire_all()
        yield db

    monkeypatch.setattr(live, "Session", session)
    # 진짜 서버처럼 모든 연결을 한 이벤트 루프에서 돌린다. 따로 돌면 서로 소식이 안 간다
    with start_blocking_portal() as portal:
        monkeypatch.setattr(TestClient, "portal", portal)
        yield
    assert live.rooms == {}  # 모두 나가면 방을 지운다


@pytest.fixture
def host(db, client):
    return Walker(db, "보리")


@pytest.fixture
def guest(db, client):
    return Walker(db, "콩이")


@pytest.fixture
def walk_id(host, guest):
    walk_id = host.opened()
    assert guest.join(walk_id).status_code == 200
    return walk_id


def enter(walker, walk_id, **headers):
    return walker.http.websocket_connect(f"/api/walks/{walk_id}/live", headers=headers)


@contextmanager
def inside(walker, walk_id):
    """들판에 들어가 자리를 잡을 때까지 기다린다.

    연결은 바로 되지만 참가를 확인한 뒤에야 들어간다. 기다리지 않으면 순서가 바뀔 수 있다.
    """
    with enter(walker, walk_id) as socket:
        assert socket.receive_json()["type"] == "here"
        yield socket


def member_id_of(viewer, walk_id, name):
    members = viewer.walks()[walk_id]["confirmed"]["members"]
    return next(member["memberId"] for member in members if member["name"] == name)


def closed_with(socket):
    with pytest.raises(WebSocketDisconnect) as closed:
        while True:
            socket.receive_json()
    return closed.value.code


def test_members_see_each_other_move_and_talk(host, guest, walk_id):
    bori, kong = member_id_of(guest, walk_id, "보리"), member_id_of(host, walk_id, "콩이")
    with enter(host, walk_id) as first:
        assert first.receive_json() == {"type": "here", "me": bori, "members": []}
        first.send_json(STEP)
        first.send_json({"type": "say", "text": " 안녕\n하세요 "})
        assert first.receive_json() == {"type": "said", "memberId": bori, "text": "안녕 하세요"}

        with enter(guest, walk_id) as second:
            step = {key: STEP[key] for key in ("x", "z", "yaw", "fast")}
            assert second.receive_json() == {
                "type": "here", "me": kong, "members": [{"memberId": bori, "step": step}],
            }
            assert first.receive_json() == {"type": "came", "memberId": kong}
            second.send_json(STEP)
            assert first.receive_json() == {"type": "move", "memberId": kong, **step}
            first.send_json({"type": "say", "text": "같이 뛰어요"})
            said = {"type": "said", "memberId": bori, "text": "같이 뛰어요"}
            assert (first.receive_json(), second.receive_json()) == (said, said)
        assert first.receive_json() == {"type": "left", "memberId": kong}


@pytest.mark.parametrize(
    "text",
    [
        "{", "[]", '{"type": "fly"}', '{"type": "say", "text": "  "}',
        '{"type": "say", "text": "' + "가" * 101 + '"}',
        '{"type": "move", "x": 1e999, "z": 0, "yaw": 0, "fast": false}',
        '{"type": "move", "x": 90000, "z": 0, "yaw": 0, "fast": false}',
        '{"type": "say", "text": "' + " " * 2000 + '가"}',
    ],
)  # fmt: skip
def test_broken_messages_are_ignored(host, walk_id, text):
    with enter(host, walk_id) as socket:
        me = socket.receive_json()["me"]
        socket.send_text(text)
        socket.send_json({"type": "say", "text": "들려요?"})
        assert socket.receive_json() == {"type": "said", "memberId": me, "text": "들려요?"}


def test_talking_too_fast_is_refused(host, walk_id, monkeypatch):
    now = live.monotonic() + 1
    monkeypatch.setattr(live, "monotonic", lambda: now)  # 느린 컴퓨터에서도 한꺼번에 보낸 것이 되게
    with inside(host, walk_id) as socket:
        for _ in range(7):
            socket.send_json({"type": "say", "text": "멍"})
        kinds = [socket.receive_json()["type"] for _ in range(7)]
    assert kinds == ["said"] * 5 + ["refused"] * 2


def test_blocked_members_do_not_hear_each_other(db, host, guest, walk_id):
    third = Walker(db, "초코")
    third.join(walk_id)
    db.add(UserBlock(blocker_user_id=guest.user_id, blocked_user_id=host.user_id))
    db.commit()
    with (
        inside(host, walk_id) as one,
        inside(guest, walk_id) as two,
        inside(third, walk_id) as three,
    ):
        one.send_json({"type": "say", "text": "안녕"})
        assert three.receive_json()["text"] == "안녕"
        two.send_json({"type": "say", "text": "반가워요"})
        assert three.receive_json()["text"] == "반가워요"
        three.send_json({"type": "say", "text": "끝"})
        heard = {}
        for name, socket in (("host", one), ("guest", two)):
            heard[name] = []
            while heard[name][-1:] != ["끝"]:
                message = socket.receive_json()
                if message["type"] == "said":
                    heard[name].append(message["text"])
    assert heard == {"host": ["안녕", "끝"], "guest": ["반가워요", "끝"]}


def test_second_window_replaces_the_first(host, guest, walk_id):
    with inside(guest, walk_id) as friend, inside(host, walk_id) as old:
        assert friend.receive_json()["type"] == "came"
        with enter(host, walk_id) as new:
            assert [one["memberId"] for one in new.receive_json()["members"]]
            assert closed_with(old) == live.OPENED_ELSEWHERE
            new.send_json({"type": "say", "text": "여기 있어요"})
            assert friend.receive_json()["type"] == "said"  # 나갔다 온 것으로 알리지 않는다


def test_only_members_of_an_open_walk_can_enter(db, host, guest, walk_id):
    stranger = Walker(db, "초코")
    with enter(stranger, walk_id) as socket:
        assert closed_with(socket) == live.NOT_MEMBER
    stranger.http.headers.pop("Authorization")
    with enter(stranger, walk_id) as socket:
        assert closed_with(socket) == live.LOGIN_NEEDED
    with pytest.raises(WebSocketDisconnect), enter(guest, walk_id, origin="https://evil.example"):
        pass  # 다른 사이트가 로그인 쿠키로 들어오지 못한다

    move(db, walk_id, starts_at=datetime.now(UTC) - timedelta(hours=3))
    with enter(guest, walk_id) as socket:
        assert closed_with(socket) == live.NOT_MEMBER


def test_member_who_left_cannot_talk(host, guest, walk_id):
    with inside(guest, walk_id) as socket:
        assert guest.leave(walk_id).status_code == 200
        socket.send_json({"type": "say", "text": "아직 있어요"})
        assert closed_with(socket) == live.NOT_MEMBER


def test_custom_model_is_only_for_open_confirmed_walks(db, host, guest):
    db.add(
        PetModel(
            pet_id=host.pet_id,
            status="ready",
            custom_model_id="a" * 32,
            photo_key=photo_key_of([("front", image_url("보리/front.jpg"))]),
        )
    )
    db.commit()
    walk_id = host.opened(startsAt=later(hours=1).isoformat())
    assert guest.walks()[walk_id]["confirmed"] is None
    assert "a" * 32 not in str(guest.state())

    guest.join(walk_id)
    [member] = guest.walks()[walk_id]["confirmed"]["members"]
    assert member["customModelId"] == "a" * 32

    move(db, walk_id, starts_at=datetime.now(UTC) - timedelta(hours=3))
    [member] = guest.walks()[walk_id]["confirmed"]["members"]
    assert member["customModelId"] is None
