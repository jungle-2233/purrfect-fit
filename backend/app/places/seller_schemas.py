from datetime import date, time
from typing import Annotated, Literal, Self
from uuid import UUID, uuid4

from pydantic import AwareDatetime, Field, model_validator

from app.core.schemas import ApiModel
from app.pets.schemas import StrictModel, Text
from app.places.schemas import (
    BusinessHours,
    ExtraOption,
    Minutes,
    SellerServiceType,
    ServicePricing,
    WeightBand,
)

# 가게 하나는 미용실이나 호텔 중 하나만 한다
Categories = Annotated[list[SellerServiceType], Field(min_length=1, max_length=1)]
Count = Annotated[int, Field(gt=0)]


class PlaceCreate(StrictModel):
    name: Text
    categories: Categories  # 동물병원은 수의사 상담 단계에서 받는다


class PlaceUpdate(PlaceCreate):
    """보낸 값만 고친다. 비우려면 null을 보낸다."""

    name: Text = ""  # 안 보내도 되게 할 뿐, 이 빈 값은 저장하지 않는다
    categories: Categories = ["grooming"]  # 위와 같다
    description: Text | None = None
    phone: Text | None = None
    address: Text | None = None
    latitude: Annotated[float, Field(ge=-90, le=90)] | None = None
    longitude: Annotated[float, Field(ge=-180, le=180)] | None = None
    business_hours: BusinessHours | None = None
    check_in_time: time | None = None
    check_out_time: time | None = None
    grooming_capacity: Count | None = None
    booking_mode: Literal["auto", "manual"] | None = None
    requirements: list[Text] = []
    cancel_policy: Text | None = None

    @model_validator(mode="after")
    def check_location(self) -> Self:
        # 주소만 바뀌면 지도에는 옛 위치가 남는다
        location = {"address", "latitude", "longitude"}
        if 0 < len(location & self.model_fields_set) < 3:
            raise ValueError("주소와 좌표는 함께 보내야 합니다.")
        return self


class ExtraOptionInput(ExtraOption):
    id: UUID = Field(default_factory=uuid4)  # 새 추가금은 비워 보내고, 고칠 때는 받은 번호를 보낸다


class ServiceInput(ServicePricing, StrictModel):
    """메뉴·객실 하나의 전체 값. 고칠 때도 전부 보낸다."""

    service_type: SellerServiceType
    name: Text
    description: Text | None = None
    capacity: Count | None = None
    extra_options: list[ExtraOptionInput] = []
    is_active: bool = True

    @model_validator(mode="after")
    def check_capacity(self) -> Self:
        if (self.service_type == "hotel") != (self.capacity is not None):
            raise ValueError("객실 수는 호텔에만, 반드시 넣어야 합니다.")
        return self


class DraftBand(ApiModel):
    label: str | None  # 사진에 적힌 구간 글자. 예: "소형견"
    over_kg: float | None
    max_kg: float | None
    price: int | None
    duration_minutes: int | None


class DraftExtra(ApiModel):
    name: str
    amount_type: Literal["fixed", "percent", "hourly"]
    amount: int
    is_per_night: bool
    extra_minutes: int | None
    apply_mode: Literal["auto", "guardian", "onsite"]
    auto_rule: Literal["breed", "double_coat", "date_range"] | None
    breed_codes: list[str]
    starts_on: date | None
    ends_on: date | None


class DraftService(ApiModel):
    """사진에서 읽은 메뉴·객실. ServiceInput과 칸이 같지만 못 읽은 칸은 null이다."""

    service_type: SellerServiceType
    name: str
    price: int | None = None
    duration_minutes: int | None = None
    weight_pricing: list[DraftBand] | None = None
    extra_options: list[DraftExtra] = []


class PricePhotoRead(ApiModel):
    services: list[DraftService]
    notes: list[str]  # 옮기지 못했거나 사장님이 확인해야 하는 것


class AvailabilityInput(StrictModel):
    """휴무나 수량 변경 하나. service_id가 없으면 업체 전체 휴무다."""

    service_id: UUID | None = None
    starts_at: AwareDatetime
    ends_at: AwareDatetime
    capacity: Annotated[int, Field(ge=0)] = 0
    reason: Text | None = None

    @model_validator(mode="after")
    def check(self) -> Self:
        if self.ends_at <= self.starts_at:
            raise ValueError("끝나는 시각은 시작보다 늦어야 합니다.")
        if self.service_id is None and self.capacity:
            raise ValueError("수량을 바꾸려면 메뉴나 객실을 골라야 합니다.")
        return self


class AvailabilityRead(ApiModel):
    availability_id: UUID
    service_id: UUID | None
    starts_at: AwareDatetime
    ends_at: AwareDatetime
    capacity: int
    reason: str | None


class ServiceRead(ApiModel):
    service_id: UUID
    service_type: SellerServiceType
    name: str
    description: str | None
    price: int
    duration_minutes: Minutes | None
    capacity: int | None
    weight_pricing: list[WeightBand] | None
    extra_options: list[ExtraOption]
    image_url: str | None  # 손님 화면과 같은 공개 주소
    is_active: bool


class PlacePhoto(ApiModel):
    photo_id: str
    image_url: str  # 손님 화면과 같은 공개 주소


class PlaceRead(ApiModel):
    place_id: UUID
    name: str
    categories: list[str]
    description: str | None
    phone: str | None
    address: str | None
    latitude: float | None
    longitude: float | None
    business_hours: BusinessHours | None
    check_in_time: time | None
    check_out_time: time | None
    grooming_capacity: int | None
    booking_mode: str | None
    requirements: list[str]
    cancel_policy: str | None
    is_active: bool
    is_demo: bool
    photos: list[PlacePhoto]  # 맨 앞이 대표 사진이다
    services: list[ServiceRead]
    missing: list[str]  # 공개하기 전에 채워야 할 것. 비어 있으면 공개할 수 있다


class PlaceReview(ApiModel):
    suggestions: list[str]  # 고칠지는 사장님이 정한다. 없으면 빈 목록
