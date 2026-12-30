from uuid import uuid4

import pytest
from pydantic import ValidationError

from app.places.models import Place, PlaceService
from app.places.schemas import ServicePricing

BANDS = [
    {"overKg": None, "maxKg": 5, "price": 45000, "durationMinutes": 90},
    {"overKg": 5, "maxKg": 10, "price": 60000, "durationMinutes": 120},
]
ROOM = [{"overKg": None, "maxKg": 5, "price": 40000}]
AT = {"startAt": "2027-01-09T14:00:00+09:00"}
NIGHTS = {"checkInDate": "2027-02-05", "checkOutDate": "2027-02-07"}


def option(name="추가금", mode="guardian", kind="fixed", amount=10000, **values):
    return {
        "id": str(uuid4()),
        "name": name,
        "amountType": kind,
        "amount": amount,
        "applyMode": mode,
    } | values


def coat():
    return option("이중모", "auto", autoRule="double_coat", extraMinutes=30)


def add_service(db, is_demo=True, categories=None, **values):
    categories = categories or [values.get("service_type", "grooming")]
    place = Place(name="포근살롱", categories=categories, is_active=True, is_demo=is_demo)
    db.add(place)
    db.flush()
    defaults = {"service_type": "grooming", "name": "전체 미용", "price": 45000}
    service = PlaceService(place_id=place.id, **(defaults | values))
    db.add(service)
    db.flush()
    return service


def ask(client, service, pet=None, picks=(), **body):
    pet = {"name": "콩이", "breed": "pomeranian", "weightKg": 4.2} | (pet or {})
    # 등록할 수 있는 마릿수가 정해져 있어 한 마리를 고쳐 가며 쓴다
    mine = client.get("/api/pets").json()
    if mine:
        saved = client.patch(f"/api/pets/{mine[0]['petId']}", json=pet)
    else:
        saved = client.post("/api/pets", json=pet)
    body |= {"petId": saved.json()["petId"], "serviceId": str(service.id)}
    body["selectedOptions"] = [{"optionId": pick["id"]} for pick in picks]
    return client.post(f"/api/places/{service.place_id}/quote", json=body)


def test_grooming_adds_breed_fee_and_leaves_on_site_fee_out(client, db):
    tangle = option("털 엉킴", "onsite", "hourly", 20000)
    service = add_service(db, weight_pricing=BANDS, extra_options=[coat(), tangle])
    quote = ask(client, service, **AT).json()
    assert (quote["estimatedPrice"], quote["basePrice"]) == (55000, 45000)
    assert (quote["durationMinutes"], quote["nights"]) == (120, None)
    assert quote["onSiteFeeNotes"] == ["털 엉킴: 시간당 20,000원 추가될 수 있어요"]


def test_hotel_adds_peak_fee_only_to_nights_in_the_period(client, db):
    peak = option(
        "설 연휴", "auto", "percent", 20, autoRule="date_range",
        startsOn="2027-02-06", endsOn="2027-02-09",
    )  # fmt: skip
    care = option("단독 케어", isPerNight=True)
    skipped = option("산책")
    service = add_service(
        db, service_type="hotel", price=40000, weight_pricing=ROOM,
        extra_options=[peak, care, skipped],
    )  # fmt: skip
    quote = ask(client, service, picks=[care], **NIGHTS).json()
    assert (quote["estimatedPrice"], quote["nights"], quote["durationMinutes"]) == (108000, 2, None)
    assert [(row["name"], row["quantity"], row["amount"]) for row in quote["options"]] == [
        ("설 연휴", 1, 8000),
        ("단독 케어", 2, 20000),
    ]


@pytest.mark.parametrize(("weight", "price"), [(5, 45000), (5.1, 60000), (10, 60000)])
def test_weight_on_the_edge_belongs_to_the_lighter_band(client, db, weight, price):
    service = add_service(db, weight_pricing=BANDS)
    assert ask(client, service, {"weightKg": weight}, **AT).json()["estimatedPrice"] == price


@pytest.mark.parametrize(
    ("weight", "reason"), [(None, "weight_unknown"), (10.1, "weight_not_accepted")]
)
def test_price_is_null_with_a_reason_when_weight_does_not_fit(client, db, weight, reason):
    service = add_service(db, weight_pricing=BANDS)
    quote = ask(client, service, {"weightKg": weight}, **AT).json()
    assert (quote["estimatedPrice"], quote["unavailableReason"]) == (None, reason)
    assert quote["unavailableMessage"]


def test_flat_price_also_needs_weight(client, db):
    service = add_service(db, duration_minutes=60)
    quote = ask(client, service, {"weightKg": None}, **AT).json()
    assert (quote["estimatedPrice"], quote["unavailableReason"]) == (None, "weight_unknown")
    assert ask(client, service, {"weightKg": 40}, **AT).json()["estimatedPrice"] == 45000


@pytest.mark.parametrize("breed", [None, "mix", "etc"])
def test_unknown_coat_is_only_a_possible_fee(client, db, breed):
    service = add_service(db, duration_minutes=60, extra_options=[coat()])
    quote = ask(client, service, {"breed": breed}, **AT).json()
    assert (quote["estimatedPrice"], quote["durationMinutes"]) == (45000, 60)
    assert quote["onSiteFeeNotes"] == ["이중모: 10,000원, 30분 추가될 수 있어요"]


@pytest.mark.parametrize(
    ("breed", "price", "notes"), [("poodle", 55000, 0), ("maltese", 45000, 0), (None, 45000, 1)]
)
def test_breed_fee(client, db, breed, price, notes):
    fee = option("푸들", "auto", autoRule="breed", breedCodes=["poodle"])
    service = add_service(db, duration_minutes=60, extra_options=[fee])
    quote = ask(client, service, {"breed": breed}, **AT).json()
    assert (quote["estimatedPrice"], len(quote["onSiteFeeNotes"])) == (price, notes)


def test_percent_drops_below_one_won_and_ignores_other_fees(client, db):
    extras = [coat(), option("가위컷", "guardian", "percent", 15)]
    service = add_service(db, price=33333, duration_minutes=60, extra_options=extras)
    quote = ask(client, service, picks=[extras[1]], **AT).json()
    assert quote["estimatedPrice"] == 33333 + 10000 + 4999


def test_grooming_date_is_read_in_korean_time(client, db):
    fee = option("새해", "auto", autoRule="date_range", startsOn="2027-01-01", endsOn="2027-01-01")
    service = add_service(db, duration_minutes=60, extra_options=[fee])
    quote = ask(client, service, startAt="2026-12-31T16:00:00Z").json()  # 한국은 1월 1일 1시
    assert quote["estimatedPrice"] == 55000


def test_wrong_requests_are_rejected(client, db):
    tangle = option("털 엉킴", "onsite")
    service = add_service(db, duration_minutes=60, extra_options=[tangle])
    assert ask(client, service, **NIGHTS).status_code == 422
    assert ask(client, service, picks=[tangle], **AT).status_code == 422
    assert ask(client, service, picks=[option()], **AT).status_code == 422
    hotel = add_service(db, service_type="hotel")
    assert ask(client, hotel, **AT).status_code == 422
    same_day = {"checkInDate": "2027-02-05", "checkOutDate": "2027-02-05"}
    assert ask(client, hotel, **same_day).status_code == 422


def test_only_open_demo_services_and_my_pet_can_be_quoted(client, db):
    assert ask(client, add_service(db, is_demo=False, duration_minutes=60), **AT).status_code == 404
    assert (
        ask(client, add_service(db, is_active=False, duration_minutes=60), **AT).status_code == 404
    )
    service = add_service(db, duration_minutes=60)
    body = {"petId": str(uuid4()), "serviceId": str(service.id)} | AT
    assert client.post(f"/api/places/{service.place_id}/quote", json=body).status_code == 404
    assert client.post(f"/api/places/{uuid4()}/quote", json=body).status_code == 404


@pytest.mark.parametrize(
    ("categories", "service_type", "status"),
    [
        (["grooming"], "hotel", 404),
        (["hotel"], "grooming", 404),
        (["hospital"], "grooming", 404),
        (["hospital"], "hotel", 404),
        (["grooming", "hotel"], "grooming", 200),
        (["grooming", "hotel"], "hotel", 200),
    ],
)
def test_service_must_match_the_place_category(client, db, categories, service_type, status):
    minutes = 60 if service_type == "grooming" else None
    service = add_service(
        db, categories=categories, service_type=service_type, duration_minutes=minutes
    )
    when = AT if service_type == "grooming" else NIGHTS
    assert ask(client, service, **when).status_code == status


def pricing(**values):
    defaults = {"serviceType": "grooming", "price": 45000, "durationMinutes": 60}
    return ServicePricing.model_validate(defaults | values)


def band(over, top):
    return {"overKg": over, "maxKg": top, "price": 1000, "durationMinutes": 60}


def test_bands_may_be_sent_in_any_order():
    assert [row.max_kg for row in pricing(weightPricing=[band(5, 10), band(None, 5)]).bands] == [
        5,
        10,
    ]


@pytest.mark.parametrize(
    ("message", "wrong"),
    [
        ("겹칩니다", {"weightPricing": [band(None, 5), band(4, 10)]}),
        ("겹칩니다", {"weightPricing": [band(None, None), band(5, 10)]}),
        ("비어 있습니다", {"weightPricing": [band(None, 5), band(7, 10)]}),
        ("시작보다 커야", {"weightPricing": [band(5, 5)]}),
        ("소요 시간이 필요", {"durationMinutes": None}),
        ("소요 시간을 넣지", {"serviceType": "hotel"}),
        ("호텔에만", {"extraOptions": [option(isPerNight=True)]}),
        ("현장 확인에만", {"extraOptions": [option(kind="hourly")]}),
        ("적용 조건", {"extraOptions": [option(mode="auto")]}),
        ("견종을 하나 이상", {"extraOptions": [option(mode="auto", autoRule="breed")]}),
        ("첫날과", {"extraOptions": [option(mode="auto", autoRule="date_range")]}),
        ("번호가 겹칩니다", {"extraOptions": [option(id="0" * 32), option(id="0" * 32)]}),
    ],
)
def test_prices_that_cannot_be_calculated_are_rejected(message, wrong):
    with pytest.raises(ValidationError, match=message):
        pricing(**wrong)
