"""예약과 견적을 써 볼 가상 미용실·호텔을 넣는다. 실행: uv run python -m app.places.seed

판매자 계정에는 연결하지 않는다. 실제 가게로 오해하지 않게 전화번호는 비우고 주소에 "가상"을 적는다.
"""

from datetime import datetime, time
from typing import Any
from uuid import UUID, uuid5

from sqlalchemy.orm import Session

from app.core.db import engine, import_models
from app.pets.service import KST
from app.places.models import Place, PlaceService, ServiceAvailability
from app.places.schemas import BusinessHours, ServicePricing

# 이름으로 번호를 만들어, 다시 넣어도 번호가 같고 다른 표가 가리키던 줄이 유지된다
_NAMESPACE = UUID("6f0c2f0e-7a53-4a0e-9d5b-2f1f6f3f8a10")


def demo_id(name: str) -> UUID:
    return uuid5(_NAMESPACE, name)


def _hours(weekdays: range, opens: str, closes: str, *breaks: tuple[str, str]) -> dict[str, Any]:
    rest = [{"start": start, "end": end} for start, end in breaks]
    days = [{"weekday": d, "open": opens, "close": closes, "breaks": rest} for d in weekdays]
    return BusinessHours.model_validate({"hours": days}).model_dump(mode="json", by_alias=True)


def _bands(*rows: tuple[float | None, int, int | None]) -> list[dict[str, Any]]:
    """(이하 kg, 가격, 분) 목록을 이어지는 체중 구간으로 바꾼다."""
    starts = [None, *(row[0] for row in rows)]
    return [
        {"over_kg": over, "max_kg": top, "price": price, "duration_minutes": minutes}
        for over, (top, price, minutes) in zip(starts, rows, strict=False)
    ]


def _option(key: str, name: str, mode: str, amount: int, **values: Any) -> dict[str, Any]:
    base = {"id": demo_id(key), "name": name, "apply_mode": mode, "amount": amount}
    return base | {"amount_type": "fixed"} | values


def _double_coat(key: str, amount: int) -> dict[str, Any]:
    return _option(
        f"{key}/coat", "이중모", "auto", amount, auto_rule="double_coat", extra_minutes=30
    )


def _tangle(key: str) -> dict[str, Any]:
    return _option(f"{key}/tangle", "털 엉킴", "onsite", 20000, amount_type="hourly")


def _seollal(key: str) -> dict[str, Any]:
    return _option(
        f"{key}/seollal", "설 연휴", "auto", 20, amount_type="percent",
        auto_rule="date_range", starts_on="2027-02-06", ends_on="2027-02-09",
    )  # fmt: skip


def _solo_care(key: str) -> dict[str, Any]:
    return _option(f"{key}/solo", "단독 케어", "guardian", 10000, is_per_night=True)


PLACES: dict[str, dict[str, Any]] = {
    "salon": {
        "name": "포근살롱",
        "categories": ["grooming"],
        "description": "소형견을 한 마리씩 천천히 돌보는 미용실이에요.",
        "address": "서울 마포구 연남동 (가상 업체)",
        "latitude": 37.5627,
        "longitude": 126.9256,
        "business_hours": _hours(range(1, 7), "10:00", "19:00", ("13:00", "14:00")),
        "grooming_capacity": 1,
        "booking_mode": "auto",
        "requirements": ["종합백신을 맞은 아이만 이용할 수 있어요"],
        "cancel_policy": "이용 전날까지 무료로 취소할 수 있어요.",
        "tags": ["소형견"],
    },
    "big-salon": {
        "name": "큰발바닥 미용실",
        "categories": ["grooming"],
        "description": "대형견도 편하게 들어오는 넓은 미용실이에요.",
        "address": "서울 성동구 성수동 (가상 업체)",
        "latitude": 37.5446,
        "longitude": 127.0559,
        "business_hours": _hours(range(5), "09:00", "18:00"),
        "grooming_capacity": 3,
        "booking_mode": "manual",
        "requirements": ["입질이 있으면 미리 알려 주세요"],
        "cancel_policy": "이용 24시간 전까지 취소할 수 있어요.",
        "tags": ["대형견"],
    },
    "hotel": {
        "name": "달밤 강아지 호텔",
        "categories": ["hotel"],
        "description": "밤에도 사람이 함께 있는 작은 호텔이에요.",
        "address": "서울 송파구 잠실동 (가상 업체)",
        "latitude": 37.5113,
        "longitude": 127.0980,
        "business_hours": _hours(range(7), "09:00", "20:00"),
        "check_in_time": time(15),
        "check_out_time": time(12),
        "booking_mode": "auto",
        "requirements": ["종합백신을 맞은 아이만 이용할 수 있어요", "먹던 사료를 가져와 주세요"],
        "cancel_policy": "입실 이틀 전까지 무료로 취소할 수 있어요.",
        "tags": ["24시간 상주"],
    },
    "stay": {
        "name": "몽실 스테이",
        "categories": ["grooming", "hotel"],
        "description": "숙박하면서 미용도 받을 수 있어요.",
        "address": "서울 강남구 역삼동 (가상 업체)",
        "latitude": 37.5007,
        "longitude": 127.0365,
        "business_hours": _hours(range(6), "10:00", "20:00"),
        "check_in_time": time(14),
        "check_out_time": time(11),
        "grooming_capacity": 2,
        "booking_mode": "manual",
        "requirements": ["중성화한 아이만 숙박할 수 있어요"],
        "cancel_policy": "이용 전날까지 무료로 취소할 수 있어요.",
        "tags": [],
    },
}

# 번호 이름의 앞부분이 업체 이름이다
SERVICES: dict[str, dict[str, Any]] = {
    "salon/full": {
        "service_type": "grooming",
        "name": "전체 미용",
        "weight_pricing": _bands((5, 45000, 90), (10, 60000, 120)),
        "extra_options": [
            _double_coat("salon/full", 10000),
            _option("salon/full/scissors", "가위컷", "guardian", 15000, extra_minutes=30),
            _tangle("salon/full"),
        ],
    },
    "salon/bath": {
        "service_type": "grooming",
        "name": "목욕",
        "weight_pricing": _bands((5, 25000, 60), (10, 35000, 60)),
        "extra_options": [_double_coat("salon/bath", 5000)],
    },
    "big-salon/full": {
        "service_type": "grooming",
        "name": "전체 미용",
        "weight_pricing": _bands(
            (5, 50000, 90), (10, 65000, 120), (25, 95000, 150), (None, 130000, 180)
        ),
        "extra_options": [
            _double_coat("big-salon/full", 20000),
            _option(
                "big-salon/full/poodle",
                "푸들·비숑 볼륨컷",
                "auto",
                10000,
                auto_rule="breed",
                breed_codes=["poodle", "bichon"],
                extra_minutes=30,
            ),
            _option("big-salon/full/bite", "입질", "onsite", 20000),
        ],
    },  # fmt: skip
    "big-salon/nail": {
        "service_type": "grooming",
        "name": "발톱·위생 미용",
        "description": "체중과 관계없이 가격이 같아요.",
        "price": 20000,
        "duration_minutes": 30,
    },
    "hotel/standard": {
        "service_type": "hotel",
        "name": "스탠다드룸",
        "capacity": 5,
        "weight_pricing": _bands((5, 40000, None), (10, 50000, None)),
        "extra_options": [_seollal("hotel/standard"), _solo_care("hotel/standard")],
    },
    "hotel/deluxe": {
        "service_type": "hotel",
        "name": "디럭스룸",
        "capacity": 2,
        "weight_pricing": _bands((10, 70000, None), (30, 90000, None)),
        "extra_options": [_seollal("hotel/deluxe"), _solo_care("hotel/deluxe")],
    },
    "stay/partial": {
        "service_type": "grooming",
        "name": "부분 미용",
        "weight_pricing": _bands((7, 30000, 60), (15, 40000, 90)),
        "extra_options": [_tangle("stay/partial")],
    },
    "stay/room": {
        "service_type": "hotel",
        "name": "포근한 방",
        "capacity": 3,
        "price": 45000,
        "extra_options": [_seollal("stay/room")],
    },
}


def _at(month: int, day: int) -> datetime:
    return datetime(2027, month, day, tzinfo=KST)


EXCEPTIONS: dict[str, dict[str, Any]] = {
    "salon/seollal-closed": {
        "starts_at": _at(2, 6),
        "ends_at": _at(2, 9),
        "capacity": 0,
        "reason": "설 연휴 휴무",
    },
    "hotel/standard-repair": {
        "service_id": demo_id("hotel/standard"),
        "starts_at": _at(1, 11),
        "ends_at": _at(1, 16),
        "capacity": 3,
        "reason": "객실 2개 수리",
    },
}


def seed_places(db: Session) -> int:
    """가상 업체를 넣거나 처음 값으로 되돌리고 업체 수를 돌려준다."""
    for key, values in PLACES.items():
        db.merge(Place(id=demo_id(key), is_active=True, is_demo=True, **values))
    db.flush()
    for key, values in SERVICES.items():
        pricing = ServicePricing.model_validate(values).model_dump(mode="json", by_alias=True)
        db.merge(
            PlaceService(
                id=demo_id(key),
                place_id=demo_id(key.split("/")[0]),
                service_type=pricing["serviceType"],
                name=values["name"],
                description=values.get("description"),
                price=pricing["price"],
                duration_minutes=pricing["durationMinutes"],
                capacity=values.get("capacity"),
                weight_pricing=pricing["weightPricing"],
                extra_options=pricing["extraOptions"],
                is_active=True,
            )
        )
    db.flush()
    for key, values in EXCEPTIONS.items():
        place_id = demo_id(key.split("/")[0])
        db.merge(ServiceAvailability(id=demo_id(key), place_id=place_id, **values))
    db.flush()
    return len(PLACES)


if __name__ == "__main__":
    import_models()
    with Session(engine) as session, session.begin():
        count = seed_places(session)
    print(f"가상 업체 {count}개를 넣었습니다.")
