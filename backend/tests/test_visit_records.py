from contextlib import nullcontext
from datetime import UTC, datetime, timedelta
from io import BytesIO
from uuid import UUID, uuid4

import PIL.Image
import pytest
from pydantic_ai.messages import ModelResponse, ToolCallPart
from pydantic_ai.models.function import FunctionModel
from sqlalchemy import select

from app.auth.security import create_access_token
from app.core import storage
from app.core.ai import AiCallError
from app.core.config import settings
from app.notifications.models import Notification
from app.pets.models import Pet
from app.places.models import Place, PlaceService
from app.reservations.models import Reservation
from app.seller.models import SellerStore
from app.users.models import AuthSession, User
from app.visit_records import polish, router, seed, service


def add_seller(db):
    user = User(email=f"{uuid4()}@example.com", display_name="사장님")
    db.add(user)
    db.flush()
    store, family = SellerStore(user_id=user.id, store_name="살롱"), uuid4()
    session = AuthSession(
        user_id=user.id,
        family_id=family,
        token_hash=uuid4().hex,
        expires_at=datetime.now(UTC) + timedelta(days=1),
    )
    db.add_all([store, session])
    db.flush()
    token = create_access_token(user_id=user.id, family_id=family, token_version=0)
    return store.id, {"Authorization": f"Bearer {token}"}


@pytest.fixture
def folder(tmp_path, monkeypatch):
    monkeypatch.setattr(storage, "UPLOAD_DIR", tmp_path)
    monkeypatch.setattr(settings, "s3_bucket", "")
    monkeypatch.setattr(settings, "cookie_secure", False)
    return tmp_path


@pytest.fixture
def shop(client, db, folder, monkeypatch):
    """사장님 로그인 정보와, 끝난 예약을 만드는 함수."""
    monkeypatch.setattr(router, "Session", lambda _: nullcontext(db))
    pet = db.get(Pet, UUID(client.post("/api/pets", json={"name": "콩이"}).json()["petId"]))
    store_id, headers = add_seller(db)

    def reserve(kind="grooming", status="completed", days_ago=0, is_demo=True):
        place = Place(
            store_id=store_id,
            name="포근살롱",
            categories=[kind],
            is_active=True,
            is_demo=is_demo,
            phone="02-000-0000",
        )
        db.add(place)
        db.flush()
        menu = PlaceService(place_id=place.id, service_type=kind, name="서비스", price=10000)
        db.add(menu)
        db.flush()
        done = datetime.now(UTC) - timedelta(days=days_ago)
        row = Reservation(
            user_id=pet.user_id,
            pet_id=pet.id,
            service_id=menu.id,
            start_at=done - timedelta(hours=3),
            end_at=done - timedelta(hours=1),
            total_price=10000,
            status=status,
            booking_mode="auto",
            completed_at=done if status == "completed" else None,
            quote_snapshot={"serviceType": kind, "serviceName": "서비스", "placeName": "포근살롱"},
            selected_options=[],
        )
        db.add(row)
        db.commit()
        return f"/api/seller/reservations/{row.id}/record", f"/api/reservations/{row.id}/record"

    return headers, reserve


def photo():
    file = BytesIO()
    exif = PIL.Image.Exif()
    exif[0x010F] = "비밀 카메라"
    PIL.Image.new("RGB", (40, 30), "white").save(file, "JPEG", exif=exif)
    return ("files", ("a.jpg", file.getvalue(), "image/jpeg"))


def send(client, url, headers=None, data=None, files=()):
    """브라우저의 FormData처럼 사진이 없어도 multipart로 보낸다."""
    values = [
        (key, (None, one))
        for key, value in (data or {}).items()
        for one in (value if isinstance(value, list) else [value])
    ]
    return client.post(url, headers=headers, files=[*values, *files])


def saved(folder):
    return [path for path in folder.rglob("*") if path.is_file()]


def test_send_read_and_delete(client, db, shop, folder):
    headers, reserve = shop
    seller_url, my_url = reserve()
    assert client.get(seller_url, headers=headers).json() == {"record": None, "canWrite": True}
    assert client.get(my_url).json() is None

    form = {"checks": ["nails", "bath", "bath"], "memo": " 잘했어요 ", "specialNote": "귀에 상처"}
    sent = send(client, seller_url, headers=headers, data=form, files=[photo(), photo()])
    assert sent.status_code == 201, sent.text
    body = sent.json()
    assert (body["checks"], body["memo"], body["specialNote"]) == (
        ["bath", "nails"],
        "잘했어요",
        "귀에 상처",
    )
    assert client.get(my_url).json() == body | {"placePhone": "02-000-0000"}
    assert client.get(seller_url, headers=headers).json() == {"record": body, "canWrite": False}

    files = saved(folder)
    assert len(files) == len(body["imageUrls"]) == 2
    assert not PIL.Image.open(files[0]).getexif()
    path = body["imageUrls"][0].removeprefix(settings.local_api_url)
    assert client.get(path).status_code == 200  # 저장 폴더 이름이 주소 규칙에 맞는지

    # 두 번째 기록은 막고, 알림에는 특이사항 원문을 넣지 않는다
    assert send(client, seller_url, headers=headers, data=form).status_code == 409
    link = my_url.removesuffix("/record").replace("/api", "/my-page")
    notices = select(Notification).where(Notification.link == link)
    notice = db.scalars(notices).one()
    assert "꼭 확인할 내용" in notice.message and "상처" not in notice.message
    assert notice.type == "reservation_record"

    old = {"recordId": body["recordId"]}
    assert client.delete(my_url).status_code == 422
    assert client.delete(my_url, params=old).status_code == 204
    assert saved(folder) == [] and client.get(my_url).json() is None
    assert client.delete(my_url, params=old).status_code == 404
    # 잘못 보낸 기록을 보호자가 지우면 다시 보낼 수 있고 알림도 다시 간다
    assert send(client, seller_url, headers=headers, data={"memo": "다시"}).status_code == 201
    assert len(db.scalars(notices).all()) == 2


def test_only_finished_reservations(client, shop):
    headers, reserve = shop
    for status in ("pending", "confirmed", "rejected", "canceled", "no_show"):
        url, _ = reserve(status=status)
        assert send(client, url, headers=headers, data={"memo": "글"}).status_code == 409
        assert client.get(url, headers=headers).json()["canWrite"] is False
    assert send(client, reserve(days_ago=2.9)[0], headers=headers, data={"memo": "글"}).is_success
    late, _ = reserve(days_ago=3.1)
    assert send(client, late, headers=headers, data={"memo": "글"}).status_code == 409
    assert client.post(f"{late}/polish", headers=headers, json={"memo": "글"}).status_code == 409
    assert client.get(late, headers=headers).json()["canWrite"] is False


def test_others_cannot_touch(client, db, shop):
    headers, reserve = shop
    seller_url, my_url = reserve()
    _, stranger = add_seller(db)
    memo = {"memo": "글"}
    assert send(client, seller_url, headers=stranger, data=memo).status_code == 404
    assert client.get(seller_url, headers=stranger).status_code == 404
    assert client.post(f"{seller_url}/polish", headers=stranger, json=memo).status_code == 404
    assert send(client, seller_url, headers=headers, data=memo).status_code == 201
    # 가게는 보낸 기록을 지울 수 없다
    for other in (stranger, headers):
        assert client.get(my_url, headers=other).status_code == 404
        assert (
            client.delete(my_url, params={"recordId": str(uuid4())}, headers=other).status_code
            == 404
        )
    trial, _ = reserve(is_demo=False)
    assert send(client, trial, headers=headers, data=memo).status_code == 404
    client.headers.pop("Authorization")
    assert client.get(my_url).status_code == 401
    assert send(client, seller_url, data=memo).status_code == 401


def test_wrong_input_leaves_nothing(client, shop, folder):
    headers, reserve = shop
    url, my_url = reserve()
    for data, files in [
        ({"memo": "  "}, []),
        ({"checks": "ate_well"}, []),
        ({"memo": "가" * 301}, []),
        ({"specialNote": "가" * 501}, []),
        ({"memo": "x\x00"}, []),
        ({"memo": "글"}, [photo()] * 6),
        ({"memo": "글", "files": "사진 아님"}, []),
    ]:
        sent = send(client, url, headers=headers, data=data, files=files)
        assert sent.status_code == 422, data
    assert client.post(url, headers=headers).status_code == 422
    text = ("files", ("a.jpg", b"text", "image/jpeg"))
    assert send(client, url, headers=headers, files=[photo(), text]).status_code == 415
    assert saved(folder) == [] and client.get(my_url).json() is None
    hotel, _ = reserve("hotel")
    sent = send(client, hotel, headers=headers, data={"checks": ["played", "ate_well"]})
    assert sent.json()["checks"] == ["ate_well", "played"]


def test_failed_save_removes_photos(client, shop, folder, monkeypatch):
    headers, reserve = shop
    url, my_url = reserve()

    def fail(*_args, **_kwargs):
        raise RuntimeError("DB")

    monkeypatch.setattr(service, "create_notification", fail)
    with pytest.raises(RuntimeError):
        send(client, url, headers=headers, files=[photo()])
    assert saved(folder) == [] and client.get(my_url).json() is None


def test_polish_sends_only_memo(client, shop, monkeypatch):
    headers, reserve = shop
    url, my_url = reserve()
    prompts, answers = [], ["예쁘게 잘랐어요.", "가" * 301]

    def reply(messages, info):
        prompts.append(messages[0].parts[-1].content)
        return ModelResponse([ToolCallPart(info.output_tools[0].name, {"memo": answers.pop(0)})])

    monkeypatch.setattr(polish, "resolve_model", lambda: (FunctionModel(reply), "fake"))
    answer = client.post(f"{url}/polish", headers=headers, json={"memo": "이쁘게 자름"})
    assert answer.json() == {"memo": "예쁘게 잘랐어요."}
    assert prompts == ["이쁘게 자름"]
    assert client.get(my_url).json() is None
    too_long = client.post(f"{url}/polish", headers=headers, json={"memo": "이쁘게 자름"})
    assert too_long.status_code == 503
    extra = {"memo": "글", "specialNote": "상처"}
    assert client.post(f"{url}/polish", headers=headers, json=extra).status_code == 422
    assert client.post(f"{url}/polish", headers=headers, json={"memo": " "}).status_code == 422

    def unconfigured():
        raise AiCallError("unconfigured", "테스트")

    monkeypatch.setattr(polish, "resolve_model", unconfigured)
    failed = client.post(f"{url}/polish", headers=headers, json={"memo": "글"})
    assert failed.status_code == 503


def test_demo_reservation_can_be_shown_again(client, db, shop):
    headers, reserve = shop
    seller_url, _ = reserve()
    shown = db.get(Reservation, UUID(seller_url.split("/")[-2]))
    menu = db.get(PlaceService, shown.service_id)
    seller = db.scalar(
        select(User)
        .join(SellerStore, SellerStore.user_id == User.id)
        .join(Place, Place.store_id == SellerStore.id)
        .where(Place.id == menu.place_id)
    )
    guardian = db.get(User, shown.user_id)
    first = seed.add_finished_reservation(db, seller.email, guardian.email)
    status = f"/api/seller/reservations/{first}/status"
    url = f"/api/seller/reservations/{first}/record"
    for _ in range(2):
        assert client.get(url, headers=headers).json() == {"record": None, "canWrite": False}
        done = client.patch(status, headers=headers, json={"status": "completed"})
        assert done.status_code == 200, done.text
        assert send(client, url, headers, {"memo": "글"}).status_code == 201
        assert client.get(f"/api/reservations/{first}").status_code == 200
        assert seed.add_finished_reservation(db, seller.email, guardian.email) == first
    with pytest.raises(ValueError):
        seed.add_finished_reservation(db, guardian.email, guardian.email)


def test_only_grooming_and_hotel_have_records(client, db, shop):
    headers, reserve = shop
    url, _ = reserve()
    row = db.get(Reservation, UUID(url.split("/")[-2]))
    row.quote_snapshot = row.quote_snapshot | {"serviceType": "hospital"}
    db.commit()
    assert client.get(url, headers=headers).json() == {"record": None, "canWrite": False}
    assert send(client, url, headers, {"memo": "글"}).status_code == 409


def test_old_screen_cannot_delete_new_record(client, db, shop, folder):
    headers, reserve = shop
    seller_url, my_url = reserve()
    first = send(client, seller_url, headers, {"memo": "A"}, [photo()]).json()
    old = {"recordId": first["recordId"]}
    assert client.delete(my_url, params=old).status_code == 204
    second = send(client, seller_url, headers, {"memo": "B"}, [photo()]).json()
    kept = saved(folder)

    assert client.delete(my_url, params=old).status_code == 409
    assert client.get(my_url).json()["recordId"] == second["recordId"]
    assert len(kept) == 1 and saved(folder) == kept
