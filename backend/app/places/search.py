import re
from datetime import datetime, time, timedelta, timezone
from math import asin, cos, degrees, radians, sin, sqrt
from typing import Literal
from uuid import UUID

from pydantic import Field, ValidationError, field_validator
from sqlalchemy import or_, select
from sqlalchemy.orm import Session

from app.core.images import build_public_image_url
from app.core.schemas import ApiModel
from app.places.models import Place, PlaceService
from app.places.schemas import ExtraOption, WeightBand
from app.places.trial import allows_trial, trial_services, trial_settings

Category = Literal["grooming", "hotel", "hospital"]
RADIUS_METERS = 3000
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
    trial_available: bool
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


def _business_hours(place: Place) -> dict:
    return place.business_hours if isinstance(place.business_hours, dict) else {}


def _public_info(place: Place) -> PlaceRead:
    raw_hours = _business_hours(place).get("raw")
    return PlaceRead(
        place_id=place.id,
        name=place.name,
        categories=place.categories,
        address=place.address,
        phone=place.phone,
        latitude=place.latitude,
        longitude=place.longitude,
        is_demo=place.is_demo,
        trial_available=allows_trial(place),
        is_24_hours=place.is_24_hours if place.verified_at else None,
        hours_note=raw_hours if isinstance(raw_hours, str) else None,
    )


class PublicOption(ApiModel):
    option_id: UUID
    name: str
    amount_type: Literal["fixed", "percent"]
    amount: int
    is_per_night: bool
    extra_minutes: int | None


def _guardian_options(service: PlaceService) -> list[PublicOption]:
    options = (ExtraOption.model_validate(item) for item in service.extra_options)
    return [
        PublicOption(
            option_id=option.id,
            name=option.name,
            amount_type=option.amount_type,
            amount=option.amount,
            is_per_night=option.is_per_night,
            extra_minutes=option.extra_minutes,
        )
        for option in options if option.apply_mode == "guardian"
    ]


class PublicService(ApiModel):
    service_id: UUID
    service_type: Literal["grooming", "hotel", "hospital"]
    name: str
    description: str | None
    price: int
    duration_minutes: int | None
    weight_pricing: list[WeightBand] | None
    extra_options: list[PublicOption]
    image_url: str | None = None


def _public_clock(value: str, *, allow_midnight: bool) -> str:
    if re.fullmatch(r"[0-9]:[0-5][0-9]", value):
        value = "0" + value
    if CLOCK.fullmatch(value) or (allow_midnight and value == "24:00"):
        return value
    raise ValueError("잘못된 영업 시각입니다.")


class PublicBreak(ApiModel):
    start: str
    end: str

    @field_validator("start", "end")
    @classmethod
    def validate_time(cls, value: str, info) -> str:
        return _public_clock(value, allow_midnight=info.field_name == "end")


class PublicHours(ApiModel):
    weekday: int = Field(strict=True, ge=0, le=6)
    open: str
    close: str
    breaks: list[PublicBreak] = []

    @field_validator("open", "close")
    @classmethod
    def validate_time(cls, value: str, info) -> str:
        return _public_clock(value, allow_midnight=info.field_name == "close")


def _public_hours(place: Place) -> list[PublicHours]:
    rows = _business_hours(place).get("hours")
    if not isinstance(rows, list):
        return []
    # 상세 화면은 누락된 요일을 휴무로 표시하므로 불완전한 시간표 대신 원문을 보여 준다.
    try:
        days = [PublicHours.model_validate(row) for row in rows]
    except ValidationError:
        return []
    if len({day.weekday for day in days}) != len(days):
        return []
    for day in days:
        if day.open >= day.close or any(
            not day.open <= pause.start < pause.end <= day.close for pause in day.breaks
        ):
            return []
    return days


class PlaceDetail(PlaceRead):
    description: str | None
    image_url: str | None
    image_urls: list[str]
    hours: list[PublicHours]
    services: list[PublicService]
    requirements: list[str]
    cancel_policy: str | None
    check_in_time: time | None
    check_out_time: time | None


def get_public_place(db: Session, place_id: UUID) -> PlaceDetail | None:
    place = db.scalar(_visible_places().where(Place.id == place_id))
    if place is None:
        return None
    trial = allows_trial(place)
    settings = trial_settings(place) if trial else place
    show_services = trial or (place.is_demo and "hospital" not in place.categories)
    hotel = show_services and "hotel" in place.categories
    services = []
    if show_services:
        query = select(PlaceService).where(
            PlaceService.place_id == place.id,
            PlaceService.is_active.is_(True),
            PlaceService.service_type.in_(place.categories),
        ).order_by(PlaceService.service_type, PlaceService.name, PlaceService.id)
        services = [
            PublicService(
                service_id=row.id, service_type=row.service_type, name=row.name,
                description=row.description, price=row.price,
                duration_minutes=row.duration_minutes, weight_pricing=row.weight_pricing,
                extra_options=_guardian_options(row),
                image_url=build_public_image_url(row.s3_key) if row.s3_key else None,
            )
            for row in (trial_services(place) if trial else db.scalars(query))
        ]
    keys = dict.fromkeys(key for key in [place.s3_key, *(place.image_keys or [])] if key)
    image_urls = [build_public_image_url(key) for key in keys]
    return PlaceDetail(
        **_public_info(place).model_dump(),
        description=place.description,
        image_url=image_urls[0] if image_urls else None,
        image_urls=image_urls,
        hours=_public_hours(place),
        services=services,
        requirements=settings.requirements if show_services else [],
        cancel_policy=settings.cancel_policy if show_services else None,
        check_in_time=settings.check_in_time if hotel else None,
        check_out_time=settings.check_out_time if hotel else None,
    )


def _distance(latitude: float, longitude: float, place: Place) -> float:
    half_lat = radians(place.latitude - latitude) / 2
    half_lon = radians(place.longitude - longitude) / 2
    h = sin(half_lat) ** 2 + cos(radians(latitude)) * cos(radians(place.latitude)) * (
        sin(half_lon) ** 2
    )
    return 2 * EARTH_RADIUS_METERS * asin(sqrt(min(1, h)))


def _longitude_filter(latitude: float, longitude: float, angular_radius: float):
    if abs(latitude) + degrees(angular_radius) >= 90:
        # 극점을 포함하는 반경에서는 모든 경도가 후보가 될 수 있다.
        return None
    delta = degrees(asin(min(1, sin(angular_radius) / cos(radians(latitude)))))
    west, east = longitude - delta, longitude + delta
    if west < -180:
        return or_(Place.longitude >= west + 360, Place.longitude <= east)
    if east > 180:
        return or_(Place.longitude >= west, Place.longitude <= east - 360)
    return Place.longitude.between(west, east)


def _open_at(place: Place, now: datetime) -> bool:
    hours = _business_hours(place).get("hours")
    # 시간표가 있으면 확인된 24시간 병원도 명시된 휴무·휴게시간을 따른다.
    if hours is None:
        return place.is_24_hours is True and place.verified_at is not None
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
    # 좌표 범위로 후보를 줄인 뒤 실제 반경은 구면 거리로 계산한다.
    angular_radius = RADIUS_METERS / EARTH_RADIUS_METERS
    latitude_delta = degrees(angular_radius)
    query = _visible_places().where(
        Place.latitude.between(latitude - latitude_delta, latitude + latitude_delta)
    )
    longitude_filter = _longitude_filter(latitude, longitude, angular_radius)
    if longitude_filter is not None:
        query = query.where(longitude_filter)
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
