"""예약과 같은 트랜잭션에서 수신자별 종 알림을 저장한다."""

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.notifications.service import create_notification
from app.pets.service import KST
from app.places.models import Place, PlaceService
from app.reservations.models import Reservation
from app.seller.models import SellerStore


def notify_license_unavailable(db: Session, row: Reservation) -> bool:
    """같은 예약의 휴폐업 안내는 재실행해도 한 번만 저장한다."""
    snapshot = row.quote_snapshot
    return create_notification(
        db,
        user_id=row.user_id,
        event_key=f"reservation:{row.id}:license_unavailable",
        type="reservation_license_unavailable",
        message=(
            f"{snapshot['placeName']} · {snapshot['serviceName']} "
            f"{row.start_at.astimezone(KST):%m월 %d일 %H:%M} · "
            "[체험 예약] 해당 업종의 휴업 또는 폐업이 확인됐어요. "
            "기존 예약은 유지되며 실제 업체에는 전달되지 않습니다."
        ),
        link=f"/my-page/reservations/{row.id}",
    )


def notify_reservation(db: Session, row: Reservation) -> None:
    guardian = seller = None
    event = row.status
    if row.status == "pending":
        seller = "새 예약 신청이 도착했어요."
    elif row.status == "confirmed":
        guardian = "예약이 확정됐어요."
        if row.booking_mode == "auto":
            seller = "새 예약이 즉시 확정됐어요."
    elif row.status == "rejected":
        guardian = f"예약이 거절됐어요. 사유: {row.rejection_reason}"
    elif row.status == "canceled":
        if row.canceled_by == "seller":
            guardian = f"업체가 예약을 취소했어요. 사유: {row.cancellation_reason}"
        elif row.canceled_by == "user":
            seller = (
                "보호자가 예약 신청을 철회했어요."
                if row.decided_at is None
                else "보호자가 예약을 취소했어요."
            )
        elif row.canceled_by == "system":
            event = "approval_timeout"
            guardian = "수락 기한이 지나 예약 신청이 자동 취소됐어요."
            seller = "수락 기한이 지나 예약 신청이 만료됐어요."
    else:
        return

    snapshot = row.quote_snapshot
    title = (
        f"{snapshot['placeName']} · {snapshot['serviceName']} "
        f"{row.start_at.astimezone(KST):%m월 %d일 %H:%M}"
    )
    key = f"reservation:{row.id}:{event}"
    if guardian:
        if snapshot.get("isTrial"):
            guardian = f"[체험 예약] 실제 업체에 전달되지 않습니다. {guardian}"
        create_notification(
            db,
            user_id=row.user_id,
            event_key=key,
            type=f"reservation_{event}",
            message=f"{title} · {guardian}",
            link=f"/my-page/reservations/{row.id}",
        )
    if seller and not snapshot.get("isTrial"):
        seller_id = db.scalar(
            select(SellerStore.user_id)
            .join(Place, Place.store_id == SellerStore.id)
            .join(PlaceService, PlaceService.place_id == Place.id)
            .where(PlaceService.id == row.service_id)
        )
        # 판매자가 연결되지 않은 가상 업체는 보호자 알림만 저장한다.
        if seller_id is not None and not (guardian and seller_id == row.user_id):
            create_notification(
                db,
                user_id=seller_id,
                event_key=key,
                type=f"reservation_{event}",
                message=f"{title} · {seller}",
                link="/seller",
            )
