from datetime import date
from itertools import pairwise
from typing import Annotated, Literal, Self
from uuid import UUID

from pydantic import AwareDatetime, Field, model_validator

from app.core.schemas import ApiModel
from app.pets.schemas import Positive, StrictModel, Text

SellerServiceType = Literal["grooming", "hotel"]
ServiceType = Literal[SellerServiceType, "hospital"]
Price = Annotated[int, Field(ge=0)]
Minutes = Annotated[int, Field(gt=0)]
ClockTime = Annotated[str, Field(pattern=r"^([01]\d|2[0-3]):[0-5]\d$")]  # 예: "09:30"


class WeightBand(StrictModel):
    """체중 구간 하나의 요금. over_kg 초과, max_kg 이하이고 null이면 그쪽 제한이 없다."""

    over_kg: Positive | None = None
    max_kg: Positive | None = None
    price: Price
    duration_minutes: Minutes | None = None


class ExtraOption(StrictModel):
    """추가금 하나. 칸의 뜻은 docs/store-db-proposal.md에 있다."""

    id: UUID
    name: Text
    amount_type: Literal["fixed", "percent", "hourly"]
    amount: Annotated[int, Field(gt=0)]
    is_per_night: bool = False
    extra_minutes: Minutes | None = None
    apply_mode: Literal["auto", "guardian", "onsite"]
    auto_rule: Literal["breed", "double_coat", "date_range"] | None = None
    breed_codes: list[str] = []
    starts_on: date | None = None
    ends_on: date | None = None

    @model_validator(mode="after")
    def check(self) -> Self:
        if (self.apply_mode == "auto") != (self.auto_rule is not None):
            raise ValueError("자동 계산하는 추가금에만 적용 조건을 정해야 합니다.")
        if (self.auto_rule == "breed") != bool(self.breed_codes):
            raise ValueError("견종 추가금에만 견종을 하나 이상 골라야 합니다.")
        if self.auto_rule == "date_range":
            if not (self.starts_on and self.ends_on and self.starts_on <= self.ends_on):
                raise ValueError("날짜 추가금은 첫날과 그보다 빠르지 않은 마지막 날이 필요합니다.")
        elif self.starts_on or self.ends_on:
            raise ValueError("날짜 추가금에만 기간을 정할 수 있습니다.")
        # 예약할 때는 몇 시간인지 몰라 금액을 확정할 수 없다
        if self.amount_type == "hourly" and self.apply_mode != "onsite":
            raise ValueError("시간당 추가금은 현장 확인에만 쓸 수 있습니다.")
        return self


class ServicePricing(ApiModel):
    """서비스 하나의 요금 전체. JSON 칸은 DB가 검사하지 못하므로 저장할 때도 이것을 거친다."""

    service_type: ServiceType
    price: Price | None = None  # 체중 구간이 있으면 가장 싼 구간의 가격으로 바꾼다
    duration_minutes: Minutes | None = None
    weight_pricing: Annotated[list[WeightBand], Field(min_length=1)] | None = None
    extra_options: list[ExtraOption] = []

    @property
    def bands(self) -> list[WeightBand]:
        """체중 구간을 나누지 않았으면 제한이 없는 구간 하나로 본다."""
        return self.weight_pricing or [
            WeightBand(price=self.price, duration_minutes=self.duration_minutes)
        ]

    @model_validator(mode="after")
    def check(self) -> Self:
        if self.weight_pricing:
            self.weight_pricing.sort(key=lambda band: band.over_kg or 0)
            self.price = min(band.price for band in self.weight_pricing)
            self.duration_minutes = None  # 구간마다 따로 있다
        elif self.price is None:
            raise ValueError("가격이 필요합니다.")
        for band in self.bands:
            if band.max_kg is not None and band.max_kg <= (band.over_kg or 0):
                raise ValueError("체중 구간의 끝은 시작보다 커야 합니다.")
        for lighter, heavier in pairwise(self.bands):
            if lighter.max_kg is None or (heavier.over_kg or 0) < lighter.max_kg:
                raise ValueError("체중 구간이 겹칩니다.")
            if heavier.over_kg != lighter.max_kg:
                raise ValueError("체중 구간의 중간이 비어 있습니다.")

        ids = [option.id for option in self.extra_options]
        if len(ids) != len(set(ids)):
            raise ValueError("추가금의 번호가 겹칩니다.")
        if self.service_type != "hotel":
            if any(band.duration_minutes is None for band in self.bands):
                raise ValueError("방문 서비스에는 소요 시간이 필요합니다.")
            if any(option.is_per_night for option in self.extra_options):
                raise ValueError("1박마다 받는 추가금은 호텔에만 쓸 수 있습니다.")
        elif any(band.duration_minutes for band in self.bands) or any(
            option.extra_minutes for option in self.extra_options
        ):
            raise ValueError("호텔에는 소요 시간을 넣지 않습니다.")
        return self


class BreakTime(StrictModel):
    start: ClockTime
    end: ClockTime


class DayHours(StrictModel):
    """한 요일의 영업시간. 자정을 넘기는 영업은 받지 않는다."""

    weekday: Annotated[int, Field(ge=0, le=6)]  # 0이 월요일
    open: ClockTime
    close: ClockTime
    breaks: list[BreakTime] = []

    @model_validator(mode="after")
    def check(self) -> Self:
        if self.open >= self.close:
            raise ValueError("영업을 끝내는 시각은 시작보다 늦어야 합니다.")
        self.breaks.sort(key=lambda rest: rest.start)
        previous_end = self.open
        is_open = False
        for rest in self.breaks:
            if not previous_end <= rest.start < rest.end <= self.close:
                raise ValueError("쉬는 시간은 영업시간 안에서 서로 겹치지 않아야 합니다.")
            is_open = is_open or previous_end < rest.start
            previous_end = rest.end
        if not is_open and previous_end == self.close:
            raise ValueError("쉬는 시간이 영업시간을 모두 덮습니다. 쉬는 요일은 빼 주세요.")
        return self


class BusinessHours(StrictModel):
    """요일별 영업시간. 빠진 요일은 휴무다."""

    hours: Annotated[list[DayHours], Field(min_length=1)]
    raw: str | None = None  # 공공데이터의 원문

    @model_validator(mode="after")
    def check(self) -> Self:
        days = [day.weekday for day in self.hours]
        if len(days) != len(set(days)):
            raise ValueError("같은 요일의 영업시간이 두 번 있습니다.")
        self.hours.sort(key=lambda day: day.weekday)
        return self


class SelectedOption(StrictModel):
    option_id: UUID
    quantity: Literal[1] = 1  # 추가금은 하나씩만 고른다. 1박마다 받는 것은 서버가 센다


class QuoteRequest(StrictModel):
    """미용은 startAt, 호텔은 checkInDate와 checkOutDate를 보낸다."""

    pet_id: UUID
    service_id: UUID
    selected_options: list[SelectedOption] = []
    start_at: AwareDatetime | None = None
    check_in_date: date | None = None
    check_out_date: date | None = None


class QuoteOption(ApiModel):
    option_id: UUID
    name: str
    unit_price: int
    quantity: int
    amount: int  # unit_price × quantity
    extra_minutes: int


class QuoteRead(ApiModel):
    """견적. 계산할 수 없으면 금액은 null이고 unavailable_reason에 이유가 있다."""

    estimated_price: int | None = None
    booking_mode: Literal["auto", "manual"] | None = None
    base_price: int | None = None
    options: list[QuoteOption] = []
    duration_minutes: int | None = None  # 호텔은 null
    nights: int | None = None  # 미용은 null
    on_site_fee_notes: list[str] = []
    unavailable_reason: Literal["weight_unknown", "weight_not_accepted"] | None = None
    unavailable_message: str | None = None
