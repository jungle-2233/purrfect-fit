"""공공데이터 원본을 바꾸지 않고 체험용 일정과 메뉴를 구성한다."""

from datetime import time
from uuid import UUID, uuid5

from fastapi import HTTPException
from sqlalchemy.orm import Session

from app.places.models import Place, PlaceService

TRIAL_NOTICE = "체험용 예약입니다. 실제 업체에 전달되지 않으며 결제되지 않습니다."


def allows_trial(place: Place) -> bool:
    return bool(
        not place.is_demo
        and place.is_active
        and (place.source_key or "").strip()
        and place.address
        and place.latitude is not None
        and -90 <= place.latitude <= 90
        and place.longitude is not None
        and -180 <= place.longitude <= 180
        and place.categories
        and set(place.categories) <= {"grooming", "hotel"}
    )


def trial_settings(place: Place) -> Place:
    # 세션에 등록하지 않는 계산용 객체다. 원본 영업시간과 판매자 설정은 유지한다.
    return Place(
        id=place.id,
        name=place.name,
        categories=place.categories,
        is_demo=False,
        booking_mode="auto",
        grooming_capacity=1,
        check_in_time=time(15),
        check_out_time=time(12),
        business_hours={
            "hours": [{"weekday": day, "open": "09:00", "close": "20:00"} for day in range(7)]
        },
        requirements=[TRIAL_NOTICE, "예시 운영시간은 매일 09:00~20:00입니다."],
        cancel_policy="체험 예약은 이용 시작 전까지 마이페이지에서 취소할 수 있습니다.",
    )


def trial_services(place: Place) -> list[PlaceService]:
    # 이름·주소·요금이 바뀌어도 업체 ID와 업종이 같으면 동일한 서비스다.
    return [
        PlaceService(
            id=uuid5(place.id, f"trial/{kind}"),
            place_id=place.id,
            service_type=kind,
            name="체험용 전체 미용" if kind == "grooming" else "체험용 스탠다드룸",
            price=45000 if kind == "grooming" else 40000,
            duration_minutes=90 if kind == "grooming" else None,
            capacity=5 if kind == "hotel" else None,
            extra_options=[],
            is_active=True,
        )
        for kind in ("grooming", "hotel")
        if kind in place.categories
    ]


def booking_service(
    db: Session, place: Place | None, service_id: UUID
) -> tuple[Place, PlaceService]:
    """상세에 노출한 메뉴만 견적·신청 양쪽에서 허용한다."""
    if not place or not place.is_active or "hospital" in place.categories:
        raise HTTPException(404, "예약할 수 있는 업체를 찾을 수 없습니다.")
    if allows_trial(place):
        for service in trial_services(place):
            if service.id == service_id:
                return trial_settings(place), service
    elif place.is_demo:
        service = db.get(PlaceService, service_id)
        if (
            service
            and service.place_id == place.id
            and service.is_active
            and service.service_type in place.categories
        ):
            return place, service
    raise HTTPException(404, "예약할 수 있는 서비스를 찾을 수 없습니다.")
