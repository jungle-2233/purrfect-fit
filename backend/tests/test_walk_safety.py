"""산책 모임의 차단과 신고. 기준은 docs/data-format/walk.md에 있다."""

import json
from uuid import uuid4

import pytest
from penpal_guardian import befriend, send
from sqlalchemy import func, select, update
from test_walk_api import NOT_FOUND, URL, Walker, error, later, move

from app.penpals.models import PenpalMember, UserBlock
from app.walks.cleanup import delete_expired
from app.walks.models import WalkMember, WalkReport


class Member(Walker):
    def friends(self, walk_id, key="members"):
        return {one["name"]: one for one in self.walks()[walk_id]["confirmed"][key]}

    def act(self, kind, walk_id, member_id, **body):
        url = f"{URL}/{walk_id}/members/{member_id}/{kind}"
        return self.http.post(url, json=body or None)

    def block(self, walk_id, member_id):
        return self.act("block", walk_id, member_id)

    def report(self, walk_id, member_id, reason="danger", **body):
        return self.act("report", walk_id, member_id, reason=reason, **body)


@pytest.fixture
def host(db, client):
    return Member(db, "보리")


@pytest.fixture
def guest(db, client):
    return Member(db, "콩이")


@pytest.fixture
def walk_id(host, guest):
    walk_id = host.opened()
    assert guest.join(walk_id).status_code == 200
    return walk_id


def seat(db, walk_id, walker):
    query = select(WalkMember.id).where(
        WalkMember.walk_id == walk_id, WalkMember.user_id == walker.user_id
    )
    return db.scalar(query.order_by(WalkMember.created_at.desc()).limit(1))


def blocks(db, blocker, blocked):
    query = select(func.count()).select_from(UserBlock)
    return db.scalar(
        query.where(
            UserBlock.blocker_user_id == blocker.user_id,
            UserBlock.blocked_user_id == blocked.user_id,
        )
    )


def reports(db, reporter):
    db.expire_all()
    query = select(WalkReport).where(WalkReport.reporter_user_id == reporter.user_id)
    return db.scalars(query).all()


def test_block_shows_only_to_blocker(db, host, guest, walk_id):
    before = json.dumps(host.walks()[walk_id], sort_keys=True)
    for _ in range(2):  # 답을 못 받아 다시 보내도 된다
        assert guest.block(walk_id, seat(db, walk_id, host)).status_code == 200
    assert blocks(db, guest, host) == 1
    assert guest.friends(walk_id)["보리"]["isBlocked"] is True
    # 상대의 화면과 알림에는 아무 흔적이 없다
    assert json.dumps(host.walks()[walk_id], sort_keys=True) == before
    assert [one["type"] for one in host.notices()] == ["walk_joined"]
    guest.leave(walk_id)
    assert walk_id not in guest.walks()


@pytest.mark.parametrize("is_answered", [True, False])
@pytest.mark.parametrize("is_first_mine", [True, False])
def test_block_ends_penpal(db, host, guest, walk_id, is_answered, is_first_mine):
    for one in (host, guest):
        db.add(PenpalMember(user_id=one.user_id, is_on=True, adult_confirmed_at=later()))
    db.commit()
    pair = (guest, host) if is_first_mine else (host, guest)
    penpal_id = (befriend if is_answered else send)(*pair)
    assert guest.block(walk_id, seat(db, walk_id, host)).status_code == 200
    threads = {one: one.http.get("/api/penpals").json()["threads"] for one in (guest, host)}
    assert threads[guest] == []
    assert [(one["penpalId"], one["status"]) for one in threads[host]] == [(penpal_id, "ended")]


def test_report_blocks_and_copies_walk(db, host, guest, walk_id):
    host.send(walk_id, "5분 늦어요")
    response = guest.report(walk_id, seat(db, walk_id, host), "false_temper", detail=" 물렸어요 ")
    assert response.status_code == 200
    host.save_temper(walkGreeting="reactive", walkBite="yes", walkPace="slow", walkMinutes=40)
    [saved] = reports(db, guest)
    assert (saved.reported_user_id, saved.status) == (host.user_id, "received")
    assert saved.reason == "false_temper: 물렸어요"
    assert saved.evidence["walk_id"] == walk_id
    assert saved.evidence["meeting_spot"] == "visitor_center"
    assert [one["body"] for one in saved.evidence["notices"]] == ["5분 늦어요"]
    assert saved.evidence["reported"] == {
        "is_host": True, "pet_name": "보리", "walk_greeting": "friendly", "walk_bite": "no",
    }  # fmt: skip
    assert blocks(db, guest, host) == 1
    friend = guest.friends(walk_id)["보리"]
    assert (friend["isBlocked"], friend["isReported"]) == (True, True)
    assert host.friends(walk_id)["콩이"]["isReported"] is False


def test_one_report_per_walk(db, host, guest, walk_id):
    host_seat = seat(db, walk_id, host)
    guest.block(walk_id, host_seat)  # 차단한 사람도 신고할 수 있다
    for _ in range(2):
        assert guest.report(walk_id, host_seat).status_code == 200
    assert len(reports(db, guest)) == 1


def test_people_who_left_can_report_and_be_reported(db, host, guest, walk_id):
    other = Member(db, "두부")
    other.join(walk_id)
    guest.leave(walk_id)
    late = Member(db, "호두")
    late.join(walk_id)
    # 테스트는 한 트랜잭션이라 DB가 적는 신청 시각이 모두 같다
    db.execute(
        update(WalkMember).where(WalkMember.user_id == late.user_id).values(created_at=later())
    )
    db.commit()
    left = host.friends(walk_id, "leftMembers")
    assert list(left) == ["콩이"]
    assert set(left["콩이"]) == {"memberId", "name", "imageUrl", "isBlocked", "isReported"}
    assert late.friends(walk_id, "leftMembers") == {}  # 함께 있은 적이 없다
    assert other.report(walk_id, left["콩이"]["memberId"]).status_code == 200
    assert other.friends(walk_id, "leftMembers")["콩이"]["isReported"] is True
    assert guest.report(walk_id, seat(db, walk_id, host)).status_code == 200


def test_person_who_came_back_is_listed_once(host, guest, walk_id):
    guest.leave(walk_id)
    guest.join(walk_id)
    assert list(host.friends(walk_id)) == ["콩이"]
    assert host.friends(walk_id, "leftMembers") == {}
    guest.leave(walk_id)
    left = host.walks()[walk_id]["confirmed"]["leftMembers"]
    assert [one["name"] for one in left] == ["콩이"]


def test_people_who_left_still_see_friends_they_met(db, host, guest, walk_id):
    gone = Member(db, "두부")
    gone.join(walk_id)
    gone.leave(walk_id)
    gone.join(walk_id)  # 나갔다가 다시 와도 한 번만 보인다
    guest.leave(walk_id)
    late = Member(db, "호두")
    late.join(walk_id)
    db.execute(
        update(WalkMember).where(WalkMember.user_id == late.user_id).values(created_at=later())
    )
    db.commit()

    def left_walks(who):
        return who.http.get(URL, params={"petId": str(who.pet_id)}).json()["leftWalks"]

    [left] = left_walks(guest)
    assert set(left) == {"walkId", "startsAt", "friends"}  # 만남 위치와 공지는 보내지 않는다
    assert left["walkId"] == walk_id
    assert sorted(one["name"] for one in left["friends"]) == ["두부", "보리"]
    assert left_walks(host) == left_walks(gone) == left_walks(late) == []
    for friend in left["friends"]:
        response = guest.report(walk_id, friend["memberId"])
        assert response.status_code == 200
    [left] = response.json()["leftWalks"]
    assert all(one["isBlocked"] and one["isReported"] for one in left["friends"])
    move(db, walk_id, starts_at=later(days=-30, minutes=-41))
    assert left_walks(guest) == []
    move(db, walk_id, starts_at=later(days=1))
    other = Member(db, "초코")
    other.join(walk_id)
    other.leave(walk_id)
    other.join(walk_id)
    assert left_walks(other) == []  # 다시 참가했으면 walks에만 있다


@pytest.mark.parametrize("kind", ["block", "report"])
def test_only_people_of_the_walk(db, host, guest, walk_id, kind):
    other = Member(db)
    other_walk = other.opened()
    for who, walk, member_id in (
        (other, walk_id, seat(db, walk_id, host)),  # 참가한 적 없는 모임
        (guest, walk_id, seat(db, other_walk, other)),  # 다른 모임의 참가자
        (guest, walk_id, seat(db, walk_id, guest)),  # 나
        (guest, walk_id, uuid4()),
        (guest, uuid4(), seat(db, walk_id, host)),
    ):
        assert error(who.act(kind, walk, member_id, reason="danger")) == NOT_FOUND
    assert reports(db, guest) == reports(db, other) == []
    assert db.scalar(select(func.count()).where(UserBlock.blocker_user_id == other.user_id)) == 0


def test_until_thirty_days_after_the_end(db, host, guest, walk_id):
    host_seat = seat(db, walk_id, host)
    for values in (
        {"starts_at": later(days=-30, minutes=-41)},
        {"starts_at": later(days=1), "cancelled_at": later(days=-30, minutes=-1)},
    ):
        move(db, walk_id, **values)
        assert error(guest.report(walk_id, host_seat)) == NOT_FOUND
    move(db, walk_id, starts_at=later(days=-29), cancelled_at=None)
    assert guest.report(walk_id, host_seat).status_code == 200


@pytest.mark.parametrize(
    "body",
    [
        {}, {"reason": "other"}, {"reason": "bad"}, {"reason": "danger", "detail": " "},
        {"reason": "other", "detail": "가" * 201}, {"reason": "danger", "detail": "a\0b"},
    ],
)  # fmt: skip
def test_wrong_report_is_refused(db, host, guest, walk_id, body):
    assert guest.act("report", walk_id, seat(db, walk_id, host), **body).status_code == 422
    assert reports(db, guest) == []
    assert blocks(db, guest, host) == 0


def test_handled_report_is_deleted_after_ninety_days(db, host, guest, walk_id):
    guest.report(walk_id, seat(db, walk_id, host))
    move(db, walk_id, starts_at=later(days=-40))
    db.execute(update(WalkReport).values(created_at=later(days=-200)))
    delete_expired(db)
    assert guest.walks() == {}
    assert len(reports(db, guest)) == 1  # 모임을 지워도, 처리하지 않은 신고는 남는다
    for days, count in ((89, 1), (91, 0)):
        handled = {"status": "handled", "handled_at": later(days=-days)}
        db.execute(update(WalkReport).values(**handled))
        delete_expired(db)
        assert len(reports(db, guest)) == count
    assert blocks(db, guest, host) == 1
