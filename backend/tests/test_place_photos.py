from asyncio import Semaphore
from io import BytesIO
from uuid import uuid4

import PIL.Image
import pytest

from app.auth.dependencies import get_current_user_strict
from app.auth.schemas import AuthUserResponse
from app.core import db as core_db
from app.core import images, storage
from app.core.config import settings
from app.main import app
from app.users.models import User
from app.users.service import get_current_user_id

URL = "/api/seller/places"
CUT = {"serviceType": "grooming", "name": "목욕", "price": 30000, "durationMinutes": 60}


def picture(exif=None):
    output = BytesIO()
    PIL.Image.new("RGB", (40, 30), "red").save(output, "JPEG", **({"exif": exif} if exif else {}))
    return output.getvalue()


@pytest.fixture(autouse=True)
def folder(tmp_path, monkeypatch):
    monkeypatch.setattr(storage, "UPLOAD_DIR", tmp_path)
    monkeypatch.setattr(settings, "s3_bucket", "")
    monkeypatch.setattr(settings, "cookie_secure", False)
    monkeypatch.setattr(settings, "image_base_url", "http://testserver/api/files")
    return tmp_path


@pytest.fixture
def login(client, db):
    def switch():
        user = User(
            email=f"{uuid4()}@example.com", display_name="사장님", account_type="seller"
        )
        db.add(user)
        db.commit()
        me = AuthUserResponse(
            user_id=user.id, email=user.email, display_name="사장님", marketing_opt_in=False
        )
        app.dependency_overrides[get_current_user_strict] = lambda: me
        app.dependency_overrides[get_current_user_id] = lambda: me.user_id

    switch()
    return switch


@pytest.fixture
def shop(client, login):
    place = client.post(URL, json={"name": "포근살롱", "categories": ["grooming"]}).json()
    assert place["photos"] == []
    return f"{URL}/{place['placeId']}"


def send(client, url, data=None, method="POST"):
    return client.request(method, url, files={"file": ("a.jpg", data or picture())})


def files(folder):
    return [path for path in folder.rglob("*") if path.is_file()]


def ids(place):
    return [photo["photoId"] for photo in place["photos"]]


def test_photos_are_added_reordered_and_deleted(client, shop, folder):
    for count in (1, 2, 3):
        response = send(client, f"{shop}/photos")
        assert response.status_code == 201, response.text
        assert len(response.json()["photos"]) == count
    first, second, third = ids(response.json())

    moved = client.post(f"{shop}/photos/{third}/cover").json()
    assert ids(moved) == [third, first, second]
    left = client.delete(f"{shop}/photos/{third}").json()  # 대표를 지우면 다음 사진이 대표다
    assert ids(left) == [first, second] == ids(client.get(shop).json())
    assert len(files(folder)) == 2
    assert client.get(left["photos"][0]["imageUrl"]).status_code == 200
    assert client.delete(f"{shop}/photos/{third}").status_code == 404
    assert client.post(f"{shop}/photos/{third}/cover").status_code == 404


def test_only_five_photos(client, shop, folder):
    for _ in range(5):
        assert send(client, f"{shop}/photos").status_code == 201
    assert send(client, f"{shop}/photos").status_code == 409
    assert len(files(folder)) == 5


def test_location_is_removed(client, shop):
    exif = PIL.Image.Exif()
    exif.get_ifd(0x8825)[1] = "N"  # GPS
    exif[0x0110] = "my phone"
    photo = send(client, f"{shop}/photos", picture(exif)).json()["photos"][0]
    with PIL.Image.open(BytesIO(client.get(photo["imageUrl"]).content)) as saved:
        assert not saved.getexif()


def test_menu_photo_is_replaced_kept_and_deleted(client, shop, folder):
    menu = client.post(f"{shop}/services", json=CUT).json()["services"][0]
    assert menu["imageUrl"] is None
    url = f"{shop}/services/{menu['serviceId']}"
    assert client.delete(f"{url}/photo").status_code == 404
    old = send(client, f"{url}/photo", method="PUT").json()["services"][0]["imageUrl"]
    new = send(client, f"{url}/photo", method="PUT").json()["services"][0]["imageUrl"]
    assert old != new
    assert len(files(folder)) == 1
    # 메뉴의 값을 고쳐도 사진은 남는다
    edited = client.put(url, json=CUT | {"name": "목욕 + 위생"}).json()["services"][0]
    assert edited["imageUrl"] == new
    assert client.delete(f"{url}/photo").json()["services"][0]["imageUrl"] is None
    assert files(folder) == []


def test_wrong_files_and_other_sellers_leave_nothing(client, login, shop, folder):
    menu = client.post(f"{shop}/services", json=CUT).json()["services"][0]
    assert send(client, f"{shop}/photos", b"not a photo").status_code == 415
    photo = ids(send(client, f"{shop}/photos").json())[0]
    login()
    assert send(client, f"{shop}/photos").status_code == 404
    assert client.delete(f"{shop}/photos/{photo}").status_code == 404
    assert client.post(f"{shop}/photos/{photo}/cover").status_code == 404
    menu_photo = f"{shop}/services/{menu['serviceId']}/photo"
    assert send(client, menu_photo, method="PUT").status_code == 404
    assert client.delete(menu_photo).status_code == 404
    assert len(files(folder)) == 1


def test_file_is_removed_when_saving_fails(client, shop, folder, monkeypatch):
    def fail(*_):
        raise RuntimeError

    monkeypatch.setattr("app.places.seller_service._set_photos", fail)
    with pytest.raises(RuntimeError):
        send(client, f"{shop}/photos")
    assert files(folder) == []


def test_db_slot_is_free_while_reading_a_photo(client, shop, monkeypatch):
    slots = Semaphore(1)
    monkeypatch.setattr(core_db, "_slots", slots)
    # 시험용 세션 대신 실제 DbSession을 쓴다. 가게는 시험용 세션에만 있어 404가 된다
    monkeypatch.delitem(app.dependency_overrides, core_db.get_db)
    clean, was_busy = images.clean_one, []

    async def watch(data):
        was_busy.append(slots.locked())
        return await clean(data)

    monkeypatch.setattr(images, "clean_one", watch)
    assert send(client, f"{shop}/photos").status_code == 404
    assert send(client, f"{shop}/services/{uuid4()}/photo", method="PUT").status_code == 404
    assert was_busy == [False, False]
