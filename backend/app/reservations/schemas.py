from datetime import datetime, time
from typing import Annotated, Any, Literal
from uuid import UUID

from pydantic import Field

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
    service_type: Literal["grooming", "hotel"]
    pet_name: str
    status: Literal["pending", "confirmed", "rejected", "canceled", "completed", "no_show"]
    booking_mode: Literal["auto", "manual"]
    start_at: datetime
    end_at: datetime
    total_price: int
    created_at: datetime
    approval_expires_at: datetime | None
    can_cancel: bool


class ReservationDetail(ReservationSummary):
    quote_snapshot: dict[str, Any]
    selected_options: list[dict[str, Any]]
    request_note: str | None
    rejection_reason: str | None
    canceled_at: datetime | None
    canceled_by: Literal["user", "seller", "system"] | None
    cancellation_reason: str | None
