from dataclasses import dataclass
from datetime import UTC, datetime, timedelta
from uuid import UUID

from fastapi import HTTPException
from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.core import storage
from app.core.images import Image
from app.notifications.service import create_notification
from app.places.models import Place, PlaceService
from app.reservations.models import Reservation
from app.reservations.service import seller_reservations
from app.visit_records.models import VisitRecord
from app.visit_records.schemas import (
    MyRecordRead,
    RecordCreate,
    SellerRecordRead,
    VisitRecordRead,
)

WRITE_DAYS = 3
# 한 일과 좋았던 일만 둔다. 나쁜 일은 특이사항에 글로 적는다
CHECKS = {
    "grooming": ("bath", "haircut", "nails", "ears", "paws", "comfortable"),
    "hotel": ("ate_well", "walked", "pooped", "slept_well", "played"),
}
TITLES = {"grooming": "오늘의 미용 기록", "hotel": "숙박 기록"}


@dataclass(frozen=True)
class Target:
    """기록을 쓸 예약. DB 연결을 닫은 뒤에도 쓰도록 필요한 값만 옮긴다."""

    reservation_id: UUID
    guardian_id: UUID
    service_type: str
    place_name: str


def get_target(db: Session, seller_id: UUID, reservation_id: UUID) -> Target:
    """지금 기록을 쓸 수 있는 내 가게의 예약인지 확인한다."""
    row = _seller_reservation(db, seller_id, reservation_id)
    if row.status != "completed":
        raise HTTPException(409, "이용을 완료한 예약에만 기록을 남길 수 있어요.")
    if row.quote_snapshot["serviceType"] not in CHECKS:
        raise HTTPException(409, "미용과 숙박 예약에만 기록을 남길 수 있어요.")
    if _find(db, reservation_id) is not None:
        raise _already_sent()
    if not _in_time(row):
        raise HTTPException(409, f"기록은 완료한 뒤 {WRITE_DAYS}일 안에만 남길 수 있어요.")
    snapshot = row.quote_snapshot
    return Target(row.id, row.user_id, snapshot["serviceType"], snapshot["placeName"])


def create_record(
    db: Session, target: Target, data: RecordCreate, photos: list[Image]
) -> VisitRecordRead:
    allowed = CHECKS[target.service_type]
    if not set(data.checks) <= set(allowed):
        raise HTTPException(422, "이 업종에 없는 체크 항목입니다.")
    if not (data.checks or data.memo or data.special_note or photos):
        raise HTTPException(422, "사진, 체크 항목, 메모, 특이사항 중 하나는 넣어 주세요.")

    keys: list[str] = []
    try:
        for photo in photos:
            keys.append(storage.save_image(f"visits/{target.reservation_id}", photo))
        record = VisitRecord(
            reservation_id=target.reservation_id,
            checks=[check for check in allowed if check in data.checks],
            memo=data.memo or None,
            special_note=data.special_note or None,
            image_keys=keys,
        )
        db.add(record)
        db.flush()
        _notify(db, target, record)
        db.commit()
    except Exception as error:
        db.rollback()
        for key in keys:
            storage.delete_image(key)
        if isinstance(error, IntegrityError):  # 같은 기록이 동시에 두 번 온 경우
            raise _already_sent() from error
        raise
    return _read(record, target.service_type)


def get_seller_record(db: Session, seller_id: UUID, reservation_id: UUID) -> SellerRecordRead:
    row = _seller_reservation(db, seller_id, reservation_id)
    service_type = row.quote_snapshot["serviceType"]
    record = _find(db, reservation_id)
    return SellerRecordRead(
        record=_read(record, service_type) if record else None,
        can_write=record is None and service_type in CHECKS and _in_time(row),
    )


def get_record(db: Session, user_id: UUID, reservation_id: UUID) -> MyRecordRead | None:
    row = _my_reservation(db, user_id, reservation_id)
    record = _find(db, reservation_id)
    if record is None:
        return None
    phone = db.scalar(
        select(Place.phone)
        .join(PlaceService, PlaceService.place_id == Place.id)
        .where(PlaceService.id == row.service_id)
    )
    read = _read(record, row.quote_snapshot["serviceType"])
    return MyRecordRead(**read.model_dump(), place_phone=phone)


def delete_record(db: Session, user_id: UUID, reservation_id: UUID, record_id: UUID) -> None:
    _my_reservation(db, user_id, reservation_id)
    record = _find(db, reservation_id)
    if record is None:
        raise HTTPException(404, "기록을 찾을 수 없습니다.")
    if record.id != record_id:  # 지운 뒤 가게가 다시 보낸 기록을 예전 화면에서 지우지 않는다
        raise HTTPException(409, "가게가 기록을 다시 보냈어요. 새 기록을 확인해 주세요.")
    keys = record.image_keys
    db.delete(record)
    db.commit()
    for key in keys:
        storage.delete_image(key)


def _seller_reservation(db: Session, seller_id: UUID, reservation_id: UUID) -> Reservation:
    row = db.scalar(seller_reservations(seller_id).where(Reservation.id == reservation_id))
    if row is None:
        raise _not_found()
    return row


def _my_reservation(db: Session, user_id: UUID, reservation_id: UUID) -> Reservation:
    query = select(Reservation).where(
        Reservation.id == reservation_id, Reservation.user_id == user_id
    )
    row = db.scalar(query)
    if row is None:
        raise _not_found()
    return row


def _find(db: Session, reservation_id: UUID) -> VisitRecord | None:
    return db.scalar(select(VisitRecord).where(VisitRecord.reservation_id == reservation_id))


def _in_time(row: Reservation) -> bool:
    return (
        row.status == "completed"
        and row.completed_at is not None
        and datetime.now(UTC) <= row.completed_at + timedelta(days=WRITE_DAYS)
    )


def _notify(db: Session, target: Target, record: VisitRecord) -> None:
    # 기록을 지워도 알림은 남으므로 특이사항의 원문은 넣지 않는다
    hint = " 꼭 확인할 내용이 있어요." if record.special_note else ""
    create_notification(
        db,
        user_id=target.guardian_id,
        event_key=f"visit_record:{record.id}",
        type="reservation_record",
        message=f"{target.place_name} · {TITLES[target.service_type]}이 도착했어요.{hint}",
        link=f"/my-page/reservations/{target.reservation_id}",
    )


def _read(record: VisitRecord, service_type: str) -> VisitRecordRead:
    return VisitRecordRead(
        record_id=record.id,
        reservation_id=record.reservation_id,
        service_type=service_type,
        checks=record.checks,
        memo=record.memo,
        special_note=record.special_note,
        image_urls=[storage.image_url(key) for key in record.image_keys],
        created_at=record.created_at,
    )


def _not_found() -> HTTPException:
    return HTTPException(404, "예약을 찾을 수 없습니다.")


def _already_sent() -> HTTPException:
    return HTTPException(409, "이미 기록을 보낸 예약입니다.")
