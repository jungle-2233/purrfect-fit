from uuid import uuid4

import pytest
from sqlalchemy import select

from app.core import storage
from app.core.config import settings
from app.core.images import MAX_BYTES
from app.pets.models import Pet, PetImage
from app.users.models import User

JPG = b"\xff\xd8\xff\xe0" + b"jpg"
PNG = b"\x89PNG\r\n\x1a\n\x00\x00\x00\rIHDR" + b"png"
WEBP = b"RIFF\x00\x00\x00\x00WEBPVP8 " + b"webp"


@pytest.fixture(autouse=True)
def folder(tmp_path, monkeypatch):
    monkeypatch.setattr(storage, "UPLOAD_DIR", tmp_path)
    monkeypatch.setattr(settings, "s3_bucket", "")
    monkeypatch.setattr(settings, "cookie_secure", False)
    return tmp_path


@pytest.fixture
def pet(client):
    return client.post("/api/pets", json={"name": "콩이"}).json()


def upload(client, pet_id, data=JPG, angle="front", name="내 사진.jpg"):
    return client.put(f"/api/pets/{pet_id}/images/{angle}", files={"file": (name, data)})


def saved(db, pet_id):
    return db.scalars(select(PetImage).where(PetImage.pet_id == pet_id)).all()


def files(folder):
    return [path for path in folder.rglob("*") if path.is_file()]


@pytest.mark.parametrize(
    "data, extension, content_type",
    [(JPG, "jpg", "image/jpeg"), (PNG, "png", "image/png"), (WEBP, "webp", "image/webp")],
)
def test_uploaded_photo_opens(client, db, pet, data, extension, content_type):
    response = upload(client, pet["petId"], data, name="../거짓말.gif")
    assert response.status_code == 200, response.text
    [image] = response.json()["images"]
    assert image["angle"] == "front"
    # 원래 이름은 쓰지 않고, 확장자는 내용을 보고 정한다
    [row] = saved(db, pet["petId"])
    assert row.s3_key.startswith(f"pets/{pet['petId']}/")
    assert row.s3_key.endswith(f".{extension}")
    assert "거짓말" not in row.s3_key
    photo = client.get(image["imageUrl"])
    assert (photo.content, photo.headers["content-type"]) == (data, content_type)


def test_every_pet_response_has_images(client, pet):
    url = f"/api/pets/{pet['petId']}"
    assert pet["images"] == []
    upload(client, pet["petId"], angle="left")
    images = upload(client, pet["petId"], angle="front").json()["images"]
    assert [image["angle"] for image in images] == ["front", "left"]
    assert client.get(url).json()["images"] == images
    assert client.get("/api/pets").json()[0]["images"] == images
    assert client.patch(url, json={"name": "보리"}).json()["images"] == images


def test_same_angle_is_replaced(client, db, pet, folder):
    old = upload(client, pet["petId"], JPG).json()["images"][0]["imageUrl"]
    saved(db, pet["petId"])[0].is_main = True
    upload(client, pet["petId"], JPG, angle="back")
    images = upload(client, pet["petId"], PNG).json()["images"]
    assert [image["angle"] for image in images] == ["back", "front"]
    assert client.get(images[1]["imageUrl"]).content == PNG
    assert client.get(old).status_code == 404
    assert len(files(folder)) == 2
    # 대표 사진을 바꿔도 대표로 남는다
    assert {row.angle: row.is_main for row in saved(db, pet["petId"])} == {
        "back": False,
        "front": True,
    }


def test_delete_removes_only_that_angle(client, db, pet, folder):
    upload(client, pet["petId"], angle="front")
    upload(client, pet["petId"], angle="left")
    url = f"/api/pets/{pet['petId']}/images/front"
    assert client.delete(url).status_code == 204
    assert [row.angle for row in saved(db, pet["petId"])] == ["left"]
    assert len(files(folder)) == 1
    assert client.delete(url).status_code == 404


def test_login_and_allowed_origin_are_required(client, db, pet, folder):
    url = f"/api/pets/{pet['petId']}/images/front"
    evil = {"Origin": "https://evil.example.com"}
    assert client.put(url, files={"file": JPG}, headers=evil).status_code == 403
    assert client.delete(url, headers=evil).status_code == 403
    del client.headers["Authorization"]
    # 로그인하지 않았으면 파일을 받지 않는다. 받았다면 크기를 보고 413으로 답했을 것이다
    assert upload(client, pet["petId"], JPG + bytes(MAX_BYTES + 100_000)).status_code == 401
    assert client.delete(url).status_code == 401
    assert (saved(db, pet["petId"]), files(folder)) == ([], [])


def test_other_users_pet_is_not_found(client, db, folder):
    other = User(email=f"{uuid4()}@example.com", display_name="다른 보호자")
    db.add(other)
    db.flush()
    pet = Pet(user_id=other.id, name="남의 강아지")
    db.add(pet)
    db.flush()
    db.add(PetImage(pet_id=pet.id, s3_key="pets/other/a.jpg", angle="front"))
    db.commit()
    assert upload(client, pet.id).status_code == 404
    assert client.delete(f"/api/pets/{pet.id}/images/front").status_code == 404
    assert [row.s3_key for row in saved(db, pet.id)] == ["pets/other/a.jpg"]
    assert files(folder) == []


def test_size_limit(client, pet, folder):
    assert upload(client, pet["petId"], JPG + bytes(MAX_BYTES - len(JPG))).status_code == 200
    # 1바이트만 넘는 것과, 다 받기 전에 멈추는 것
    assert upload(client, pet["petId"], JPG + bytes(MAX_BYTES - len(JPG) + 1)).status_code == 413
    assert upload(client, pet["petId"], JPG + bytes(MAX_BYTES * 2)).status_code == 413
    assert len(files(folder)) == 1


@pytest.mark.parametrize(
    "data", [b"", b"<script>alert(1)</script>", b"GIF89a", b"%PDF-1.7", b"RIFF\0\0\0\0WAVEfmt "]
)
def test_fake_photo_is_rejected(client, db, pet, folder, data):
    assert upload(client, pet["petId"], data, name="photo.jpg").status_code == 415
    assert (saved(db, pet["petId"]), files(folder)) == ([], [])


def test_wrong_form_is_rejected(client, pet):
    url = f"/api/pets/{pet['petId']}/images"
    two = [("file", ("a.jpg", JPG)), ("file", ("b.jpg", JPG))]
    broken = {"Content-Type": "multipart/form-data; boundary=x"}
    assert client.put(f"{url}/front", files={"photo": JPG}).status_code == 422
    assert client.put(f"{url}/front", files=two).status_code == 422
    assert client.put(f"{url}/front", json={}).status_code == 422
    assert client.put(f"{url}/front", content=b"broken", headers=broken).status_code == 422
    no_type = client.put(f"{url}/front", content=b"broken")
    assert "content-type" not in no_type.request.headers
    assert no_type.status_code == 422
    assert client.put(f"{url}/top", files={"file": JPG}).status_code == 422


def test_failed_file_save_leaves_nothing_in_db(client, db, pet, monkeypatch, tmp_path):
    before = upload(client, pet["petId"]).json()["images"]
    blocked = tmp_path / "blocked"
    blocked.write_bytes(b"")  # 폴더 자리에 파일이 있어 저장할 수 없다
    monkeypatch.setattr(storage, "UPLOAD_DIR", blocked)
    assert upload(client, pet["petId"], PNG).status_code == 503
    assert client.get(f"/api/pets/{pet['petId']}").json()["images"] == before


def test_production_without_bucket_only_rejects_uploads(
    client, db, pet, folder, monkeypatch, caplog
):
    url = upload(client, pet["petId"]).json()["images"][0]["imageUrl"]
    [old] = files(folder)
    monkeypatch.setattr(settings, "cookie_secure", True)
    assert upload(client, pet["petId"], PNG, angle="left").status_code == 503
    assert "S3_BUCKET" in caplog.text
    assert files(folder) == [old]
    assert [row.angle for row in saved(db, pet["petId"])] == ["front"]
    assert client.get(url).status_code == 404
    # 다른 API는 그대로 쓸 수 있다
    assert client.get("/ready").status_code == 200
    assert client.get(f"/api/pets/{pet['petId']}").status_code == 200


def test_failed_db_save_removes_new_file_and_keeps_old(client, db, pet, folder, monkeypatch):
    upload(client, pet["petId"], JPG)
    [old] = files(folder)
    commit, calls = db.commit, []

    def fail_on_second():  # 첫 commit은 파일을 저장하기 전에 연결을 놓아주는 것이다
        calls.append(len(files(folder)))
        if len(calls) == 2:
            raise RuntimeError("DB 저장 실패")
        commit()

    with monkeypatch.context() as patch:
        patch.setattr(db, "commit", fail_on_second)
        with pytest.raises(RuntimeError, match="DB 저장 실패"):
            upload(client, pet["petId"], PNG)
    assert calls == [1, 2]  # 옛 파일은 DB 저장이 끝날 때까지 남아 있다
    db.rollback()
    assert files(folder) == [old]
    assert len(saved(db, pet["petId"])) == 1
