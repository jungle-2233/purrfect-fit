"""누구를 만날 수 있는지 가리고 상대를 뽑는다. 저장(commit)은 부르는 쪽이 한다."""

from collections.abc import Collection
from datetime import UTC, datetime, timedelta
from decimal import Decimal
from uuid import UUID

from sqlalchemy import ColumnElement, Numeric, Row, and_, cast, false, func, or_, select
from sqlalchemy.dialects.postgresql import distinct_on
from sqlalchemy.orm import Session, aliased

from app.core.config import settings
from app.penpals.models import Penpal, PenpalMember, UserBlock
from app.pets.models import Pet, PetImage

REDRAWS = 3
MAX_OPEN = 3  # 펜팔 자리 수. 받은 첫 편지도 따로 이만큼 쌓인다
KEEP = timedelta(days=30)  # 끝난 펜팔을 볼 수 있는 기간이자 같은 상대를 다시 만나기까지의 기간
ROUND = timedelta(days=1)

# (Pet, 견종이 같은지, 몸무게가 비슷한지)
Candidate = Row[tuple[Pet, bool, bool]]


def now() -> datetime:
    return datetime.now(UTC)


def is_waiting() -> ColumnElement[bool]:
    """기한이 지난 편지는 정리 작업이 아직 안 돌았어도 끝난 것으로 본다."""
    return and_(Penpal.status == "waiting", Penpal.reply_due_at > now())


def is_open() -> ColumnElement[bool]:
    return or_(Penpal.status == "active", is_waiting())


def lock_members(db: Session, *user_ids: UUID) -> dict[UUID, PenpalMember]:
    """번호 순서로 잠가 서로 기다리다 멈추지 않게 하고, 잠근 뒤의 값을 돌려준다."""
    rows = db.scalars(
        select(PenpalMember)
        .where(PenpalMember.user_id.in_(user_ids))
        .order_by(PenpalMember.user_id)
        .with_for_update()
        .execution_options(populate_existing=True)
    )
    return {row.user_id: row for row in rows}


def first_pet(db: Session, user_id: UUID) -> Pet | None:
    """개개팅에는 먼저 등록한 강아지 한 마리로 참여한다."""
    query = select(Pet).where(Pet.user_id == user_id).order_by(Pet.created_at, Pet.id)
    return db.scalar(query.limit(1))


def needs_photo(db: Session, user_id: UUID, pet_id: UUID) -> bool:
    """이 강아지로 참여 중이거나 끝나지 않은 펜팔이 있어 사진이 한 장은 있어야 하는지."""
    is_on = select(PenpalMember.is_on).where(PenpalMember.user_id == user_id)
    if db.scalar(is_on) and first_pet(db, user_id).id == pet_id:
        return True
    open_penpal = select(Penpal.id).where(
        is_open(), or_(Penpal.sender_pet_id == pet_id, Penpal.receiver_pet_id == pet_id)
    )
    return db.scalar(open_penpal.limit(1)) is not None


def find_drawn(db: Session, me: PenpalMember) -> Candidate | None:
    """지금 보이는 상대. 뽑은 지 하루가 지났거나 더는 만날 수 없으면 None."""
    if not me.is_on or not me.drawn_pet_ids or _is_round_over(me):
        return None
    return find_candidate(db, me.user_id, UUID(me.drawn_pet_ids[-1]))


def _is_round_over(me: PenpalMember) -> bool:
    return me.draw_started_at is not None and me.draw_started_at <= now() - ROUND


def find_candidate(db: Session, user_id: UUID, pet_id: UUID) -> Candidate | None:
    """그 강아지를 지금도 만날 수 있으면 돌려준다."""
    mine = first_pet(db, user_id)
    if mine is None:
        return None
    return _pick(db, mine, allow_silent=settings.penpal_trial, only=pet_id)


def refill(db: Session, me: PenpalMember) -> Candidate | None:
    """보이는 상대가 없으면 새로 뽑는다. 다시 뽑기 횟수는 줄지 않는다. me는 잠겨 있어야 한다."""
    if not me.is_on:
        return None
    if _is_round_over(me):
        clear_round(me)
    if found := find_drawn(db, me):
        return found
    seen = me.drawn_pet_ids[:-1]
    found = _draw(db, me.user_id, seen) or _draw(db, me.user_id, [])
    if found:
        _show(me, seen, found)
    return found


def redraw(db: Session, me: PenpalMember) -> bool:
    """이번에 보지 않은 다른 상대를 뽑는다. 없으면 그대로 두고 False. me는 잠겨 있어야 한다."""
    found = _draw(db, me.user_id, me.drawn_pet_ids)
    if found:
        _show(me, me.drawn_pet_ids, found)
    return found is not None


def redraws_left(me: PenpalMember) -> int:
    return REDRAWS if _is_round_over(me) else REDRAWS - max(len(me.drawn_pet_ids) - 1, 0)


def clear_round(me: PenpalMember) -> None:
    me.drawn_pet_ids, me.draw_started_at = [], None


def _show(me: PenpalMember, seen: list[str], found: Candidate) -> None:
    me.drawn_pet_ids = [*seen, str(found[0].id)]
    me.draw_started_at = me.draw_started_at or now()


def _draw(db: Session, user_id: UUID, seen: Collection[str]) -> Candidate | None:
    mine = first_pet(db, user_id)
    if mine is None:
        return None
    found = _pick(db, mine, seen=seen)
    if found is None and settings.penpal_trial:
        found = _pick(db, mine, seen=seen, allow_silent=True)
    return found


def _pick(
    db: Session,
    mine: Pet,
    *,
    seen: Collection[str] = (),
    allow_silent: bool = False,
    only: UUID | None = None,
) -> Candidate | None:
    """만날 수 있는 강아지 중 비슷한 아이를 먼저, 그 안에서는 아무나 하나 고른다.

    allow_silent는 답장이 없어 끝난 상대를 30일 전에도 넣을지다.
    """
    # shortcut: 부를 때마다 참여자 전체를 훑는다. 참여자가 수만 명이 되면 후보를 미리 줄인다
    firsts = (
        select(Pet)
        .ext(distinct_on(Pet.user_id))
        .order_by(Pet.user_id, Pet.created_at, Pet.id)
        .subquery()
    )
    dog = aliased(Pet, firsts)
    me, other = mine.user_id, dog.user_id

    received = (
        select(func.count())
        .select_from(Penpal)
        .where(Penpal.receiver_user_id == other, is_waiting())
        .scalar_subquery()
    )
    blocked = select(UserBlock.id).where(
        or_(
            and_(UserBlock.blocker_user_id == me, UserBlock.blocked_user_id == other),
            and_(UserBlock.blocker_user_id == other, UserBlock.blocked_user_id == me),
        )
    )
    ended_recently = func.coalesce(Penpal.ended_at, Penpal.reply_due_at) > now() - KEEP
    if allow_silent:
        ended_recently = and_(ended_recently, Penpal.end_reason != "no_reply")
    met = select(Penpal.id).where(
        or_(
            and_(Penpal.sender_user_id == me, Penpal.receiver_user_id == other),
            and_(Penpal.sender_user_id == other, Penpal.receiver_user_id == me),
        ),
        or_(is_open(), ended_recently),
    )

    # etc(기타)와 null끼리는 같은 견종으로 보지 않는다
    same_breed = false() if mine.breed in (None, "etc") else dog.breed == mine.breed
    near_weight = false()
    if mine.weight_kg is not None:
        weight = cast(Decimal(str(mine.weight_kg)), Numeric)
        near_weight = func.abs(dog.weight_kg - weight) <= 2
    same_breed, near_weight = (func.coalesce(x, false()) for x in (same_breed, near_weight))

    query = (
        select(dog, same_breed, near_weight)
        .join(PenpalMember, PenpalMember.user_id == other)
        .where(
            other != me,
            PenpalMember.is_on,
            select(PetImage.id).where(PetImage.pet_id == dog.id).exists(),
            received < MAX_OPEN,
            ~blocked.exists(),
            ~met.exists(),
            dog.id.not_in([UUID(pet_id) for pet_id in seen]),
        )
        .order_by(or_(same_breed, near_weight).desc(), func.random())
        .limit(1)
    )
    if only is not None:
        query = query.where(dog.id == only)
    return db.execute(query).first()
