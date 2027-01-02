import pytest

from app.place_sync.auto_refresh import select_changes

OLD = dict(
    name="병원",
    address="서울 강남구 테헤란로 12, 1층",
    phone="0212345678",
    latitude=37.5,
    longitude=127.0,
)


def test_distance_before_rounding():
    # 10.02m는 보고서에 10.0m로 표시되지만 자동 반영하지 않는다.
    values, reason = select_changes(OLD, OLD, OLD | dict(latitude=37.5000901), 10)
    assert not values and reason


def test_detail_phone_and_nearby_change():
    updates = dict(address="서울 강남구 테헤란로 12, 2층", phone="0298765432", latitude=37.50001)
    assert select_changes(OLD, OLD, OLD | updates, 10) == (updates, None)


@pytest.mark.parametrize(
    "change",
    [
        dict(address="서울 강남구 테헤란로 12-1, 2층"),
        dict(address="서울 강남구 테헤란로 123"),
        dict(name="다른 병원"),
        dict(latitude=37.502),
        dict(latitude=37.50001, longitude=None),
        dict(phone="02****12345678"),
    ],
)
def test_review(change):
    values, reason = select_changes(OLD, OLD, OLD | change, 10)
    assert not values and reason


def test_no_historical_overwrite():
    manual = OLD | dict(phone="0234567890")
    assert select_changes(manual, OLD, OLD, 10) == ({}, None)
    values, reason = select_changes(manual, OLD, OLD | dict(phone="0245678901"), 10)
    assert not values and reason


def test_masked_address_and_missing_phone():
    new = OLD | dict(address="서울 강남구 테헤란로 **", phone=None)
    assert select_changes(OLD, OLD, new, 10) == ({}, None)
