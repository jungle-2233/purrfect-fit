from datetime import datetime, time, timedelta
from uuid import UUID

from fastapi import HTTPException
from sqlalchemy import ColumnElement, and_, func, or_, select, update
from sqlalchemy.dialects.postgresql import distinct_on, insert
from sqlalchemy.orm import Session

from app.core.config import settings
from app.notifications.service import create_notification, mark_notification_read_by_event
from app.penpals import matching
from app.penpals.matching import KEEP, MAX_OPEN, is_open, lock_members, now
from app.penpals.models import Penpal, PenpalLetter, PenpalMember, UserBlock
from app.penpals.schemas import (
    DrawnRead,
    FirstLetterInput,
    JoinInput,
    LastLetterRead,
    LetterInput,
    LetterRead,
    PenpalState,
    ThreadRead,
    UnreadRead,
)
from app.penpals.views import has_photo, read_dogs
from app.pets.models import Pet
from app.pets.service import KST

SUSPENDED = "운영 기준에 따라 새 펜팔을 시작할 수 없어요."
CANNOT_MEET = "지금은 이 강아지에게 편지를 보낼 수 없어요."


def get_state(db: Session, user_id: UUID) -> PenpalState:
    me = db.scalar(select(PenpalMember).where(PenpalMember.user_id == user_id))
    drawn = me and matching.find_drawn(db, me)
    if me and me.is_on and drawn is None:
        me = lock_members(db, user_id)[user_id]
        drawn = matching.refill(db, me)
        db.commit()

    dogs = read_dogs(db, [drawn[0].id] if drawn else [])
    reason = "random"
    if drawn:
        reason = "breed" if drawn[1] else "weight" if drawn[2] else "random"
    return PenpalState(
        is_on=bool(me and me.is_on),
        is_suspended=bool(me and me.suspended_at),
        drawn=DrawnRead(dog=dogs[drawn[0].id], reason=reason) if drawn else None,
        redraws_left=matching.redraws_left(me) if me else matching.REDRAWS,
        reply_limit_minutes=settings.penpal_reply_minutes,
        next_first_letter_at=_next_first_letter_at(db, user_id),
        threads=_threads(db, user_id),
    )


def join(db: Session, user_id: UUID, data: JoinInput) -> PenpalState:
    pet = matching.first_pet(db, user_id)
    if pet is None:
        raise HTTPException(409, "강아지를 먼저 등록해 주세요.")
    if not has_photo(db, pet.id):
        raise HTTPException(409, "강아지 사진을 먼저 넣어 주세요.")
    is_member = select(PenpalMember.id).where(PenpalMember.user_id == user_id)
    if data.is_adult is False or (not data.is_adult and db.scalar(is_member) is None):
        raise HTTPException(422, "만 19세 이상인지 확인해 주세요.")
    db.execute(
        insert(PenpalMember)
        .values(user_id=user_id, adult_confirmed_at=now())
        .on_conflict_do_nothing(index_elements=["user_id"])
    )
    me = lock_members(db, user_id)[user_id]
    _check_suspended(me)
    me.is_on = True
    db.commit()
    return get_state(db, user_id)


def leave(db: Session, user_id: UUID) -> PenpalState:
    if me := lock_members(db, user_id).get(user_id):
        me.is_on = False  # 뽑은 기록은 남겨, 껐다 켜도 다시 뽑기 횟수가 늘지 않는다
    db.commit()
    return get_state(db, user_id)


def redraw(db: Session, user_id: UUID) -> PenpalState:
    me = _joined(lock_members(db, user_id).get(user_id))
    matching.refill(db, me)
    if matching.redraws_left(me) <= 0:
        raise HTTPException(409, "다시 뽑기를 모두 썼어요.")
    if not matching.redraw(db, me):
        raise HTTPException(409, "지금은 더 만날 강아지가 없어요.")
    db.commit()
    return get_state(db, user_id)


def _check_suspended(me: PenpalMember | None) -> None:
    if me and me.suspended_at:
        raise HTTPException(409, SUSPENDED)


def _joined(me: PenpalMember | None) -> PenpalMember:
    _check_suspended(me)
    if me is None or not me.is_on:
        raise HTTPException(409, "개개팅 참여를 먼저 켜 주세요.")
    return me


def _next_first_letter_at(db: Session, user_id: UUID) -> datetime | None:
    if settings.penpal_trial:
        return None
    today = datetime.combine(now().astimezone(KST).date(), time(), KST)
    sent = select(Penpal.id).where(Penpal.sender_user_id == user_id, Penpal.created_at >= today)
    return today + timedelta(days=1) if db.scalar(sent.limit(1)) else None


def _visible(user_id: UUID) -> ColumnElement[bool]:
    """내 편지함에 보이는 펜팔. 상대가 마치거나 차단한 펜팔은 30일 동안 보인다."""
    i_blocked = select(UserBlock.id).where(
        UserBlock.blocker_user_id == user_id,
        UserBlock.blocked_user_id.in_((Penpal.sender_user_id, Penpal.receiver_user_id)),
    )
    return and_(
        or_(Penpal.sender_user_id == user_id, Penpal.receiver_user_id == user_id),
        or_(
            is_open(),
            and_(
                Penpal.end_reason.in_(("finished", "blocked")),
                Penpal.ended_by_user_id != user_id,
                Penpal.ended_at > now() - KEEP,
                ~i_blocked.exists(),
            ),
        ),
    )


def _last_letters(db: Session, user_id: UUID) -> list[tuple[Penpal, PenpalLetter]]:
    """편지함에 보이는 펜팔과 그 마지막 편지"""
    rows = db.execute(
        select(Penpal, PenpalLetter)
        .join(PenpalLetter, PenpalLetter.penpal_id == Penpal.id)
        .where(_visible(user_id))
        .ext(distinct_on(Penpal.id))
        .order_by(Penpal.id, PenpalLetter.created_at.desc(), PenpalLetter.id)
    )
    return [(row, letter) for row, letter in rows]


def _is_read(letter: PenpalLetter, user_id: UUID) -> bool:
    return letter.sender_user_id == user_id or letter.read_at is not None


def has_unread(db: Session, user_id: UUID) -> UnreadRead:
    """편지함에 읽지 않은 표시가 하나라도 있는지. 상대를 뽑지 않아 아무 화면에서나 불러도 된다."""
    letters = _last_letters(db, user_id)
    return UnreadRead(has_unread=any(not _is_read(letter, user_id) for _, letter in letters))


def _threads(db: Session, user_id: UUID) -> list[ThreadRead]:
    rows = sorted(_last_letters(db, user_id), key=lambda row: row[1].created_at, reverse=True)
    pet_ids = {row.id: other_side(row, user_id)[1] for row, _ in rows}
    # 번호를 알면 3D 파일을 받을 수 있어, 상대가 마치거나 차단한 뒤에는 보내지 않는다
    open_pet_ids = [pet_ids[row.id] for row, _ in rows if row.status != "ended"]
    dogs = read_dogs(db, pet_ids.values(), model_pet_ids=open_pet_ids)
    return [
        ThreadRead(
            penpal_id=row.id,
            status=row.status,
            is_first_mine=row.sender_user_id == user_id,
            dog=dogs[pet_ids[row.id]],
            reply_due_at=row.reply_due_at,
            viewable_until=row.ended_at and row.ended_at + KEEP,
            last_letter=LastLetterRead(
                letter_id=letter.id,
                is_mine=letter.sender_user_id == user_id,
                is_read=_is_read(letter, user_id),
                created_at=letter.created_at,
            ),
        )
        for row, letter in rows
    ]


def other_side(row: Penpal, user_id: UUID) -> tuple[UUID, UUID]:
    """상대의 회원 번호와 강아지 번호."""
    if row.sender_user_id == user_id:
        return row.receiver_user_id, row.receiver_pet_id
    return row.sender_user_id, row.sender_pet_id


def not_found() -> HTTPException:
    return HTTPException(404, "펜팔을 찾을 수 없어요.")


def find_visible(db: Session, user_id: UUID, penpal_id: UUID) -> Penpal | None:
    return db.scalar(select(Penpal).where(Penpal.id == penpal_id, _visible(user_id)))


def lock_penpal(db: Session, user_id: UUID, penpal_id: UUID) -> Penpal:
    """내 펜팔인지 확인하고, 두 회원을 잠근 뒤의 값을 돌려준다. 끝났는지는 보지 않는다."""
    row = db.get(Penpal, penpal_id)
    if row is None or user_id not in (row.sender_user_id, row.receiver_user_id):
        raise not_found()
    lock_members(db, row.sender_user_id, row.receiver_user_id)
    db.refresh(row)
    return row


def list_letters(db: Session, user_id: UUID, penpal_id: UUID) -> list[LetterRead]:
    if find_visible(db, user_id, penpal_id) is None:
        raise not_found()
    # shortcut: 편지를 한 번에 모두 보낸다. 한 펜팔의 편지가 수백 통이 되면 나누어 보낸다
    query = select(PenpalLetter).where(PenpalLetter.penpal_id == penpal_id)
    rows = db.scalars(query.order_by(PenpalLetter.created_at, PenpalLetter.id))
    return [_read_letter(row, user_id) for row in rows]


def _read_letter(row: PenpalLetter, user_id: UUID) -> LetterRead:
    return LetterRead(
        letter_id=row.id,
        is_mine=row.sender_user_id == user_id,
        body=row.body,
        created_at=row.created_at,
    )


def mark_read(db: Session, user_id: UUID, penpal_id: UUID, letter_id: UUID) -> None:
    letter = db.get(PenpalLetter, letter_id)
    is_mine = find_visible(db, user_id, penpal_id) is not None
    if not is_mine or letter is None or letter.penpal_id != penpal_id:
        raise not_found()
    read_ids = db.scalars(
        update(PenpalLetter)
        .where(
            PenpalLetter.penpal_id == penpal_id,
            PenpalLetter.sender_user_id != user_id,
            PenpalLetter.created_at <= letter.created_at,
            PenpalLetter.read_at.is_(None),
        )
        .values(read_at=now())
        .returning(PenpalLetter.id)
    ).all()
    for read_id in read_ids:
        mark_notification_read_by_event(
            db, user_id=user_id, event_key=f"penpal_letter:{read_id}"
        )
    db.commit()


def write_first(db: Session, user_id: UUID, data: FirstLetterInput) -> PenpalState:
    receiver_id = db.scalar(select(Pet.user_id).where(Pet.id == data.pet_id))
    members = lock_members(db, user_id, *([receiver_id] if receiver_id else []))
    if saved := _find_saved(db, user_id, data):
        row = db.get_one(Penpal, saved.penpal_id)
        if (row.sender_user_id, row.receiver_pet_id) != (user_id, data.pet_id):
            raise _changed_letter()
        return get_state(db, user_id)

    me = _joined(members.get(user_id))
    if not me.drawn_pet_ids or me.drawn_pet_ids[-1] != str(data.pet_id):
        raise HTTPException(409, CANNOT_MEET)
    mine = matching.first_pet(db, user_id)
    if mine is None or matching.find_candidate(db, user_id, data.pet_id) is None:
        raise HTTPException(409, CANNOT_MEET)
    _check_slot(db, user_id)
    if _next_first_letter_at(db, user_id):
        raise HTTPException(409, "새 첫 편지는 하루에 한 통만 보낼 수 있어요.")

    # 같은 두 사람의 끝나지 않은 줄은 하나뿐이라, 기한이 지난 옛 편지를 먼저 끝낸다
    db.execute(
        update(Penpal)
        .where(
            Penpal.sender_user_id.in_((user_id, receiver_id)),
            Penpal.receiver_user_id.in_((user_id, receiver_id)),
            Penpal.status == "waiting",
        )
        .values(status="ended", end_reason="no_reply", ended_at=Penpal.reply_due_at)
    )
    sent_at = now()
    row = Penpal(
        sender_user_id=user_id,
        receiver_user_id=receiver_id,
        sender_pet_id=mine.id,
        receiver_pet_id=data.pet_id,
        reply_due_at=sent_at + timedelta(minutes=settings.penpal_reply_minutes),
        created_at=sent_at,
    )
    db.add(row)
    db.flush()
    _add_letter(db, row, user_id, data)
    matching.clear_round(me)
    db.commit()
    return get_state(db, user_id)


def reply(db: Session, user_id: UUID, penpal_id: UUID, data: LetterInput) -> LetterRead:
    row = lock_penpal(db, user_id, penpal_id)
    if saved := _find_saved(db, user_id, data):
        if saved.penpal_id != penpal_id:
            raise _changed_letter()
        return _read_letter(saved, user_id)

    is_sender = row.sender_user_id == user_id
    is_late = row.end_reason == "no_reply" or (
        row.status == "waiting" and row.reply_due_at <= now()
    )
    if is_late and not is_sender:
        raise HTTPException(409, "답장할 수 있는 시간이 지났어요.")
    if find_visible(db, user_id, penpal_id) is None:
        raise not_found()
    if row.status == "ended":
        raise HTTPException(409, "펜팔이 끝났어요.")
    if row.status == "waiting":
        if is_sender:
            raise HTTPException(409, "답장이 오면 편지를 이어서 쓸 수 있어요.")
        # 답장하면 새 펜팔이 되므로, 두 사람 가운데 하나라도 정지됐으면 막는다
        members = lock_members(db, row.sender_user_id, user_id)
        _check_suspended(members.get(user_id))
        sender = members.get(row.sender_user_id)
        if sender and sender.suspended_at:
            raise HTTPException(409, CANNOT_MEET)  # 상대가 정지됐다고 알리지 않는다
        _check_slot(db, user_id)
        row.status = "active"
    letter = _add_letter(db, row, user_id, data)
    db.commit()
    return _read_letter(letter, user_id)


def _check_slot(db: Session, user_id: UUID) -> None:
    """펜팔과 내가 보내고 답장을 기다리는 편지가 자리를 쓴다. 나는 잠겨 있어야 한다."""
    used = db.scalar(
        select(func.count())
        .select_from(Penpal)
        .where(
            is_open(),
            or_(
                Penpal.sender_user_id == user_id,
                and_(Penpal.receiver_user_id == user_id, Penpal.status == "active"),
            ),
        )
    )
    if used >= MAX_OPEN:
        raise HTTPException(409, "펜팔 3자리가 모두 찼어요.")


def _find_saved(db: Session, user_id: UUID, data: LetterInput) -> PenpalLetter | None:
    """다시 보낸 편지면 처음 저장한 것을 돌려준다."""
    saved = db.get(PenpalLetter, data.letter_id)
    if saved and (saved.sender_user_id, saved.body) != (user_id, data.body):
        raise _changed_letter()
    return saved


def _changed_letter() -> HTTPException:
    return HTTPException(409, "편지를 보내지 못했어요. 다시 보내 주세요.")


def _add_letter(db: Session, row: Penpal, user_id: UUID, data: LetterInput) -> PenpalLetter:
    letter = PenpalLetter(
        id=data.letter_id,
        penpal_id=row.id,
        sender_user_id=user_id,
        body=data.body,
        created_at=now(),
    )
    db.add(letter)
    notify(db, row, user_id, "penpal_letter", letter.id, "보호자가 편지를 보냈어요.")
    return letter


def notify(
    db: Session, row: Penpal, user_id: UUID, type: str, event_id: UUID, message: str
) -> None:
    """상대에게 내 강아지 이름으로 종 알림을 보낸다."""
    is_sender = row.sender_user_id == user_id
    my_pet_id = row.sender_pet_id if is_sender else row.receiver_pet_id
    create_notification(
        db,
        user_id=other_side(row, user_id)[0],
        event_key=f"{type}:{event_id}",
        type=type,
        message=f"{db.get_one(Pet, my_pet_id).name} {message}",
        link=f"/penpal?id={row.id}",
    )
