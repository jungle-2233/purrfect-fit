from uuid import UUID

from fastapi import APIRouter, Depends, Response

from app.auth.dependencies import ensure_allowed_origin
from app.core.db import DbSession
from app.place_favorites import service
from app.places.search import PlaceRead
from app.users.service import CurrentUserId

router = APIRouter(prefix="/me/place-favorites", tags=["place-favorites"])


@router.get("")
def list_favorites(db: DbSession, user_id: CurrentUserId, response: Response) -> list[PlaceRead]:
    response.headers["Cache-Control"] = "no-store"
    return service.list_favorites(db, user_id)


@router.put("/{place_id}", status_code=204, dependencies=[Depends(ensure_allowed_origin)])
def add_favorite(place_id: UUID, db: DbSession, user_id: CurrentUserId) -> None:
    service.add_favorite(db, user_id, place_id)


@router.delete("/{place_id}", status_code=204, dependencies=[Depends(ensure_allowed_origin)])
def remove_favorite(place_id: UUID, db: DbSession, user_id: CurrentUserId) -> None:
    service.remove_favorite(db, user_id, place_id)
