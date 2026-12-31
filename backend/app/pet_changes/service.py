import logging
from datetime import UTC, date, datetime, timedelta
from uuid import UUID, uuid4

from fastapi import HTTPException
from sqlalchemy import ColumnElement, and_, delete, or_, select
from sqlalchemy.exc import SQLAlchemyError
from sqlalchemy.orm import Session

from app.pet_changes.models import PetChange
from app.pet_changes.schemas import (
    ChangeInput,
    ChangeKind,
    ChangeRead,
    ChangesRead,
    FollowUpRead,
    Measurement,
    SaveInput,
    SaveItem,
    SaveResult,
    VoidInput,
)
from app.pets import service as pets
from app.pets.models import Pet
from app.pets.schemas import Allergy, PetRead, PetUpdate
from app.products.ingredients import normalize_name

logger = logging.getLogger(__name__)
WEIGHT_CHANGES = ("weight_loss", "weight_gain")
FOLLOW_UP_DAYS = 14  # 저장한 몸무게 변화를 다시 물을 때까지의 기간
UNSAVED_DAYS = 1  # 저장하지 않은 값을 갖고 있는 기간


def effective_pet(
    db: Session, user_id: UUID, pet_id: UUID, session_id: UUID | None
) -> PetRead:
    """저장된 프로필에 이 대화에서 말한 변화를 겹친 강아지. 대화 중의 판정은 모두 이것을 쓴다.

    실패하면 저장된 프로필로 대신하지 않는다. 방금 말한 알레르기를 놓칠 수 있다.
    """
    pet = pets.get_pet(db, user_id, pet_id)
    if session_id is None:
        return pet
    rows = [row for row in _live(db, pet_id, session_id) if row.saved_at is None]
    return apply_changes(db, pet, rows)


def apply_changes(
    db: Session, pet: PetRead, rows: list[PetChange] | list[ChangeInput],
) -> PetRead:
    """대화 저장 전 이번 발화의 판정에도 카드와 같은 규칙을 적용한다."""
    measures = {row.kind: row.value for row in rows if row.value is not None}
    names = [row.name for row in rows if row.name is not None]
    if names:
        # 저장된 원료에 더하기만 한다
        found = {allergy.code or normalize_name(allergy.name): allergy for allergy in pet.allergies}
        for item in pets.with_codes(db, [{"code": None, "name": name} for name in names]):
            found.setdefault(item["code"] or normalize_name(item["name"]), Allergy(**item))
        measures |= {"allergy_status": "has", "allergies": list(found.values())}
    elif pet.allergy_status == "unknown" and any(_kind(row) == "no_allergy" for row in rows):
        measures["allergy_status"] = "none"
    return pet.model_copy(update=measures)


def read_changes(
    db: Session, user_id: UUID, pet_id: UUID, session_id: UUID | None
) -> ChangesRead:
    """이 대화에서 말한 변화와, 전에 저장한 변화."""
    pet = pets.get_pet(db, user_id, pet_id)
    rows = _live(db, pet_id, session_id)
    changes = [_read(row, pet) for row in rows]
    return ChangesRead(changes=changes, remeasure=required_measurements(changes))


def find_follow_up(db: Session, user_id: UUID, pet_id: UUID) -> FollowUpRead | None:
    """다시 물어볼 때가 된 가장 최근의 몸무게 변화. 그 뒤에 잰 몸무게를 저장했으면 묻지 않는다."""
    pets.get_pet(db, user_id, pet_id)
    today = datetime.now(pets.KST).date()
    rows = _live(db, pet_id, None)  # 대화 번호가 없으면 저장한 것만 나온다
    due = [
        row for row in rows
        if row.kind in WEIGHT_CHANGES and (today - _when(row)[0]).days >= FOLLOW_UP_DAYS
    ]
    if not due:
        return None
    last = max(due, key=_when)
    # 언제 쟀는지 모르면 변화 뒤에 쟀다고 볼 수 없다
    weighed = [_when(row) for row in rows if row.kind == "weight_kg" and row.happened_on]
    if weighed and max(weighed) > _when(last):
        return None
    said_on = _when(last)[0]
    return FollowUpRead(
        change_id=last.id, kind=last.kind, said_on=said_on, days=(today - said_on).days
    )


def add_change(db: Session, user_id: UUID, pet_id: UUID, data: ChangeInput) -> ChangesRead:
    """이 대화의 판정에 바로 적용한다. 프로필에는 저장하지 않는다."""
    record_chat_changes(db, user_id, pet_id, data.session_id, [data])
    return read_changes(db, user_id, pet_id, data.session_id)


def record_chat_changes(
    db: Session, user_id: UUID, pet_id: UUID, session_id: UUID,
    changes: list[ChangeInput], *, branch_from: UUID | None = None,
) -> None:
    """한 턴의 변화를 함께 기록한다. 분기 시 원본의 저장 전 값과 측정 순서를 보존한다."""
    _lock(db, user_id, pet_id)
    if branch_from and branch_from != session_id:
        for row in _live(db, pet_id, branch_from):
            if row.saved_at is None:
                db.add(PetChange(
                    pet_id=pet_id, session_id=session_id, kind=row.kind, value=row.value,
                    name=row.name, quote=row.quote, happened_on=row.happened_on,
                    created_at=row.created_at,
                ))
        db.flush()
    for data in changes:
        if data.session_id != session_id:
            raise ValueError("대화 번호가 다릅니다.")
        if data.kind == "no_allergy" and effective_pet(
            db, user_id, pet_id, session_id
        ).allergies:
            continue  # "없다"는 말로 이미 아는 알레르기를 풀지 않는다
        _add_change(db, pet_id, data)
        db.flush()
    db.commit()


def _add_change(db: Session, pet_id: UUID, data: ChangeInput) -> None:
    if data.happened_on and data.happened_on > datetime.now(pets.KST).date():
        raise HTTPException(422, "날짜는 오늘보다 뒤일 수 없습니다.")
    now = datetime.now(UTC)
    db.execute(
        delete(PetChange).where(
            PetChange.pet_id == pet_id,
            PetChange.session_id != data.session_id,
            PetChange.saved_at.is_(None),
            PetChange.created_at < now - timedelta(days=UNSAVED_DAYS),
        )
    )
    # 카드에서 40을 41로 고치면 저장하기 전의 40은 더 쓰지 않는다
    for row in _live(db, pet_id, data.session_id):
        is_replaced = row.saved_at is None and _key(row) == _key(data)
        if is_replaced or (data.kind == "allergy" and _kind(row) == "no_allergy"):
            row.voided_at = now
    values = data.model_dump()
    if data.kind == "no_allergy":
        values["kind"] = "allergy"
    db.add(PetChange(pet_id=pet_id, **values))


def save_changes(db: Session, user_id: UUID, pet_id: UUID, data: SaveInput) -> list[SaveResult]:
    """항목마다 따로 저장한다. 실패한 항목은 이 대화의 판정에 그대로 남는다."""
    pets.get_pet(db, user_id, pet_id)
    results = []
    for item in data.changes:
        message = None
        try:
            _save(db, user_id, pet_id, data.session_id, item)
        except HTTPException as error:
            db.rollback()
            message = str(error.detail)
        except SQLAlchemyError:
            db.rollback()
            logger.exception("강아지 변화를 저장하지 못했습니다: %s", item.change_id)
            message = "저장하지 못했어요. 잠시 후 다시 시도해 주세요."
        results.append(
            SaveResult(
                change_id=item.change_id, status="failed" if message else "saved", message=message
            )
        )
    return results


def void_change(
    db: Session, user_id: UUID, pet_id: UUID, change_id: UUID, data: VoidInput
) -> ChangesRead:
    """잘못 말한 변화 하나만 무효로 한다."""
    _lock(db, user_id, pet_id)
    row = _find(db, pet_id, data.session_id, change_id)
    if row.kind == "allergy":
        if row.saved_at is not None:
            raise HTTPException(409, "저장한 알레르기는 프로필 화면에서 지워 주세요.")
        if row.name is not None and not data.release_allergy:
            raise HTTPException(409, "알레르기 제한을 풀려면 보호자의 확인이 필요합니다.")
    elif row.saved_at is not None and row.value is not None:
        # 기록만 무효로 하면 틀린 값이 프로필에 남는다
        if getattr(pets.get_pet(db, user_id, pet_id), row.kind) == row.value:
            raise HTTPException(
                409, "프로필에 아직 이 값이 있어요. 새로 잰 값을 먼저 저장해 주세요."
            )
    row.voided_at = datetime.now(UTC)
    db.commit()
    return read_changes(db, user_id, pet_id, data.session_id)


def edit_profile(db: Session, user_id: UUID, pet_id: UUID, data: PetUpdate) -> PetRead:
    """프로필 화면에서 고친다. 체중이 달라진 뒤 가슴둘레를 바꾸면 오늘 잰 것으로 적는다."""
    _lock(db, user_id, pet_id)
    chest = data.chest_cm
    has_weight_change = select(PetChange.id).where(
        PetChange.pet_id == pet_id, PetChange.kind.in_(WEIGHT_CHANGES),
        PetChange.voided_at.is_(None),
    ).limit(1)
    if (
        chest is not None
        and chest != pets.get_pet(db, user_id, pet_id).chest_cm
        and db.scalar(has_weight_change)
    ):
        now = datetime.now(UTC)
        # 대화에서 말한 것이 아니어서 어느 대화와도 겹치지 않는 번호를 쓴다
        db.add(PetChange(
            pet_id=pet_id, session_id=uuid4(), kind="chest_cm", value=chest,
            quote="프로필 화면에서 고침", happened_on=now.astimezone(pets.KST).date(), saved_at=now,
        ))
    # 프로필과 함께 commit된다
    return pets.update_pet(db, user_id, pet_id, data)


def _save(db: Session, user_id: UUID, pet_id: UUID, session_id: UUID, item: SaveItem) -> None:
    _lock(db, user_id, pet_id)
    row = _find(db, pet_id, session_id, item.change_id)
    if row.saved_at is not None:  # 응답을 못 받아 다시 보냈다
        return
    # 아래 프로필 저장이 commit할 때 함께 저장된다
    row.saved_at = datetime.now(UTC)
    if row.name is not None:
        pets.add_allergy(db, user_id, pet_id, Allergy(name=row.name))
    elif row.value is not None:
        if getattr(pets.get_pet(db, user_id, pet_id), row.kind) != item.before:
            raise HTTPException(409, "그 사이 프로필이 바뀌었어요. 지금 값을 확인해 주세요.")
        pets.update_pet(db, user_id, pet_id, PetUpdate.model_validate({row.kind: row.value}))
    elif _kind(row) == "no_allergy":  # 그 사이 원료가 저장됐으면 update_pet이 거절한다
        pets.update_pet(db, user_id, pet_id, PetUpdate(allergy_status="none"))
    else:
        db.commit()


def _lock(db: Session, user_id: UUID, pet_id: UUID) -> None:
    """내 강아지인지 확인하고, 같은 강아지의 변화를 동시에 고치지 못하게 한다."""
    pets.get_pet(db, user_id, pet_id)
    db.execute(select(Pet.id).where(Pet.id == pet_id).with_for_update())


def _visible(session_id: UUID | None) -> ColumnElement[bool]:
    return and_(
        PetChange.voided_at.is_(None),
        or_(PetChange.session_id == session_id, PetChange.saved_at.is_not(None)),
    )


def _live(db: Session, pet_id: UUID, session_id: UUID | None) -> list[PetChange]:
    query = select(PetChange).where(PetChange.pet_id == pet_id, _visible(session_id))
    return list(db.scalars(query.order_by(PetChange.created_at, PetChange.id)))


def _find(db: Session, pet_id: UUID, session_id: UUID, change_id: UUID) -> PetChange:
    row = db.scalar(
        select(PetChange).where(
            PetChange.id == change_id, PetChange.pet_id == pet_id, _visible(session_id)
        )
    )
    if row is None:
        raise HTTPException(404, "변화를 찾을 수 없습니다. 최신 내용을 확인해 주세요.")
    return row


def _kind(change: PetChange | ChangeInput) -> ChangeKind:
    """표에는 no_allergy가 없어 이름 없는 allergy로 적는다."""
    return "no_allergy" if change.kind == "allergy" and change.name is None else change.kind


def _key(change: PetChange | ChangeInput) -> tuple[str, str | None]:
    return _kind(change), change.name and normalize_name(change.name)


def _when(row: PetChange | ChangeRead) -> tuple[date, datetime]:
    """잰 날이나 변화를 본 날. 모르면 말한 날로 본다. 같은 날이면 나중에 말한 것이 뒤다."""
    return row.happened_on or row.created_at.astimezone(pets.KST).date(), row.created_at


def required_measurements(
    changes: list[ChangeRead], pending: list[ChangeInput] | None = None,
) -> list[Measurement]:
    """체중이 달라진 뒤에 잰 기록이 없으면 가슴둘레를 다시 재야 한다. 치수를 추정하지는 않는다.

    같은 날이면 말한 순서와 관계없이 새로 잰 것으로 본다. 재고 나서 체중 변화를 말할 수도 있다.
    """
    # _add_change와 같이 같은 종류의 미저장 기록은 마지막 입력으로 교체한다.
    latest = {c.kind: c for c in pending or ()}
    rows = [c for c in changes if c.is_saved or c.kind not in latest]
    changed = [_when(row)[0] for row in rows if row.kind in WEIGHT_CHANGES]
    changed.extend(c.happened_on or datetime.now(pets.KST).date()
                   for c in latest.values() if c.kind in WEIGHT_CHANGES)
    # 언제 쟀는지 모르면 체중이 달라진 뒤에 쟀다고 볼 수 없다
    measured = [row.happened_on for row in [*rows, *latest.values()]
                if row.kind == "chest_cm" and row.happened_on]
    if changed and (not measured or max(changed) > max(measured)):
        return ["chest_cm"]
    return []


def _read(row: PetChange, pet: PetRead) -> ChangeRead:
    is_saved = row.saved_at is not None
    return ChangeRead(
        change_id=row.id,
        session_id=row.session_id,
        kind=_kind(row),
        before=None if is_saved or row.value is None else getattr(pet, row.kind),
        value=row.value,
        name=row.name,
        quote=row.quote,
        happened_on=row.happened_on,
        created_at=row.created_at,
        is_saved=is_saved,
    )
