"""산책 모임 들판의 실시간 연결. 약속은 docs/data-format/walk.md에 있다."""

from contextlib import contextmanager
from datetime import UTC, datetime, timedelta
from threading import Lock
from time import sleep
from uuid import uuid4

import pytest
from anyio.from_thread import start_blocking_portal
from fastapi import WebSocketDisconnect
from fastapi.testclient import TestClient
from test_walk_api import Walker, later, move

from app.auth.security import decode_access_token
from app.auth.service import revoke_all_user_sessions
from app.core.storage import image_url
from app.penpals.models import UserBlock
from app.pet_models.models import PetModel
from app.pet_models.photo_key import photo_key_of
from app.users.models import AuthSession
from app.walks import live, play

STEP = {"type": "move", "x": 1.5, "z": -2.0, "yaw": 0.5, "fast": True}
OUTFIT = {
    "productId": "5694a30b-828f-587b-96c7-051370d0d35a", "color": "베이지", "sizeLabel": "M",
}  # fmt: skip


@pytest.fixture(autouse=True)
def same_db(db, monkeypatch):
    """실시간 연결도 되돌릴 수 있는 테스트 DB를 쓰게 한다.

    돌려주는 자물쇠를 잡고 있는 동안에는 실시간 연결이 DB를 쓰지 않고 기다린다.
    """
    using = Lock()

    @contextmanager
    def session(_engine):
        with using:
            db.expire_all()
            yield db

    monkeypatch.setattr(live, "Session", session)
    # 진짜 서버처럼 모든 연결을 한 이벤트 루프에서 돌린다. 따로 돌면 서로 소식이 안 간다
    with start_blocking_portal() as portal:
        monkeypatch.setattr(TestClient, "portal", portal)
        yield using
    assert live.rooms == {}  # 모두 나가면 방을 지운다


def signed_in(db, name):
    """들판은 로그인 기록까지 확인하므로 기록이 있는 로그인을 만든다."""
    walker = Walker(db, name)
    claims = decode_access_token(walker.http.headers["Authorization"].removeprefix("Bearer "))
    db.add(
        AuthSession(
            user_id=claims.user_id, family_id=claims.family_id, token_hash=uuid4().hex,
            expires_at=later(hours=1),
        )
    )  # fmt: skip
    db.commit()
    return walker


@pytest.fixture
def host(db, client):
    return signed_in(db, "보리")


@pytest.fixture
def guest(db, client):
    return signed_in(db, "콩이")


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


@contextmanager
def inside_again(walker, walk_id):
    with enter(walker, walk_id) as socket:
        yield socket, socket.receive_json()


def member_id_of(viewer, walk_id, name):
    members = viewer.walks()[walk_id]["confirmed"]["members"]
    return next(member["memberId"] for member in members if member["name"] == name)


def closed_with(socket):
    with pytest.raises(WebSocketDisconnect) as closed:
        while True:
            socket.receive_json()
    return closed.value.code


@pytest.fixture(autouse=True)
def quiet(monkeypatch):
    """강아지끼리 노는 소식은 그것을 보는 시험에서만 켠다."""
    monkeypatch.setattr(live, "PLAY_EVERY", 60)


NOTHING = {"plays": [], "strolls": []}


def test_members_see_each_other_move_and_talk(host, guest, walk_id):
    bori, kong = member_id_of(guest, walk_id, "보리"), member_id_of(host, walk_id, "콩이")
    with enter(host, walk_id) as first:
        assert first.receive_json() == {"type": "here", "me": bori, "members": [], **NOTHING}
        first.send_json(STEP)
        first.send_json({"type": "say", "text": " 안녕\n하세요 "})
        assert first.receive_json() == {"type": "said", "memberId": bori, "text": "안녕 하세요"}

        with enter(guest, walk_id) as second:
            step = {**{key: STEP[key] for key in ("x", "z", "yaw", "fast")}, "auto": False}
            assert second.receive_json() == {
                "type": "here", "me": kong,
                "members": [{"memberId": bori, "step": step, "outfit": None}], **NOTHING,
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
        '{"type": "wear"}', '{"type": "wear", "outfit": {"productId": "없는 번호"}}',
    ],
)  # fmt: skip
def test_broken_messages_are_ignored(host, walk_id, text):
    with enter(host, walk_id) as socket:
        me = socket.receive_json()["me"]
        socket.send_text(text)
        socket.send_json({"type": "say", "text": "들려요?"})
        assert socket.receive_json() == {"type": "said", "memberId": me, "text": "들려요?"}


def test_members_see_what_each_other_wears(host, guest, walk_id):
    with inside(host, walk_id) as first:
        first.send_json({"type": "wear", "outfit": OUTFIT})
        first.send_json({"type": "say", "text": "입었어요"})
        assert first.receive_json()["type"] == "said"  # 내 옷은 나에게 돌려주지 않는다
        with enter(guest, walk_id) as second:
            [bori] = second.receive_json()["members"]  # 나중에 들어와도 입은 옷을 안다
            assert bori["outfit"] == OUTFIT
            assert first.receive_json()["type"] == "came"
            for outfit in ({**OUTFIT, "color": None}, None):
                first.send_json({"type": "wear", "outfit": outfit})
                wore = {"type": "wore", "memberId": bori["memberId"], "outfit": outfit}
                assert second.receive_json() == wore


def test_talking_too_fast_is_refused(host, walk_id, monkeypatch):
    now = live.monotonic() + 1
    monkeypatch.setattr(live, "monotonic", lambda: now)  # 느린 컴퓨터에서도 한꺼번에 보낸 것이 되게
    with inside(host, walk_id) as socket:
        for _ in range(7):
            socket.send_json({"type": "say", "text": "멍"})
        kinds = [socket.receive_json()["type"] for _ in range(7)]
    assert kinds == ["said"] * 5 + ["refused"] * 2


def test_blocked_members_do_not_hear_each_other(db, host, guest, walk_id, same_db):
    third = signed_in(db, "초코")
    third.join(walk_id)
    with (
        inside(host, walk_id) as one,
        inside(guest, walk_id) as two,
        inside(third, walk_id) as three,
    ):
        with same_db:  # 들어온 뒤에 차단해도 다음 채팅부터 안 간다
            db.add(UserBlock(blocker_user_id=guest.user_id, blocked_user_id=host.user_id))
            db.commit()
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
    stranger = signed_in(db, "초코")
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


def test_member_who_left_cannot_talk_or_hear(host, guest, walk_id):
    with inside(host, walk_id) as friend, inside(guest, walk_id) as socket:
        assert guest.leave(walk_id).status_code == 200
        friend.send_json({"type": "say", "text": "우리끼리 얘기"})
        assert [friend.receive_json()["type"] for _ in range(2)] == ["came", "said"]
        socket.send_json({"type": "say", "text": "아직 있어요"})
        with pytest.raises(WebSocketDisconnect) as closed:
            pytest.fail(f"나간 사람에게 보냄: {socket.receive_json()}")
        assert closed.value.code == live.NOT_MEMBER


@pytest.mark.parametrize("why", ["left", "cancelled", "ended", "signed_out"])
def test_silent_connection_is_closed(db, host, guest, walk_id, same_db, monkeypatch, why):
    end = {
        "left": lambda: guest.leave(walk_id),
        "cancelled": lambda: host.cancel(walk_id),
        "ended": lambda: move(db, walk_id, starts_at=later(hours=-3)),
        "signed_out": lambda: revoke_all_user_sessions(db, guest.user_id),
    }[why]
    with inside(host, walk_id) as friend:
        # friend가 들어온 뒤에 줄인다. 진짜 서버와 달리 테스트 연결은
        # 듣기를 멈추는 순간 온 말을 잃어서, friend의 채팅이 사라질 수 있다
        monkeypatch.setattr(live, "CHECK_EVERY", 0.01)
        with inside(guest, walk_id) as silent:
            sleep(0.1)  # 참가자이면 여러 번 확인해도 가만히 있을 수 있다
            friend.send_json({"type": "say", "text": "안녕"})
            assert silent.receive_json()["text"] == "안녕"
            with same_db:
                end()
            code = live.LOGIN_NEEDED if why == "signed_out" else live.NOT_MEMBER
            assert closed_with(silent) == code  # guest는 끝까지 아무것도 보내지 않았다


def test_still_dogs_play_and_everyone_sees_the_same(host, guest, walk_id, monkeypatch):
    monkeypatch.setattr(live, "PLAY_EVERY", 0.01)
    monkeypatch.setattr(play, "IDLE", 0.05)
    # 한 사람의 자리만 먼저 알려졌을 때 가끔 나오는 혼자 뒹굴기가 끼어들지 않게 한다
    monkeypatch.setattr(play.Random, "random", lambda _self: 0.5)
    with inside(host, walk_id) as one, inside(guest, walk_id) as two:
        for socket in (one, two):
            socket.send_json({**STEP, "fast": False})
        seen = []
        for socket in (one, two):
            while (message := socket.receive_json())["type"] != "play":
                assert message["type"] in ("came", "move", "stroll")
            seen.append(message)
        assert seen[0] == seen[1]
        assert len(seen[0]["dogs"]) == 2
        with inside_again(host, walk_id) as (again, here):  # 다시 들어와도 하던 놀이를 알려 준다
            assert [now["id"] for now in here["plays"]] == [seen[0]["id"]]
            again.send_json({"type": "say", "text": "아직 놀아요"})
            assert again.receive_json()["type"] == "said"


def test_dog_of_absent_owner_is_in_the_same_place_for_everyone(host, guest, walk_id, monkeypatch):
    monkeypatch.setattr(live, "PLAY_EVERY", 0.01)
    kong = member_id_of(host, walk_id, "콩이")
    with inside(host, walk_id) as one:
        one.send_json({**STEP, "fast": False})
        told = one.receive_json()
        assert (told.pop("type"), told["memberId"]) == ("stroll", kong)
        with enter(guest, walk_id) as two:
            assert two.receive_json()["strolls"] == [told]
            two.send_json({**STEP, "auto": True})
            while (message := one.receive_json())["type"] != "move":
                assert message["type"] in ("came", "stroll")
            assert message["auto"] is False  # 이제 보호자를 따른다. 스스로 하던 놀이는 멈춘다


def test_ball_and_rope_are_shown_to_everyone(host, guest, walk_id):
    with inside(host, walk_id) as one, inside(guest, walk_id) as two:
        for toy in ({"type": "tug"}, {"type": "throw", "yaw": 1}):  # 아직 자리를 모른다
            two.send_json(toy)
            assert two.receive_json() == {"type": "refused", "reason": "no_spot"}
        one.send_json(STEP)
        one.send_json({"type": "throw", "yaw": 1})
        kinds = [[socket.receive_json() for _ in range(2)] for socket in (one, two)]
        balls = [next(m for m in heard if m["type"] == "play") for heard in kinds]
        assert balls[0] == balls[1]
        assert (balls[0]["kind"], balls[0]["yaw"]) == ("ball", 1)
        one.send_json({"type": "throw", "yaw": 1})
        assert one.receive_json() == {"type": "refused", "reason": "no_throw"}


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
