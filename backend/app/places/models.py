from datetime import datetime, time
from typing import Any
from uuid import UUID, uuid4

from sqlalchemy import CheckConstraint, ForeignKey
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import Mapped, mapped_column

from app.core.db import Base, Timestamps


class Place(Timestamps, Base):
    """장소 하나. 입점한 미용실·호텔과 공공데이터에서 가져온 업체·동물병원을 함께 담는다."""

    __tablename__ = "places"
    __table_args__ = (
        CheckConstraint("grooming_capacity > 0", name="grooming_capacity"),
        CheckConstraint("booking_mode IN ('auto', 'manual')", name="booking_mode"),
    )

    id: Mapped[UUID] = mapped_column(primary_key=True, default=uuid4)
    # 판매자가 없는 공공데이터 장소는 비운다
    store_id: Mapped[UUID | None] = mapped_column(ForeignKey("seller_stores.id"), index=True)
    name: Mapped[str]
    # grooming, hotel, hospital. 병원은 다른 업종과 함께 쓰지 않는다
    categories: Mapped[list[str]] = mapped_column(JSONB(none_as_null=True))
    description: Mapped[str | None]
    phone: Mapped[str | None]
    # 작성 중인 가게는 주소와 좌표가 없을 수 있다. 공개할 때 코드로 검사한다
    address: Mapped[str | None]
    latitude: Mapped[float | None]
    longitude: Mapped[float | None]
    # 모르면 null. weekday는 0이 월요일이고 빠진 요일은 휴무다. 예: {"hours": [{"weekday": 0,
    # "open": "10:00", "close": "19:00", "breaks": [{"start": "13:00", "end": "14:00"}]}],
    # "raw": "월 10:00~19:00"}
    business_hours: Mapped[dict[str, Any] | None] = mapped_column(JSONB(none_as_null=True))
    check_in_time: Mapped[time | None]
    check_out_time: Mapped[time | None]
    grooming_capacity: Mapped[int | None]  # 미용실이 같은 시간에 받는 마릿수
    booking_mode: Mapped[str | None]  # auto 즉시 확정, manual 승인 후 확정. 병원은 null
    requirements: Mapped[list[str]] = mapped_column(JSONB(none_as_null=True), default=list)
    cancel_policy: Mapped[str | None]
    s3_key: Mapped[str | None]  # 대표 사진
    image_keys: Mapped[list[str]] = mapped_column(JSONB(none_as_null=True), default=list)
    is_active: Mapped[bool] = mapped_column(default=False, server_default="false")
    # 가상 업체 여부. 공공데이터 미용실·호텔은 체험 예약만 허용하고 후기는 가상 업체에만 쓴다.
    is_demo: Mapped[bool] = mapped_column(default=False, server_default="false")
    # 공공데이터의 고유 번호. 사장님이 직접 등록한 가게는 비운다
    source_key: Mapped[str | None] = mapped_column(unique=True)
    kakao_place_id: Mapped[str | None]
    tags: Mapped[list[str]] = mapped_column(JSONB(none_as_null=True), default=list)
    is_24_hours: Mapped[bool | None]  # 확인하지 못했으면 null
    verified_at: Mapped[datetime | None]  # 운영 정보를 확인한 시각. 수의사 자격과 관계없다


class PlaceService(Timestamps, Base):
    """미용 메뉴 하나 또는 호텔 객실 유형 하나. 예약이 가리킬 수 있어 지우지 않고 끈다."""

    __tablename__ = "place_services"
    __table_args__ = (
        CheckConstraint("service_type IN ('grooming', 'hotel', 'hospital')", name="service_type"),
        CheckConstraint("price >= 0", name="price"),
        CheckConstraint("duration_minutes > 0", name="duration_minutes"),
        CheckConstraint("capacity > 0", name="capacity"),
    )

    id: Mapped[UUID] = mapped_column(primary_key=True, default=uuid4)
    place_id: Mapped[UUID] = mapped_column(ForeignKey("places.id"), index=True)
    service_type: Mapped[str]
    name: Mapped[str]
    description: Mapped[str | None]
    # 미용은 1회, 호텔은 1박 가격. weight_pricing이 있으면 가장 싼 구간의 가격이다
    price: Mapped[int]
    duration_minutes: Mapped[int | None]  # 호텔은 null
    capacity: Mapped[int | None]  # 호텔 객실 수. 미용은 places.grooming_capacity를 쓴다
    # overKg 초과, maxKg 이하. null이면 전 체중이 price로 같다.
    # 예: [{"overKg": null, "maxKg": 5, "price": 45000, "durationMinutes": 90}]
    weight_pricing: Mapped[list[dict[str, Any]] | None] = mapped_column(JSONB(none_as_null=True))
    # 추가금 목록. 항목의 뜻은 docs/store-db-proposal.md에 있다
    extra_options: Mapped[list[dict[str, Any]]] = mapped_column(
        JSONB(none_as_null=True), default=list
    )
    s3_key: Mapped[str | None]
    is_active: Mapped[bool] = mapped_column(default=True, server_default="true")


class ServiceAvailability(Timestamps, Base):
    """휴무나 수량 변경처럼 평소 일정과 다른 기간 하나. 평소 일정은 영업시간으로 계산한다."""

    __tablename__ = "service_availability"
    __table_args__ = (
        CheckConstraint("ends_at > starts_at", name="period"),
        CheckConstraint("capacity >= 0", name="capacity"),
    )

    id: Mapped[UUID] = mapped_column(primary_key=True, default=uuid4)
    place_id: Mapped[UUID] = mapped_column(ForeignKey("places.id"), index=True)
    # null이면 장소 전체 휴무이고 capacity는 0만 쓴다.
    # 이것과 같은 장소의 서비스인지는 DB가 막지 못해 저장할 때 코드로 검사한다
    service_id: Mapped[UUID | None] = mapped_column(ForeignKey("place_services.id"), index=True)
    starts_at: Mapped[datetime]
    ends_at: Mapped[datetime]
    # 그 기간에 받을 수량. 0이면 예약을 받지 않는다
    capacity: Mapped[int] = mapped_column(default=0, server_default="0")
    reason: Mapped[str | None]  # 사장님만 보는 메모
