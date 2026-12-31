"""개개팅 참여(J)와 상대 뽑기(D). 번호는 docs/penpal-server-spec.md의 완료 기준이다."""

from datetime import UTC, datetime, timedelta
from uuid import uuid4

import pytest
from penpal_guardian import URL, Guardian, befriend, send
from sqlalchemy import select, update

from app.core.config import settings
from app.penpals.models import Penpal, PenpalMember, UserBlock
from app.pets.models import PetImage

NO_MORE = "지금은 더 만날 강아지가 없어요."


@pytest.fixture(autouse=True)
def empty_pool(db, client, monkeypatch):
    # 내 DB에 이미 참여한 보호자가 있어도 뽑히지 않게 한다. 테스트가 끝나면 되돌아간다
    db.execute(update(PenpalMember).values(is_on=False))
    db.commit()
    monkeypatch.setattr(settings, "penpal_trial", False)
    monkeypatch.setattr(settings, "penpal_reply_minutes", 10080)


def member(db, guardian):
    query = select(PenpalMember).where(PenpalMember.user_id == guardian.user_id)
    return db.scalar(query.execution_options(populate_existing=True))


def drawn_name(state):
    return state["drawn"] and state["drawn"]["dog"]["name"]


def end(db, penpal_id, reason, days_ago):
    row = db.get(Penpal, penpal_id)
    row.status, row.end_reason = "ended", reason
    row.ended_at = datetime.now(UTC) - timedelta(days=days_ago)
    db.commit()


def test_j01_needs_login(client):
    client.headers.pop("Authorization")
    assert client.get(URL).status_code == 401
    for path in ("", "/join", "/leave", "/redraw", *(
        f"/{uuid4()}/{name}" for name in ("letters", "end", "block", "report")
    )):
        assert client.post(URL + path, json={}).status_code == 401
    assert client.patch(f"{URL}/{uuid4()}/read", json={}).status_code == 401


def test_j02_needs_dog(client):
    response = client.post(f"{URL}/join", json={"isAdult": True})
    assert (response.status_code, response.json()["detail"]) == (
        409, "강아지를 먼저 등록해 주세요.",
    )
    assert client.get(URL).json()["isOn"] is False


def test_j03_needs_photo(db):
    me = Guardian(db, photo=False, is_on=None)
    response = me.post("/join", isAdult=True)
    assert (response.status_code, response.json()["detail"]) == (
        409, "강아지 사진을 먼저 넣어 주세요.",
    )
    assert member(db, me) is None


@pytest.mark.parametrize("body", [{}, {"isAdult": False}])
def test_j04_first_join_needs_adult(db, body):
    me = Guardian(db, is_on=None)
    assert me.post("/join", **body).status_code == 422
    assert member(db, me) is None


def test_j05_join_draws(db):
    me = Guardian(db, is_on=None)
    assert me.state() == {
        "isOn": False, "isSuspended": False, "drawn": None, "redrawsLeft": 3,
        "replyLimitMinutes": 10080, "nextFirstLetterAt": None, "threads": [],
    }
    alone = me.post("/join", isAdult=True).json()
    assert (alone["isOn"], alone["drawn"]) == (True, None)
    Guardian(db, "보리")
    assert drawn_name(me.state()) == "보리"


def test_j06_leaving_stops_new_meetings_only(db):
    me, friend = Guardian(db), Guardian(db, "보리")
    penpal_id = befriend(me, friend)
    stranger = Guardian(db, "초코")
    state = me.post("/leave").json()
    assert (state["isOn"], state["drawn"]) == (False, None)
    assert list(me.threads()) == [penpal_id]
    friend.post("/leave")
    assert stranger.state()["drawn"] is None
    response = me.post("/redraw")
    assert (response.status_code, response.json()["detail"]) == (
        409, "개개팅 참여를 먼저 켜 주세요.",
    )
    assert me.write_first(stranger).status_code == 409


def test_j07_rejoining_keeps_redraws(db):
    me = Guardian(db)
    for name in ("보리", "초코", "호두"):
        Guardian(db, name)
    me.state()
    assert me.post("/redraw").json()["redrawsLeft"] == 2
    me.post("/leave")
    state = me.post("/join").json()
    assert (state["isOn"], state["redrawsLeft"]) == (True, 2)


@pytest.mark.parametrize(
    ("breed", "weight", "reason"),
    [("maltese", 20, "breed"), ("maltese", 4.4, "breed"), ("poodle", 4.4, "weight")],
)
def test_d01_similar_dog_first(db, breed, weight, reason):
    me = Guardian(db, breed="maltese", weight=2.4)
    Guardian(db, "비슷", breed=breed, weight=weight)
    for _ in range(4):
        Guardian(db, "다름", breed="poodle", weight=4.5)
    state = me.state()
    assert (drawn_name(state), state["drawn"]["reason"]) == ("비슷", reason)


def test_d02_random_when_nothing_matches(db):
    me = Guardian(db, breed="maltese", weight=2)
    Guardian(db, "보리", breed="poodle", weight=20)
    assert me.state()["drawn"]["reason"] == "random"


@pytest.mark.parametrize("breed", ["etc", None])
def test_d03_unknown_breeds_do_not_match(db, breed):
    me = Guardian(db, breed=breed)
    Guardian(db, "보리", breed=breed)
    assert me.state()["drawn"]["reason"] == "random"


def test_d04_who_is_never_drawn(db):
    me = Guardian(db)
    Guardian(db, "꺼짐", is_on=False)
    Guardian(db, "참여 안 함", is_on=None)
    Guardian(db, "사진 없음", photo=False)
    full = Guardian(db, "가득")
    for _ in range(3):
        sender = Guardian(db, "보낸 개")
        send(sender, full)
        sender.post("/leave")
    assert me.state()["drawn"] is None
    # 답장 기한이 지나면 정리 작업이 없어도 자리가 빈다
    row = db.scalar(select(Penpal).where(Penpal.receiver_user_id == full.user_id).limit(1))
    row.reply_due_at = datetime.now(UTC) - timedelta(days=1)
    db.commit()
    assert drawn_name(me.state()) == "가득"


@pytest.mark.parametrize("mine", [True, False])
def test_d05_blocked_pair(db, mine):
    me, other = Guardian(db), Guardian(db, "보리")
    pair = (me.user_id, other.user_id) if mine else (other.user_id, me.user_id)
    db.add(UserBlock(blocker_user_id=pair[0], blocked_user_id=pair[1]))
    db.commit()
    assert me.state()["drawn"] is None


@pytest.mark.parametrize("mine", [True, False])
def test_d05_open_and_recent_pair(db, mine):
    me, other = Guardian(db), Guardian(db, "보리")
    penpal_id = send(me, other) if mine else send(other, me)
    assert me.state()["drawn"] is None
    end(db, penpal_id, "finished", 29)
    assert me.state()["drawn"] is None
    end(db, penpal_id, "finished", 31)
    assert drawn_name(me.state()) == "보리"


def test_d06_d07_three_redraws_without_repeats(db):
    me = Guardian(db)
    for number in range(5):
        Guardian(db, f"개{number}")
    seen = [drawn_name(me.state())]
    for left in (2, 1, 0):
        state = me.post("/redraw").json()
        assert state["redrawsLeft"] == left
        seen.append(drawn_name(state))
    assert len(set(seen)) == 4
    response = me.post("/redraw")
    assert (response.status_code, response.json()["detail"]) == (409, "다시 뽑기를 모두 썼어요.")
    assert drawn_name(me.state()) == seen[-1]


@pytest.mark.parametrize("others", [0, 1])
def test_d08_nobody_else_to_draw(db, others):
    me = Guardian(db)
    for _ in range(others):
        Guardian(db, "보리")
    before = me.state()
    response = me.post("/redraw")
    assert (response.status_code, response.json()["detail"]) == (409, NO_MORE)
    assert me.state() == before


def test_d09_replaces_dog_that_cannot_be_met(db):
    me, bori, choco = Guardian(db), Guardian(db, "보리"), Guardian(db, "초코")
    me.show(bori)
    bori.post("/leave")
    state = me.state()
    assert (drawn_name(state), state["redrawsLeft"]) == ("초코", 3)
    choco.post("/leave")
    assert me.state()["drawn"] is None


def test_d09_shows_seen_dog_when_it_is_the_only_one_left(db):
    me, bori, choco = Guardian(db), Guardian(db, "보리"), Guardian(db, "초코")
    me.show(bori)
    assert drawn_name(me.post("/redraw").json()) == "초코"
    choco.post("/leave")
    state = me.state()
    assert (drawn_name(state), state["redrawsLeft"]) == ("보리", 2)


def test_d10_new_round_after_a_day(db):
    me = Guardian(db)
    for number in range(3):
        Guardian(db, f"개{number}")
    me.state()
    me.post("/redraw")
    row = member(db, me)
    row.draw_started_at -= timedelta(days=1)
    db.commit()
    state = me.state()
    assert state["redrawsLeft"] == 3 and state["drawn"]
    assert len(member(db, me).drawn_pet_ids) == 1


@pytest.mark.parametrize(
    ("reason", "is_back"), [("no_reply", True), ("finished", False), ("declined", False)]
)
def test_d11_trial_meets_silent_dog_again(db, monkeypatch, reason, is_back):
    me, silent = Guardian(db), Guardian(db, "조용")
    penpal_id = send(me, silent)
    end(db, penpal_id, reason, 0)
    assert me.state()["drawn"] is None
    monkeypatch.setattr(settings, "penpal_trial", True)
    assert drawn_name(me.state()) == ("조용" if is_back else None)
    if is_back:  # 새 상대가 있으면 새 상대가 먼저다
        me.post("/leave")
        row = member(db, me)
        row.drawn_pet_ids, row.draw_started_at = [], None
        db.commit()
        Guardian(db, "새 친구")
        assert drawn_name(me.post("/join").json()) == "새 친구"


def test_d11_trial_can_write_again_after_silence(db, monkeypatch):
    monkeypatch.setattr(settings, "penpal_trial", True)
    me, silent = Guardian(db), Guardian(db, "조용")
    first_id = send(me, silent)
    due = datetime.now(UTC) - timedelta(minutes=1)
    db.get(Penpal, first_id).reply_due_at = due  # 정리 작업이 아직 돌지 않았다
    db.commit()
    assert drawn_name(me.state()) == "조용"
    assert send(me, silent) != first_id
    old = db.get(Penpal, first_id)
    assert (old.status, old.end_reason, old.ended_at, old.ended_by_user_id) == (
        "ended", "no_reply", due, None,
    )


def test_q6_front_photo_then_oldest(db):
    me, bori = Guardian(db), Guardian(db, "보리")
    now = datetime.now(UTC)
    for name, minutes in (("later", 5), ("older", -5)):
        db.add(PetImage(pet_id=bori.pet_id, s3_key=f"{name}.jpg", angle="left",
                        created_at=now + timedelta(minutes=minutes)))
    db.commit()
    assert me.state()["drawn"]["dog"]["imageUrl"].endswith("보리/front.jpg")
    db.delete(db.scalar(select(PetImage).where(PetImage.s3_key == "보리/front.jpg")))
    db.commit()
    assert me.state()["drawn"]["dog"]["imageUrl"].endswith("older.jpg")
