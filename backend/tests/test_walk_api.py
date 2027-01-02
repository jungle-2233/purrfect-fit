"""산책 모임 API. 기준은 docs/data-format/walk.md에 있다."""

import json
from concurrent.futures import ThreadPoolExecutor
from datetime import UTC, datetime, time, timedelta
from functools import partial
from uuid import uuid4

import pytest
from fastapi.testclient import TestClient
from penpal_guardian import Guardian
from sqlalchemy import delete, func, select, update
from sqlalchemy.orm import Session

from app.core.db import engine
from app.main import app
from app.penpals.models import UserBlock
from app.pets.models import Pet
from app.pets.service import KST
from app.users.models import User
from app.walks.cleanup import delete_expired
from app.walks.models import Walk, WalkMember, WalkNotice

URL = "/api/walks"
TEMPER = {"walkGreeting": "friendly", "walkBite": "no", "walkPace": "slow", "walkMinutes": 40}
NOT_FOUND = (404, "모임을 찾을 수 없어요.")
NO_FIT = (409, "우리 아이와 조건이 맞지 않는 모임이에요.")
STARTED = (409, "이미 시작했거나 취소된 모임이에요.")


def later(**delta):
    return datetime.now(UTC) + timedelta(**delta)


class Walker(Guardian):
    def __init__(self, db, name="콩이", *, weight=4.7, temper=TEMPER, photo=True):
        super().__init__(db, name, weight=weight, photo=photo, is_on=None)
        if temper:
            assert self.save_temper(**temper).status_code == 200

    def save_temper(self, **values):
        return self.http.put(f"{URL}/temper", json={"petId": str(self.pet_id), **values})

    def state(self):
        response = self.http.get(URL, params={"petId": str(self.pet_id)})
        assert response.status_code == 200, response.text
        return response.json()

    def walks(self):
        return {walk["walkId"]: walk for walk in self.state()["walks"]}

    def open(self, walk_id=None, **values):
        body = {
            "walkId": str(walk_id or uuid4()), "petId": str(self.pet_id), "isAdult": True,
            "startsAt": later(days=1).isoformat(), "meetingSpot": "visitor_center",
            "pace": "slow", "minutes": 40, "capacity": 5, "weightLimit": "any",
            "allowsReactive": False,
        }
        return self.http.post(URL, json=body | values)

    def opened(self, **values):
        walk_id = str(uuid4())
        response = self.open(walk_id, **values)
        assert response.status_code == 200, response.text
        return walk_id

    def join(self, walk_id, **values):
        body = {"petId": str(self.pet_id), "isAdult": True} | values
        return self.http.post(f"{URL}/{walk_id}/join", json=body)

    def leave(self, walk_id):
        return self.http.post(f"{URL}/{walk_id}/leave")

    def cancel(self, walk_id):
        return self.http.post(f"{URL}/{walk_id}/cancel")

    def send(self, walk_id, body="5분 늦어요", notice_id=None):
        values = {"noticeId": str(notice_id or uuid4()), "body": body}
        return self.http.post(f"{URL}/{walk_id}/notices", json=values)

    def bodies(self, walk_id):
        return [notice["body"] for notice in self.walks()[walk_id]["confirmed"]["notices"]]


def error(response):
    return response.status_code, response.json()["detail"]


def move(db, walk_id, **values):
    db.execute(update(Walk).where(Walk.id == walk_id).values(**values))
    db.commit()


@pytest.fixture
def host(db, client):
    return Walker(db, "보리")


@pytest.fixture
def guest(db, client):
    return Walker(db, "콩이")


def test_open_join_leave_and_cancel(host, guest):
    walk_id = host.opened()
    assert host.walks()[walk_id]["role"] == "host"

    walk = guest.join(walk_id).json()["walks"][0]
    assert (walk["role"], walk["status"]) == ("guest", "open")
    assert walk["confirmed"]["meetingSpot"] == "visitor_center"
    assert [dog["name"] for dog in host.walks()[walk_id]["confirmed"]["members"]] == ["콩이"]

    left = {walk["walkId"]: walk for walk in guest.leave(walk_id).json()["walks"]}[walk_id]
    assert (left["role"], left["confirmed"]) == (None, None)
    assert host.walks()[walk_id]["dogs"] == []

    assert guest.join(walk_id).status_code == 200  # 취소한 뒤 다시 신청할 수 있다
    assert host.cancel(walk_id).status_code == 200
    assert guest.walks()[walk_id]["status"] == "cancelled"
    assert host.open().status_code == 200  # 취소하면 새로 열 수 있다


def test_notifications(host, guest):
    walk_id = host.opened()
    guest.join(walk_id)
    guest.leave(walk_id)
    guest.join(walk_id)
    host.cancel(walk_id)
    assert sorted(notice["type"] for notice in host.notices()) == [
        "walk_joined", "walk_joined", "walk_left",
    ]
    [notice] = guest.notices()
    assert notice["type"] == "walk_cancelled"
    assert notice["link"] == f"/walk?view=field&walkId={walk_id}"


def test_outsider_sees_only_summary(host, guest):
    walk_id = host.opened()
    walk = guest.walks()[walk_id]
    assert walk["dogs"] == [{"weightBandKg": 4, "walkGreeting": "friendly"}]
    assert (walk["role"], walk["confirmed"]) == (None, None)
    state = guest.state()
    for shown in state["walks"]:
        del shown["startsAt"]  # 시각이 54.7초이면 몸무게 4.7로 잘못 본다
    text = json.dumps(state, ensure_ascii=False)
    for secret in ("보리", "visitor_center", "front.jpg", "4.7", str(host.user_id), "비밀 이름"):
        assert secret not in text


def test_member_sees_no_private_values(host, guest):
    walk_id = host.opened(allowsReactive=True)
    guest.save_temper(**TEMPER | {"walkBite": "yes"})
    guest.join(walk_id)
    [member] = host.walks()[walk_id]["confirmed"]["members"]
    assert set(member) == {
        "memberId", "name", "imageUrl", "weightBandKg", "walkGreeting", "isHost", "customModelId",
        "isBlocked", "isReported",
    }  # fmt: skip


def test_temper_is_per_pet_and_only_for_owner(db, host, guest):
    fresh = Walker(db, temper=None)
    assert fresh.state()["temper"] is None
    assert guest.state()["temper"] == TEMPER
    assert guest.save_temper(**TEMPER | {"walkMinutes": 30}).status_code == 422
    not_mine = {"petId": str(host.pet_id)}
    assert guest.http.get(URL, params=not_mine).status_code == 404
    assert guest.save_temper(**TEMPER | not_mine).status_code == 404
    walk_id = host.opened()
    assert guest.join(walk_id, **not_mine).status_code == 404
    assert guest.open(**not_mine).status_code == 404


def test_login_is_required(client):
    assert TestClient(app).get(URL, params={"petId": str(uuid4())}).status_code == 401


def test_temper_and_adult_are_required(db, host):
    walk_id = host.opened()
    fresh = Walker(db, temper=None)
    needs_temper = (409, "산책 성향을 먼저 알려 주세요.")
    assert error(fresh.join(walk_id)) == needs_temper
    assert error(fresh.open()) == needs_temper
    fresh.save_temper(**TEMPER)
    assert fresh.join(walk_id, isAdult=False).status_code == 422
    assert fresh.open(isAdult=False).status_code == 422
    assert fresh.join(walk_id).status_code == 200


@pytest.mark.parametrize(
    "values",
    [
        {"capacity": 1}, {"capacity": 6}, {"minutes": 30}, {"weightLimit": "over10"},
        {"meetingSpot": "somewhere"}, {"startsAt": "2027-01-02T14:00:00"},
    ],
)
def test_open_rejects_wrong_values(host, values):
    assert host.open(**values).status_code == 422


def test_start_must_be_within_seven_days(host):
    wrong = (409, "시작 시간을 다시 골라 주세요.")
    last = datetime.combine(datetime.now(KST).date() + timedelta(days=7), time(23, 59), KST)
    for starts_at in (later(minutes=-1), last + timedelta(minutes=1)):
        assert error(host.open(startsAt=starts_at.isoformat())) == wrong
    assert error(host.open(startsAt="9999-12-31T23:59:59Z")) == wrong
    assert host.open(startsAt=last.isoformat()).status_code == 200


def test_one_unfinished_walk_per_host(db, host):
    walk_id = host.opened()
    unfinished = (409, "끝나지 않은 모임이 있어요.")
    assert error(host.open(startsAt=later(days=3).isoformat())) == unfinished
    move(db, walk_id, starts_at=later(minutes=-39))
    assert error(host.open()) == unfinished
    move(db, walk_id, starts_at=later(minutes=-41))
    assert host.open().status_code == 200


def test_overlapping_walks(db, host, guest):
    start = later(days=1)
    guest.join(host.opened(startsAt=start.isoformat()))
    overlap = (409, "같은 시간에 참가하는 모임이 있어요.")
    other = Walker(db)
    middle = other.opened(startsAt=(start + timedelta(minutes=39)).isoformat())
    assert error(guest.join(middle)) == overlap
    assert error(guest.open(startsAt=(start - timedelta(minutes=39)).isoformat())) == overlap
    move(db, middle, starts_at=start + timedelta(minutes=40))  # 바로 이어지는 모임은 괜찮다
    assert guest.join(middle).status_code == 200


def test_cancelled_walk_does_not_overlap(db, host, guest):
    start = later(days=1).isoformat()
    walk_id = host.opened(startsAt=start)
    guest.join(walk_id)
    other = Walker(db).opened(startsAt=start)
    host.cancel(walk_id)
    assert guest.join(other).status_code == 200


@pytest.mark.parametrize(
    ("limit", "weight", "fits"),
    [
        ("up_to_5", 5, True), ("up_to_5", 5.1, False), ("up_to_10", 10, True),
        ("up_to_10", 10.1, False), ("from_10", 10, True), ("from_10", 9.9, False),
        ("any", 40, True), ("any", None, True),
    ],
)
def test_weight_limit_for_guest_and_host(db, client, limit, weight, fits):
    fitting = Walker(db, weight=10 if limit == "from_10" else 3)
    dog = Walker(db, weight=weight)
    joined = dog.join(fitting.opened(weightLimit=limit))
    opened = dog.open(weightLimit=limit, startsAt=later(days=3).isoformat())
    for response in (joined, opened):
        assert response.status_code == 200 if fits else error(response) == NO_FIT


def test_unknown_weight_needs_open_limit(db, host):
    dog = Walker(db, weight=None)
    needs_weight = (409, "몸무게를 먼저 등록해 주세요.")
    assert error(dog.join(host.opened(weightLimit="up_to_5"))) == needs_weight
    assert error(dog.open(weightLimit="up_to_5")) == needs_weight


@pytest.mark.parametrize(
    ("change", "is_reactive"),
    [
        ({"walkBite": "yes"}, True), ({"walkGreeting": "reactive"}, True),
        ({"walkBite": "unknown", "walkGreeting": "unknown"}, False),
    ],
)
def test_reactive_dog(db, host, change, is_reactive):
    walk_id = host.opened()
    dog = Walker(db, temper=TEMPER | change)
    if not is_reactive:
        assert dog.join(walk_id).status_code == 200
        return
    assert error(dog.join(walk_id)) == NO_FIT
    assert error(dog.open()) == NO_FIT
    assert dog.open(allowsReactive=True).status_code == 200


def test_full_walk(db, host, guest):
    walk_id = host.opened(capacity=2)
    assert guest.join(walk_id).status_code == 200
    late = Walker(db)
    assert error(late.join(walk_id)) == (409, "자리가 다 찼어요.")
    guest.leave(walk_id)
    assert late.join(walk_id).status_code == 200


def test_started_walk_cannot_change(db, host, guest):
    walk_id = host.opened()
    guest.join(walk_id)
    move(db, walk_id, starts_at=later(minutes=-1))
    late = Walker(db)
    for response in (late.join(walk_id), guest.leave(walk_id), host.cancel(walk_id)):
        assert error(response) == STARTED
    assert walk_id not in late.walks()
    assert guest.walks()[walk_id]["status"] == "open"


def test_finished_walk_stays_thirty_days_for_members(db, host, guest):
    walk_id = host.opened()
    guest.join(walk_id)
    move(db, walk_id, starts_at=later(days=-29))
    assert guest.walks()[walk_id]["status"] == "ended"
    assert walk_id not in Walker(db).walks()
    move(db, walk_id, starts_at=later(days=-31))
    assert walk_id not in guest.walks()
    move(db, walk_id, starts_at=later(days=1), cancelled_at=later(days=-31))
    assert walk_id not in guest.walks()


def test_walks_are_deleted_after_thirty_days(db, host, guest):
    def remaining():
        db.expire_all()
        return [
            db.scalar(select(func.count()).select_from(model).where(column == walk_id))
            for model, column in (
                (Walk, Walk.id), (WalkMember, WalkMember.walk_id), (WalkNotice, WalkNotice.walk_id)
            )
        ]  # fmt: skip

    for expired, kept in (
        # 30일은 시작이 아니라 끝난 때(40분 뒤)부터 센다
        ({"starts_at": later(days=-30, minutes=-41)}, {"starts_at": later(days=-30, minutes=-39)}),
        (
            {"starts_at": later(days=-25), "cancelled_at": later(days=-30, minutes=-1)},
            {"starts_at": later(days=-25), "cancelled_at": later(days=-29)},
        ),
    ):
        walk_id = host.opened()
        guest.join(walk_id)
        host.send(walk_id)
        delete_expired(db)
        assert remaining() == [1, 2, 1]  # 아직 시작하지 않은 모임
        move(db, walk_id, **kept)
        delete_expired(db)
        assert remaining() == [1, 2, 1]
        move(db, walk_id, **expired)
        delete_expired(db)
        assert remaining() == [0, 0, 0]


@pytest.mark.parametrize("is_blocker", [True, False])
def test_blocked_walk_is_hidden(db, host, guest, is_blocker):
    walk_id = host.opened()
    outsider = Walker(db)
    guest.join(walk_id)
    pair = (outsider, guest) if is_blocker else (guest, outsider)
    db.add(UserBlock(blocker_user_id=pair[0].user_id, blocked_user_id=pair[1].user_id))
    db.commit()
    assert walk_id not in outsider.walks()
    assert error(outsider.join(walk_id)) == NOT_FOUND
    guest.leave(walk_id)  # 차단한 사람이 빠지면 다시 보인다
    assert walk_id in outsider.walks()


def test_block_keeps_walk_both_already_joined(db, host, guest):
    walk_id = host.opened()
    guest.join(walk_id)
    db.add(UserBlock(blocker_user_id=guest.user_id, blocked_user_id=host.user_id))
    db.commit()
    assert guest.walks()[walk_id]["role"] == "guest"
    assert guest.leave(walk_id).status_code == 200


def test_only_allowed_people(db, host, guest):
    walk_id = host.opened()
    assert error(guest.cancel(walk_id)) == NOT_FOUND
    assert error(guest.leave(walk_id)) == NOT_FOUND
    assert error(host.leave(walk_id)) == NOT_FOUND
    for call in (guest.join, guest.leave, guest.cancel):
        assert error(call(uuid4())) == NOT_FOUND


def test_resending_changes_nothing(db, host, guest):
    walk_id = uuid4()
    for _ in range(2):
        assert host.open(walk_id).status_code == 200
    assert guest.open(walk_id).status_code == 409  # 남이 쓴 번호
    for call in (guest.join, guest.leave, host.cancel):
        for _ in range(2):
            assert call(walk_id).status_code == 200
    members = db.scalars(select(WalkMember).where(WalkMember.walk_id == walk_id)).all()
    assert len(members) == 2
    assert len(host.notices()) == 2


def test_notice_reaches_only_members(db, host, guest):
    walk_id = host.opened()
    assert host.send(walk_id, "먼저 보낸 공지").status_code == 200  # 참가자가 없어도 보낸다
    left = Walker(db)
    for one in (guest, left):
        one.join(walk_id)
    left.leave(walk_id)
    assert host.send(walk_id, "  5분 늦어요\n").status_code == 200
    assert guest.bodies(walk_id) == ["5분 늦어요", "먼저 보낸 공지"]  # 앞의 공지도 새것부터 본다
    [notice] = guest.notices()
    assert (notice["type"], notice["message"]) == ("walk_notice", "산책 모임에 새 공지가 있어요.")
    assert notice["link"] == f"/walk?view=field&walkId={walk_id}"
    assert left.notices() == []
    assert "walk_notice" not in {one["type"] for one in host.notices()}
    for outsider in (left, Walker(db)):
        assert "늦어요" not in json.dumps(outsider.state(), ensure_ascii=False)


def test_only_host_sends_notice_until_the_end(db, host, guest):
    ended = (409, "이미 끝났거나 취소된 모임이에요.")
    walk_id = host.opened()
    guest.join(walk_id)
    for response in (guest.send(walk_id), host.send(uuid4())):
        assert error(response) == NOT_FOUND
    move(db, walk_id, starts_at=later(minutes=-39))
    assert host.send(walk_id).status_code == 200
    move(db, walk_id, starts_at=later(minutes=-41))
    assert error(host.send(walk_id)) == ended
    move(db, walk_id, starts_at=later(days=1), cancelled_at=later())
    assert error(host.send(walk_id)) == ended


def test_resending_notice_saves_one(db, host, guest):
    walk_id, notice_id = host.opened(), uuid4()
    guest.join(walk_id)
    for _ in range(2):
        assert host.send(walk_id, notice_id=notice_id).status_code == 200
    assert len(guest.bodies(walk_id)) == len(guest.notices()) == 1
    other = Walker(db)
    wrong = (409, "공지를 보내지 못했어요. 다시 보내 주세요.")
    assert error(other.send(other.opened(), notice_id=notice_id)) == wrong


def test_twenty_notices_per_walk(host):
    walk_id, last = host.opened(), uuid4()
    for index in range(20):
        assert host.send(walk_id, str(index), last if index == 19 else None).status_code == 200
    assert error(host.send(walk_id)) == (409, "공지는 20개까지 보낼 수 있어요.")
    assert host.send(walk_id, notice_id=last).status_code == 200  # 다시 보낸 것은 세지 않는다
    assert host.bodies(walk_id)[0] == "19"


@pytest.mark.parametrize(
    ("body", "status"),
    [("", 422), (" \n", 422), ("가" * 201, 422), ("a\0b", 422), ("가\n" * 100, 200)],
)
def test_notice_length(host, body, status):
    assert host.send(host.opened(), body).status_code == status


@pytest.fixture
def real():
    """동시에 온 요청은 서로 다른 연결로 봐야 해서 실제로 저장하고, 끝나면 만든 것만 지운다."""
    walkers = []
    with Session(engine) as session:
        def make(name="콩이", **values):
            walkers.append(Walker(session, name, **values))
            return walkers[-1]

        yield session, make
        session.rollback()
        ids = [walker.user_id for walker in walkers]
        session.execute(delete(Walk).where(Walk.host_user_id.in_(ids)))
        session.execute(delete(Pet).where(Pet.user_id.in_(ids)))
        session.execute(delete(User).where(User.id.in_(ids)))
        session.commit()


def together(*calls):
    with ThreadPoolExecutor(len(calls)) as pool:
        futures = [pool.submit(call) for call in calls]
        return sorted(future.result(timeout=30).status_code for future in futures)


def test_last_seat_goes_to_one(real):
    _, make = real
    walk_id = make("보리").opened(capacity=2)
    guests = [make() for _ in range(5)]
    assert together(*[lambda one=one: one.join(walk_id) for one in guests]) == [200] + [409] * 4


def test_one_person_at_once(real):
    _, make = real
    me = make()
    assert together(*[me.open] * 4) == [200] + [409] * 3
    other = make()
    walks = [make().opened() for _ in range(3)]  # 시간이 겹치는 모임 셋
    calls = [lambda one=one: other.join(one) for one in walks]
    assert together(*calls) == [200, 409, 409]


def test_joining_each_other_does_not_stop(real):
    _, make = real
    for _ in range(5):
        one, two = make(), make("보리")
        first = one.opened()
        second = two.opened(startsAt=later(days=2).isoformat())
        assert together(partial(one.join, second), partial(two.join, first)) == [200, 200]
