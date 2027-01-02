"""내 주변에 등록된 미용 메뉴·호텔 객실의 예약 조건을 거리순으로 확인한다."""

from dataclasses import dataclass
from datetime import date, datetime
from uuid import UUID

from fastapi import HTTPException
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.pets.service import get_pet
from app.places.models import Place, PlaceService
from app.places.public_reference import PublicReference, read_public_reference
from app.places.schemas import QuoteRead, QuoteRequest, ServiceType
from app.places.search import NearbyPlaceRead, list_nearby
from app.reservations.service import ReservationPeriodNotFuture, check_booking_conditions


@dataclass(frozen=True)
class BookingCandidate:
    place: NearbyPlaceRead
    service_id: UUID | None
    service_name: str | None
    quote: QuoteRead | None
    reason: str | None
    public_reference: PublicReference | None = None
    requirements: tuple[str, ...] = ()


def list_booking_candidates(
    db: Session,
    user_id: UUID,
    pet_id: UUID,
    *,
    latitude: float,
    longitude: float,
    service_type: ServiceType,
    start_at: datetime | None = None,
    check_in_date: date | None = None,
    check_out_date: date | None = None,
    max_budget: int | None = None,
) -> list[BookingCandidate]:
    """등록 메뉴를 비교하고 공공데이터 업체의 참고 정보도 함께 반환한다."""
    if not (-90 <= latitude <= 90 and -180 <= longitude <= 180):
        raise HTTPException(422, "검색 위치를 확인해 주세요.")
    if max_budget is not None and max_budget < 0:
        raise HTTPException(422, "예산은 0원 이상이어야 합니다.")
    if service_type == "grooming":
        if not start_at or start_at.utcoffset() is None or check_in_date or check_out_date:
            raise HTTPException(422, "미용은 시간대가 있는 시작 시각이 필요합니다.")
    elif service_type == "hotel":
        if start_at or not check_in_date or not check_out_date or check_out_date <= check_in_date:
            raise HTTPException(422, "호텔은 입실일과 그보다 늦은 퇴실일이 필요합니다.")
    else:
        raise HTTPException(422, "미용 또는 호텔을 선택해 주세요.")

    get_pet(db, user_id, pet_id)
    nearby = list_nearby(db, latitude, longitude, service_type)
    places = {
        row.place_id: row for row in nearby if row.is_demo and "hospital" not in row.categories
    }
    public_places = {row.place_id: row for row in nearby if not row.is_demo}
    results = []
    if public_places:
        for place in db.scalars(
            select(Place).where(
                Place.id.in_(public_places),
                Place.is_active.is_(True),
                Place.is_demo.is_(False),
                Place.store_id.is_(None),
                Place.source_key.is_not(None),
            )
        ):
            reference = read_public_reference(place.description)
            if reference is None:
                continue
            # 공개 요금은 원문 단위가 일정하지 않아 예산과 빈자리 판정에 쓰지 않는다.
            results.append(
                BookingCandidate(
                    place=public_places[place.id],
                    service_id=None,
                    service_name=None,
                    quote=None,
                    reason="실제 요금과 예약 가능 여부는 업체 확인이 필요합니다.",
                    public_reference=reference,
                    requirements=tuple(place.requirements),
                )
            )

    services = db.scalars(
        select(PlaceService)
        .where(
            PlaceService.place_id.in_(places.keys()),
            PlaceService.service_type == service_type,
            PlaceService.is_active.is_(True),
        )
        .order_by(PlaceService.name, PlaceService.id)
    ).all()
    for service in services:
        place = places[service.place_id]
        data = QuoteRequest(
            pet_id=pet_id,
            service_id=service.id,
            start_at=start_at,
            check_in_date=check_in_date,
            check_out_date=check_out_date,
        )
        try:
            quote = check_booking_conditions(
                db, user_id, place.place_id, data, max_budget=max_budget
            )
            reason = quote.unavailable_message
        except HTTPException as exc:
            if exc.status_code != 409 and not (
                service_type == "hotel" and isinstance(exc, ReservationPeriodNotFuture)
            ):
                raise
            quote = None
            reason = exc.detail
        results.append(BookingCandidate(place, service.id, service.name, quote, reason))
    return sorted(results, key=lambda row: (row.place.distance_meters, row.place.place_id))
