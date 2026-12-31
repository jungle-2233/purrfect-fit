from collections import defaultdict
from collections.abc import Collection
from uuid import UUID

from fastapi import HTTPException
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core import storage
from app.pet_models.models import PetModel
from app.pet_models.photo_key import photo_key_of
from app.pet_models.schemas import CustomModelRead, CustomModelSave
from app.pets.models import Pet, PetImage


def read_custom_model(db: Session, user_id: UUID, pet_id: UUID) -> CustomModelRead:
    _check_owner(db, user_id, pet_id)
    model = _current_models(db, [pet_id]).get(pet_id)
    if model is None:
        return CustomModelRead()
    return CustomModelRead(custom_model_id=model.custom_model_id, photo_key=model.photo_key)


def save_custom_model(db: Session, user_id: UUID, pet_id: UUID, data: CustomModelSave) -> None:
    # 사진을 바꾸는 쪽(pets/service.py)도 강아지 줄을 잠근다. 견주는 사이에 사진이 바뀌지 않는다
    _check_owner(db, user_id, pet_id, lock=True)
    if data.photo_key != _photo_keys(db, [pet_id]).get(pet_id):
        raise HTTPException(409, "그 사이 강아지 사진이 바뀌었습니다.")
    model = db.scalar(select(PetModel).where(PetModel.pet_id == pet_id))
    if model is None:
        model = PetModel(pet_id=pet_id, status="ready")
        db.add(model)
    model.custom_model_id = data.custom_model_id
    model.photo_key = data.photo_key
    db.commit()


def custom_model_ids(db: Session, pet_ids: Collection[UUID]) -> dict[UUID, str]:
    """강아지마다 지금 사진으로 만든 3D의 번호. 없거나 그 뒤에 사진이 바뀐 강아지는 빠진다.

    번호를 알면 누구나 3D 파일을 받는다. 보여 줘도 되는 상대인지 부르는 쪽이 먼저 확인한다.
    """
    return {pet_id: model.custom_model_id for pet_id, model in _current_models(db, pet_ids).items()}


def _current_models(db: Session, pet_ids: Collection[UUID]) -> dict[UUID, PetModel]:
    query = select(PetModel).where(
        PetModel.pet_id.in_(pet_ids), PetModel.custom_model_id.is_not(None)
    )
    models = {model.pet_id: model for model in db.scalars(query)}
    keys = _photo_keys(db, models)
    return {
        pet_id: model for pet_id, model in models.items() if model.photo_key == keys.get(pet_id)
    }


def _photo_keys(db: Session, pet_ids: Collection[UUID]) -> dict[UUID, str]:
    """사진이 없는 강아지는 빠진다."""
    images = defaultdict(list)
    for image in db.scalars(select(PetImage).where(PetImage.pet_id.in_(pet_ids))):
        images[image.pet_id].append((image.angle, storage.image_url(image.s3_key)))
    return {pet_id: photo_key_of(found) for pet_id, found in images.items()}


def _check_owner(db: Session, user_id: UUID, pet_id: UUID, lock: bool = False) -> None:
    query = select(Pet.id).where(Pet.id == pet_id, Pet.user_id == user_id)
    if db.scalar(query.with_for_update() if lock else query) is None:
        raise HTTPException(404, "강아지를 찾을 수 없습니다.")  # 남의 강아지도 똑같이 답한다
