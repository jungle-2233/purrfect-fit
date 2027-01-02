"""내 주변에 등록된 미용 메뉴·호텔 객실의 예약 조건을 거리순으로 확인한다."""

from collections import defaultdict
from dataclasses import dataclass
from datetime import date, datetime
from typing import Literal
from uuid import UUID

from fastapi import HTTPException
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.pets.service import get_pet
from app.place_sync.closure import LICENSE_TYPES, license_is_closed
from app.place_sync.models import PlaceLicense
from app.places.models import Place, PlaceService
from app.places.public_reference import PublicReference, read_public_reference
from app.places.schemas import QuoteRead, QuoteRequest, ServiceType
from app.places.search import NearbyPlaceRead, list_nearby
from app.reservations.service import ReservationPeriodNotFuture, check_booking_conditions

CandidateStatus = Literal["recommended", "needs_confirmation", "unavailable"]

NEUTER_REQUIRED = {
    "중성화필수",
    "중성화한아이만숙박",
    "중성화한아이만숙박할수있어요",
}


@dataclass(frozen=True)
class BookingCandidate:
    place: NearbyPlaceRead
    service_id: UUID | None
    service_name: str | None
    quote: QuoteRead | None
    reason: str | None
    status: CandidateStatus
    public_reference: PublicReference | None = None
    requirements: tuple[str, ...] = ()


def _check_requirements(
    requirements: tuple[str, ...],
    neuter_status: str,
) -> tuple[CandidateStatus, str | None]:
    notes = []
    for requirement in requirements:
        rule = "".join(requirement.split()).rstrip(".!。")
        if rule in NEUTER_REQUIRED:
            if neuter_status == "intact":
                return "unavailable", "중성화한 반려견만 이용할 수 있어요."
            if neuter_status != "neutered":
                notes.append("중성화 여부를 확인해 주세요.")
        elif "접종" in rule or "백신" in rule:
            notes.append("예방접종 조건을 충족하는지 확인해 주세요.")
        elif rule:
            notes.append("이용 규정을 충족하는지 업체에 확인해 주세요.")
    if notes:
        return "needs_confirmation", " ".join(dict.fromkeys(notes))
    return "recommended", None


def _public_candidates(
    db: Session,
    places: dict[UUID, NearbyPlaceRead],
    service_type: ServiceType,
    neuter_status: str,
) -> list[BookingCandidate]:
    if not places:
        return []
    licenses = defaultdict(list)
    for place_id, status in db.execute(
        select(PlaceLicense.place_id, PlaceLicense.status).where(
            PlaceLicense.place_id.in_(places),
            PlaceLicense.source == "mois",
            PlaceLicense.match_status == "matched",
            PlaceLicense.license_type == LICENSE_TYPES[service_type],
        )
    ):
        licenses[place_id].append(status)

    results = []
    for place in db.scalars(
        select(Place).where(
            Place.id.in_(places),
            Place.is_active.is_(True),
            Place.is_demo.is_(False),
            Place.store_id.is_(None),
            Place.source_key.is_not(None),
        )
    ):
        reference = read_public_reference(place.description)
        statuses = licenses[place.id]
        if reference is None or license_is_closed(statuses):
            continue

        requirements = tuple(place.requirements)
        status, requirement_reason = _check_requirements(requirements, neuter_status)
        # 공개 참고 요금은 예산이나 실제 예약 가능 여부의 근거가 아니다.
        reasons = ["실제 요금과 예약 가능 여부는 업체 확인이 필요합니다."]
        if "active" not in statuses:
            reasons.append("이 업종의 인허가 상태는 확인이 필요합니다.")
        if requirement_reason:
            reasons.append(requirement_reason)
        results.append(
            BookingCandidate(
                place=places[place.id],
                service_id=None,
                service_name=None,
                quote=None,
                reason=" ".join(reasons),
                status="unavailable" if status == "unavailable" else "needs_confirmation",
                public_reference=reference,
                requirements=requirements,
            )
        )
    return results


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

    pet = get_pet(db, user_id, pet_id)
    nearby = list_nearby(db, latitude, longitude, service_type)
    places = {
        row.place_id: row for row in nearby if row.is_demo and "hospital" not in row.categories
    }
    public_places = {row.place_id: row for row in nearby if not row.is_demo}
    results = _public_candidates(db, public_places, service_type, pet.neuter_status)

    services = db.execute(
        select(PlaceService, Place.requirements)
        .join(Place, Place.id == PlaceService.place_id)
        .where(
            PlaceService.place_id.in_(places.keys()),
            PlaceService.service_type == service_type,
            PlaceService.is_active.is_(True),
        )
        .order_by(PlaceService.name, PlaceService.id)
    ).all()
    for service, requirements_data in services:
        place = places[service.place_id]
        requirements = tuple(requirements_data)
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
        except HTTPException as exc:
            if exc.status_code != 409 and not (
                service_type == "hotel" and isinstance(exc, ReservationPeriodNotFuture)
            ):
                raise
            quote = None
            reason = exc.detail
            status: CandidateStatus = "unavailable"
        else:
            status, reason = _check_requirements(requirements, pet.neuter_status)
            if status != "unavailable" and quote.unavailable_reason:
                status = (
                    "needs_confirmation"
                    if quote.unavailable_reason == "weight_unknown"
                    else "unavailable"
                )
                reason = quote.unavailable_message
        results.append(
            BookingCandidate(
                place,
                service.id,
                service.name,
                quote,
                reason,
                status,
                requirements=requirements,
            )
        )
    return sorted(results, key=lambda row: (row.place.distance_meters, row.place.place_id))
