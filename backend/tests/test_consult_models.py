from datetime import UTC, datetime
from uuid import uuid4

import pytest
from sqlalchemy.exc import IntegrityError

from app.consults.models import Consult, ConsultSource, RegularVet, VetLicense
from app.pets.models import Pet
from app.places.models import Place
from app.users.models import User

NOW = datetime(2026, 12, 31, tzinfo=UTC)


def add(db, row):
    db.add(row)
    db.flush()
    return row


@pytest.fixture
def user_id(db):
    return add(db, User(email=f"{uuid4()}@example.com", display_name="보호자")).id


@pytest.fixture
def place_id(db):
    return add(db, Place(name="예시 동물병원", categories=["hospital"])).id


@pytest.fixture
def steps(place_id):
    """상담이 차례로 채우는 칸"""
    return [
        ("claimed", {"claimed_place_id": place_id, "claimed_at": NOW}),
        (
            "answered",
            {
                "answered_place_id": place_id,
                "vet_name": "수의사",
                "vet_answer": "답변",
                "answered_at": NOW,
            },
        ),
        ("followed_up", {"follow_up": "질문", "follow_up_at": NOW}),
        (
            "follow_up_answered",
            {
                "follow_up_vet_name": "다른 수의사",
                "follow_up_answer": "답변",
                "follow_up_answered_at": NOW,
            },
        ),
    ]


SENT = {"sent_at": NOW, "open_at": NOW}


def consult(user_id, **values):
    values = {"question": "어제부터 토해요", "is_urgent": False, "ai_answer": "답변"} | values
    return Consult(user_id=user_id, pet_snapshot={"name": "콩이"}, **values)


def test_consult_stays_when_pet_is_deleted(db, user_id):
    pet = add(db, Pet(user_id=user_id, name="콩이"))
    row = add(db, consult(user_id, pet_id=pet.id))
    db.delete(pet)
    db.flush()
    db.refresh(row)
    assert (row.pet_id, row.pet_snapshot, row.ai_sources) == (None, {"name": "콩이"}, [])


def test_consult_is_filled_in_order(db, user_id, steps):
    row = add(db, consult(user_id, **SENT))
    for _, values in steps:
        for key, value in values.items():
            setattr(row, key, value)
        db.flush()


@pytest.mark.parametrize("skipped", range(4))
def test_consult_cannot_skip_a_step(db, user_id, steps, skipped):
    # 바로 앞 단계 하나만 빠뜨린다. 0이면 보내지 않고 맡은 상담이다
    values = {} if skipped == 0 else dict(SENT)
    for _, step in steps[: max(skipped - 1, 0)]:
        values |= step
    name, step = steps[skipped]
    with pytest.raises(IntegrityError, match=f"ck_consults_{name}"):
        add(db, consult(user_id, **values, **step))


def test_paired_columns_are_filled_together(db, user_id, steps):
    with pytest.raises(IntegrityError, match="ck_consults_sent"), db.begin_nested():
        add(db, consult(user_id, sent_at=NOW))
    values = dict(SENT)
    for name, step in steps:
        for key in step:
            part = {other: value for other, value in step.items() if other != key}
            with pytest.raises(IntegrityError, match=f"ck_consults_{name}"), db.begin_nested():
                add(db, consult(user_id, **values, **part))
        values |= step


@pytest.mark.parametrize(
    ("values", "name"),
    [
        ({"topic": "구토"}, "topic"),
        ({"question": "가" * 1001}, "question"),
        ({"vet_answer": "가" * 2001}, "vet_answer"),
        ({"follow_up": "가" * 301}, "follow_up"),
        ({"follow_up_answer": "가" * 2001}, "follow_up_answer"),
    ],
)
def test_consult_rejects_wrong_value(db, user_id, steps, values, name):
    filled = dict(SENT)
    for _, step in steps:
        filled |= step
    with pytest.raises(IntegrityError, match=f'ck_consults_{name}"'):
        add(db, consult(user_id, **filled | values))


def test_only_one_unsent_consult_per_user(db, user_id):
    add(db, consult(user_id, **SENT))
    add(db, consult(user_id, **SENT))
    add(db, consult(user_id))
    with pytest.raises(IntegrityError, match="uq_consults_unsent"):
        add(db, consult(user_id))


def test_regular_vet_and_license_are_saved_once(db, user_id, place_id):
    other = add(db, Place(name="다른 병원", categories=["hospital"])).id
    add(db, RegularVet(user_id=user_id, place_id=place_id))
    add(db, VetLicense(place_id=place_id, vet_name="수의사", license_number="예시-1"))
    for row, name in [
        (RegularVet(user_id=user_id, place_id=other), "regular_vets_user_id"),
        (
            VetLicense(place_id=place_id, vet_name="ㄱ", license_number="예시-2"),
            "vet_licenses_place",
        ),
        (
            VetLicense(place_id=other, vet_name="ㄱ", license_number="예시-1"),
            "vet_licenses_license",
        ),
    ]:
        with pytest.raises(IntegrityError, match=f"uq_{name}"), db.begin_nested():
            add(db, row)


def test_source_rules(db, user_id):
    def source(**values):
        base = {"topic": "vomiting", "kind": "official", "url": "https://example.com/1"}
        return ConsultSource(title="예시", publisher="예시", summary="예시", **base | values)

    row = add(db, source())
    db.refresh(row)
    assert (row.reviewed_at, row.is_active) == (None, True)
    add(db, source(topic="skin", reviewed_by=user_id, reviewed_at=NOW))
    for values, name in [
        ({}, "uq_consult_sources_topic"),
        ({"topic": "etc"}, "ck_consult_sources_topic"),
        ({"kind": "blog"}, "ck_consult_sources_kind"),
        ({"url": "https://example.com/2", "reviewed_at": NOW}, "ck_consult_sources_reviewed"),
    ]:
        with pytest.raises(IntegrityError, match=name), db.begin_nested():
            add(db, source(**values))
