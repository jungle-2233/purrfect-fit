"""이용 시간이 방금 끝난 예시 예약을 하나 넣는다. 화면으로는 지난 시각에 예약할 수 없어서 쓴다.

실행: uv run python -m app.visit_records.seed --seller 사장님이메일 --guardian 보호자이메일
입점 화면에서 가게와 메뉴를, 보호자 계정에서 강아지를 먼저 등록한다.
다시 실행하면 완료와 기록, 후기를 지우고 처음으로 돌린다. 이 컴퓨터의 DB에서만 쓴다.
"""

import argparse
from datetime import UTC, datetime, timedelta
from uuid import UUID, uuid5

from sqlalchemy import delete, select
from sqlalchemy.orm import Session

from app.core import storage
from app.core.db import engine, import_models
from app.pets.models import Pet
from app.place_reviews.models import PlaceReview
from app.places.models import Place, PlaceService
from app.reservations.models import Reservation
from app.seller.models import SellerStore
from app.users.models import User
from app.visit_records.models import VisitRecord


def add_finished_reservation(db: Session, seller_email: str, guardian_email: str) -> UUID:
    found = db.execute(
        select(Place, PlaceService)
        .join(PlaceService, PlaceService.place_id == Place.id)
        .join(SellerStore, SellerStore.id == Place.store_id)
        .join(User, User.id == SellerStore.user_id)
        .where(User.email == seller_email, Place.is_demo.is_(True), PlaceService.is_active)
        .order_by(PlaceService.created_at, PlaceService.id)
    ).first()
    pet = db.scalars(
        select(Pet)
        .join(User, User.id == Pet.user_id)
        .where(User.email == guardian_email)
        .order_by(Pet.created_at, Pet.id)
    ).first()
    if found is None or pet is None:
        raise ValueError("사장님의 가게와 메뉴, 보호자의 강아지를 먼저 등록해 주세요.")
    place, service = found

    reservation_id = uuid5(pet.id, str(service.id))  # 다시 실행해도 같은 예약을 쓴다
    old = db.scalar(select(VisitRecord).where(VisitRecord.reservation_id == reservation_id))
    keys = old.image_keys if old else []
    db.execute(delete(VisitRecord).where(VisitRecord.reservation_id == reservation_id))
    db.execute(delete(PlaceReview).where(PlaceReview.reservation_id == reservation_id))

    now = datetime.now(UTC)
    is_hotel = service.service_type == "hotel"
    minutes = None if is_hotel else service.duration_minutes or 60
    db.merge(
        Reservation(
            id=reservation_id,
            user_id=pet.user_id,
            pet_id=pet.id,
            service_id=service.id,
            start_at=now - (timedelta(days=1) if is_hotel else timedelta(minutes=minutes + 1)),
            end_at=now - timedelta(minutes=1),
            total_price=service.price,
            status="confirmed",
            booking_mode="auto",
            completed_at=None,
            no_show_at=None,
            selected_options=[],
            quote_snapshot={
                "placeId": str(place.id),
                "placeName": place.name,
                "serviceName": service.name,
                "serviceType": service.service_type,
                "estimatedPrice": service.price,
                "basePrice": service.price,
                "durationMinutes": minutes,
                "nights": 1 if is_hotel else None,
                "options": [],
                "onSiteFeeNotes": [],
                "requirements": place.requirements,
                "cancelPolicy": place.cancel_policy,
                "requirementsAccepted": True,
                "cancelPolicyAccepted": True,
            },
        )
    )
    db.commit()
    for key in keys:
        storage.delete_image(key)
    return reservation_id


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--seller", required=True)
    parser.add_argument("--guardian", required=True)
    args = parser.parse_args()
    if engine.url.host not in ("localhost", "127.0.0.1"):
        raise SystemExit("이 컴퓨터의 DB에서만 실행할 수 있습니다.")
    import_models()
    try:
        with Session(engine) as session:
            created = add_finished_reservation(session, args.seller, args.guardian)
    except ValueError as error:
        raise SystemExit(str(error)) from error
    print("이용이 끝난 예시 예약을 넣었습니다:", created)
