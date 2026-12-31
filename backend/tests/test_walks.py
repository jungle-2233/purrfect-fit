from datetime import UTC, datetime
from uuid import uuid4

import pytest
from sqlalchemy import select
from sqlalchemy.exc import IntegrityError

from app.pets.models import Pet
from app.users.models import User
from app.walks.models import Walk, WalkMember, WalkNotice, WalkReport

NOW = datetime.now(UTC)
TEMPER = {"walk_greeting": "shy", "walk_bite": "no", "walk_pace": "slow", "walk_minutes": 40}


def add(db, row):
    db.add(row)
    db.flush()
    return row


@pytest.fixture
def pets(db):
    rows = []
    for name in ("콩이", "보리"):
        user = add(db, User(email=f"{uuid4()}@example.com", display_name="보호자"))
        rows.append(add(db, Pet(user_id=user.id, name=name)))
    return rows


def walk(host, **values):
    base = {"meeting_spot": "test", "pace": "slow", "minutes": 40, "capacity": 5}
    return Walk(host_user_id=host.user_id, starts_at=NOW, **(base | values))


def member(row, pet):
    return WalkMember(walk_id=row.id, user_id=pet.user_id, pet_id=pet.id, adult_confirmed_at=NOW)


def report(kong, bori, **values):
    return WalkReport(
        reporter_user_id=kong.user_id,
        reported_user_id=bori.user_id,
        reason="danger",
        **({"evidence": {"notices": []}} | values),
    )


def test_temper_is_empty_until_all_four_are_saved(db, pets):
    kong = pets[0]
    assert [getattr(kong, key) for key in TEMPER] == [None] * 4
    for key, value in TEMPER.items():
        setattr(kong, key, value)
    db.flush()


@pytest.mark.parametrize(
    ("values", "name"),
    [
        ({"walk_greeting": "angry"}, "walk_greeting"),
        ({"walk_bite": "maybe"}, "walk_bite"),
        ({"walk_pace": "run"}, "walk_pace"),
        ({"walk_minutes": 30}, "walk_minutes"),
        ({"walk_minutes": None}, "walk_temper"),
    ],
)
def test_pet_rejects_wrong_temper(db, pets, values, name):
    with pytest.raises(IntegrityError, match=f"ck_pets_{name}"):
        add(db, Pet(user_id=pets[0].user_id, name="두부", **(TEMPER | values)))


def test_walk_defaults(db, pets):
    row = add(db, walk(pets[0]))
    assert (row.weight_limit, row.allows_reactive, row.cancelled_at) == ("any", False, None)


@pytest.mark.parametrize(
    ("values", "name"),
    [
        ({"pace": "run"}, "pace"),
        ({"minutes": 30}, "minutes"),
        ({"capacity": 1}, "capacity"),
        ({"capacity": 6}, "capacity"),
        ({"weight_limit": "over_10"}, "weight_limit"),
    ],
)
def test_walk_rejects_wrong_values(db, pets, values, name):
    with pytest.raises(IntegrityError, match=f"ck_walks_{name}"):
        add(db, walk(pets[0], **values))


def test_member_joins_once_and_can_rejoin_after_cancel(db, pets):
    row = add(db, walk(pets[0]))
    first = add(db, member(row, pets[1]))
    with pytest.raises(IntegrityError, match="uq_walk_members_active"), db.begin_nested():
        add(db, member(row, pets[1]))

    first.cancelled_at = NOW
    db.flush()
    add(db, member(row, pets[1]))


@pytest.mark.parametrize(("length", "is_saved"), [(0, False), (1, True), (200, True), (201, False)])
def test_notice_length(db, pets, length, is_saved):
    row = add(db, walk(pets[0]))
    notice = WalkNotice(walk_id=row.id, body="가" * length)
    if is_saved:
        add(db, notice)
    else:
        with pytest.raises(IntegrityError, match="ck_walk_notices_body"):
            add(db, notice)


def test_deleting_walk_removes_members_and_notices_but_keeps_report(db, pets):
    kong, bori = pets
    row = add(db, walk(bori))
    add(db, member(row, kong))
    add(db, WalkNotice(walk_id=row.id, body="5분 늦어요"))
    copy = {"walk_id": str(row.id), "notices": [{"body": "5분 늦어요"}]}
    saved = add(db, report(kong, bori, evidence=copy))
    walk_id = row.id
    db.delete(row)
    db.flush()
    db.expire_all()
    for table in (WalkMember, WalkNotice):
        assert db.scalar(select(table).where(table.walk_id == walk_id)) is None
    assert (saved.status, saved.evidence) == ("received", copy)


def test_pet_in_walk_cannot_be_deleted(db, pets):
    row = add(db, walk(pets[0]))
    add(db, member(row, pets[1]))
    db.delete(pets[1])
    with pytest.raises(IntegrityError, match="fk_walk_members_pet_id_pets"):
        db.flush()


def test_report_rejects_wrong_state(db, pets):
    kong, bori = pets
    with pytest.raises(IntegrityError, match="ck_walk_reports_two_users"), db.begin_nested():
        add(db, report(kong, kong))
    with pytest.raises(IntegrityError, match="ck_walk_reports_handled"):
        add(db, report(kong, bori, status="handled"))
