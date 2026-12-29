from uuid import UUID

from fastapi import APIRouter, Depends

from app.auth.dependencies import ensure_allowed_origin
from app.core.db import DbSession
from app.core.images import IMAGE_BODY, ImageUpload
from app.pet_changes.service import edit_profile
from app.pets import service
from app.pets.schemas import Allergy, Angle, PetCreate, PetRead, PetUpdate
from app.users.service import CurrentUserId

router = APIRouter(prefix="/pets", tags=["pets"], dependencies=[Depends(ensure_allowed_origin)])


@router.get("")
def list_pets(db: DbSession, user_id: CurrentUserId) -> list[PetRead]:
    return service.list_pets(db, user_id)


@router.post("", status_code=201)
def create_pet(data: PetCreate, db: DbSession, user_id: CurrentUserId) -> PetRead:
    return service.create_pet(db, user_id, data)


@router.get("/{pet_id}")
def get_pet(pet_id: UUID, db: DbSession, user_id: CurrentUserId) -> PetRead:
    return service.get_pet(db, user_id, pet_id)


@router.patch("/{pet_id}")
def update_pet(pet_id: UUID, data: PetUpdate, db: DbSession, user_id: CurrentUserId) -> PetRead:
    return edit_profile(db, user_id, pet_id, data)


@router.post("/{pet_id}/allergies", status_code=201)
def add_allergy(pet_id: UUID, data: Allergy, db: DbSession, user_id: CurrentUserId) -> PetRead:
    """저장된 알레르기는 그대로 두고 하나만 더한다."""
    return service.add_allergy(db, user_id, pet_id, data)


@router.put("/{pet_id}/images/{angle}", openapi_extra=IMAGE_BODY)
def save_image(
    pet_id: UUID, angle: Angle, db: DbSession, user_id: CurrentUserId, image: ImageUpload
) -> PetRead:
    """그 방향의 사진을 올린다. 이미 있으면 바꾼다."""
    return service.save_image(db, user_id, pet_id, angle, image)


@router.delete("/{pet_id}/images/{angle}", status_code=204)
def delete_image(pet_id: UUID, angle: Angle, db: DbSession, user_id: CurrentUserId) -> None:
    service.delete_image(db, user_id, pet_id, angle)
