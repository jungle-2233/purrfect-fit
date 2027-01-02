from datetime import UTC, datetime, timedelta
from uuid import UUID

from fastapi import HTTPException
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.pets.models import Pet
from app.pets.service import get_pet
from app.places.models import Place, PlaceService
from app.places.quotes import (
    calculate,
    find_weight_band,
    get_quote_context,
    validate_service_pricing,
)
from app.places.schemas import QuoteRead, QuoteRequest
from app.places.trial import booking_service
from app.reservations.availability import (
    ensure_available,
    find_overlapping_reservation,
    reservation_period,
)
from app.reservations.models import Reservation
from app.reservations.notifications import notify_reservation
from app.reservations.schemas import (
    ReservationCreate,
    ReservationRead,
    SellerStatusRead,
    SellerStatusUpdate,
)
from app.seller.models import SellerStore


class ReservationPeriodNotFuture(HTTPException):
    def __init__(self) -> None:
        super().__init__(422, "현재보다 늦은 이용 일정을 선택해 주세요.")


def check_booking_conditions(
    db: Session, user_id: UUID, place_id: UUID, data: QuoteRequest, *, max_budget: int | None = None
) -> QuoteRead:
    """후보 한 건의 견적과 신청 가능 일정을 읽는다. 신청 시점에는 다시 검증해야 한다."""
    if max_budget is not None and max_budget < 0:
        raise HTTPException(422, "예산은 0원 이상이어야 합니다.")
    place, service, quote = get_quote_context(db, user_id, place_id, data)
    if quote.estimated_price is None:
        return quote
    if quote.booking_mode not in ("auto", "manual"):
        raise HTTPException(409, "업체의 예약 확정 방식이 설정되지 않았습니다.")
    if max_budget is not None and quote.estimated_price > max_budget:
        raise HTTPException(
            409, f"견적 {quote.estimated_price:,}원이 예산 {max_budget:,}원을 초과해요."
        )

    start, end, now = _future_reservation_period(place, service, data, quote)
    if find_overlapping_reservation(db, data.pet_id, start, end, now) is not None:
        raise HTTPException(409, "이 반려견은 선택한 시간에 다른 예약이 있어요.")
    ensure_available(db, place, service, start, end, now, user_id=user_id)
    return quote


def _future_reservation_period(
    place: Place, service: PlaceService, data: QuoteRequest, quote: QuoteRead
) -> tuple[datetime, datetime, datetime]:
    start, end = reservation_period(place, service, data, quote)
    now = datetime.now(UTC)
    if not now < start < end:
        raise ReservationPeriodNotFuture()
    return start, end, now


def create_reservation(db: Session, user_id: UUID, data: ReservationCreate) -> ReservationRead:
    # 같은 업체의 신청과 판매자 설정 변경을 직렬화한다.
    place = db.scalar(select(Place).where(Place.id == data.place_id).with_for_update())
    place, service = booking_service(db, place, data.service_id)
    if place.booking_mode not in ("auto", "manual"):
        raise HTTPException(409, "업체의 예약 확정 방식이 설정되지 않았습니다.")

    # 서로 다른 업체에 동시에 신청해도 같은 반려견의 일정은 순서대로 검사한다.
    db.execute(
        select(Pet.id).where(Pet.id == data.pet_id, Pet.user_id == user_id).with_for_update()
    )
    pet = get_pet(db, user_id, data.pet_id)
    pricing = validate_service_pricing(service)
    quote = calculate(pricing, pet, data).model_copy(update={"booking_mode": place.booking_mode})
    if quote.estimated_price is None:
        raise HTTPException(422, quote.unavailable_message or "예약 견적을 계산할 수 없습니다.")
    _check_review(place, service, data, quote)

    start, end, now = _future_reservation_period(place, service, data, quote)

    snapshot = _snapshot(place, service, pricing, pet.weight_kg, quote, data)
    duplicate = find_overlapping_reservation(db, data.pet_id, start, end, now)
    if duplicate is not None:
        # 공공데이터 갱신으로 업체명이 달라져도 예약 당시 원본은 그대로 보존한다.
        previous = duplicate.quote_snapshot
        if snapshot.get("isTrial") and previous.get("isTrial"):
            previous = previous | {"placeName": snapshot["placeName"]}
        if (
            duplicate.user_id == user_id
            and duplicate.service_id == service.id
            and duplicate.start_at == start
            and duplicate.end_at == end
            and previous == snapshot
            and duplicate.request_note == data.request_note
        ):
            return _read(duplicate)
        raise HTTPException(409, "이 반려견은 선택한 시간에 다른 예약이 있어요.")

    ensure_available(db, place, service, start, end, now, user_id=user_id)
    immediate = place.booking_mode == "auto"
    chosen_ids = {option.option_id for option in data.selected_options}
    reservation = Reservation(
        user_id=user_id,
        pet_id=pet.pet_id,
        service_id=service.id,
        start_at=start,
        end_at=end,
        total_price=quote.estimated_price,
        status="confirmed" if immediate else "pending",
        booking_mode=place.booking_mode,
        decided_at=now if immediate else None,
        approval_expires_at=None if immediate else min(now + timedelta(hours=24), start),
        request_note=data.request_note,
        quote_snapshot=snapshot,
        selected_options=[
            option for option in snapshot["options"] if UUID(option["optionId"]) in chosen_ids
        ],
    )
    # 업체 행 잠금 안에서 최초 체험 예약에만 FK 대상을 생성한다.
    if not place.is_demo:
        stored = db.get(PlaceService, service.id)
        if stored is None:
            db.add(service)
            db.flush()
        elif stored.place_id != place.id or stored.service_type != service.service_type:
            raise HTTPException(409, "예약 서비스 정보를 확인할 수 없습니다.")
    db.add(reservation)
    db.flush()
    notify_reservation(db, reservation)
    read = _read(reservation)
    db.commit()
    return read


def _check_review(
    place: Place, service: PlaceService, data: ReservationCreate, quote: QuoteRead
) -> None:
    hotel = service.service_type == "hotel"
    if (
        data.requirements != place.requirements
        or data.cancel_policy != place.cancel_policy
        or data.reviewed_quote != quote
        or (
            hotel
            and (
                data.check_in_time != place.check_in_time
                or data.check_out_time != place.check_out_time
            )
        )
    ):
        raise HTTPException(
            409, "견적이나 이용 조건이 변경됐어요. 견적 화면을 새로고침하고 다시 확인해 주세요."
        )
    if (place.requirements and not data.requirements_accepted) or (
        place.cancel_policy and not data.cancel_policy_accepted
    ):
        raise HTTPException(422, "이용 조건과 취소 규정에 동의해 주세요.")


def _snapshot(place, service, pricing, weight, quote, data):
    band = find_weight_band(pricing.bands, weight)
    options_by_id = {option.id: option for option in pricing.extra_options}
    options = [
        {
            **option.model_dump(mode="json", by_alias=True),
            "amountType": options_by_id[option.option_id].amount_type,
            "applyMode": options_by_id[option.option_id].apply_mode,
        }
        for option in quote.options
    ]
    return {
        **quote.model_dump(mode="json", by_alias=True),
        **({"isTrial": True} if not place.is_demo else {}),
        "placeId": str(place.id),
        "placeName": place.name,
        "serviceName": service.name,
        "serviceType": service.service_type,
        "weightKg": weight,
        "weightBand": band.model_dump(mode="json", by_alias=True) if band else None,
        "nightlyPrice": band.price if band and quote.nights is not None else None,
        "checkInDate": data.check_in_date.isoformat() if data.check_in_date else None,
        "checkOutDate": data.check_out_date.isoformat() if data.check_out_date else None,
        "options": options,
        "requirements": place.requirements,
        "cancelPolicy": place.cancel_policy,
        "requirementsAccepted": data.requirements_accepted,
        "cancelPolicyAccepted": data.cancel_policy_accepted,
    }


def _read(row: Reservation) -> ReservationRead:
    return ReservationRead(
        reservation_id=row.id,
        status=row.status,
        booking_mode=row.booking_mode,
        approval_expires_at=row.approval_expires_at,
        start_at=row.start_at,
        end_at=row.end_at,
        total_price=row.total_price,
        selected_options=row.selected_options,
    )


def _status_result(row: Reservation) -> SellerStatusRead:
    return SellerStatusRead(
        reservation_id=row.id,
        status=row.status,
        decided_at=row.decided_at,
        rejection_reason=row.rejection_reason,
        canceled_at=row.canceled_at,
        canceled_by=row.canceled_by,
        cancellation_reason=row.cancellation_reason,
        completed_at=row.completed_at,
        no_show_at=row.no_show_at,
    )


def seller_reservations(user_id: UUID):
    return (
        select(Reservation)
        .join(PlaceService, PlaceService.id == Reservation.service_id)
        .join(Place, Place.id == PlaceService.place_id)
        .join(SellerStore, SellerStore.id == Place.store_id)
        .where(
            SellerStore.user_id == user_id,
            Place.is_demo.is_(True),
            ~Place.categories.contains(["hospital"]),
        )
    )


def change_status(
    db: Session, user_id: UUID, reservation_id: UUID, data: SellerStatusUpdate
) -> SellerStatusRead:
    # 신청과 같은 업체 행, 보호자 취소와 같은 예약 행을 잠근 뒤 기한을 검사한다.
    row = db.scalar(
        seller_reservations(user_id)
        .where(Reservation.id == reservation_id)
        .with_for_update(of=(Place, Reservation))
        .execution_options(populate_existing=True)
    )
    if row is None:
        raise HTTPException(404, "예약을 찾을 수 없습니다.")

    now = datetime.now(UTC)
    target = data.status
    if row.status == target:
        if (
            (target == "confirmed" and row.booking_mode != "manual")
            or (target == "canceled" and row.canceled_by != "seller")
            or row.rejection_reason != data.rejection_reason
            or row.cancellation_reason != data.cancellation_reason
        ):
            raise HTTPException(409, "이미 다른 내용으로 처리된 예약입니다.")
        return _status_result(row)

    if target in ("confirmed", "rejected"):
        if row.status != "pending" or row.approval_expires_at is None:
            raise HTTPException(409, "수락 대기 중인 예약만 처리할 수 있어요.")
        if now >= min(row.approval_expires_at, row.start_at):
            raise HTTPException(409, "수락 기한이 지났어요.")
        row.decided_at = now
        row.rejection_reason = data.rejection_reason
    elif row.status != "confirmed":
        raise HTTPException(409, "확정된 예약만 처리할 수 있어요.")
    elif target == "canceled":
        if now >= row.start_at:
            raise HTTPException(409, "이용 시작 전까지만 취소할 수 있어요.")
        row.canceled_by = "seller"
        row.canceled_at = now
        row.cancellation_reason = data.cancellation_reason
    elif target == "completed":
        if now < row.end_at:
            raise HTTPException(409, "이용 종료 후 완료할 수 있어요.")
        row.completed_at = now
    else:
        if now <= row.start_at:
            raise HTTPException(409, "이용 시작 시각이 지난 뒤 노쇼로 처리할 수 있어요.")
        row.no_show_at = now

    row.status = target
    notify_reservation(db, row)
    result = _status_result(row)
    db.commit()
    return result
