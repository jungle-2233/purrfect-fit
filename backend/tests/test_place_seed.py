from sqlalchemy import func, select

from app.places.models import Place, PlaceService
from app.places.schemas import BusinessHours, ServicePricing
from app.places.seed import PLACES, SERVICES, demo_id, seed_places


def count(db, model, ids):
    return db.scalar(select(func.count()).select_from(model).where(model.id.in_(ids)))


def quote(client, service, **body):
    pet = {"name": "콩이", "breed": "pomeranian", "weightKg": 4.2}
    body |= {
        "petId": client.post("/api/pets", json=pet).json()["petId"],
        "serviceId": str(demo_id(service)),
    }
    place_id = demo_id(service.split("/")[0])
    return client.post(f"/api/places/{place_id}/quote", json=body).json()


def test_seed_can_run_again_and_restores_the_first_values(db):
    seed_places(db)
    salon = db.get(Place, demo_id("salon"))
    salon.name, salon.is_active = "바꾼 이름", False
    db.flush()
    seed_places(db)
    assert (salon.name, salon.is_active, salon.is_demo) == ("포근살롱", True, True)
    assert count(db, Place, map(demo_id, PLACES)) == 4
    assert count(db, PlaceService, map(demo_id, SERVICES)) == 7


def test_saved_values_pass_the_checks(db):
    seed_places(db)
    db.expire_all()
    for key in SERVICES:
        ServicePricing.model_validate(db.get(PlaceService, demo_id(key)))
    for key in PLACES:
        assert len(PLACES[key]["categories"]) == 1
        BusinessHours.model_validate(db.get(Place, demo_id(key)).business_hours)


def test_quotes_match_the_design_examples(client, db):
    seed_places(db)
    grooming = quote(client, "salon/full", startAt="2027-01-09T14:00:00+09:00")
    assert (grooming["estimatedPrice"], grooming["durationMinutes"]) == (55000, 120)
    hotel = quote(
        client,
        "hotel/standard",
        checkInDate="2027-02-05",
        checkOutDate="2027-02-07",
        selectedOptions=[{"optionId": str(demo_id("hotel/standard/solo"))}],
    )
    assert hotel["estimatedPrice"] == 108000
