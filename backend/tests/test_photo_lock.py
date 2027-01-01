from datetime import UTC, datetime, timedelta

import pytest
from sqlalchemy import update

from app.core import storage
from app.core.config import settings
from app.pet_models.photo_key import photo_key_of
from app.pets.models import PetImage
from app.pets.service import KST

JPG = b"\xff\xd8\xff\xe0" + b"jpg"


@pytest.fixture(autouse=True)
def folder(tmp_path, monkeypatch):
    monkeypatch.setattr(storage, "UPLOAD_DIR", tmp_path)
    monkeypatch.setattr(settings, "s3_bucket", "")
    monkeypatch.setattr(settings, "cookie_secure", False)
    monkeypatch.setattr(settings, "photo_change_days", 7)
    return tmp_path


@pytest.fixture
def pet_id(client):
    pet_id = client.post("/api/pets", json={"name": "콩이"}).json()["petId"]
    for angle in ("front", "left"):  # 처음 등록할 때는 여러 장을 이어서 올린다
        assert upload(client, pet_id, angle).status_code == 200
    return pet_id


def upload(client, pet_id, angle="front"):
    return client.put(f"/api/pets/{pet_id}/images/{angle}", files={"file": ("a.jpg", JPG)})


def remove(client, pet_id, angle):
    return client.delete(f"/api/pets/{pet_id}/images/{angle}")


def read(client, pet_id):
    return client.get(f"/api/pets/{pet_id}").json()


def make_3d(client, pet_id):
    images = read(client, pet_id)["images"]
    key = photo_key_of((image["angle"], image["imageUrl"]) for image in images)
    body = {"customModelId": "a" * 32, "photoKey": key}
    assert client.put(f"/api/pets/{pet_id}/custom-model", json=body).status_code == 204


def days_ago(db, pet_id, days, **where):
    at = datetime.now(UTC) - timedelta(days=days)
    db.execute(update(PetImage).filter_by(pet_id=pet_id, **where).values(created_at=at))
    db.commit()


def test_photos_without_3d_can_always_be_changed(client, pet_id):
    assert read(client, pet_id)["photosLockedUntil"] is None
    assert upload(client, pet_id).status_code == 200
    assert remove(client, pet_id, "left").status_code == 204


def test_photos_with_3d_are_locked_for_a_week(client, pet_id, folder):
    make_3d(client, pet_id)
    before = read(client, pet_id)
    files = sorted(folder.rglob("*"))
    until = datetime.fromisoformat(before["photosLockedUntil"])
    assert timedelta(days=6.9) < until - datetime.now(UTC) <= timedelta(days=7)
    # 바꾸기, 새 방향 더하기, 지우기 모두 3D를 다시 만들게 한다
    for refused in (
        upload(client, pet_id), upload(client, pet_id, "back"), remove(client, pet_id, "left")
    ):
        assert refused.status_code == 409
    when = until.astimezone(KST)
    assert f"{when.month}월 {when.day}일 {when:%H:%M}부터" in refused.json()["detail"]
    assert read(client, pet_id)["images"][0]["angle"] == "front"
    assert sorted(folder.rglob("*")) == files
    # 이름이나 치수는 그대로 고칠 수 있다
    assert client.patch(f"/api/pets/{pet_id}", json={"name": "보리"}).status_code == 200


def test_after_a_week_several_photos_change_at_once_then_lock_again(client, db, pet_id):
    make_3d(client, pet_id)
    days_ago(db, pet_id, 8)
    days_ago(db, pet_id, 6, angle="left")  # 가장 나중에 올린 사진부터 센다
    assert upload(client, pet_id).status_code == 409
    days_ago(db, pet_id, 7.1)
    assert read(client, pet_id)["photosLockedUntil"] is None
    assert upload(client, pet_id).status_code == 200
    assert upload(client, pet_id, "back").status_code == 200
    assert remove(client, pet_id, "left").status_code == 204
    make_3d(client, pet_id)
    assert upload(client, pet_id).status_code == 409


def test_missing_front_can_be_added(client, pet_id):
    assert remove(client, pet_id, "front").status_code == 204
    make_3d(client, pet_id)
    assert read(client, pet_id)["photosLockedUntil"] is None
    assert upload(client, pet_id).status_code == 200


def test_zero_days_turns_the_limit_off(client, pet_id, monkeypatch):
    make_3d(client, pet_id)
    monkeypatch.setattr(settings, "photo_change_days", 0)
    assert read(client, pet_id)["photosLockedUntil"] is None
    assert upload(client, pet_id).status_code == 200
