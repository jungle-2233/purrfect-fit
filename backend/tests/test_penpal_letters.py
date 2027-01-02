"""개개팅 편지(L), 끝내기(E), 개인정보(P). 번호는 docs/penpal-server-spec.md의 완료 기준이다."""

import json
from concurrent.futures import ThreadPoolExecutor
from datetime import UTC, datetime, timedelta
from uuid import uuid4
from zoneinfo import ZoneInfo

import pytest
from penpal_guardian import URL, Guardian, befriend, send
from sqlalchemy import delete, func, select, update
from sqlalchemy.orm import Session

from app.core.config import settings
from app.core.db import engine
from app.core.storage import image_url
from app.notifications.models import Notification
from app.penpals.cleanup import delete_expired
from app.penpals.models import Penpal, PenpalLetter, PenpalMember, PenpalReport, UserBlock
from app.pet_models.models import PetModel
from app.pet_models.photo_key import photo_key_of
from app.pets.models import Pet, PetImage
from app.users.models import User

NOT_FOUND = "펜팔을 찾을 수 없어요."


@pytest.fixture
def pool(db, client, monkeypatch):
    db.execute(update(PenpalMember).values(is_on=False))
    db.commit()
    monkeypatch.setattr(settings, "penpal_trial", False)
    monkeypatch.setattr(settings, "penpal_reply_minutes", 10080)


@pytest.fixture
def pair(db, pool):
    return Guardian(db, "콩이"), Guardian(db, "보리", weight=4.37)


def error(response):
    return response.status_code, response.json()["detail"]


def shift(db, penpal_id, **values):
    db.execute(update(Penpal).where(Penpal.id == penpal_id).values(**values))
    db.commit()


def expire(db, penpal_id, days=0):
    shift(db, penpal_id, reply_due_at=datetime.now(UTC) - timedelta(days=days, minutes=1))


def count(db, model, **where):
    return db.scalar(select(func.count()).select_from(model).filter_by(**where))


def test_l01_first_letter(db, pair):
    me, bori = pair
    state = me.write_first(bori, "  산책 좋아해요?\n").json()
    [thread] = state["threads"]
    assert (thread["status"], thread["isFirstMine"], thread["dog"]["name"]) == (
        "waiting", True, "보리",
    )
    assert thread["viewableUntil"] is None
    assert thread["lastLetter"]["isMine"] and thread["lastLetter"]["isRead"]
    [received] = bori.state()["threads"]
    assert (received["isFirstMine"], received["lastLetter"]["isRead"]) == (False, False)
    path = f"{URL}/{thread['penpalId']}/letters"
    [letter] = bori.http.get(path).json()
    assert letter == {
        "letterId": thread["lastLetter"]["letterId"], "isMine": False,
        "body": "  산책 좋아해요?\n", "createdAt": received["lastLetter"]["createdAt"],
    }
    [notice] = bori.notices()
    assert (notice["type"], notice["message"], notice["link"]) == (
        "penpal_letter", "콩이 보호자가 편지를 보냈어요.", f"/penpal?id={thread['penpalId']}",
    )
    assert me.notices() == []


def test_l02_only_drawn_dog_that_can_be_met(db, pair):
    me, bori = pair
    choco = Guardian(db, "초코")
    refused = (409, "지금은 이 강아지에게 편지를 보낼 수 없어요.")
    me.show(bori)
    assert error(me.write_first(choco, show=False)) == refused
    assert error(me.post(petId=str(uuid4()), letterId=str(uuid4()), body="안녕")) == refused
    me.show(me)
    assert error(me.write_first(me, show=False)) == refused
    bori.post("/leave")
    assert error(me.write_first(bori)) == refused
    bori.post("/join")
    db.add(UserBlock(blocker_user_id=bori.user_id, blocked_user_id=me.user_id))
    db.commit()
    assert error(me.write_first(bori)) == refused
    assert count(db, PenpalLetter, sender_user_id=me.user_id) == 0


def test_l03_l04_reply_opens_penpal(pair):
    me, bori = pair
    penpal_id = send(me, bori)
    assert error(me.reply(penpal_id)) == (409, "답장이 오면 편지를 이어서 쓸 수 있어요.")
    letter = bori.reply(penpal_id, "반가워요").json()
    assert (letter["isMine"], letter["body"]) == (True, "반가워요")
    assert me.threads()[penpal_id]["status"] == "active"
    assert me.reply(penpal_id).status_code == me.reply(penpal_id).status_code == 200
    letters = me.http.get(f"{URL}/{penpal_id}/letters").json()
    assert [item["isMine"] for item in letters] == [True, False, True, True]


def test_l05_late_reply(db, pair):
    me, bori = pair
    penpal_id = send(me, bori)
    expire(db, penpal_id)
    assert me.threads() == bori.threads() == {}
    assert error(bori.reply(penpal_id)) == (409, "답장할 수 있는 시간이 지났어요.")
    assert error(me.reply(penpal_id)) == (404, NOT_FOUND)
    assert bori.http.get(f"{URL}/{penpal_id}/letters").status_code == 404


def test_l06_three_slots(db, pool, monkeypatch):
    monkeypatch.setattr(settings, "penpal_trial", True)
    me = Guardian(db)
    received = [send(Guardian(db, f"보낸 개{number}"), me) for number in range(3)]
    for number in range(3):
        send(me, Guardian(db, f"받은 개{number}"))
    full = (409, "펜팔 3자리가 모두 찼어요.")
    assert error(me.write_first(Guardian(db, "네 번째"))) == full
    assert error(me.reply(received[0])) == full
    mine = next(id_ for id_, thread in me.threads().items() if thread["isFirstMine"])
    expire(db, mine)
    assert me.reply(received[0]).status_code == 200


def test_l07_one_first_letter_a_day(db, pair, monkeypatch):
    me, bori = pair
    choco = Guardian(db, "초코")
    penpal_id = send(me, bori)
    now = datetime.now(ZoneInfo("Asia/Seoul"))
    midnight = now.replace(hour=0, minute=0, second=0, microsecond=0)
    assert datetime.fromisoformat(me.state()["nextFirstLetterAt"]) == midnight + timedelta(days=1)
    limited = (409, "새 첫 편지는 하루에 한 통만 보낼 수 있어요.")
    assert error(me.write_first(choco)) == limited
    monkeypatch.setattr(settings, "penpal_trial", True)
    assert me.state()["nextFirstLetterAt"] is None
    monkeypatch.setattr(settings, "penpal_trial", False)
    shift(db, penpal_id, created_at=midnight)
    assert error(me.write_first(choco)) == limited
    shift(db, penpal_id, created_at=midnight - timedelta(seconds=1))
    assert me.state()["nextFirstLetterAt"] is None
    assert me.write_first(choco).status_code == 200


@pytest.mark.parametrize("body", ["", " \n\t", "가" * 501, "안녕\x00"])
def test_l08_letter_length(pair, body):
    me, bori = pair
    assert me.write_first(bori, body).status_code == 422
    penpal_id = send(me, bori)
    assert bori.reply(penpal_id, body).status_code == 422
    assert bori.reply(penpal_id, "가" * 500).status_code == 200


def test_l09_l10_retry_saves_once(db, pair):
    me, bori = pair
    first, answer = uuid4(), uuid4()
    changed = (409, "편지를 보내지 못했어요. 다시 보내 주세요.")
    penpal_id = me.write_first(bori, "안녕", first).json()["threads"][0]["penpalId"]
    again = me.write_first(bori, "안녕", first, show=False)
    assert [thread["penpalId"] for thread in again.json()["threads"]] == [penpal_id]
    assert error(me.write_first(bori, "다른 글", first, show=False)) == changed
    assert error(me.write_first(Guardian(db, "초코"), "안녕", first)) == changed
    saved = bori.reply(penpal_id, "반가워요", answer)
    assert bori.reply(penpal_id, "반가워요", answer).json() == saved.json()
    assert error(bori.reply(penpal_id, "다른 글", answer)) == changed
    assert error(me.reply(penpal_id, "반가워요", answer)) == changed
    assert error(me.write_first(bori, "반가워요", answer)) == changed
    assert count(db, PenpalLetter, penpal_id=penpal_id) == 2
    assert (len(bori.notices()), len(me.notices())) == (1, 1)


def test_l11_reading(db, pair):
    me, bori = pair
    penpal_id = befriend(me, bori)
    seen = me.reply(penpal_id, "하나").json()["letterId"]
    me.reply(penpal_id, "둘")
    before = me.threads()[penpal_id]
    path = f"{URL}/{penpal_id}/read"
    assert bori.http.patch(path, json={"letterId": seen}).status_code == 204
    unread = select(PenpalLetter.body).where(
        PenpalLetter.penpal_id == penpal_id, PenpalLetter.read_at.is_(None),
        PenpalLetter.sender_user_id == me.user_id,
    )
    assert db.scalars(unread).all() == ["둘"]
    assert bori.threads()[penpal_id]["lastLetter"]["isRead"] is False
    assert [notice["readAt"] is None for notice in bori.notices()].count(True) == 1
    last = before["lastLetter"]["letterId"]
    bori.http.patch(path, json={"letterId": last})
    assert bori.threads()[penpal_id]["lastLetter"]["isRead"] is True
    assert me.threads()[penpal_id] == before
    assert bori.http.patch(path, json={"letterId": str(uuid4())}).status_code == 404


def has_unread(guardian):
    return guardian.http.get(f"{URL}/unread").json()["hasUnread"]


def test_l14_unread(db, pair):
    me, bori = pair
    assert not has_unread(me)
    penpal_id = send(me, bori)
    assert has_unread(bori) and not has_unread(me)  # 내가 보낸 편지는 세지 않는다
    letter_id = bori.threads()[penpal_id]["lastLetter"]["letterId"]
    bori.http.patch(f"{URL}/{penpal_id}/read", json={"letterId": letter_id})
    assert not has_unread(bori)

    bori.reply(penpal_id)
    assert has_unread(me)
    me.post(f"/{penpal_id}/end")
    assert not has_unread(me)  # 편지함에서 사라진 펜팔은 세지 않는다


def test_l12_reply_after_leaving(pair):
    me, bori = pair
    penpal_id = send(me, bori)
    me.post("/leave")
    bori.post("/leave")
    assert bori.reply(penpal_id).status_code == me.reply(penpal_id).status_code == 200


@pytest.mark.parametrize("starter", [True, False])
def test_e01_finish(db, pair, starter):
    me, bori = pair
    penpal_id = send(me, bori)
    if not starter:
        bori.reply(penpal_id)
    before = len(bori.notices())
    assert me.post(f"/{penpal_id}/end").json()["threads"] == []
    thread = bori.threads()[penpal_id]
    ended_at = db.get(Penpal, penpal_id).ended_at
    assert thread["status"] == "ended"
    assert datetime.fromisoformat(thread["viewableUntil"]) == ended_at + timedelta(days=30)
    notices = bori.notices()
    ended = [notice for notice in notices if notice["type"] == "penpal_ended"]
    assert len(notices) == before + 1
    assert [notice["message"] for notice in ended] == ["콩이 보호자와의 펜팔이 끝났어요."]
    # E-07, P-01: 끝난 편지는 읽기만 되고, 끝낸 사람은 더 볼 수 없다
    assert bori.http.get(f"{URL}/{penpal_id}/letters").status_code == 200
    assert error(bori.reply(penpal_id)) == (409, "펜팔이 끝났어요.")
    assert me.http.get(f"{URL}/{penpal_id}/letters").status_code == 404
    assert error(me.reply(penpal_id)) == (404, NOT_FOUND)


def test_e02_decline(db, pair):
    me, bori = pair
    penpal_id = send(me, bori)
    assert bori.post(f"/{penpal_id}/end").json()["threads"] == []
    assert me.threads() == {} and me.notices() == []
    row = db.get(Penpal, penpal_id)
    assert (row.end_reason, row.ended_by_user_id) == ("declined", bori.user_id)
    assert me.http.get(f"{URL}/{penpal_id}/letters").status_code == 404


def test_e03_block(db, pair):
    me, bori = pair
    penpal_id = befriend(me, bori)
    assert bori.post(f"/{penpal_id}/block").json()["threads"] == []
    assert me.threads()[penpal_id]["status"] == "ended"
    assert "penpal_ended" in [notice["type"] for notice in me.notices()]
    shift(db, penpal_id, ended_at=datetime.now(UTC) - timedelta(days=31))
    assert me.state()["drawn"] is None and bori.state()["drawn"] is None


@pytest.mark.parametrize(
    ("body", "saved"),
    [
        ({"reason": "spam"}, "spam"),
        ({"reason": "other", "detail": " 이상해요 "}, "other: 이상해요"),
    ],
)
def test_e04_report(db, pair, body, saved):
    me, bori = pair
    penpal_id = befriend(me, bori)
    assert me.post(f"/{penpal_id}/report", **body).json()["threads"] == []
    report = db.scalar(select(PenpalReport).where(PenpalReport.reporter_user_id == me.user_id))
    assert (report.reported_user_id, report.reason, report.status) == (
        bori.user_id, saved, "received",
    )
    assert [(item["body"], item["sender_user_id"]) for item in report.letters] == [
        ("안녕하세요", str(me.user_id)), ("반가워요", str(bori.user_id)),
    ]
    assert set(report.letters[0]) == {"letter_id", "sender_user_id", "body", "created_at"}
    assert count(db, UserBlock, blocker_user_id=me.user_id, blocked_user_id=bori.user_id) == 1
    assert bori.threads()[penpal_id]["status"] == "ended"
    assert me.post(f"/{penpal_id}/report", **body).status_code == 404  # 두 번 눌러도 한 건


@pytest.mark.parametrize(
    "body",
    [
        {}, {"reason": "bad"}, {"reason": "other"}, {"reason": "other", "detail": "  "},
        {"reason": "other", "detail": "가" * 201}, {"reason": "spam", "detail": "글"},
        {"reason": "other", "detail": "글\x00"},
    ],
)
def test_e05_wrong_reason(pair, body):
    me, bori = pair
    penpal_id = befriend(me, bori)
    assert me.post(f"/{penpal_id}/report", **body).status_code == 422
    assert me.threads()[penpal_id]["status"] == "active"


@pytest.mark.parametrize(("path", "body"), [("block", {}), ("report", {"reason": "abuse"})])
def test_e06_after_other_ended(db, pair, path, body):
    me, bori = pair
    penpal_id = befriend(me, bori)
    bori.post(f"/{penpal_id}/end")
    before = bori.notices()
    assert me.post(f"/{penpal_id}/{path}", **body).json()["threads"] == []
    assert bori.notices() == before
    row = db.get(Penpal, penpal_id)
    assert (row.end_reason, row.ended_by_user_id) == ("finished", bori.user_id)
    assert count(db, UserBlock, blocker_user_id=me.user_id) == 1


def test_e08_gone_after_thirty_days(db, pair):
    me, bori = pair
    penpal_id = befriend(me, bori)
    me.post(f"/{penpal_id}/end")
    shift(db, penpal_id, ended_at=datetime.now(UTC) - timedelta(days=30))
    assert bori.threads() == {}
    assert bori.http.get(f"{URL}/{penpal_id}/letters").status_code == 404
    assert bori.post(f"/{penpal_id}/block").status_code == 404


@pytest.mark.parametrize(("path", "body"), [("block", {}), ("report", {"reason": "abuse"})])
def test_e09_late_report(db, pair, path, body):
    me, bori = pair
    penpal_id = send(me, bori)
    expire(db, penpal_id, days=30)
    assert bori.post(f"/{penpal_id}/{path}", **body).status_code == 404
    expire(db, penpal_id, days=29)
    assert me.post(f"/{penpal_id}/{path}", **body).status_code == 404  # 보낸 사람은 안 된다
    assert bori.post(f"/{penpal_id}/end").status_code == 404
    assert bori.post(f"/{penpal_id}/{path}", **body).status_code == 200
    assert me.notices() == [] and me.threads() == {}
    assert count(db, UserBlock, blocker_user_id=bori.user_id) == 1


def test_e11_delete_after_thirty_days(db, pair):
    me, bori = pair
    penpal_id = befriend(me, bori)
    me.post(f"/{penpal_id}/end")
    shift(db, penpal_id, ended_at=datetime.now(UTC) - timedelta(days=29, hours=23))
    delete_expired(db)
    assert penpal_id in bori.threads()  # 볼 수 있는 동안에는 지우지 않는다

    notices = len(bori.notices())
    shift(db, penpal_id, ended_at=datetime.now(UTC) - timedelta(days=30))
    delete_expired(db)
    assert count(db, Penpal, id=penpal_id) == count(db, PenpalLetter, penpal_id=penpal_id) == 0
    assert len(bori.notices()) == notices > 0


def test_e11_delete_late_first_letter(db, pair):
    me, bori = pair
    penpal_id = send(me, bori)
    expire(db, penpal_id, days=29)
    delete_expired(db)
    assert count(db, Penpal, id=penpal_id) == 1  # 아직 신고할 수 있다
    expire(db, penpal_id, days=30)
    delete_expired(db)
    assert count(db, Penpal, id=penpal_id) == 0


def test_e11_keep_active(db, pair):
    me, bori = pair
    penpal_id = befriend(me, bori)
    shift(db, penpal_id, reply_due_at=datetime.now(UTC) - timedelta(days=400))
    delete_expired(db)
    assert len(me.http.get(f"{URL}/{penpal_id}/letters").json()) == 2


def test_e12_delete_handled_report(db, pair):
    me, bori = pair
    penpal_id = befriend(me, bori)
    bori.post(f"/{penpal_id}/report", reason="abuse")
    long_ago = datetime.now(UTC) - timedelta(days=400)
    shift(db, penpal_id, ended_at=long_ago)
    db.execute(update(PenpalReport).values(created_at=long_ago))
    delete_expired(db)
    [report] = db.scalars(select(PenpalReport).where(PenpalReport.reporter_user_id == bori.user_id))
    assert len(report.letters) == 2  # 펜팔은 지워져도 처리하지 않은 신고는 남는다
    assert count(db, Penpal, id=penpal_id) == 0

    for days, left in ((89, 1), (90, 0)):
        handled_at = datetime.now(UTC) - timedelta(days=days)
        db.execute(update(PenpalReport).values(status="handled", handled_at=handled_at))
        delete_expired(db)
        assert count(db, PenpalReport, reporter_user_id=bori.user_id) == left
    assert count(db, UserBlock, blocker_user_id=bori.user_id) == 1


def test_p01_strangers_get_404(db, pair):
    me, bori = pair
    stranger = Guardian(db, "남")
    penpal_id = befriend(me, bori)
    letter_id = me.threads()[penpal_id]["lastLetter"]["letterId"]
    for target in (penpal_id, uuid4()):
        path = f"{URL}/{target}"
        responses = [
            stranger.http.get(f"{path}/letters"),
            stranger.http.patch(f"{path}/read", json={"letterId": letter_id}),
            stranger.reply(target),
            stranger.post(f"/{target}/end"),
            stranger.post(f"/{target}/block"),
            stranger.post(f"/{target}/report", reason="spam"),
        ]
        assert [error(response) for response in responses] == [(404, NOT_FOUND)] * 6
    assert me.threads()[penpal_id]["status"] == "active"


def test_p02_p03_private_values_stay_hidden(db, pair):
    me, bori = pair
    drawn = me.state()
    penpal_id = send(me, bori)
    texts = [drawn, me.state(), bori.state(), bori.reply(penpal_id).json()]
    texts.append(me.http.get(f"{URL}/{penpal_id}/letters").json())
    bori.post(f"/{penpal_id}/end")
    texts += [me.state(), me.notices(), me.http.get(f"{URL}/{penpal_id}/letters").json()]
    text = json.dumps(texts, ensure_ascii=False)
    for secret in ("비밀 이름", "secret.example", str(me.user_id), str(bori.user_id), "4.37",
                   "2023-04-05", "43.21", "finished", "endReason", "endedBy"):
        assert secret not in text
    assert drawn["drawn"]["dog"]["weightBandKg"] == 4
    assert set(drawn["drawn"]["dog"]) == {
        "petId", "name", "breed", "ageMonths", "weightBandKg", "imageUrl", "customModelId",
    }


def test_dog_without_birth_date_has_no_age(db, pair):
    me, bori = pair
    db.get(Pet, bori.pet_id).birth_date = None
    db.commit()
    assert me.state()["drawn"]["dog"]["ageMonths"] is None


def add_model(db, guardian):
    image = db.scalar(select(PetImage).where(PetImage.pet_id == guardian.pet_id))
    db.add(PetModel(
        pet_id=guardian.pet_id, status="ready", custom_model_id="a" * 32,
        photo_key=photo_key_of([("front", image_url(image.s3_key))]),
    ))
    db.commit()
    return image


def test_opponent_custom_model(db, pair):
    me, bori = pair
    image = add_model(db, bori)
    assert me.state()["drawn"]["dog"]["customModelId"] is None  # 뽑기만 한 상대
    penpal_id = send(me, bori)
    assert me.threads()[penpal_id]["dog"]["customModelId"] == "a" * 32
    assert bori.threads()[penpal_id]["dog"]["customModelId"] is None
    image.s3_key = "보리/new.jpg"  # 사진을 바꾸면 전 사진의 3D는 보내지 않는다
    db.commit()
    assert me.threads()[penpal_id]["dog"]["customModelId"] is None


@pytest.mark.parametrize("path", ["end", "block"])
def test_ended_penpal_hides_custom_model(db, pair, path):
    me, bori = pair
    add_model(db, bori)
    penpal_id = befriend(me, bori)
    assert me.threads()[penpal_id]["dog"]["customModelId"] == "a" * 32
    assert bori.post(f"/{penpal_id}/{path}").status_code == 200
    thread = me.threads()[penpal_id]  # 편지는 30일 동안 남는다
    assert thread["status"] == "ended"
    assert thread["dog"]["customModelId"] is None


def test_p04_last_photo(db, pair):
    me, bori = pair
    refused = (409, "개개팅에 쓰는 사진이라 지울 수 없어요. 다른 사진으로 바꿔 주세요.")
    path = f"/api/pets/{bori.pet_id}/images"
    assert error(bori.http.delete(f"{path}/front")) == refused
    db.add(PetImage(pet_id=bori.pet_id, s3_key="보리/left.jpg", angle="left"))
    db.commit()
    assert bori.http.delete(f"{path}/left").status_code == 204
    penpal_id = send(me, bori)
    bori.post("/leave")
    assert error(bori.http.delete(f"{path}/front")) == refused
    me.post(f"/{penpal_id}/end")
    assert bori.http.delete(f"{path}/front").status_code == 204
    assert me.http.delete(f"/api/pets/{me.pet_id}/images/left").status_code == 404


@pytest.fixture
def real(monkeypatch):
    """동시에 온 요청은 서로 다른 연결로 봐야 해서 실제로 저장하고, 끝나면 만든 것만 지운다."""
    monkeypatch.setattr(settings, "penpal_reply_minutes", 10080)
    monkeypatch.setattr(settings, "penpal_trial", True)
    guardians = []
    with Session(engine) as session:
        def make(name="콩이", **values):
            guardians.append(Guardian(session, name, **values))
            return guardians[-1]

        yield session, make
        session.rollback()
        ids = [guardian.user_id for guardian in guardians]
        session.execute(delete(PenpalReport).where(PenpalReport.reporter_user_id.in_(ids)))
        session.execute(delete(Penpal).where(Penpal.sender_user_id.in_(ids)))
        session.execute(delete(Pet).where(Pet.user_id.in_(ids)))
        session.execute(delete(User).where(User.id.in_(ids)))
        session.commit()


def together(*calls):
    with ThreadPoolExecutor(len(calls)) as pool:
        futures = [pool.submit(call) for call in calls]
        return sorted(future.result(timeout=30).status_code for future in futures)


def test_l13_receiver_never_gets_four(real):
    session, make = real
    target = make("보리")
    senders = [make(f"보낸 개{number}") for number in range(6)]
    for sender in senders:
        sender.show(target)
    calls = [lambda one=one: one.write_first(target, show=False) for one in senders]
    assert together(*calls) == [200] * 3 + [409] * 3
    assert count(session, Penpal, receiver_user_id=target.user_id) == 3


def test_l13_reply_slots(real):
    session, make = real
    me = make()
    received = [send(make(f"보낸 개{number}"), me) for number in range(3)]
    for number in range(2):
        send(me, make(f"받은 개{number}"))
    assert together(*[lambda one=one: me.reply(one) for one in received]) == [200, 409, 409]


def test_l13_same_day_and_same_letter(real, monkeypatch):
    session, make = real
    monkeypatch.setattr(settings, "penpal_trial", False)
    me, bori = make(), make("보리")
    me.show(bori)
    same = uuid4()
    calls = [lambda: me.write_first(bori, letter_id=same, show=False)] * 4
    calls += [lambda: me.write_first(bori, show=False)] * 2
    results = together(*calls)
    assert results in ([200] * 4 + [409] * 2, [200] + [409] * 5)
    assert count(session, PenpalLetter, sender_user_id=me.user_id) == 1
    assert count(session, Notification, user_id=bori.user_id) == 1


def test_l13_both_write_to_each_other(real):
    session, make = real
    me, bori = make(), make("보리")
    me.show(bori)
    bori.show(me)
    assert together(
        lambda: me.write_first(bori, show=False), lambda: bori.write_first(me, show=False)
    ) == [200, 409]


def test_e10_both_end(real):
    session, make = real
    me, bori = make(), make("보리")
    penpal_id = befriend(me, bori)
    assert together(
        *[lambda one=one: one.post(f"/{penpal_id}/end") for one in (me, bori)]
    ) == [200, 200]
    users = (me.user_id, bori.user_id)
    query = select(func.count()).select_from(Notification).where(
        Notification.user_id.in_(users), Notification.type == "penpal_ended"
    )
    assert session.scalar(query) == 1
