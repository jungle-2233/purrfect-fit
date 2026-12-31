from uuid import UUID

from fastapi import APIRouter, Depends

from app.auth.dependencies import ensure_allowed_origin
from app.core.db import DbSession
from app.pet_models import service
from app.pet_models.schemas import CustomModelRead, CustomModelSave
from app.users.service import CurrentUserId

router = APIRouter(
    prefix="/pets/{pet_id}/custom-model",
    tags=["pet_models"],
    dependencies=[Depends(ensure_allowed_origin)],
)


@router.get("")
def read_custom_model(pet_id: UUID, db: DbSession, user_id: CurrentUserId) -> CustomModelRead:
    """내 강아지의 사진으로 만든 3D의 번호. 다른 기기에서도 사진을 다시 보내지 않고 이어서 쓴다."""
    return service.read_custom_model(db, user_id, pet_id)


@router.put("", status_code=204)
def save_custom_model(
    pet_id: UUID, data: CustomModelSave, db: DbSession, user_id: CurrentUserId
) -> None:
    """3D가 다 만들어진 뒤에 화면이 부른다. 그 사이 사진이 바뀌었으면 409이고 저장하지 않는다."""
    service.save_custom_model(db, user_id, pet_id, data)
