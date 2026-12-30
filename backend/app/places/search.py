import re
from datetime import datetime, timedelta, timezone
from math import asin, cos, degrees, radians, sin, sqrt
from typing import Literal
from uuid import UUID

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.schemas import ApiModel
from app.places.models import Place

Category = Literal["grooming", "hotel", "hospital"]
RADIUS_METERS = 1500
EARTH_RADIUS_METERS = 6_371_000
CLOCK = re.compile(r"(?:[01][0-9]|2[0-3]):[0-5][0-9]")
KST = timezone(timedelta(hours=9))


class PlaceRead(ApiModel):
    place_id: UUID
    name: str
    categories: list[Category]
    address: str
    phone: str | None
    latitude: float
    longitude: float
    is_demo: bool
    is_24_hours: bool | None
    hours_note: str | None


class NearbyPlaceRead(PlaceRead):
    distance_meters: int


def _visible_places():
    return select(Place).where(
        Place.is_active.is_(True),
        Place.address.is_not(None),
        Place.latitude.between(-90, 90),
        Place.longitude.between(-180, 180),
    )


def _public_info(place: Place) -> PlaceRead:
    raw_hours = (place.business_hours or {}).get("raw")
    return PlaceRead(
        place_id=place.id,
        name=place.name,
        categories=place.categories,
        address=place.address,
        phone=place.phone,
        latitude=place.latitude,
        longitude=place.longitude,
        is_demo=place.is_demo,
        is_24_hours=place.is_24_hours if place.verified_at else None,
        hours_note=raw_hours if isinstance(raw_hours, str) else None,
    )


def get_public_place(db: Session, place_id: UUID) -> PlaceRead | None:
    place = db.scalar(_visible_places().where(Place.id == place_id))
    return _public_info(place) if place else None


def _distance(latitude: float, longitude: float, place: Place) -> float:
    half_lat = radians(place.latitude - latitude) / 2
    half_lon = radians(place.longitude - longitude) / 2
    h = sin(half_lat) ** 2 + cos(radians(latitude)) * cos(radians(place.latitude)) * (
        sin(half_lon) ** 2
    )
    return 2 * EARTH_RADIUS_METERS * asin(sqrt(min(1, h)))


def _open_at(place: Place, now: datetime) -> bool:
    hours = (place.business_hours or {}).get("hours")
    if not isinstance(hours, list):
        return False
    current = now.strftime("%H:%M")
    today = [row for row in hours if isinstance(row, dict) and row.get("weekday") == now.weekday()]
    if len(today) != 1:
        return False
    row = today[0]
    opens, closes = row.get("open"), row.get("close")
    if not isinstance(opens, str) or not isinstance(closes, str):
        return False
    if not CLOCK.fullmatch(opens) or not (closes == "24:00" or CLOCK.fullmatch(closes)):
        return False
    pauses = row.get("breaks", [])
    if not isinstance(pauses, list):
        return False
    for pause in pauses:
        if not isinstance(pause, dict):
            return False
        start, end = pause.get("start"), pause.get("end")
        if (
            not isinstance(start, str) or not isinstance(end, str)
            or not CLOCK.fullmatch(start) or not CLOCK.fullmatch(end)
            or not opens <= start < end <= closes
        ):
            return False
        if start <= current < end:
            return False
    return opens <= current < closes


def list_nearby(
    db: Session,
    latitude: float,
    longitude: float,
    category: Category | None = None,
    *,
    only_24_hours: bool = False,
    open_now: bool = False,
) -> list[NearbyPlaceRead]:
    # 위도 범위로 후보를 줄인 뒤 실제 반경은 구면 거리로 계산한다.
    latitude_delta = degrees(RADIUS_METERS / EARTH_RADIUS_METERS)
    query = _visible_places().where(
        Place.latitude.between(latitude - latitude_delta, latitude + latitude_delta)
    )
    if category:
        query = query.where(Place.categories.contains([category]))
    if only_24_hours:
        query = query.where(Place.is_24_hours.is_(True), Place.verified_at.is_not(None))

    results = []
    now = datetime.now(KST) if open_now else None
    for place in db.scalars(query):
        if now is not None and not _open_at(place, now):
            continue
        meters = _distance(latitude, longitude, place)
        if meters <= RADIUS_METERS:
            results.append(NearbyPlaceRead(
                **_public_info(place).model_dump(), distance_meters=round(meters)
            ))
    return sorted(results, key=lambda item: (item.distance_meters, item.place_id))
