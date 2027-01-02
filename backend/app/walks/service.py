from collections.abc import Callable
from dataclasses import dataclass
from datetime import datetime, time, timedelta
from uuid import UUID

from fastapi import HTTPException
from sqlalchemy import ColumnElement, and_, func, or_, select
from sqlalchemy.orm import Session, aliased

from app.notifications.service import create_notification
from app.penpals.matching import now
from app.penpals.models import UserBlock
from app.penpals.schemas import DogRead
from app.penpals.views import read_dogs
from app.pets.models import Pet
from app.pets.service import KST
from app.users.models import User
from app.walks.models import Walk, WalkMember, WalkNotice, WalkReport
from app.walks.schemas import (
    ConfirmedRead,
    FriendRead,
    JoinInput,
    LeftWalkRead,
    MemberRead,
    NoticeInput,
    NoticeRead,
    OpenInput,
    Temper,
    TemperInput,
    WalkRead,
    WalkState,
)

LAST_DAY = 7  # 며칠 뒤의 모임까지 열 수 있는지
MAX_NOTICES = 20  # 공지마다 참가자에게 알림이 가서 모임 하나에 보낼 수를 막는다
KEEP = timedelta(days=30)  # 끝나거나 취소된 모임을 확정됐던 사람에게 보여 주는 기간
ENDS_AT = Walk.starts_at + func.make_interval(0, 0, 0, 0, 0, Walk.minutes)


def get_state(db: Session, user_id: UUID, pet_id: UUID) -> WalkState:
    pet = _my_pet(db, user_id, pet_id)
    is_mine = _joined(user_id)
    walks = db.scalars(
        select(Walk)
        .where(
            or_(
                and_(is_mine, func.coalesce(Walk.cancelled_at, ENDS_AT) > now() - KEEP),
                and_(Walk.cancelled_at.is_(None), Walk.starts_at > now(), ~_has_blocked(user_id)),
            )
        )
        .order_by(Walk.starts_at, Walk.id)
    ).all()
    return WalkState(
        temper=Temper.model_validate(pet) if pet.walk_greeting else None,
        walks=_read(db, user_id, walks),
        left_walks=_read_left_walks(db, user_id),
    )


def save_temper(db: Session, user_id: UUID, data: TemperInput) -> WalkState:
    pet = _my_pet(db, user_id, data.pet_id)
    for key, value in data.model_dump(exclude={"pet_id"}).items():
        setattr(pet, key, value)
    db.commit()
    return get_state(db, user_id, data.pet_id)


def open_walk(db: Session, user_id: UUID, data: OpenInput) -> WalkState:
    _lock_user(db, user_id)
    pet = _my_pet(db, user_id, data.pet_id)
    if saved := db.get(Walk, data.walk_id):  # 답을 못 받아 다시 보낸 요청
        if saved.host_user_id != user_id:
            raise HTTPException(409, "모임을 열지 못했어요. 다시 열어 주세요.")
        return get_state(db, user_id, data.pet_id)

    today = datetime.combine(now().astimezone(KST), time(), KST)
    if not now() < data.starts_at < today + timedelta(days=LAST_DAY + 1):
        raise HTTPException(409, "시작 시간을 다시 골라 주세요.")
    unfinished = select(Walk.id).where(
        Walk.host_user_id == user_id, Walk.cancelled_at.is_(None), ENDS_AT > now()
    )
    if db.scalar(unfinished.limit(1)):
        raise HTTPException(409, "끝나지 않은 모임이 있어요.")
    walk = Walk(
        id=data.walk_id,
        host_user_id=user_id,
        **data.model_dump(exclude={"walk_id", "pet_id", "is_adult"}),
    )
    _check(db, user_id, walk, pet)
    db.add(walk)
    db.flush()
    _add_member(db, walk, pet)
    db.commit()
    return get_state(db, user_id, data.pet_id)


def join(db: Session, user_id: UUID, walk_id: UUID, data: JoinInput) -> WalkState:
    _lock_user(db, user_id)
    walk = lock_walk(db, walk_id)
    pet = _my_pet(db, user_id, data.pet_id)
    if find_member(db, walk_id, user_id):  # 답을 못 받아 다시 보낸 요청
        return get_state(db, user_id, data.pet_id)
    # 차단 때문에 숨긴 모임은 없는 모임과 똑같이 답한다
    if db.scalar(select(Walk.id).where(Walk.id == walk_id, _has_blocked(user_id))):
        raise not_found()
    _check_not_started(walk)
    _check(db, user_id, walk, pet)
    active = select(func.count()).where(
        WalkMember.walk_id == walk_id, WalkMember.cancelled_at.is_(None)
    )
    if db.scalar(active) >= walk.capacity:
        raise HTTPException(409, "자리가 다 찼어요.")
    member = _add_member(db, walk, pet)
    _notify_host(db, walk, member, "walk_joined", "산책 모임에 참가해요.")
    db.commit()
    return get_state(db, user_id, data.pet_id)


def leave(db: Session, user_id: UUID, walk_id: UUID) -> WalkState:
    walk = lock_walk(db, walk_id)
    member = find_member(db, walk_id, user_id, is_active=False)
    if member is None or walk.host_user_id == user_id:
        raise not_found()
    if member.cancelled_at is None:
        _check_not_started(walk)
        member.cancelled_at = now()
        _notify_host(db, walk, member, "walk_left", "산책 모임 참가를 취소했어요.")
        db.commit()
    return get_state(db, user_id, member.pet_id)


def cancel(db: Session, user_id: UUID, walk_id: UUID) -> WalkState:
    walk = lock_walk(db, walk_id)
    if walk.host_user_id != user_id:
        raise not_found()
    if walk.cancelled_at is None:
        _check_not_started(walk)
        walk.cancelled_at = now()
        day = walk.starts_at.astimezone(KST)
        message = f"{day.month}월 {day.day}일 산책 모임이 취소됐어요."
        _notify_guests(db, walk, "walk_cancelled", walk_id, message)
        db.commit()
    return get_state(db, user_id, find_member(db, walk_id, user_id).pet_id)


def send_notice(db: Session, user_id: UUID, walk_id: UUID, data: NoticeInput) -> WalkState:
    walk = lock_walk(db, walk_id)
    if walk.host_user_id != user_id:
        raise not_found()
    saved = db.get(WalkNotice, data.notice_id)
    if saved and saved.walk_id != walk_id:
        raise HTTPException(409, "공지를 보내지 못했어요. 다시 보내 주세요.")
    if saved is None:  # 저장돼 있으면 답을 못 받아 다시 보낸 요청
        if walk.cancelled_at or walk.starts_at + timedelta(minutes=walk.minutes) <= now():
            raise HTTPException(409, "이미 끝났거나 취소된 모임이에요.")
        sent = select(func.count()).where(WalkNotice.walk_id == walk_id)
        if db.scalar(sent) >= MAX_NOTICES:
            raise HTTPException(409, f"공지는 {MAX_NOTICES}개까지 보낼 수 있어요.")
        db.add(WalkNotice(id=data.notice_id, walk_id=walk_id, body=data.body, created_at=now()))
        message = "산책 모임에 새 공지가 있어요."
        _notify_guests(db, walk, "walk_notice", data.notice_id, message)
        db.commit()
    return get_state(db, user_id, find_member(db, walk_id, user_id).pet_id)


def _read(db: Session, user_id: UUID, walks: list[Walk]) -> list[WalkRead]:
    rows = db.execute(
        select(WalkMember, Pet.walk_greeting)
        .join(Pet, Pet.id == WalkMember.pet_id)
        .where(
            WalkMember.walk_id.in_([walk.id for walk in walks]), WalkMember.cancelled_at.is_(None)
        )
        .order_by(WalkMember.created_at, WalkMember.id)
    ).all()
    # 3D 번호를 알면 누구나 파일을 받으므로, 내가 확정됐고 끝나지 않은 모임의 강아지만 넣는다
    open_ids = {walk.id for walk in walks if _is_open(walk)} & {
        member.walk_id for member, _ in rows if member.user_id == user_id
    }
    left = _read_left(db, user_id, [member for member, _ in rows])
    dogs = read_dogs(
        db,
        {member.pet_id for member in [*left, *(member for member, _ in rows)]},
        model_pet_ids={member.pet_id for member, _ in rows if member.walk_id in open_ids},
    )
    notices = db.scalars(
        select(WalkNotice)
        .where(WalkNotice.walk_id.in_([m.walk_id for m, _ in rows if m.user_id == user_id]))
        .order_by(WalkNotice.created_at.desc(), WalkNotice.id)
    ).all()
    friend = _friend_reader(db, user_id, dogs)
    result = []
    for walk in walks:
        joined = [(member, greeting) for member, greeting in rows if member.walk_id == walk.id]
        others = [
            MemberRead(
                **friend(member).model_dump(),
                weight_band_kg=dogs[member.pet_id].weight_band_kg,
                walk_greeting=greeting,
                is_host=member.user_id == walk.host_user_id,
                # 다른 열린 모임에서 만난 강아지여도, 이 모임이 끝났으면 넣지 않는다
                custom_model_id=dogs[member.pet_id].custom_model_id
                if walk.id in open_ids
                else None,
            )
            for member, greeting in joined
            if member.user_id != user_id
        ]
        is_mine = len(others) < len(joined)
        result.append(
            WalkRead(
                walk_id=walk.id,
                status="cancelled" if walk.cancelled_at else "open" if _is_open(walk) else "ended",
                role=None if not is_mine else "host" if walk.host_user_id == user_id else "guest",
                starts_at=walk.starts_at,
                pace=walk.pace,
                minutes=walk.minutes,
                capacity=walk.capacity,
                weight_limit=walk.weight_limit,
                allows_reactive=walk.allows_reactive,
                dogs=[
                    dog.model_dump(include={"weight_band_kg", "walk_greeting"}) for dog in others
                ],
                confirmed=ConfirmedRead(
                    meeting_spot=walk.meeting_spot,
                    members=others,
                    left_members=[friend(member) for member in left if member.walk_id == walk.id],
                    notices=[
                        NoticeRead(notice_id=one.id, body=one.body, created_at=one.created_at)
                        for one in notices
                        if one.walk_id == walk.id
                    ],
                )
                if is_mine
                else None,
            )
        )
    return result


def _read_left(db: Session, user_id: UUID, active: list[WalkMember]) -> list[WalkMember]:
    """내가 확정된 모임에서 나와 함께 있다가 참가를 취소한 사람. 다시 신청한 사람은 뺀다."""
    joined_at = {one.walk_id: one.created_at for one in active if one.user_id == user_id}
    here = {(member.walk_id, member.user_id) for member in active}
    rows = db.scalars(
        select(WalkMember)
        .where(WalkMember.walk_id.in_(joined_at), WalkMember.cancelled_at.is_not(None))
        .order_by(WalkMember.cancelled_at.desc(), WalkMember.id)
    )
    latest: dict[tuple[UUID, UUID], WalkMember] = {}  # 여러 번 취소했으면 마지막 것 하나만
    for member in rows:
        key = (member.walk_id, member.user_id)
        if key not in here and member.cancelled_at > joined_at[member.walk_id]:
            latest.setdefault(key, member)
    return list(latest.values())


def _read_left_walks(db: Session, user_id: UUID) -> list[LeftWalkRead]:
    """내가 참가를 취소한 모임과 그때 함께 있던 사람. 나간 뒤에도 신고할 수 있게 보낸다."""
    mine = aliased(WalkMember)
    rows = db.execute(
        select(Walk, WalkMember)
        .join(WalkMember, WalkMember.walk_id == Walk.id)
        .join(mine, and_(mine.walk_id == Walk.id, mine.user_id == user_id))
        .where(
            ~_joined(user_id),
            func.coalesce(Walk.cancelled_at, ENDS_AT) > now() - KEEP,
            WalkMember.user_id != user_id,
            WalkMember.created_at < mine.cancelled_at,
            or_(WalkMember.cancelled_at.is_(None), WalkMember.cancelled_at > mine.created_at),
        )
        .order_by(Walk.starts_at, Walk.id, WalkMember.created_at, WalkMember.id)
    ).all()
    friend = _friend_reader(db, user_id, read_dogs(db, {member.pet_id for _, member in rows}))
    walks: dict[UUID, LeftWalkRead] = {}
    seen = set()  # 나갔다가 다시 온 사람은 한 번만
    for walk, member in rows:
        left = walks.setdefault(
            walk.id, LeftWalkRead(walk_id=walk.id, starts_at=walk.starts_at, friends=[])
        )
        if (walk.id, member.user_id) not in seen:
            seen.add((walk.id, member.user_id))
            left.friends.append(friend(member))
    return list(walks.values())


def _friend_reader(
    db: Session, user_id: UUID, dogs: dict[UUID, DogRead]
) -> Callable[[WalkMember], FriendRead]:
    """참가자에 내가 차단하고 신고했는지를 더하는 함수를 만든다."""
    blocked = set(
        db.scalars(select(UserBlock.blocked_user_id).where(UserBlock.blocker_user_id == user_id))
    )
    reported = {
        (walk_id, reported_id)
        for walk_id, reported_id in db.execute(
            select(WalkReport.evidence["walk_id"].astext, WalkReport.reported_user_id).where(
                WalkReport.reporter_user_id == user_id
            )
        )
    }
    return lambda member: FriendRead(
        member_id=member.id,
        name=dogs[member.pet_id].name,
        image_url=dogs[member.pet_id].image_url,
        is_blocked=member.user_id in blocked,
        is_reported=(str(member.walk_id), member.user_id) in reported,
    )


@dataclass(frozen=True)
class Seat:
    """들판에 들어갈 수 있는 참가자."""

    member_id: UUID
    listeners: frozenset[UUID]  # 내 채팅을 받을 참가자. 서로 차단한 사이면 뺀다
    members: frozenset[UUID]  # 지금 확정된 모든 참가자


def find_seat(db: Session, user_id: UUID, walk_id: UUID) -> Seat | None:
    """끝나지 않은 모임에 확정된 사람만 들판에서 실시간으로 만난다. 아니면 None."""
    walk = db.get(Walk, walk_id)
    if walk is None or not _is_open(walk):
        return None
    member = find_member(db, walk_id, user_id)
    if member is None:
        return None
    members = db.execute(
        select(WalkMember.id, UserBlock.blocker_user_id.is_not(None))
        .outerjoin(UserBlock, _is_block_between(user_id, WalkMember.user_id))
        .where(WalkMember.walk_id == walk_id, WalkMember.cancelled_at.is_(None))
    ).all()
    return Seat(
        member_id=member.id,
        listeners=frozenset(member_id for member_id, is_blocked in members if not is_blocked),
        members=frozenset(member_id for member_id, _ in members),
    )


def find_my_walk(db: Session, user_id: UUID, pet_id: UUID, walk_id: UUID) -> Walk | None:
    """이 강아지로 참가가 확정됐고 아직 끝나지 않은 모임. 아니면 None."""
    walk = db.get(Walk, walk_id)
    if walk is None or not _is_open(walk):
        return None
    member = find_member(db, walk_id, user_id)
    return walk if member and member.pet_id == pet_id else None


def _is_open(walk: Walk) -> bool:
    return not walk.cancelled_at and walk.starts_at + timedelta(minutes=walk.minutes) > now()


def _joined(user_id: UUID) -> ColumnElement[bool]:
    return (
        select(WalkMember.id)
        .where(
            WalkMember.walk_id == Walk.id,
            WalkMember.user_id == user_id,
            WalkMember.cancelled_at.is_(None),
        )
        .correlate(Walk)  # 바깥에서 참가를 함께 조회해도 섞이지 않게 한다
        .exists()
    )


def _has_blocked(user_id: UUID) -> ColumnElement[bool]:
    """나를 차단했거나 내가 차단한 사람이 참가하는 모임인지."""
    return (
        select(WalkMember.id)
        .join(UserBlock, _is_block_between(user_id, WalkMember.user_id))
        .where(WalkMember.walk_id == Walk.id, WalkMember.cancelled_at.is_(None))
        .exists()
    )


def _is_block_between(user_id: UUID, other: ColumnElement[UUID]) -> ColumnElement[bool]:
    return or_(
        and_(UserBlock.blocker_user_id == user_id, UserBlock.blocked_user_id == other),
        and_(UserBlock.blocker_user_id == other, UserBlock.blocked_user_id == user_id),
    )


def _lock_user(db: Session, user_id: UUID) -> None:
    """한 사람이 동시에 여러 모임을 열거나 신청해도 하나씩 처리한다.

    key_share가 없으면 서로의 모임에 동시에 신청한 두 사람이 상대의 알림을 저장하다 멈춘다.
    """
    db.execute(select(User.id).where(User.id == user_id).with_for_update(key_share=True))


def lock_walk(db: Session, walk_id: UUID) -> Walk:
    walk = db.get(Walk, walk_id, with_for_update=True)
    if walk is None:
        raise not_found()
    return walk


def not_found() -> HTTPException:
    return HTTPException(404, "모임을 찾을 수 없어요.")


def _my_pet(db: Session, user_id: UUID, pet_id: UUID) -> Pet:
    pet = db.scalar(select(Pet).where(Pet.id == pet_id, Pet.user_id == user_id))
    if pet is None:
        raise HTTPException(404, "강아지를 찾을 수 없습니다.")
    return pet


def find_member(
    db: Session, walk_id: UUID, user_id: UUID, *, is_active: bool = True
) -> WalkMember | None:
    """is_active가 False면 취소한 참가도 찾는다. 참가 중인 것, 최근에 취소한 것 차례로 고른다."""
    query = select(WalkMember).where(WalkMember.walk_id == walk_id, WalkMember.user_id == user_id)
    if is_active:
        query = query.where(WalkMember.cancelled_at.is_(None))
    return db.scalar(query.order_by(WalkMember.cancelled_at.desc().nulls_first()).limit(1))


def _check_not_started(walk: Walk) -> None:
    if walk.cancelled_at or walk.starts_at <= now():
        raise HTTPException(409, "이미 시작했거나 취소된 모임이에요.")


def _check(db: Session, user_id: UUID, walk: Walk, pet: Pet) -> None:
    """모임장과 참가자가 함께 지키는 조건: 성향 입력, 겹치지 않는 시간, 체중, 입질과 달려듦."""
    if pet.walk_greeting is None:
        raise HTTPException(409, "산책 성향을 먼저 알려 주세요.")
    overlapping = select(Walk.id).where(
        _joined(user_id),
        Walk.cancelled_at.is_(None),
        Walk.starts_at < walk.starts_at + timedelta(minutes=walk.minutes),
        ENDS_AT > walk.starts_at,
    )
    if db.scalar(overlapping.limit(1)):
        raise HTTPException(409, "같은 시간에 참가하는 모임이 있어요.")
    if walk.weight_limit != "any" and pet.weight_kg is None:
        raise HTTPException(409, "몸무게를 먼저 등록해 주세요.")
    fits = {
        "any": lambda kg: True,
        "up_to_5": lambda kg: kg <= 5,
        "up_to_10": lambda kg: kg <= 10,
        "from_10": lambda kg: kg >= 10,
    }[walk.weight_limit](pet.weight_kg)
    is_reactive = pet.walk_bite == "yes" or pet.walk_greeting == "reactive"
    if not fits or (is_reactive and not walk.allows_reactive):
        raise HTTPException(409, "우리 아이와 조건이 맞지 않는 모임이에요.")


def _add_member(db: Session, walk: Walk, pet: Pet) -> WalkMember:
    member = WalkMember(
        walk_id=walk.id, user_id=pet.user_id, pet_id=pet.id, adult_confirmed_at=now()
    )
    db.add(member)
    db.flush()
    return member


def _notify_host(db: Session, walk: Walk, member: WalkMember, type: str, message: str) -> None:
    create_notification(
        db,
        user_id=walk.host_user_id,
        event_key=f"{type}:{member.id}",
        type=type,
        message=f"{db.get_one(Pet, member.pet_id).name} 보호자가 {message}",
        link=_link(walk.id),
    )


def _notify_guests(db: Session, walk: Walk, type: str, event_id: UUID, message: str) -> None:
    """모임장을 뺀 지금의 참가자 모두에게 알린다."""
    guests = select(WalkMember.user_id).where(
        WalkMember.walk_id == walk.id,
        WalkMember.user_id != walk.host_user_id,
        WalkMember.cancelled_at.is_(None),
    )
    for guest_id in db.scalars(guests).all():
        create_notification(
            db,
            user_id=guest_id,
            event_key=f"{type}:{event_id}",
            type=type,
            message=message,
            link=_link(walk.id),
        )


def _link(walk_id: UUID) -> str:
    return f"/walk?view=field&walkId={walk_id}"
