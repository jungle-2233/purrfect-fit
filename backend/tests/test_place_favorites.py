from uuid import uuid4

from sqlalchemy import select

from app.place_favorites.models import PlaceFavorite
from app.places.models import Place
from app.users.models import User

URL = "/api/me/place-favorites"


def make_place(db):
    place = Place(name="병원", categories=["hospital"], address="서울",
                  latitude=37.5, longitude=127.0, is_active=True)
    db.add(place)
    db.commit()
    return place


def test_favorites_are_personal_and_idempotent(client, db):
    place = make_place(db)
    path = f"{URL}/{place.id}"
    other = User(email=f"{uuid4()}@example.com", display_name="다른 사용자")
    db.add(other)
    db.flush()
    db.add(PlaceFavorite(user_id=other.id, place_id=place.id))
    db.commit()
    assert client.get(URL).json() == []
    for _ in range(2):
        assert client.put(path).status_code == 204
    response = client.get(URL)
    assert response.headers["Cache-Control"] == "no-store"
    assert [item["placeId"] for item in response.json()] == [str(place.id)]
    for _ in range(2):
        assert client.delete(path).status_code == 204
    assert client.get(URL).json() == []
    assert db.scalars(select(PlaceFavorite.user_id).filter_by(place_id=place.id)).one() == other.id


def test_hidden_place_can_only_be_removed(client, db):
    place = make_place(db)
    path = f"{URL}/{place.id}"
    assert client.put(path).status_code == 204
    place.is_active = False
    db.commit()
    assert client.get(URL).json() == []
    assert client.put(path).status_code == 404
    assert client.put(f"{URL}/{uuid4()}").status_code == 404
    assert client.delete(path).status_code == 204
    assert db.scalar(select(PlaceFavorite).filter_by(place_id=place.id)) is None


def test_favorite_access(client):
    path = f"{URL}/{uuid4()}"
    for method in (client.put, client.delete):
        assert method(path, headers={"Origin": "https://other.example"}).status_code == 403
    client.headers.pop("Authorization")
    assert client.get(URL).status_code == 401
    assert client.put(path).status_code == 401
    assert client.delete(path).status_code == 401
