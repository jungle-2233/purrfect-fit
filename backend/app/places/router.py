from typing import Annotated
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Query

from app.auth.dependencies import ensure_allowed_origin
from app.core.db import DbSession
from app.places import quotes, search
from app.places.schemas import QuoteRead, QuoteRequest
from app.users.service import CurrentUserId

router = APIRouter(prefix="/places", tags=["업체"], dependencies=[Depends(ensure_allowed_origin)])
hospitals_router = APIRouter(
    prefix="/hospitals", tags=["동물병원"], dependencies=[Depends(ensure_allowed_origin)]
)
Latitude = Annotated[float, Query(ge=-90, le=90)]
Longitude = Annotated[float, Query(ge=-180, le=180)]


@router.get("")
def list_places(
    db: DbSession,
    latitude: Latitude,
    longitude: Longitude,
    category: search.Category | None = None,
) -> list[search.NearbyPlaceRead]:
    return search.list_nearby(db, latitude, longitude, category)


@router.get("/{place_id}")
def get_place(place_id: UUID, db: DbSession) -> search.PlaceDetail:
    place = search.get_public_place(db, place_id)
    if place is None:
        raise HTTPException(404, "공개 업체를 찾을 수 없습니다.")
    return place


@hospitals_router.get("")
def list_hospitals(
    db: DbSession, latitude: Latitude, longitude: Longitude,
    only_24_hours: Annotated[bool, Query(alias="only24Hours")] = False,
    open_now: Annotated[bool, Query(alias="openNow")] = False,
) -> list[search.NearbyPlaceRead]:
    return search.list_nearby(
        db, latitude, longitude, "hospital", only_24_hours=only_24_hours, open_now=open_now,
    )


@router.post("/{place_id}/quote")
def get_quote(
    place_id: UUID, data: QuoteRequest, db: DbSession, user_id: CurrentUserId
) -> QuoteRead:
    """우리 아이의 예상 금액과 소요 시간. 저장하거나 자리를 잡지 않는다."""
    return quotes.get_quote(db, user_id, place_id, data)
