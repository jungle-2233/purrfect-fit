from uuid import UUID, uuid4

import pytest
from sqlalchemy import select

from app.core import storage
from app.core.config import settings
from app.pet_models.models import PetModel
from app.pet_models.photo_key import photo_key_of
from app.pet_models.service import custom_model_ids
from app.pets.models import Pet, PetImage
from app.users.models import User

JPG = b"\xff\xd8\xff\xe0" + b"jpg"
FIRST, SECOND = "a" * 32, "b" * 32

# 화면의 photoKeyOf와 같은 값인지 본다.
# frontend/src/entities/pet/customDog.test.mjs에도 똑같이 있다
_FOLDER = "/pets/0b7e1f1e-6c3f-4a52-9d0e-2f6f8f0f7a11"
PHOTO_KEY_EXAMPLE = [
    ("left", f"https://photos.example{_FOLDER}/b2.png?X-Amz-Signature=2"),
    ("front", f"https://photos.example{_FOLDER}/a1.jpg?X-Amz-Signature=1"),
]


@pytest.fixture(autouse=True)
def folder(tmp_path, monkeypatch):
    monkeypatch.setattr(storage, "UPLOAD_DIR", tmp_path)
    monkeypatch.setattr(settings, "s3_bucket", "")
    monkeypatch.setattr(settings, "cookie_secure", False)
    monkeypatch.setattr(settings, "photo_change_days", 0)  # 사진이 바뀐 뒤의 일을 본다


@pytest.fixture
def pet_id(client):
    pet_id = client.post("/api/pets", json={"name": "콩이"}).json()["petId"]
    upload(client, pet_id)
    return pet_id


def upload(client, pet_id, angle="front"):
    response = client.put(f"/api/pets/{pet_id}/images/{angle}", files={"file": ("a.jpg", JPG)})
    assert response.status_code == 200, response.text


def key_of(client, pet_id):
    """화면처럼 강아지 조회 응답의 사진 주소로 계산한다"""
    images = client.get(f"/api/pets/{pet_id}").json()["images"]
    return photo_key_of((image["angle"], image["imageUrl"]) for image in images)


def save(client, pet_id, model_id=FIRST, photo_key=None):
    body = {"customModelId": model_id, "photoKey": photo_key or key_of(client, pet_id)}
    return client.put(f"/api/pets/{pet_id}/custom-model", json=body)


def read(client, pet_id):
    return client.get(f"/api/pets/{pet_id}/custom-model").json()


EMPTY = {"customModelId": None, "photoKey": None}


def test_photo_key_is_same_as_frontend():
    assert photo_key_of(PHOTO_KEY_EXAMPLE) == "1z8bgq5rhyp"


def test_photo_key_does_not_change_with_signed_url(client, db, pet_id, monkeypatch):
    monkeypatch.setenv("AWS_ACCESS_KEY_ID", "test")
    monkeypatch.setenv("AWS_SECRET_ACCESS_KEY", "test")
    monkeypatch.setattr(settings, "s3_bucket", "photos")
    monkeypatch.setattr(settings, "s3_region", "ap-northeast-2")
    storage._s3.cache_clear()
    try:
        s3_key = db.scalar(select(PetImage.s3_key).where(PetImage.pet_id == UUID(pet_id)))
        monkeypatch.setattr(storage, "URL_SECONDS", 100)
        first = storage.image_url(s3_key)
        monkeypatch.setattr(storage, "URL_SECONDS", 200)
        assert storage.image_url(s3_key) != first  # 주소는 부를 때마다 바뀐다
        assert key_of(client, pet_id) == photo_key_of([("front", first)])
        assert save(client, pet_id).status_code == 204
        assert read(client, pet_id)["customModelId"] == FIRST
    finally:
        storage._s3.cache_clear()


def test_saved_number_is_read_and_replaced(client, db, pet_id):
    assert read(client, pet_id) == EMPTY
    assert save(client, pet_id).status_code == 204
    assert read(client, pet_id) == {"customModelId": FIRST, "photoKey": key_of(client, pet_id)}
    # 만드는 방법이 바뀌어 새로 만든 것. 저장할 때까지는 전 번호가 그대로 나온다
    assert save(client, pet_id, SECOND).status_code == 204
    assert read(client, pet_id)["customModelId"] == SECOND
    [row] = db.scalars(select(PetModel).where(PetModel.pet_id == UUID(pet_id)))
    assert row.status == "ready"


def test_other_columns_are_kept(client, db, pet_id):
    db.add(PetModel(pet_id=UUID(pet_id), base_model="shiba", look={"version": 2}, status="failed"))
    db.commit()
    assert read(client, pet_id) == EMPTY
    assert save(client, pet_id).status_code == 204
    [row] = db.scalars(select(PetModel).where(PetModel.pet_id == UUID(pet_id)))
    assert (row.base_model, row.look, row.status) == ("shiba", {"version": 2}, "failed")
    assert row.custom_model_id == FIRST


@pytest.mark.parametrize("change", ["replace", "add", "delete"])
def test_number_is_hidden_after_photos_change(client, db, pet_id, change):
    old_key = key_of(client, pet_id)
    save(client, pet_id)
    assert custom_model_ids(db, [UUID(pet_id)]) == {UUID(pet_id): FIRST}
    if change == "delete":
        client.delete(f"/api/pets/{pet_id}/images/front")
    else:
        upload(client, pet_id, "front" if change == "replace" else "left")
    assert read(client, pet_id) == EMPTY
    assert custom_model_ids(db, [UUID(pet_id)]) == {}
    # 전 사진으로 만들던 화면이 늦게 저장해도 받지 않는다
    assert save(client, pet_id, SECOND, old_key).status_code == 409
    assert read(client, pet_id) == EMPTY


def test_only_owner_can_read_and_save(client, db):
    other = User(email=f"{uuid4()}@example.com", display_name="다른 보호자")
    db.add(other)
    db.flush()
    pet = Pet(user_id=other.id, name="남의 강아지")
    db.add(pet)
    db.flush()
    image = PetImage(pet_id=pet.id, s3_key="pets/other/a.jpg", angle="front")
    photo_key = photo_key_of([("front", storage.image_url(image.s3_key))])
    model = PetModel(pet_id=pet.id, custom_model_id=FIRST, photo_key=photo_key, status="ready")
    db.add_all([image, model])
    db.commit()
    url = f"/api/pets/{pet.id}/custom-model"
    assert client.get(url).status_code == 404
    assert save(client, pet.id, SECOND, photo_key).status_code == 404
    # 개개팅은 볼 수 있는 상대인지 확인한 뒤 이 함수로 받는다
    assert custom_model_ids(db, [pet.id, uuid4()]) == {pet.id: FIRST}
    evil = {"Origin": "https://evil.example.com"}
    assert client.put(url, json={}, headers=evil).status_code == 403
    del client.headers["Authorization"]
    assert client.get(url).status_code == 401


@pytest.mark.parametrize("model_id", ["", "../../files", "A" * 32, "a" * 31, str(uuid4()), None])
def test_wrong_number_is_rejected(client, pet_id, model_id):
    assert save(client, pet_id, model_id).status_code == 422
    assert read(client, pet_id) == EMPTY
