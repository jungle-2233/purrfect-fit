from asyncio import to_thread
from dataclasses import dataclass
from datetime import date
from typing import Annotated
from uuid import UUID

from fastapi import HTTPException
from pydantic import AwareDatetime, Field
from pydantic_ai import ModelRetry, RunContext
from sqlalchemy.orm import Session

from app.core.db import engine
from app.places.schemas import SellerServiceType
from app.reservations.candidates import list_booking_candidates


@dataclass(frozen=True)
class PlaceSearchContext:
    """제품에서 확인한 사용자·반려견·검색 중심. 모델이 지정할 수 없다."""

    user_id: UUID
    pet_id: UUID
    latitude: float
    longitude: float
    label: str | None = None


def _search(
    context: PlaceSearchContext,
    service_type: SellerServiceType,
    start_at: AwareDatetime | None,
    check_in_date: date | None,
    check_out_date: date | None,
    max_budget: int | None,
) -> list[dict]:
    with Session(engine) as db:
        rows = list_booking_candidates(
            db,
            context.user_id,
            context.pet_id,
            latitude=context.latitude,
            longitude=context.longitude,
            service_type=service_type,
            start_at=start_at,
            check_in_date=check_in_date,
            check_out_date=check_out_date,
            max_budget=max_budget,
        )
    return [
        {
            "placeId": str(row.place.place_id),
            "placeName": row.place.name,
            "distanceMeters": row.place.distance_meters,
            "trialAvailable": row.place.trial_available,
            "serviceId": str(row.service_id) if row.service_id else None,
            "serviceName": row.service_name,
            "quotePrefill": {
                "petId": str(context.pet_id),
                **({"serviceId": str(row.service_id)} if row.service_id else {}),
                **({"startAt": start_at.isoformat()} if start_at else {}),
                **({"checkInDate": check_in_date.isoformat()} if check_in_date else {}),
                **({"checkOutDate": check_out_date.isoformat()} if check_out_date else {}),
            },
            "recommendationStatus": row.status,
            "quote": row.quote.model_dump(mode="json", by_alias=True) if row.quote else None,
            "quoteLabel": "체험용 예약 견적" if row.quote and row.place.is_demo else None,
            "confirmedRequirements": list(row.requirements),
            "publicDataReference": (
                {
                    "priceLabel": "공공데이터 참고 요금",
                    "priceText": row.public_reference.price_text,
                    "sourceNote": row.public_reference.source_note,
                }
                if row.public_reference else None
            ),
            "reason": row.reason,
        }
        for row in rows
    ]


async def search_nearby_services(
    ctx: RunContext[PlaceSearchContext],
    service_type: SellerServiceType,
    start_at: AwareDatetime | None = None,
    check_in_date: date | None = None,
    check_out_date: date | None = None,
    max_budget: Annotated[int, Field(strict=True, ge=0)] | None = None,
) -> list[dict]:
    """반경 3km의 미용(grooming) 또는 호텔(hotel) 메뉴별 견적과 일정 제약을 조회한다."""
    try:
        return await to_thread(
            _search, ctx.deps, service_type, start_at, check_in_date, check_out_date, max_budget
        )
    except HTTPException as exc:
        if exc.status_code == 422:
            raise ModelRetry(exc.detail) from exc
        raise
