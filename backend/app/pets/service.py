from collections import defaultdict
from datetime import datetime, timedelta, timezone
from typing import Any
from uuid import UUID

from fastapi import HTTPException
from sqlalchemy import delete, func, select
from sqlalchemy.orm import Session

from app.codes.ingredients import find_ingredient_codes
from app.codes.models import CommonCode
from app.core import storage
from app.core.config import settings
from app.core.images import Image
from app.penpals.matching import needs_photo
from app.pet_models.service import photo_locks
from app.pets.models import Pet, PetAllergy, PetImage
from app.pets.schemas import Allergy, Angle, PetCreate, PetImageRead, PetRead, PetUpdate
from app.products.ingredients import normalize_name
from app.users.models import User
from app.users.service import require_account_type

MAX_PETS = 3
KST = timezone(timedelta(hours=9))


def list_pets(db: Session, user_id: UUID) -> list[PetRead]:
    pets = db.scalars(select(Pet).where(Pet.user_id == user_id).order_by(Pet.created_at, Pet.id))
    return _read(db, list(pets))


def get_pet(db: Session, user_id: UUID, pet_id: UUID) -> PetRead:
    return _read(db, [_find(db, user_id, pet_id)])[0]


def create_pet(db: Session, user_id: UUID, data: PetCreate) -> PetRead:
    require_account_type(db, user_id, "buyer")
    # 동시에 등록해도 3마리를 넘지 않게 회원 줄을 잠그고 센다
    db.execute(select(User.id).where(User.id == user_id).with_for_update())
    count = db.scalar(select(func.count()).select_from(Pet).where(Pet.user_id == user_id))
    if count >= MAX_PETS:
        raise HTTPException(409, f"강아지는 {MAX_PETS}마리까지 등록할 수 있습니다.")
    return _save(db, Pet(user_id=user_id), data.model_dump(), [])


def update_pet(db: Session, user_id: UUID, pet_id: UUID, data: PetUpdate) -> PetRead:
    pet = _find(db, user_id, pet_id, lock=True)
    # exclude_unset은 안쪽 칸까지 빼므로 보낸 칸만 골라 통째로 꺼낸다
    values = data.model_dump(include=data.model_fields_set)
    if "preferences" in values:  # like만 보내면 dislike는 저장된 값을 그대로 둔다
        sent = data.preferences.model_dump(exclude_unset=True)
        values["preferences"] = values["preferences"] | pet.preferences | sent
    return _save(db, pet, values, _allergies(db, [pet])[pet.id])


def add_allergy(db: Session, user_id: UUID, pet_id: UUID, data: Allergy) -> PetRead:
    pet = _find(db, user_id, pet_id, lock=True)
    saved = _allergies(db, [pet])[pet.id]
    values = {"allergy_status": "has", "allergies": [*saved, data.model_dump()]}
    return _save(db, pet, values, saved)


def save_image(db: Session, user_id: UUID, pet_id: UUID, angle: Angle, image: Image) -> PetRead:
    _find(db, user_id, pet_id)
    _check_photo_lock(db, pet_id)
    db.commit()  # 파일을 저장하는 동안 DB 연결을 붙잡지 않는다
    key = storage.save_image(f"pets/{pet_id}", image)
    try:
        # 같은 방향을 동시에 올려도 한 장만 남게 강아지 줄을 잠근다
        pet = _find(db, user_id, pet_id, lock=True)
        _check_photo_lock(db, pet_id)
        old = _images(db, pet_id, angle)
        old_keys = [row.s3_key for row in old]
        is_main = any(row.is_main for row in old)
        for row in old:
            db.delete(row)
        db.add(PetImage(pet_id=pet_id, s3_key=key, angle=angle, is_main=is_main))
        db.commit()
    except Exception:
        storage.delete_image(key)
        raise
    for old_key in old_keys:
        storage.delete_image(old_key)
    return _read(db, [pet])[0]


def delete_image(db: Session, user_id: UUID, pet_id: UUID, angle: Angle) -> None:
    _find(db, user_id, pet_id, lock=True)
    rows = _images(db, pet_id, angle)
    if not rows:
        raise HTTPException(404, "사진을 찾을 수 없습니다.")
    _check_photo_lock(db, pet_id)
    other = select(PetImage.id).where(PetImage.pet_id == pet_id, PetImage.angle != angle)
    if db.scalar(other.limit(1)) is None and needs_photo(db, user_id, pet_id):
        raise HTTPException(
            409, "개개팅에 쓰는 사진이라 지울 수 없어요. 다른 사진으로 바꿔 주세요."
        )
    keys = [row.s3_key for row in rows]
    for row in rows:
        db.delete(row)
    db.commit()
    for key in keys:
        storage.delete_image(key)


def _check_photo_lock(db: Session, pet_id: UUID) -> None:
    until = photo_locks(db, [pet_id]).get(pet_id)
    if until is None:
        return
    when = until.astimezone(KST)
    raise HTTPException(
        409,
        f"사진은 {settings.photo_change_days}일에 한 번만 바꿀 수 있어요. "
        f"{when.month}월 {when.day}일 {when:%H:%M}부터 다시 바꿀 수 있어요.",
    )


def _images(db: Session, pet_id: UUID, angle: Angle) -> list[PetImage]:
    query = select(PetImage).where(PetImage.pet_id == pet_id, PetImage.angle == angle)
    return list(db.scalars(query))


def _find(db: Session, user_id: UUID, pet_id: UUID, lock: bool = False) -> Pet:
    query = select(Pet).where(Pet.id == pet_id, Pet.user_id == user_id)
    pet = db.scalar(query.with_for_update() if lock else query)
    if pet is None:  # 남의 강아지도 있는지 알 수 없게 똑같이 404로 답한다
        raise HTTPException(404, "강아지를 찾을 수 없습니다.")
    return pet


def _save(db: Session, pet: Pet, values: dict[str, Any], saved: list[dict[str, Any]]) -> PetRead:
    """values에 있는 값만 바꾼다. saved는 이미 저장된 알레르기다."""
    sent = values.pop("allergies", None)
    for key, value in values.items():
        setattr(pet, key, value)

    if pet.birth_date is None:
        pet.is_birth_date_estimated = False
    elif pet.birth_date > datetime.now(KST).date():
        raise HTTPException(422, "생일은 오늘보다 뒤일 수 없습니다.")

    if sent is None:
        sent = saved
        if saved and pet.allergy_status != "has":  # 지우면 되살릴 수 없어 지운다는 뜻을 따로 받는다
            names = ", ".join(item["name"] for item in saved)
            raise HTTPException(
                422, f"저장된 알레르기({names})를 지우려면 allergies에 빈 목록도 보내야 합니다."
            )
    else:
        sent = with_codes(db, sent)
    # 어긋난 값을 저장하면 간식 판정이 알레르기를 빠뜨릴 수 있다
    if (pet.allergy_status == "has") != bool(sent):
        raise HTTPException(422, "알레르기가 있을 때만 원료를 하나 이상 보내야 합니다.")

    if pet.breed is not None and db.get(CommonCode, ("BREED", pet.breed)) is None:
        raise HTTPException(422, f"BREED 공통코드에 없는 값입니다: {pet.breed}")

    db.add(pet)
    db.flush()
    if sent != saved:
        db.execute(delete(PetAllergy).where(PetAllergy.pet_id == pet.id))
        db.add_all(
            PetAllergy(pet_id=pet.id, ingredient_code=item["code"], raw_name=item["name"])
            for item in sent
        )
    db.commit()
    return _read(db, [pet])[0]


def with_codes(db: Session, allergies: list[dict[str, Any]]) -> list[dict[str, Any]]:
    """이름으로 원료 코드를 채우고, 같은 원료는 먼저 적은 것 하나만 남긴다."""
    codes = find_ingredient_codes(db, [item["name"] for item in allergies])
    found = {}
    for item in allergies:
        name = normalize_name(item["name"])
        code = codes.get(name)
        if item["code"] not in (None, code):
            raise HTTPException(
                422, f"원료 코드와 이름이 맞지 않습니다: {item['code']}, {item['name']}"
            )
        found.setdefault(code or name, {"code": code, "name": item["name"]})
    return list(found.values())


def _allergies(db: Session, pets: list[Pet]) -> dict[UUID, list[dict[str, Any]]]:
    rows = db.scalars(
        select(PetAllergy)
        .where(PetAllergy.pet_id.in_([pet.id for pet in pets]))
        .order_by(PetAllergy.raw_name, PetAllergy.id)
    )
    found = defaultdict(list)
    for row in rows:
        found[row.pet_id].append({"code": row.ingredient_code, "name": row.raw_name})
    return found


def _read(db: Session, pets: list[Pet]) -> list[PetRead]:
    allergies = _allergies(db, pets)
    images = defaultdict(list)
    locks = photo_locks(db, [pet.id for pet in pets])
    query = select(PetImage).where(PetImage.pet_id.in_([pet.id for pet in pets]))
    for row in db.scalars(query.order_by(PetImage.angle, PetImage.created_at)):
        images[row.pet_id].append(
            PetImageRead(angle=row.angle, image_url=storage.image_url(row.s3_key))
        )
    fields = PetCreate.model_fields.keys() - {"allergies"}
    return [
        PetRead(
            pet_id=pet.id,
            allergies=allergies[pet.id],
            images=images[pet.id],
            photos_locked_until=locks.get(pet.id),
            **{field: getattr(pet, field) for field in fields},
        )
        for pet in pets
    ]
