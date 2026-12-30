from datetime import UTC, datetime
from uuid import uuid4

import pytest
from sqlalchemy import select
from sqlalchemy.exc import IntegrityError

from app.penpals.models import Penpal, PenpalLetter, PenpalMember, PenpalReport, UserBlock
from app.pets.models import Pet
from app.users.models import User

NOW = datetime.now(UTC)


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


def penpal(sender, receiver, **values):
    return Penpal(
        sender_user_id=sender.user_id,
        receiver_user_id=receiver.user_id,
        sender_pet_id=sender.id,
        receiver_pet_id=receiver.id,
        reply_due_at=NOW,
        **values,
    )


def test_member_joins_once_with_empty_draws(db, pets):
    member = add(db, PenpalMember(user_id=pets[0].user_id, adult_confirmed_at=NOW))
    assert (member.is_on, member.drawn_pet_ids) == (True, [])
    with pytest.raises(IntegrityError, match="uq_penpal_members_user_id"):
        add(db, PenpalMember(user_id=pets[0].user_id, adult_confirmed_at=NOW))


def test_pair_has_one_open_penpal_in_either_direction(db, pets):
    kong, bori = pets
    first = add(db, penpal(kong, bori))
    assert first.status == "waiting"
    with pytest.raises(IntegrityError, match="uq_penpals_open_pair"), db.begin_nested():
        add(db, penpal(bori, kong))

    first.status, first.end_reason, first.ended_at = "ended", "no_reply", NOW
    db.flush()
    add(db, penpal(bori, kong))  # 끝난 뒤에는 다시 만날 수 있다


@pytest.mark.parametrize(
    ("values", "name"),
    [
        ({"status": "closed"}, "status"),
        ({"status": "ended"}, "ended"),
        ({"status": "ended", "ended_at": NOW}, "ended"),
        ({"end_reason": "finished"}, "ended"),
        ({"status": "ended", "ended_at": NOW, "end_reason": "bored"}, "end_reason"),
    ],
)
def test_penpal_rejects_wrong_state(db, pets, values, name):
    with pytest.raises(IntegrityError, match=f"ck_penpals_{name}"):
        add(db, penpal(*pets, **values))


def test_penpal_needs_two_users(db, pets):
    with pytest.raises(IntegrityError, match="ck_penpals_two_users"):
        add(db, penpal(pets[0], pets[0]))


@pytest.mark.parametrize(("length", "is_saved"), [(0, False), (1, True), (500, True), (501, False)])
def test_letter_length(db, pets, length, is_saved):
    row = add(db, penpal(*pets))
    letter = PenpalLetter(penpal_id=row.id, sender_user_id=pets[0].user_id, body="가" * length)
    if is_saved:
        assert add(db, letter).read_at is None
    else:
        with pytest.raises(IntegrityError, match="ck_penpal_letters_body"):
            add(db, letter)


def test_deleting_penpal_removes_letters_but_keeps_report(db, pets):
    kong, bori = pets
    row = add(db, penpal(kong, bori))
    letter = add(db, PenpalLetter(penpal_id=row.id, sender_user_id=bori.user_id, body="안녕"))
    copy = [{"letter_id": str(letter.id), "body": letter.body}]
    report = add(
        db,
        PenpalReport(
            reporter_user_id=kong.user_id,
            reported_user_id=bori.user_id,
            reason="욕설",
            letters=copy,
        ),
    )
    letter_id = letter.id
    db.delete(row)
    db.flush()
    db.expire_all()
    assert db.scalar(select(PenpalLetter).where(PenpalLetter.id == letter_id)) is None
    assert (report.status, report.letters) == ("received", copy)


def test_handled_report_needs_time(db, pets):
    with pytest.raises(IntegrityError, match="ck_penpal_reports_handled"):
        add(
            db,
            PenpalReport(
                reporter_user_id=pets[0].user_id,
                reported_user_id=pets[1].user_id,
                reason="욕설",
                letters=[],
                status="handled",
            ),
        )


def test_block_is_saved_once(db, pets):
    ids = {"blocker_user_id": pets[0].user_id, "blocked_user_id": pets[1].user_id}
    add(db, UserBlock(**ids))
    with pytest.raises(IntegrityError, match="uq_user_blocks_blocker_user_id"):
        add(db, UserBlock(**ids))
