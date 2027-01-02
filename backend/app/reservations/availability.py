from datetime import datetime, time, timedelta
from uuid import UUID

from fastapi import HTTPException
from pydantic import ValidationError
from sqlalchemy import and_, or_, select
from sqlalchemy.orm import Session

from app.pets.service import KST
from app.places.models import Place, PlaceService, ServiceAvailability
from app.places.schemas import BusinessHours, QuoteRead, QuoteRequest
from app.reservations.models import Reservation


def reservation_period(
    place: Place, service: PlaceService, data: QuoteRequest, quote: QuoteRead
) -> tuple[datetime, datetime]:
    if service.service_type == "hotel":
        if not (
            data.check_in_date
            and data.check_out_date
            and place.check_in_time
            and place.check_out_time
        ):
            raise HTTPException(409, "입퇴실 기준 시각이 설정되지 않았습니다.")
        return (
            datetime.combine(data.check_in_date, place.check_in_time, tzinfo=KST),
            datetime.combine(data.check_out_date, place.check_out_time, tzinfo=KST),
        )
    if not data.start_at or not quote.duration_minutes:
        raise HTTPException(422, "미용 시작 시각과 소요 시간을 확인해 주세요.")
    start = data.start_at.astimezone(KST)
    return start, start + timedelta(minutes=quote.duration_minutes)


def _is_open(hours: BusinessHours, start: datetime, end: datetime) -> bool:
    if start.date() != end.date():
        return False
    day = next((day for day in hours.hours if day.weekday == start.weekday()), None)
    first, last = start.time(), end.time()
    return bool(
        day
        and time.fromisoformat(day.open) <= first <= last < time.fromisoformat(day.close)
        and not any(
            first < time.fromisoformat(rest.end) and last >= time.fromisoformat(rest.start)
            for rest in day.breaks
        )
    )


def _during_hours(hours: BusinessHours, start: datetime, end: datetime) -> bool:
    if not _is_open(hours, start, start) or start.date() != end.date():
        return False
    day = next(day for day in hours.hours if day.weekday == start.weekday())
    return end.time() <= time.fromisoformat(day.close) and not any(
        start.time() < time.fromisoformat(rest.end) and end.time() > time.fromisoformat(rest.start)
        for rest in day.breaks
    )


def active_reservations(now: datetime):
    return or_(
        Reservation.status == "confirmed",
        and_(Reservation.status == "pending", Reservation.approval_expires_at > now),
    )


def find_overlapping_reservation(
    db: Session, pet_id: UUID, start: datetime, end: datetime, now: datetime
) -> Reservation | None:
    return db.scalar(
        select(Reservation).where(
            Reservation.pet_id == pet_id,
            Reservation.start_at < end,
            Reservation.end_at > start,
            active_reservations(now),
        )
    )


def ensure_available(
    db: Session,
    place: Place,
    service: PlaceService,
    start: datetime,
    end: datetime,
    now: datetime,
    *,
    user_id: UUID,
) -> None:
    hotel = service.service_type == "hotel"
    try:
        hours = BusinessHours.model_validate(place.business_hours)
    except ValidationError as exc:
        raise HTTPException(409, "업체 영업시간을 확인할 수 없습니다.") from exc
    if hotel:
        open_for_visit = _is_open(hours, start, start) and _is_open(hours, end, end)
    else:
        open_for_visit = _during_hours(hours, start, end)
    if not open_for_visit:
        raise HTTPException(409, "업체 영업시간이나 휴게시간을 확인하고 일정을 다시 선택해 주세요.")

    # 호텔 재고는 퇴실일을 제외한 숙박일 단위로 공유한다.
    range_start = datetime.combine(start.date(), time.min, tzinfo=KST) if hotel else start
    range_end = datetime.combine(end.date(), time.min, tzinfo=KST) if hotel else end
    exceptions = list(
        db.scalars(
            select(ServiceAvailability).where(
                ServiceAvailability.place_id == place.id,
                ServiceAvailability.starts_at < max(range_end, end),
                ServiceAvailability.ends_at > range_start,
                or_(
                    ServiceAvailability.service_id.is_(None),
                    ServiceAvailability.service_id == service.id,
                ),
            )
        )
    )
    if any(
        row.service_id is None and row.starts_at < end and row.ends_at > start for row in exceptions
    ):
        raise HTTPException(409, "선택한 일정에 업체 휴무가 포함되어 있어요.")

    occupancy = (
        select(Reservation.start_at, Reservation.end_at, Reservation.service_id)
        .join(PlaceService, PlaceService.id == Reservation.service_id)
        .where(
            PlaceService.place_id == place.id,
            PlaceService.service_type == service.service_type,
            Reservation.start_at < range_end,
            Reservation.end_at > range_start,
            active_reservations(now),
        )
    )
    # 공공데이터 체험 예약은 다른 보호자의 이용 가능 수량에 영향을 주지 않는다.
    if not place.is_demo:
        occupancy = occupancy.where(Reservation.user_id == user_id)
    occupied = db.execute(occupancy).all()
    service_exceptions = [row for row in exceptions if row.service_id is not None]
    if hotel:
        valid = _hotel_available(service, range_start, range_end, occupied, service_exceptions)
    else:
        valid = _grooming_available(place, service, start, end, occupied, service_exceptions)
    if not valid:
        raise HTTPException(409, "선택한 일정에 남은 자리가 없어요. 다른 일정을 골라 주세요.")


def _hotel_available(service, start, end, occupied, exceptions) -> bool:
    if service.capacity is None:
        return False
    day = start
    while day < end:
        next_day = day + timedelta(days=1)
        overrides = [
            row.capacity for row in exceptions if row.starts_at < next_day and row.ends_at > day
        ]
        capacity = min(overrides, default=service.capacity)
        used = sum(
            service_id == service.id
            and first.astimezone(KST).date() <= day.date() < last.astimezone(KST).date()
            for first, last, service_id in occupied
        )
        if used >= capacity:
            return False
        day = next_day
    return True


def _grooming_available(place, service, start, end, occupied, exceptions) -> bool:
    if place.grooming_capacity is None:
        return False
    # 시작·종료 경계 사이에는 동시 점유와 예외 수량이 일정하다.
    points = {start}
    points.update(first for first, _, _ in occupied if start < first < end)
    points.update(row.starts_at for row in exceptions if start < row.starts_at < end)
    points.update(row.ends_at for row in exceptions if start < row.ends_at < end)
    for point in points:
        active = [service_id for first, last, service_id in occupied if first <= point < last]
        if len(active) >= place.grooming_capacity:
            return False
        limits = [row.capacity for row in exceptions if row.starts_at <= point < row.ends_at]
        if limits and active.count(service.id) >= min(limits):
            return False
    return True
