"""사장님이 자기 가게, 메뉴·객실, 휴무를 등록하고 공개한다."""

from collections.abc import Sequence
from dataclasses import dataclass
from datetime import date, datetime
from typing import Any
from uuid import UUID
from zoneinfo import ZoneInfo

from fastapi import HTTPException
from sqlalchemy import Select, select
from sqlalchemy.orm import Session

from app.codes.models import CommonCode
from app.places.models import Place, PlaceService, ServiceAvailability
from app.places.seller_schemas import (
    AvailabilityInput,
    AvailabilityRead,
    PlaceCreate,
    PlaceRead,
    PlaceUpdate,
    ServiceInput,
    ServiceRead,
)
from app.seller.models import SellerStore
from app.users.models import User


def list_places(db: Session, user_id: UUID) -> list[PlaceRead]:
    rows = db.scalars(_my_places(user_id).order_by(Place.created_at))
    return [_read(db, place) for place in rows]


def get_place(db: Session, user_id: UUID, place_id: UUID) -> PlaceRead:
    return _read(db, _find(db, user_id, place_id))


def create_place(db: Session, user_id: UUID, data: PlaceCreate) -> PlaceRead:
    """비공개 가게를 만든다. 판매자가 아니던 계정은 여기서 판매자가 된다."""
    # 동시에 눌러도 가게가 둘 생기지 않게 회원 줄을 잠그고 확인한다
    db.execute(select(User.id).where(User.id == user_id).with_for_update())
    store = db.scalar(select(SellerStore).where(SellerStore.user_id == user_id))
    if store is None:
        store = SellerStore(user_id=user_id, store_name=data.name)
        db.add(store)
        db.flush()
    elif db.scalar(_my_places(user_id).limit(1)):
        raise HTTPException(409, "계정 하나에 가게 하나만 등록할 수 있습니다.")
    # 지금은 입점한 가게도 모두 가상 업체다. 그래야 바로 견적과 예약을 써 볼 수 있다
    place = Place(store_id=store.id, is_demo=True, **data.model_dump())
    db.add(place)
    return _save(db, place)


def update_place(db: Session, user_id: UUID, place_id: UUID, data: PlaceUpdate) -> PlaceRead:
    place = _find(db, user_id, place_id)
    values = data.model_dump(exclude_unset=True, exclude={"business_hours"})
    if "business_hours" in data.model_fields_set:
        hours = data.business_hours
        values["business_hours"] = hours and hours.model_dump(mode="json", by_alias=True)
    used = {row.service_type for row in _services(db, place) if row.is_active}
    if not used.issubset(values.get("categories", place.categories)):
        raise HTTPException(422, "그 업종의 메뉴나 객실을 먼저 꺼 주세요.")
    for name, value in values.items():
        setattr(place, name, value)
    return _save(db, place)


def set_public(db: Session, user_id: UUID, place_id: UUID, is_active: bool) -> PlaceRead:
    place = _find(db, user_id, place_id)
    place.is_active = is_active
    return _save(db, place)


@dataclass(frozen=True)
class PhotoTarget:
    """요금표 사진을 읽을 때 필요한 값. DB를 닫은 뒤에도 쓸 수 있다."""

    categories: list[str]
    breed_codes: dict[str, str]  # 견종 이름 → 코드
    today: date


def get_photo_target(db: Session, user_id: UUID, place_id: UUID) -> PhotoTarget:
    place = _find(db, user_id, place_id)
    breeds = db.execute(
        select(CommonCode.name, CommonCode.code)
        .where(CommonCode.group_code == "BREED", CommonCode.code.not_in(["mix", "etc"]))
        .order_by(CommonCode.sort_order)
    )
    return PhotoTarget(
        categories=list(place.categories),
        breed_codes={name: code for name, code in breeds},
        today=datetime.now(ZoneInfo("Asia/Seoul")).date(),
    )


def add_service(db: Session, user_id: UUID, place_id: UUID, data: ServiceInput) -> PlaceRead:
    place = _find(db, user_id, place_id)
    db.add(PlaceService(place_id=place.id, **_service_values(db, place, data)))
    return _save(db, place)


def replace_service(
    db: Session, user_id: UUID, place_id: UUID, service_id: UUID, data: ServiceInput
) -> PlaceRead:
    place = _find(db, user_id, place_id)
    service = _find_service(db, place, service_id)
    if service.service_type != data.service_type:
        raise HTTPException(422, "메뉴와 객실은 서로 바꿀 수 없습니다. 새로 등록해 주세요.")
    for name, value in _service_values(db, place, data).items():
        setattr(service, name, value)
    return _save(db, place)


def list_availability(db: Session, user_id: UUID, place_id: UUID) -> list[AvailabilityRead]:
    place = _find(db, user_id, place_id)
    rows = db.scalars(
        select(ServiceAvailability)
        .where(ServiceAvailability.place_id == place.id)
        .order_by(ServiceAvailability.starts_at)
    )
    return [_read_availability(row) for row in rows]


def add_availability(
    db: Session, user_id: UUID, place_id: UUID, data: AvailabilityInput
) -> AvailabilityRead:
    place = _find(db, user_id, place_id)
    if data.service_id is not None:
        _find_service(db, place, data.service_id)
    row = ServiceAvailability(place_id=place.id, **data.model_dump())
    db.add(row)
    db.commit()
    return _read_availability(row)


def delete_availability(db: Session, user_id: UUID, place_id: UUID, availability_id: UUID) -> None:
    place = _find(db, user_id, place_id)
    row = db.get(ServiceAvailability, availability_id)
    if row is None or row.place_id != place.id:
        raise HTTPException(404, "휴무를 찾을 수 없습니다.")
    db.delete(row)
    db.commit()


def find_missing(place: Place, services: Sequence[PlaceService]) -> list[str]:
    """공개하려면 더 채워야 할 것. 요금은 저장할 때 이미 검사했다."""
    is_salon, is_hotel = "grooming" in place.categories, "hotel" in place.categories
    offered = {service.service_type for service in services if service.is_active}
    checks = [
        (place.address and place.latitude is not None and place.longitude is not None, "주소"),
        (place.business_hours, "영업시간"),
        (place.booking_mode, "예약 확정 방식"),
        (not is_salon or place.grooming_capacity, "동시에 받는 마릿수"),
        (not is_salon or "grooming" in offered, "미용 메뉴"),
        (not is_hotel or (place.check_in_time and place.check_out_time), "입실·퇴실 시각"),
        (not is_hotel or "hotel" in offered, "객실"),
    ]
    return [name for is_filled, name in checks if not is_filled]


def _my_places(user_id: UUID) -> Select[tuple[Place]]:
    """입점 화면에서 관리할 수 있는 내 가게. 상담용으로 연결한 병원과 실제 업체는 뺀다."""
    return (
        select(Place)
        .join(SellerStore)
        .where(
            SellerStore.user_id == user_id,
            Place.is_demo,
            ~Place.categories.has_key("hospital"),
        )
    )


def _find(db: Session, user_id: UUID, place_id: UUID) -> Place:
    """내 가게를 잠그고 읽는다. 동시에 고쳐도 빠진 것이 있는 채로 공개되지 않는다."""
    place = db.scalar(_my_places(user_id).where(Place.id == place_id).with_for_update(of=Place))
    if place is None:
        raise HTTPException(404, "가게를 찾을 수 없습니다.")
    return place


def _find_service(db: Session, place: Place, service_id: UUID) -> PlaceService:
    service = db.get(PlaceService, service_id)
    if service is None or service.place_id != place.id:
        raise HTTPException(404, "메뉴나 객실을 찾을 수 없습니다.")
    return service


def _services(db: Session, place: Place) -> Sequence[PlaceService]:
    return db.scalars(
        select(PlaceService)
        .where(PlaceService.place_id == place.id)
        .order_by(PlaceService.created_at, PlaceService.id)
    ).all()


def _service_values(db: Session, place: Place, data: ServiceInput) -> dict[str, Any]:
    if data.service_type not in place.categories:
        raise HTTPException(422, "가게의 업종에 없는 메뉴나 객실입니다.")
    breeds = {code for option in data.extra_options for code in option.breed_codes}
    known = db.scalars(
        select(CommonCode.code).where(CommonCode.group_code == "BREED", CommonCode.code.in_(breeds))
    )
    if breeds.difference(known):
        raise HTTPException(422, "목록에 없는 견종이 있습니다.")
    # JSON 칸 안의 이름은 camelCase다
    pricing = data.model_dump(mode="json", by_alias=True)
    return data.model_dump(exclude={"weight_pricing", "extra_options"}) | {
        "weight_pricing": pricing["weightPricing"],
        "extra_options": pricing["extraOptions"],
    }


def _save(db: Session, place: Place) -> PlaceRead:
    """공개한 가게는 고친 뒤에도 필요한 값이 다 있어야 저장한다."""
    db.flush()
    result = _read(db, place)
    if place.is_active and result.missing:
        db.rollback()
        raise HTTPException(422, f"공개하려면 필요해요: {', '.join(result.missing)}")
    db.commit()
    return result


def _read(db: Session, place: Place) -> PlaceRead:
    services = _services(db, place)
    values = {name: getattr(place, name) for name in PlaceRead.model_fields if hasattr(place, name)}
    return PlaceRead(
        **values,
        place_id=place.id,
        services=[
            ServiceRead(
                service_id=row.id,
                **{n: getattr(row, n) for n in ServiceRead.model_fields if n != "service_id"},
            )
            for row in services
        ],
        missing=find_missing(place, services),
    )


def _read_availability(row: ServiceAvailability) -> AvailabilityRead:
    return AvailabilityRead(
        availability_id=row.id,
        service_id=row.service_id,
        starts_at=row.starts_at,
        ends_at=row.ends_at,
        capacity=row.capacity,
        reason=row.reason,
    )
