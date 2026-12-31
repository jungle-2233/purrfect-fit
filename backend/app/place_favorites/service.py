from uuid import UUID

from fastapi import HTTPException
from sqlalchemy import delete
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.orm import Session

from app.place_favorites.models import PlaceFavorite
from app.places import search
from app.places.models import Place


def list_favorites(db: Session, user_id: UUID) -> list[search.PlaceRead]:
    query = (
        search._visible_places()
        .join(PlaceFavorite, PlaceFavorite.place_id == Place.id)
        .where(PlaceFavorite.user_id == user_id)
        .order_by(PlaceFavorite.created_at.desc(), PlaceFavorite.id.desc())
    )
    return [search._public_info(place) for place in db.scalars(query)]


def add_favorite(db: Session, user_id: UUID, place_id: UUID) -> None:
    query = search._visible_places().where(Place.id == place_id).with_for_update(read=True)
    if db.scalar(query) is None:
        raise HTTPException(status_code=404, detail="업체를 찾을 수 없습니다.")
    db.execute(
        insert(PlaceFavorite)
        .values(user_id=user_id, place_id=place_id)
        .on_conflict_do_nothing(index_elements=["user_id", "place_id"])
    )
    db.commit()


def remove_favorite(db: Session, user_id: UUID, place_id: UUID) -> None:
    db.execute(delete(PlaceFavorite).where(
        PlaceFavorite.user_id == user_id, PlaceFavorite.place_id == place_id,
    ))
    db.commit()
