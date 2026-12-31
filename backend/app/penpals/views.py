"""강아지를 상대에게 보여 줄 모습으로 바꾼다."""

from collections.abc import Collection
from datetime import date, datetime
from uuid import UUID

from sqlalchemy import select
from sqlalchemy.dialects.postgresql import distinct_on
from sqlalchemy.orm import Session

from app.core.storage import image_url
from app.penpals.schemas import DogRead
from app.pet_models.service import custom_model_ids
from app.pets.models import Pet, PetImage
from app.pets.service import KST


def has_photo(db: Session, pet_id: UUID) -> bool:
    return db.scalar(select(PetImage.id).where(PetImage.pet_id == pet_id).limit(1)) is not None


def read_dogs(
    db: Session, pet_ids: Collection[UUID], *, with_model: bool = False
) -> dict[UUID, DogRead]:
    if not pet_ids:
        return {}
    # 정면 사진을, 없으면 먼저 올린 사진을 보여 준다
    photos = db.execute(
        select(PetImage.pet_id, PetImage.s3_key)
        .where(PetImage.pet_id.in_(pet_ids))
        .ext(distinct_on(PetImage.pet_id))
        .order_by(PetImage.pet_id, PetImage.angle != "front", PetImage.created_at, PetImage.id)
    )
    keys = {pet_id: key for pet_id, key in photos}
    # 번호를 알면 3D 파일을 받을 수 있어, 3D를 보여 주는 편지함에서만 보낸다
    models = custom_model_ids(db, pet_ids) if with_model else {}
    return {
        pet.id: DogRead(
            pet_id=pet.id,
            name=pet.name,
            breed=pet.breed,
            age_months=pet.birth_date and _months(pet.birth_date),
            weight_band_kg=None if pet.weight_kg is None else int(pet.weight_kg),
            image_url=image_url(keys[pet.id]) if pet.id in keys else None,
            custom_model_id=models.get(pet.id),
        )
        for pet in db.scalars(select(Pet).where(Pet.id.in_(pet_ids)))
    }


def _months(birth: date) -> int:
    today = datetime.now(KST).date()
    return (today.year - birth.year) * 12 + today.month - birth.month - (today.day < birth.day)
