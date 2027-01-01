from datetime import UTC, datetime
from uuid import UUID

from fastapi import HTTPException
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.pets.models import Pet, PetAllergy
from app.reservations.models import Reservation
from app.reservations.notifications import notify_reservation
from app.reservations.schemas import ReservationDetail, ReservationSummary, SellerReservationDetail
from app.reservations.service import seller_reservations


def _mine(user_id: UUID):
    return (
        select(Reservation, Pet.name)
        .join(Pet, Pet.id == Reservation.pet_id)
        .where(Reservation.user_id == user_id)
    )


def _expired(row: Reservation, now: datetime) -> bool:
    # 자동 만료 작업 전에도 조회 결과만 보정한다. 상태 저장과 알림은 만료 작업이 맡는다.
    return (
        row.status == "pending"
        and row.approval_expires_at is not None
        and row.approval_expires_at <= now
    )


def _can_cancel(row: Reservation, now: datetime) -> bool:
    if now >= row.start_at:
        return False
    return row.status == "confirmed" or (
        row.status == "pending"
        and row.approval_expires_at is not None
        and now < row.approval_expires_at
    )


def _summary(
    row: Reservation, pet_name: str, now: datetime, *, seller: bool = False
) -> ReservationSummary:
    return ReservationSummary(
        reservation_id=row.id,
        is_trial=row.quote_snapshot.get("isTrial", False),
        place_name=row.quote_snapshot["placeName"],
        service_name=row.quote_snapshot["serviceName"],
        service_type=row.quote_snapshot["serviceType"],
        pet_name=pet_name,
        status="canceled" if _expired(row, now) else row.status,
        booking_mode=row.booking_mode,
        start_at=row.start_at,
        end_at=row.end_at,
        total_price=row.total_price,
        created_at=row.created_at,
        approval_expires_at=row.approval_expires_at,
        can_cancel=(row.status == "confirmed" and now < row.start_at)
        if seller
        else _can_cancel(row, now),
    )


def list_reservations(db: Session, user_id: UUID) -> list[ReservationSummary]:
    now = datetime.now(UTC)
    rows = db.execute(_mine(user_id).order_by(Reservation.created_at.desc(), Reservation.id.desc()))
    return [_summary(row, pet_name, now) for row, pet_name in rows]


def _find(db: Session, user_id: UUID, reservation_id: UUID, *, lock: bool = False):
    query = _mine(user_id).where(Reservation.id == reservation_id)
    result = db.execute(query.with_for_update(of=Reservation) if lock else query).one_or_none()
    if result is None:
        raise HTTPException(404, "예약을 찾을 수 없습니다.")
    return result


def _detail(
    row: Reservation, pet_name: str, now: datetime, *, seller: bool = False
) -> ReservationDetail:
    expired = _expired(row, now)
    return ReservationDetail(
        **_summary(row, pet_name, now, seller=seller).model_dump(),
        quote_snapshot=row.quote_snapshot,
        selected_options=row.selected_options,
        request_note=row.request_note,
        rejection_reason=row.rejection_reason,
        canceled_at=row.canceled_at,
        canceled_by="system" if expired else row.canceled_by,
        cancellation_reason="approval_timeout" if expired else row.cancellation_reason,
    )


def get_reservation(db: Session, user_id: UUID, reservation_id: UUID) -> ReservationDetail:
    row, pet_name = _find(db, user_id, reservation_id)
    return _detail(row, pet_name, datetime.now(UTC))


def cancel_reservation(db: Session, user_id: UUID, reservation_id: UUID) -> ReservationDetail:
    row, pet_name = _find(db, user_id, reservation_id, lock=True)
    now = datetime.now(UTC)
    # 재시도해도 취소 시각과 주체를 덮어쓰지 않는다.
    if row.status == "canceled" and row.canceled_by == "user":
        return _detail(row, pet_name, now)
    if not _can_cancel(row, now):
        raise HTTPException(409, "현재 이 예약은 취소할 수 없어요.")
    row.status = "canceled"
    row.canceled_by = "user"
    row.canceled_at = now
    notify_reservation(db, row)
    result = _detail(row, pet_name, now)
    db.commit()
    return result


def _seller_history(user_id: UUID):
    return seller_reservations(user_id).join(Pet, Pet.id == Reservation.pet_id)


def list_seller_reservations(
    db: Session, user_id: UUID, *, limit: int, offset: int
) -> list[ReservationSummary]:
    rows = db.execute(
        _seller_history(user_id)
        .add_columns(Pet.name)
        .order_by(Reservation.created_at.desc(), Reservation.id.desc())
        .limit(limit)
        .offset(offset)
    )
    now = datetime.now(UTC)
    return [_summary(row, name, now, seller=True) for row, name in rows]


def get_seller_reservation(
    db: Session, user_id: UUID, reservation_id: UUID
) -> SellerReservationDetail:
    result = db.execute(
        _seller_history(user_id).add_columns(Pet).where(Reservation.id == reservation_id)
    ).one_or_none()
    if result is None:
        raise HTTPException(404, "예약을 찾을 수 없습니다.")
    row, pet = result
    allergies = db.scalars(
        select(PetAllergy.raw_name)
        .where(PetAllergy.pet_id == pet.id)
        .order_by(PetAllergy.raw_name, PetAllergy.id)
    ).all()
    return SellerReservationDetail(
        **_detail(row, pet.name, datetime.now(UTC), seller=True).model_dump(),
        breed=pet.breed,
        weight_kg=pet.weight_kg,
        allergy_status=pet.allergy_status,
        allergies=list(allergies),
        gender=pet.gender,
        birth_date=pet.birth_date,
        is_birth_date_estimated=pet.is_birth_date_estimated,
        neuter_status=pet.neuter_status,
    )
