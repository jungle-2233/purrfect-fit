from contextlib import nullcontext
from datetime import UTC, datetime, timedelta
from io import BytesIO
from uuid import uuid4

import PIL.Image
import pytest
from fastapi.testclient import TestClient
from pydantic_ai.messages import BinaryContent, ModelResponse, ToolCallPart
from pydantic_ai.models.function import FunctionModel
from sqlalchemy import select

from app.auth.security import create_access_token
from app.community import product_photo, router
from app.community.models import CommunityPost, CommunityReport
from app.core import storage
from app.core.ai import AiCallError
from app.core.config import settings
from app.core.db import get_db
from app.main import app
from app.orders.models import Order, OrderItem
from app.penpals.models import UserBlock
from app.pets.models import Pet
from app.products.models import Product, ProductOption
from app.users.models import User

URL = "/api/community/posts"


@pytest.fixture(autouse=True)
def folder(db, tmp_path, monkeypatch):
    """사진을 임시 폴더에 저장하고, 모든 요청이 되돌려질 DB를 쓰게 한다."""
    monkeypatch.setattr(storage, "UPLOAD_DIR", tmp_path)
    monkeypatch.setattr(settings, "s3_bucket", "")
    monkeypatch.setattr(settings, "cookie_secure", False)
    app.dependency_overrides[get_db] = lambda: db
    yield tmp_path
    app.dependency_overrides.clear()


class Guardian:
    """강아지 한 마리를 키우고 로그인한 보호자."""

    def __init__(self, db, name="콩이", weight_kg=4.5, breed="maltese"):
        user = User(email=f"{uuid4()}@example.com", display_name="홍길동")
        db.add(user)
        db.flush()
        pet = Pet(user_id=user.id, name=name, weight_kg=weight_kg, breed=breed)
        db.add(pet)
        db.commit()
        self.db, self.user_id, self.pet_id = db, user.id, pet.id
        token = create_access_token(user_id=user.id, family_id=uuid4(), token_version=0)
        self.client = TestClient(app, headers={"Authorization": f"Bearer {token}"})

    def send(self, count=1, photo=None, **values):
        data = {"postId": str(uuid4()), "petId": str(self.pet_id), **values}
        files = [("files", ("a.jpg", photo or picture(), "image/jpeg"))] * count
        return self.client.post(URL, data=data, files=files)

    def write(self, **values):
        response = self.send(**values)
        assert response.status_code == 201, response.text
        return response.json()

    def feed(self, path="", **params):
        response = self.client.get(URL + path, params=params)
        assert response.status_code == 200, response.text
        return response.json()["posts"]

    def ids(self, path="", **params):
        return [post["postId"] for post in self.feed(path, **params)]

    def report(self, post):
        return self.client.post(f"{URL}/{post['postId']}/report", json={"reason": "광고"})

    def react(self, post, kind, method="put"):
        response = self.client.request(method, f"{URL}/{post['postId']}/reactions/{kind}")
        return response.status_code

    def buy(self, product=None, status="delivered"):
        db = self.db
        if product is None:
            product = Product(name="패딩", brand="a", category="clothes", price=1, s3_key="a.jpg")
            db.add(product)
            db.flush()
        option = ProductOption(product_id=product.id, name="단일 상품", stock=1, sort_order=0)
        order = Order(
            user_id=self.user_id,
            subtotal=1,
            shipping=0,
            total=1,
            recipient_name="보호자",
            phone="0",
            postal_code="0",
            address="주소",
            payment_method="카드",
        )
        db.add_all([option, order])
        db.flush()
        item = OrderItem(
            order_id=order.id,
            product_id=product.id,
            option_id=option.id,
            name="패딩",
            option="단일 상품",
            quantity=1,
            unit_price=1,
            status=status,
        )
        db.add(item)
        db.commit()
        return item, product


def picture(size=(40, 20), form="JPEG", mode="RGB", **options):
    output = BytesIO()
    PIL.Image.new(mode, size, "red").save(output, form, **options)
    return output.getvalue()


@pytest.fixture
def kong(db):
    return Guardian(db)


@pytest.fixture
def bori(db):
    return Guardian(db, "보리")


def saved_files(folder):
    return [path for path in folder.rglob("*") if path.is_file()]


def test_post_keeps_pet_and_hides_who_wrote_it(kong, bori, db):
    post = kong.write(content=" 산책 ", count=2)
    assert (post["petName"], post["weightKg"], post["content"]) == ("콩이", 4.5, "산책")
    assert (len(post["imageUrls"]), post["isMine"]) == (2, True)

    db.get(Pet, kong.pet_id).weight_kg = 9
    db.commit()
    [seen] = bori.feed()
    assert (seen["weightKg"], seen["isMine"]) == (4.5, False)
    text = str(seen)
    assert "홍길동" not in text and str(kong.user_id) not in text and str(kong.pet_id) not in text


def test_anyone_can_read_but_login_is_needed_to_write(kong):
    post = kong.write()
    guest = TestClient(app)
    assert [row["postId"] for row in guest.get(URL).json()["posts"]] == [post["postId"]]
    assert guest.get(URL, params={"petId": str(kong.pet_id)}).status_code == 401
    assert guest.post(URL, files={"files": picture()}).status_code == 401
    assert guest.put(f"{URL}/{post['postId']}/reactions/like").status_code == 401
    expired = TestClient(app, headers={"Authorization": "Bearer wrong"})
    assert expired.get(URL).status_code == 401  # 조용히 로그아웃된 화면을 주지 않는다


def test_photo_loses_location_and_stands_upright(kong, folder):
    exif = PIL.Image.Exif()
    exif[0x0112] = 6  # 오른쪽으로 돌려서 봐야 하는 사진
    exif[0x010F] = "SecretPhone"
    exif.get_ifd(0x8825)[1] = "N"
    exif.get_ifd(0x8825)[2] = (37.0, 30.0, 0.0)
    photo = picture((3000, 1500), exif=exif, comment=b"SecretPlace", xmp=b"SecretXmp")
    assert PIL.Image.open(BytesIO(photo)).getexif().get_ifd(0x8825)

    kong.write(photo=photo)
    [path] = saved_files(folder)
    with PIL.Image.open(path) as saved:
        assert (saved.format, saved.size) == ("JPEG", (800, 1600))
        assert not saved.getexif() and "comment" not in saved.info and "xmp" not in saved.info
    assert b"Secret" not in path.read_bytes()


@pytest.mark.parametrize(("form", "mode"), [("PNG", "RGBA"), ("PNG", "L"), ("WEBP", "RGB")])
def test_other_photo_types_become_jpg(kong, folder, form, mode):
    output = BytesIO()
    PIL.Image.new(mode, (10, 10)).save(output, form)
    kong.write(photo=output.getvalue())
    assert [path.suffix for path in saved_files(folder)] == [".jpg"]


def test_wrong_photos_are_refused(kong, folder, monkeypatch):
    assert kong.send(count=0).status_code == 422
    assert kong.send(count=6).status_code == 422
    assert kong.send(photo=b"not a photo").status_code == 415
    assert kong.send(photo=picture((400, 400))[:300]).status_code == 415
    monkeypatch.setattr("app.community.photos.MAX_PIXELS", 100)
    assert kong.send().status_code == 413
    assert kong.feed() == [] and saved_files(folder) == []


@pytest.mark.parametrize(
    ("values", "status"),
    [
        ({"content": "가" * 501}, 422),
        ({"content": "a\x00b"}, 422),
        ({"postId": "1"}, 422),
        ({"hashtags": ["띄어 쓰기"]}, 422),
        ({"hashtags": ["#산책"]}, 422),
        ({"hashtags": ["가" * 21]}, 422),
        ({"hashtags": [str(number) for number in range(11)]}, 422),
        ({"petId": str(uuid4())}, 404),
        ({"orderItemIds": [str(uuid4())]}, 404),
    ],
)
def test_wrong_values_are_refused(kong, folder, values, status):
    assert kong.send(**values).status_code == status
    assert saved_files(folder) == []


def test_sending_the_same_post_again_keeps_one(kong, bori, folder):
    post = kong.write()
    again = kong.write(postId=post["postId"], content="다시")
    assert again["content"] is None
    assert len(kong.feed()) == len(saved_files(folder)) == 1
    assert bori.send(postId=post["postId"]).status_code == 409


def test_photos_are_removed_when_saving_fails(kong, folder, monkeypatch):
    save, calls = storage.save_image, []

    def fail_second(*args):
        calls.append(args)
        if len(calls) == 2:
            raise RuntimeError
        return save(*args)

    monkeypatch.setattr(storage, "save_image", fail_second)
    with pytest.raises(RuntimeError):
        kong.send(count=2)
    assert saved_files(folder) == [] and kong.feed() == []


def test_only_delivered_purchases_are_tagged_once(kong, bori):
    first, product = kong.buy()
    second, _ = kong.buy(product)
    post = kong.write(orderItemIds=[str(first.id), str(second.id)])
    assert [row["productId"] for row in post["products"]] == [str(product.id)]
    assert str(first.id) not in str(post) and str(second.id) not in str(post)

    waiting, _ = kong.buy(status="shipping")
    assert kong.send(orderItemIds=[str(waiting.id)]).status_code == 409
    assert bori.send(orderItemIds=[str(first.id)]).status_code == 404


def test_similar_dogs_share_breed_or_weight_range(db, kong):
    writers = {
        "둘 다": Guardian(db, weight_kg=4),  # 4kg 이상 5.5kg 미만이 같은 구간이다
        "몸무게만": Guardian(db, weight_kg=5, breed="poodle"),
        "견종만": Guardian(db, weight_kg=5.5),
        "다름": Guardian(db, weight_kg=None, breed=None),
        "우리 아이": kong,
    }
    now = datetime.now(UTC)
    for minutes, (name, writer) in enumerate(writers.items()):
        post = writer.write(content=name)
        row = db.get_one(CommunityPost, post["postId"])
        row.created_at = now + timedelta(minutes=minutes)
    db.commit()

    pet = {"petId": str(kong.pet_id)}
    posts = kong.feed(**pet)
    assert [post["content"] for post in posts] == list(writers)[::-1]  # 비슷해도 최신순이다
    reasons = {post["content"]: post["similarBy"] for post in posts}
    assert reasons == {
        "둘 다": ["breed", "weight"],
        "몸무게만": ["weight"],
        "견종만": ["breed"],
        "다름": [],
        "우리 아이": [],
    }
    similar = [post["content"] for post in kong.feed(who="similar", **pet)]
    assert similar == ["견종만", "몸무게만", "둘 다"]
    first = [post["content"] for post in kong.feed(sort="similar", **pet)]
    assert first == ["견종만", "몸무게만", "둘 다", "우리 아이", "다름"]

    page = kong.client.get(URL, params={"limit": 3}).json()
    assert (len(page["posts"]), page["hasMore"]) == (3, True)
    page = kong.client.get(URL, params={"limit": 3, "offset": 3}).json()
    assert (len(page["posts"]), page["hasMore"]) == (2, False)


def test_mixed_dogs_are_not_the_same_breed(db):
    mixed, other = (Guardian(db, weight_kg=weight, breed="mix") for weight in (4, 20))
    other.write()
    assert mixed.feed(petId=str(mixed.pet_id))[0]["similarBy"] == []
    assert mixed.feed(petId=str(mixed.pet_id), who="similar") == []


def test_filters_need_login_and_pet(kong):
    for who in ("similar", "saved"):
        assert TestClient(app).get(URL, params={"who": who}).status_code == 401
    assert TestClient(app).get(URL, params={"sort": "similar"}).status_code == 401
    for name in ("who", "sort"):
        assert kong.client.get(URL, params={name: "similar"}).status_code == 422
    for wrong in ({"who": "x"}, {"sort": "x"}, {"query": "a\x00"}, {"query": "가" * 101}):
        assert kong.client.get(URL, params=wrong).status_code == 422


def test_popular_posts_come_first(db, kong, bori):
    liked, _ = kong.write(), kong.write()
    bori.react(liked, "like")
    bori.react(liked, "save")
    assert bori.ids(sort="popular")[0] == liked["postId"]
    assert bori.ids(who="saved", sort="popular") == [liked["postId"]]


def test_hashtags_are_kept_once_in_order(kong):
    post = kong.write(hashtags=["첫산책", "winter_2026", "첫산책"])
    assert post["hashtags"] == kong.feed()[0]["hashtags"] == ["첫산책", "winter_2026"]
    assert kong.write()["hashtags"] == []


def test_search_looks_in_every_field(kong, bori):
    item, _ = kong.buy()
    post = kong.write(content="눈 100% 왔다", hashtags=["첫산책"], orderItemIds=[str(item.id)])
    bori.write(content="낮잠")
    for query in ("콩이", "말티즈 눈", "#첫산책", "산책 옷 입은 사진 보여줘", "패딩 100%"):
        assert bori.ids(query=query) == [post["postId"]], query
    assert bori.ids(query="눈 낮잠") == bori.ids(query="_") == []  # 낱말이 모두 있어야 한다
    assert len(bori.ids(query="말티즈")) == len(bori.ids(query=" ")) == 2
    assert bori.ids(query="사진") == []  # 뺄 말만 있으면 그 말을 그대로 찾는다


@pytest.fixture
def ai(db, monkeypatch):
    """AI 대신 정해 둔 번호를 답하고, 받은 질문을 남긴다."""
    seen = []
    answer = {
        "seen": "빨간 패딩",
        "closest": 1,
        "closest_look": "빨간 패딩",
        "difference": "",
        "is_same": True,
    }

    def reply(messages, info):
        seen.append(messages[0].parts[0].content)
        return ModelResponse(parts=[ToolCallPart(info.output_tools[0].name, answer)])

    monkeypatch.setattr(router, "Session", lambda _: nullcontext(db))
    monkeypatch.setattr(
        product_photo, "resolve_photo_model", lambda: (FunctionModel(reply), "test")
    )
    monkeypatch.setattr(product_photo, "load_image", lambda _: storage.to_image(picture()))
    return seen, answer


def find(guardian, photo=None):
    return guardian.client.post(f"{URL}/find-product", files={"file": photo or picture()})


def test_ai_finds_only_my_delivered_product(kong, bori, ai):
    seen, answer = ai
    item, product = kong.buy()
    kong.buy(product)
    kong.buy(status="shipping")
    bori.buy()
    exif = PIL.Image.Exif()
    exif[0x010F] = "SecretPhone"
    response = find(kong, picture(exif=exif))
    assert response.status_code == 200, response.text
    assert kong.write(orderItemIds=[response.json()["orderItemId"]])["products"]
    photos = [part for part in seen[0] if isinstance(part, BinaryContent)]
    assert len(photos) == 2  # 올린 사진과, 배송이 끝난 내 상품 한 가지
    assert b"Secret" not in photos[-1].data

    for number in (None, 0, 2):  # 못 찾았거나 없는 번호를 말해도 태그하지 않는다
        answer["closest"] = number
        assert find(kong).json() == {"orderItemId": None}
    answer.update(closest=1, is_same=False)  # 가장 비슷해도 같은 상품이 아니면 태그하지 않는다
    assert find(kong).json() == {"orderItemId": None}


def test_ai_is_not_called_without_a_product_to_compare(kong, ai, monkeypatch):
    assert find(kong).json() == {"orderItemId": None}
    kong.buy()
    monkeypatch.setattr(product_photo, "load_image", lambda _: None)
    assert find(kong).json() == {"orderItemId": None}
    assert ai[0] == []


def test_finding_a_product_can_fail(kong, ai, monkeypatch):
    assert TestClient(app).post(f"{URL}/find-product").status_code == 401
    kong.buy()
    assert find(kong, b"not a photo").status_code == 415

    def fail():
        raise AiCallError("unconfigured", "")

    monkeypatch.setattr(product_photo, "resolve_photo_model", fail)
    assert find(kong).status_code == 503


def test_busy_ai_is_asked_once_more(kong, ai, monkeypatch):
    item, _ = kong.buy()
    ask, calls = product_photo.run_agent_guarded, []

    async def busy_first(*args, **options):
        calls.append(options)
        if len(calls) == 1:
            raise AiCallError("provider_error", "HTTP 503")
        return await ask(*args, **options)

    monkeypatch.setattr(product_photo, "RETRY_SECONDS", 0)
    monkeypatch.setattr(product_photo, "run_agent_guarded", busy_first)
    assert find(kong).json() == {"orderItemId": str(item.id)}


def test_like_and_save(kong, bori):
    post = kong.write()
    assert [bori.react(post, kind) for kind in ("like", "like", "save")] == [204] * 3
    [seen] = bori.feed()
    assert (seen["likeCount"], seen["isLiked"], seen["isSaved"]) == (1, True, True)
    [seen] = kong.feed()
    assert (seen["likeCount"], seen["isLiked"], seen["isSaved"]) == (1, False, False)
    assert (bori.ids(who="saved"), kong.ids(who="saved")) == ([post["postId"]], [])

    assert [bori.react(post, kind, "delete") for kind in ("like", "save")] == [204] * 2
    assert (bori.feed()[0]["likeCount"], bori.feed(who="saved")) == (0, [])
    assert bori.react(post, "love") == 422
    assert bori.react({"postId": uuid4()}, "like") == 404


def test_report_hides_from_reporter_then_from_everyone(db, kong, bori):
    post = kong.write()
    assert kong.report(post).status_code == 409
    bori.react(post, "save")
    assert [bori.report(post).status_code for _ in range(2)] == [204, 204]
    assert bori.feed() == bori.feed(who="saved") == []
    assert bori.react(post, "like") == 404

    others = [Guardian(db) for _ in range(3)]
    others[0].report(post)
    assert others[2].ids() == [post["postId"]]
    others[1].report(post)
    assert others[2].feed() == kong.feed() == []
    assert kong.feed("/me")[0]["isHidden"] is True
    assert others[2].report(post).status_code == 404

    # 팀이 확인하고 다시 공개하면 예전 신고는 세지 않는다
    for report in db.scalars(select(CommunityReport)):
        report.handled_at = datetime.now(UTC)
    db.get_one(CommunityPost, post["postId"]).hidden_at = None
    db.commit()
    others[2].report(post)
    assert kong.ids() == [post["postId"]]


@pytest.mark.parametrize("is_blocker", [True, False])
def test_blocked_people_do_not_see_each_other(db, kong, bori, is_blocker):
    post = kong.write()
    blocker, blocked = (kong, bori) if is_blocker else (bori, kong)
    db.add(UserBlock(blocker_user_id=blocker.user_id, blocked_user_id=blocked.user_id))
    db.commit()
    assert bori.feed() == []
    assert bori.react(post, "like") == 404
    assert bori.report(post).status_code == 404
    assert Guardian(db).ids() == [post["postId"]]


def test_delete_removes_photos_but_reported_post_stays_for_the_team(db, kong, bori, folder):
    plain, reported = kong.write(), kong.write()
    bori.report(reported)
    assert bori.client.delete(f"{URL}/{plain['postId']}").status_code == 404
    for post in (plain, reported):
        assert kong.client.delete(f"{URL}/{post['postId']}").status_code == 204
        assert kong.client.delete(f"{URL}/{post['postId']}").status_code == 404
    assert kong.feed() == kong.feed("/me") == []
    [left] = db.scalars(select(CommunityPost))
    assert (str(left.id), left.deleted_at is not None) == (reported["postId"], True)
    assert [path.parent.name for path in saved_files(folder)] == [reported["postId"]]
