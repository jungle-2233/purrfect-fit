from datetime import UTC, datetime

from app.places.models import Place

CENTER = {"latitude": 37.60339, "longitude": 127.02505}


def test_nearby_and_detail_exclude_held_places(client, db):
    client.headers.pop("authorization")

    def place(name, categories, *, active=True, lat=CENTER["latitude"], verified=False):
        return Place(
            name=name, categories=categories, is_active=active,
            address="서울", latitude=lat, longitude=CENTER["longitude"],
            is_24_hours=True if categories == ["hospital"] else None,
            verified_at=datetime.now(UTC) if verified else None,
        )

    grooming_and_hotel = place("겸업", ["grooming", "hotel"])
    verified_hospital = place("확인 병원", ["hospital"], verified=True)
    verified_hospital.business_hours = {
        "hours": [
            {"weekday": weekday, "open": "00:00", "close": "24:00"}
            for weekday in range(7)
        ]
    }
    unverified_hospital = place("미확인 병원", ["hospital"])
    distant = place("반경 밖", ["grooming"], lat=38.0)
    held = [place(f"보류 {i}", ["hospital"], active=False) for i in range(729)]
    db.add_all([grooming_and_hotel, verified_hospital, unverified_hospital, distant, *held])
    db.flush()

    def ids(path, **params):
        response = client.get(path, params=CENTER | params)
        assert response.status_code == 200
        return {row["placeId"] for row in response.json()}

    assert ids("/api/places") == {
        str(p.id) for p in (grooming_and_hotel, verified_hospital, unverified_hospital)
    }
    for category in ("grooming", "hotel"):
        assert ids("/api/places", category=category) == {str(grooming_and_hotel.id)}
    assert ids("/api/hospitals") == {str(verified_hospital.id), str(unverified_hospital.id)}
    assert ids("/api/hospitals", only24Hours="true") == {str(verified_hospital.id)}
    assert ids("/api/hospitals", openNow="true") == {str(verified_hospital.id)}
    assert client.get(f"/api/places/{held[0].id}").status_code == 404
    assert client.get(f"/api/places/{grooming_and_hotel.id}").status_code == 200
    for path in ("/api/places", "/api/hospitals"):
        assert client.get(
            path, params=CENTER, headers={"Origin": "https://invalid.example"},
        ).status_code == 403


def test_open_now_includes_verified_24h_hospitals_without_schedule(client, db):
    verified = datetime.now(UTC)
    for name, flag, checked, hours in [
        ("24시간", True, verified, None),
        ("원문만 있음", True, verified, {"raw": "24시간"}),
        ("미확인", True, None, None),
        ("일반", False, verified, None),
    ]:
        db.add(Place(
            name=name, categories=["hospital"], address="서울", is_active=True,
            is_24_hours=flag, verified_at=checked, business_hours=hours, **CENTER,
        ))
    db.flush()

    for filters in (
        {"only24Hours": True}, {"openNow": True}, {"only24Hours": True, "openNow": True},
    ):
        response = client.get("/api/hospitals", params=CENTER | filters)
        assert response.status_code == 200
        assert {row["name"] for row in response.json()} == {"24시간", "원문만 있음"}


def test_places_and_hospitals_use_three_kilometer_radius(client, db):
    def hospital(latitude, longitude):
        return Place(
            name="반경 검사", categories=["hospital"], is_active=True,
            address="주소", latitude=latitude, longitude=longitude,
        )

    inside = hospital(0.02697, 0)  # 약 2,999m
    outside = hospital(0.02699, 0)  # 약 3,001m
    diagonal = hospital(0.02, 0.02)  # 사각형 후보 안이지만 직선거리 약 3,145m
    db.add_all([inside, outside, diagonal])
    db.flush()

    for path in ("/api/places", "/api/hospitals"):
        response = client.get(path, params={"latitude": 0, "longitude": 0})
        assert response.status_code == 200
        assert [row["placeId"] for row in response.json()] == [str(inside.id)]


def test_longitude_filter_supports_dateline_and_poles(client, db):
    nearby = Place(
        name="날짜 변경선 건너편", categories=["hospital"], is_active=True,
        address="주소", latitude=0, longitude=-179.999,
    )
    far = Place(
        name="같은 위도의 먼 병원", categories=["hospital"], is_active=True,
        address="주소", latitude=0, longitude=178,
    )
    polar = Place(
        name="극점 건너편", categories=["hospital"], is_active=True,
        address="주소", latitude=89.999, longitude=180,
    )
    db.add_all([nearby, far, polar])
    db.flush()
    for lat, lon, expected in [(0, 179.999, nearby), (89.999, 0, polar)]:
        response = client.get("/api/hospitals", params={"latitude": lat, "longitude": lon})
        assert response.status_code == 200
        assert [row["placeId"] for row in response.json()] == [str(expected.id)]


def test_distance_and_radius(client, db):
    for name, offset in (("far", 0.033), ("near", 0.001), ("outside", 0.035)):
        db.add(Place(
            name=name, address="Seoul", categories=["hotel"], is_active=True,
            latitude=CENTER["latitude"], longitude=CENTER["longitude"] + offset,
        ))
    db.flush()
    response = client.get("/api/places", params=CENTER)
    assert response.status_code == 200
    rows = response.json()
    assert [row["name"] for row in rows] == ["near", "far"]
    assert 87 <= rows[0]["distanceMeters"] <= 89
    assert 2900 < rows[1]["distanceMeters"] <= 3000


def test_invalid_search_params(client):
    for params in ({"latitude": 91}, {"longitude": -181}, {"category": "unknown"}):
        assert client.get("/api/places", params=CENTER | params).status_code == 422


def test_open_hours_boundaries():
    from app.places.search import KST, _open_at

    place = Place(business_hours={"hours": [{
        "weekday": 0, "open": "09:00", "close": "18:00",
        "breaks": [{"start": "12:00", "end": "13:00"}],
    }]})
    for hour, expected in [(8, False), (9, True), (12, False), (13, True), (18, False)]:
        assert _open_at(place, datetime(2026, 1, 5, hour, tzinfo=KST)) is expected
