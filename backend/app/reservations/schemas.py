from datetime import date, datetime, time
from typing import Annotated, Any, Literal
from uuid import UUID

from pydantic import ConfigDict, Field, model_validator

from app.core.schemas import ApiModel
from app.places.schemas import QuoteRead, QuoteRequest


class ReservationCreate(QuoteRequest):
    place_id: UUID
    reviewed_quote: QuoteRead
    requirements: list[str]
    cancel_policy: str | None
    requirements_accepted: bool
    cancel_policy_accepted: bool
    check_in_time: time | None = None
    check_out_time: time | None = None
    request_note: Annotated[str, Field(max_length=1000)] | None = None


class ReservationRead(ApiModel):
    reservation_id: UUID
    status: Literal["pending", "confirmed"]
    booking_mode: Literal["auto", "manual"]
    approval_expires_at: datetime | None
    start_at: datetime
    end_at: datetime
    total_price: int
    selected_options: list[dict[str, Any]]


class ReservationSummary(ApiModel):
    reservation_id: UUID
    place_name: str
    service_name: str
    service_type: Literal["grooming", "hotel", "hospital"]
    pet_name: str
    status: Literal["pending", "confirmed", "rejected", "canceled", "completed", "no_show"]
    booking_mode: Literal["auto", "manual"]
    start_at: datetime
    end_at: datetime
    total_price: int
    created_at: datetime
    approval_expires_at: datetime | None
    can_cancel: bool
    is_trial: bool


class ReservationDetail(ReservationSummary):
    quote_snapshot: dict[str, Any]
    selected_options: list[dict[str, Any]]
    request_note: str | None
    rejection_reason: str | None
    canceled_at: datetime | None
    canceled_by: Literal["user", "seller", "system"] | None
    cancellation_reason: str | None


class SellerReservationDetail(ReservationDetail):
    breed: str | None
    weight_kg: float | None
    allergy_status: Literal["unknown", "none", "has"]
    allergies: list[str]
    gender: Literal["male", "female", "unknown"]
    birth_date: date | None
    is_birth_date_estimated: bool
    neuter_status: Literal["neutered", "intact", "unknown"]


class SellerStatusUpdate(ApiModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)

    status: Literal["confirmed", "rejected", "canceled", "completed", "no_show"]
    rejection_reason: str | None = Field(default=None, min_length=1)
    cancellation_reason: str | None = Field(default=None, min_length=1)

    @model_validator(mode="after")
    def check_reasons(self):
        if (self.status == "rejected") != (self.rejection_reason is not None):
            raise ValueError("거절할 때만 거절 사유를 입력해 주세요.")
        if (self.status == "canceled") != (self.cancellation_reason is not None):
            raise ValueError("취소할 때만 취소 사유를 입력해 주세요.")
        return self


class SellerStatusRead(ApiModel):
    reservation_id: UUID
    status: str
    decided_at: datetime | None
    rejection_reason: str | None
    canceled_at: datetime | None
    canceled_by: str | None
    cancellation_reason: str | None
    completed_at: datetime | None
    no_show_at: datetime | None
