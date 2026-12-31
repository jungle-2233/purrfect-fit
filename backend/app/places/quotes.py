"""견적 계산. 예약 화면, 에이전트, 판매자 화면이 모두 여기서 나온 금액을 쓴다."""

from datetime import date, datetime, timedelta
from uuid import UUID

from fastapi import HTTPException
from pydantic import ValidationError
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.pets import service as pets_service
from app.pets.schemas import PetRead
from app.pets.service import KST
from app.places.models import Place, PlaceService
from app.places.schemas import (
    ExtraOption,
    QuoteOption,
    QuoteRead,
    QuoteRequest,
    ServicePricing,
    WeightBand,
)

DOUBLE_COAT_BREEDS = {"pomeranian", "shiba", "welsh_corgi", "golden_retriever", "jindo"}
MAX_ADVANCE_DAYS = 90
MAX_HOTEL_NIGHTS = 30


def validate_service_pricing(service: PlaceService) -> ServicePricing:
    try:
        return ServicePricing.model_validate(service)
    except ValidationError as exc:
        raise HTTPException(409, "업체의 요금이나 소요 시간 설정을 확인할 수 없습니다.") from exc


def get_quote(db: Session, user_id: UUID, place_id: UUID, data: QuoteRequest) -> QuoteRead:
    """남의 강아지이거나 예약을 받지 않는 서비스면 404다. 빈자리는 확인하지 않는다."""
    row = db.execute(
        select(PlaceService, Place.booking_mode)
        .join(Place)
        .where(
            PlaceService.id == data.service_id,
            Place.id == place_id,
            PlaceService.is_active,
            Place.is_active,
            Place.categories.has_key(PlaceService.service_type),  # 업종을 바꾸면 옛 서비스가 남는다
            ~Place.categories.has_key("hospital"),
            Place.is_demo,  # 실제 업체는 공공데이터만 보여 주고 예약을 받지 않는다
        )
    ).one_or_none()
    if row is None:
        raise HTTPException(404, "예약할 수 있는 서비스를 찾을 수 없습니다.")
    pet = pets_service.get_pet(db, user_id, data.pet_id)
    service, booking_mode = row
    return calculate(validate_service_pricing(service), pet, data).model_copy(
        update={"booking_mode": booking_mode}
    )


def calculate(pricing: ServicePricing, pet: PetRead, data: QuoteRequest) -> QuoteRead:
    is_hotel = pricing.service_type == "hotel"
    first_day, days = _read_days(data, is_hotel)
    if first_day > datetime.now(KST).date() + timedelta(days=MAX_ADVANCE_DAYS):
        raise HTTPException(
            422, f"방문일과 입실일은 오늘부터 {MAX_ADVANCE_DAYS}일 이내로 선택해 주세요."
        )
    if is_hotel and days > MAX_HOTEL_NIGHTS:
        raise HTTPException(422, f"호텔은 최대 {MAX_HOTEL_NIGHTS}박까지 예약할 수 있어요.")
    selected = [option.option_id for option in data.selected_options]
    selectable = {option.id for option in pricing.extra_options if option.apply_mode == "guardian"}
    if len(selected) != len(set(selected)) or not selectable.issuperset(selected):
        raise HTTPException(422, "이 서비스에서 고를 수 없는 추가 항목이 있습니다.")

    band = find_weight_band(pricing.bands, pet.weight_kg)
    if band is None and pet.weight_kg is None:
        return QuoteRead(
            unavailable_reason="weight_unknown",
            unavailable_message="요금을 계산하려면 체중이 필요해요.",
        )
    if band is None:
        return QuoteRead(
            unavailable_reason="weight_not_accepted",
            unavailable_message=f"{pet.weight_kg:g}kg 아이는 이용할 수 없는 서비스예요.",
        )

    options: list[QuoteOption] = []
    notes: list[str] = []
    for option in pricing.extra_options:
        applied_days = days
        if option.apply_mode == "guardian":
            applies = option.id in selected
        elif option.auto_rule == "date_range":
            applied_days = _count_overlap(option, first_day, days)
            applies = applied_days > 0
        elif option.apply_mode == "auto":
            applies = _matches_breed(option, pet.breed)
        else:
            applies = None
        if applies is None:
            notes.append(_describe(option))
        elif applies:
            options.append(_price_option(option, band.price, applied_days))

    base_price = band.price * days
    return QuoteRead(
        estimated_price=base_price + sum(option.amount for option in options),
        base_price=base_price,
        options=options,
        duration_minutes=None
        if band.duration_minutes is None
        else band.duration_minutes + sum(option.extra_minutes for option in options),
        nights=days if is_hotel else None,
        on_site_fee_notes=notes,
    )


def _read_days(data: QuoteRequest, is_hotel: bool) -> tuple[date, int]:
    """이용 첫날과 요금을 세는 날수. 미용은 1일, 호텔은 퇴실일을 뺀 숙박일 수다."""
    start, check_in, check_out = data.start_at, data.check_in_date, data.check_out_date
    if is_hotel:
        if start or not check_in or not check_out or check_out <= check_in:
            raise HTTPException(422, "호텔은 입실일과 그보다 늦은 퇴실일이 필요합니다.")
        return check_in, (check_out - check_in).days
    if not start or check_in or check_out:
        raise HTTPException(422, "미용은 시작 시각이 필요합니다.")
    return start.astimezone(KST).date(), 1


def find_weight_band(bands: list[WeightBand], weight_kg: float | None) -> WeightBand | None:
    if weight_kg is None:  # 전 체중 동일 요금도 체중을 모르면 예약을 받지 않는다
        return None
    return next(
        (
            band
            for band in bands
            if (band.over_kg or 0) < weight_kg and (band.max_kg is None or weight_kg <= band.max_kg)
        ),
        None,
    )


def _count_overlap(option: ExtraOption, first_day: date, days: int) -> int:
    if option.starts_on is None or option.ends_on is None:
        return 0
    last_day = first_day + timedelta(days=days - 1)
    return max(0, (min(last_day, option.ends_on) - max(first_day, option.starts_on)).days + 1)


def _matches_breed(option: ExtraOption, breed: str | None) -> bool | None:
    """이 견종에 붙는 추가금인지. 견종을 몰라 알 수 없으면 None이다."""
    if option.auto_rule == "breed":
        if breed in option.breed_codes:
            return True
        return None if breed in (None, "etc") else False
    return None if breed in (None, "etc", "mix") else breed in DOUBLE_COAT_BREEDS


def _price_option(option: ExtraOption, day_price: int, days: int) -> QuoteOption:
    is_percent = option.amount_type == "percent"
    # %는 기본 요금에만 곱하고 1원 미만은 버린다
    unit_price = day_price * option.amount // 100 if is_percent else option.amount
    quantity = days if is_percent or option.is_per_night else 1
    return QuoteOption(
        option_id=option.id,
        name=option.name,
        unit_price=unit_price,
        quantity=quantity,
        amount=unit_price * quantity,
        extra_minutes=option.extra_minutes or 0,
    )


def _describe(option: ExtraOption) -> str:
    amount = f"{option.amount}%" if option.amount_type == "percent" else f"{option.amount:,}원"
    unit = "시간당 " if option.amount_type == "hourly" else "1박당 " if option.is_per_night else ""
    minutes = f", {option.extra_minutes}분" if option.extra_minutes else ""
    return f"{option.name}: {unit}{amount}{minutes} 추가될 수 있어요"
