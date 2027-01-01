"""AI와 옷 만드는 서버(tools/dog-clothes)는 부르지 않는다. 정해 둔 답으로 순서와 저장만 본다."""

import asyncio
import base64
from datetime import UTC, datetime, timedelta
from uuid import uuid4

import pytest
from pydantic_ai.exceptions import ModelHTTPError, ModelRequestRejectedError
from sqlalchemy import delete, select, update

from app.core.ai import AiCallError
from app.core.images import Image
from app.product_models import choose_photos, make, service, watch
from app.product_models.maker import CannotMakeError
from app.product_models.models import ProductModel
from app.product_models.read_clothes import Look, PickedColor, Reading
from app.products.models import Product, ProductSize

PHOTO = Image(b"\xff\xd8\xffphoto", "jpg")
TEXTURE = base64.b64encode(b"RIFF\x00\x00\x00\x00WEBPVP8 texture").decode()
DETAILS = {
    **dict.fromkeys(("worn", "sleeves", "legs", "strappy", "fluffy"), False),
    **dict.fromkeys(("collarFluffy", "hoodFluffy", "hoodFurRim", "insideFluffy"), False),
    **dict.fromkeys(("collar", "hood", "hoodEars", "skirt", "quilt"), "none"),
    **{"kind": "tee", "trims": [], "thickMm": 1.5},
}
READING = Reading(details=DETAILS)

REJECTED = ModelHTTPError.for_category(
    ModelRequestRejectedError, status_code=400, model_name="gemini"
)


def add_product(db, *, category="clothes", sized=True, name="줄무늬 티"):
    product = Product(
        name=name,
        brand="테스트",
        price=100,
        category=category,
        s3_key="products/a/main.jpg",
        description=[
            {"type": "text", "text": "설명"},
            {"type": "image", "s3_key": "products/a/detail.jpg"},
        ],
        size_measure_type="garment",
    )
    db.add(product)
    db.flush()
    if sized:
        db.add(
            ProductSize(
                product_id=product.id, size_label="S", sort_order=0, chest_cm=34, back_cm=22
            )
        )
        db.flush()
    return product.id


def add_model(db, product_id, status, reason=None, *, rested=False, days=0):
    now = datetime.now(UTC)
    db.add(
        ProductModel(
            product_id=product_id,
            status=status,
            failure_reason=reason,
            created_at=now - timedelta(days=days, minutes=20),
            updated_at=now - timedelta(minutes=20 if rested else 1),
        )
    )
    db.flush()


@pytest.fixture
def empty_shop(db):
    """내 DB에 있던 상품은 차례에서 뺀다. 테스트가 끝나면 되돌아간다."""
    db.execute(update(Product).values(is_active=False))


class Maker:
    """옷 만드는 서버 대신 답한다. poses에 적힌 색끼리만 자세가 같다."""

    def __init__(self, poses=(("빨강", "파랑"),)):
        self.poses, self.asked, self.errors = poses, [], []

    async def __call__(self, path, body):
        if path == "/panels":
            panels = [base64.b64encode(PHOTO.data + bytes([n])).decode() for n in range(8)]
            return {"panels": panels, "sheet": panels[0]}
        self.asked.append(body)
        if self.errors:
            raise self.errors.pop(0)
        names = [color["name"] for color in body["colors"]]
        same = next(pose for pose in self.poses if names[0] in pose)
        return {
            "clothes": [
                {"color": name, "hex": "#aa0000", "item": {"kind": "tee"}, "texture": TEXTURE}
                for name in names
                if name in same
            ]
        }


def look(view, *, wearer="none", whole=True, count=1):
    return Look(view=view, wearer=wearer, whole=whole, count=count)


def number_of(photo):
    return photo.data[-1]


@pytest.fixture
def maker(db, monkeypatch):
    async def with_db(work, *args, **kwargs):
        return work(db, *args, **kwargs)

    async def pick(_name, _sheet, _count, *, again=False):
        maker.picks += 1
        return maker.picked[again]

    async def look_at(photo):
        maker.looked.append(number_of(photo))
        return maker.looks[maker.looked[-1]]

    async def views_of(photos):
        return photos

    async def read(views, more=()):
        maker.reads += 1
        maker.read.append(({side: number_of(photo) for side, photo in views.items()}, len(more)))
        return READING

    maker = Maker()
    maker.picks, maker.looked, maker.read = 0, [], []
    maker.picked = {
        False: [
            PickedColor(name="빨강", back=0, belly=1, side=None),
            PickedColor(name="파랑", back=2, belly=None, side=None),
        ],
        True: [],
    }
    maker.looks = {0: look("back"), 1: look("belly"), 2: look("back")}
    maker.reads, maker.saved, maker.deleted = 0, [], []

    def save(folder, _image):
        maker.saved.append(f"{folder}/{len(maker.saved)}.webp")
        return maker.saved[-1]

    monkeypatch.setattr(make, "_with_db", with_db)
    monkeypatch.setattr(make, "ask_maker", maker)
    monkeypatch.setattr(make, "load_image", lambda _key: PHOTO)
    monkeypatch.setattr(make, "save_image", save)
    monkeypatch.setattr(make, "delete_image", maker.deleted.append)
    monkeypatch.setattr(choose_photos, "pick_photos", pick)
    monkeypatch.setattr(choose_photos, "look_at", look_at)
    monkeypatch.setattr(make, "views_of", views_of)
    monkeypatch.setattr(make, "read_photos", read)
    return maker


def model_of(db, product_id):
    db.expire_all()
    return db.scalar(select(ProductModel).where(ProductModel.product_id == product_id))


def test_clothes_of_a_product(client, db):
    product_id = add_product(db)
    url = f"/api/products/{product_id}/clothes"
    assert client.get(url).json() == {"status": "none", "clothes": []}
    service.start(db, product_id)
    assert client.get(url).json() == {"status": "processing", "clothes": []}
    cloth = {
        "color": "빨강",
        "hex": "#aa0000",
        "item": {"kind": "tee"},
        "s3_key": "clothes/a/b.webp",
    }
    service.save_ready(db, product_id, [cloth])
    body = client.get(url).json()
    assert body["status"] == "ready"
    assert body["clothes"][0]["textureUrl"].endswith("clothes/a/b.webp")
    assert body["clothes"][0]["item"] == {"kind": "tee"}
    assert "s3Key" not in body["clothes"][0]


def test_next_is_a_new_clothes_product_with_sizes(db, empty_shop):
    add_product(db, category="food")
    without_sizes = add_product(db, sized=False)
    assert service.next_product(db) is None
    db.add(ProductSize(product_id=without_sizes, size_label="S", sort_order=0, chest_cm=34))
    db.flush()
    assert service.next_product(db) == without_sizes
    assert service.start(db, without_sizes)
    assert service.next_product(db) is None


@pytest.mark.parametrize(
    ("status", "reason", "rested", "days", "again"),
    [
        ("processing", None, False, 0, False),
        ("processing", None, True, 0, True),  # 만들다가 서버가 꺼졌다
        ("failed", "ai_rate_limited", True, 0, True),
        ("failed", "ai_rate_limited", False, 0, False),
        ("failed", "ai_rate_limited", True, 1, False),  # 하루가 지나면 그만둔다
        ("failed", "no_clothes_photo", True, 0, False),
        ("failed", "cannot_make", True, 3, True),  # 예전 방법으로 실패했다
        ("failed", "cannot_make: back uneven", True, 0, False),
        ("ready", None, True, 0, False),
    ],
)
def test_only_passing_trouble_is_tried_again(db, empty_shop, status, reason, rested, days, again):
    product_id = add_product(db)
    add_model(db, product_id, status, reason, rested=rested, days=days)
    assert service.next_product(db) == (product_id if again else None)
    assert service.start(db, product_id) == again


def test_old_failure_gets_another_day_and_only_one_more_try(db, empty_shop, maker):
    product_id = add_product(db)
    add_model(db, product_id, "failed", "cannot_make", rested=True, days=3)
    maker.errors = [CannotMakeError("cannot_make")] * 4  # 까닭을 안 알려 주는 예전 서버
    assert asyncio.run(make.make_model(product_id)) == "failed"
    model = model_of(db, product_id)
    assert model.failure_reason == "cannot_make: unknown"
    assert model.created_at > datetime.now(UTC) - timedelta(hours=1)
    model.updated_at = datetime.now(UTC) - timedelta(hours=1)
    db.flush()
    assert service.next_product(db) is None


def test_start_by_hand_waits_only_for_one_being_made(db):
    product_id = add_product(db)
    add_model(db, product_id, "processing")
    assert not service.start(db, product_id, again=True)
    service.save_failed(db, product_id, "no_clothes_photo")
    assert service.start(db, product_id, again=True)
    assert model_of(db, product_id).failure_reason is None


def test_make_saves_every_color(db, maker):
    product_id = add_product(db)
    assert asyncio.run(make.make_model(product_id)) == "ready"
    model = model_of(db, product_id)
    assert [cloth["color"] for cloth in model.clothes] == ["빨강", "파랑"]
    assert model.clothes[0]["item"]["productId"] == str(product_id)
    assert model.clothes[0]["item"]["name"] == "줄무늬 티"
    assert [cloth["s3_key"] for cloth in model.clothes] == maker.saved
    asked = maker.asked[0]
    assert [sorted(color["photos"]) for color in asked["colors"]] == [["back", "belly"], ["back"]]
    assert asked["sizes"][0]["chestCm"] == 34
    assert asked["sizeMeasureType"] == "garment"
    assert maker.reads == 1  # 자세가 같은 색은 한 번만 읽는다


@pytest.mark.parametrize(
    ("name", "colors"),
    [
        ("줄무늬 티 파랑 S-XL", ["파랑"]),  # 빨강은 따로 파는 상품의 사진이다
        ("줄무늬 티 빨강/파랑", ["빨강", "파랑"]),
        ("줄무늬 티 블루", ["빨강", "파랑"]),  # 색을 다르게 부르면 가려내지 않는다
    ],
)
def test_only_the_color_in_the_name_is_made(db, maker, name, colors):
    product_id = add_product(db, name=name)
    assert asyncio.run(make.make_model(product_id)) == "ready"
    assert [cloth["color"] for cloth in model_of(db, product_id).clothes] == colors


def test_color_in_another_pose_is_read_again(db, maker):
    maker.poses = (("빨강",), ("파랑",))
    product_id = add_product(db)
    assert asyncio.run(make.make_model(product_id)) == "ready"
    assert [cloth["color"] for cloth in model_of(db, product_id).clothes] == ["빨강", "파랑"]
    assert maker.reads == 2


def test_one_bad_reading_is_read_again(db, maker):
    maker.errors = [CannotMakeError("cannot_make")]
    assert asyncio.run(make.make_model(add_product(db))) == "ready"
    assert maker.reads == 2


def misread(code, times, maker):
    """times번은 AI가 답을 잘못하고 그다음부터 읽는다."""

    async def read(_views, _more):
        maker.reads += 1
        if maker.reads <= times:
            raise AiCallError(code, "점이 빠졌다")
        return READING

    return read


def test_missing_points_are_read_again(db, maker, monkeypatch):
    monkeypatch.setattr(make, "read_photos", misread("validation_error", 1, maker))
    assert asyncio.run(make.make_model(add_product(db))) == "ready"
    assert maker.reads == 2


def test_misread_twice_is_not_made(db, maker, monkeypatch):
    """점이 빠진 뒤 이상한 몸판이 나와도 읽는 것은 모두 두 번이다."""
    maker.errors = [CannotMakeError("cannot_make: back uneven")] * 2
    monkeypatch.setattr(make, "read_photos", misread("validation_error", 1, maker))
    maker.picked[False] = maker.picked[False][:1]
    product_id = add_product(db)
    assert asyncio.run(make.make_model(product_id)) == "failed"
    assert model_of(db, product_id).failure_reason == "cannot_make: back uneven"
    assert (maker.reads, maker.saved) == (2, [])


def test_one_bad_color_does_not_stop_the_others(db, maker):
    maker.errors = [CannotMakeError("cannot_make")] * 2
    product_id = add_product(db)
    assert asyncio.run(make.make_model(product_id)) == "ready"
    assert [cloth["color"] for cloth in model_of(db, product_id).clothes] == ["파랑"]


@pytest.mark.parametrize(
    ("first", "second", "read", "more"),
    [
        # 배 쪽을 등 쪽으로 고르고 손에 든 사진을 배 쪽으로 골랐다. 다시 고르면 등 쪽이 나온다
        ((3, 4, None), (0, None, 5), {"back": 0, "belly": 3}, 0),
        # 옆으로 눕힌 옷을 등 쪽으로, 일부만 찍은 배 쪽을 배 쪽으로 골랐다
        ((6, 7, None), (None, None, 5), {"side": 6}, 1),
        # 옷만 찍은 사진이 없으면 강아지가 입은 옆모습으로 만든다
        ((None, None, 5), (None, None, None), {"side": 5}, 0),
    ],
)
def test_photos_in_wrong_places_are_put_right(db, maker, first, second, read, more):
    maker.looks |= {
        3: look("belly"),
        4: look("other", wearer="hand"),
        5: look("side", wearer="dog"),
        6: look("side"),
        7: look("belly", whole=False),
    }
    maker.picked = {
        again: [PickedColor(name=name, back=back, belly=belly, side=side)]
        for again, name, (back, belly, side) in ((False, "빨강", first), (True, "진빨강", second))
    }
    assert asyncio.run(make.make_model(add_product(db))) == "ready"
    assert maker.read == [(read, more)]
    assert len(maker.looked) == len(set(maker.looked))


def test_right_photos_are_picked_once(db, maker):
    maker.picked[False] = maker.picked[False][:1]
    assert asyncio.run(make.make_model(add_product(db))) == "ready"
    assert (maker.picks, maker.looked, maker.reads) == (1, [0, 1], 1)


def test_no_usable_photo(db, maker):
    maker.looks = dict.fromkeys(range(3), look("other"))
    product_id = add_product(db)
    assert asyncio.run(make.make_model(product_id)) == "failed"
    assert model_of(db, product_id).failure_reason == "no_clothes_photo"
    assert maker.reads == 0


def test_bad_belly_twice_is_left_out(db, maker):
    maker.errors = [CannotMakeError("cannot_make: belly crossed")] * 2
    assert asyncio.run(make.make_model(add_product(db))) == "ready"
    assert [sorted(asked["colors"][0]["photos"]) for asked in maker.asked] == [
        ["back", "belly"],
        ["back", "belly"],
        ["back"],
    ]
    assert maker.reads == 2


@pytest.mark.parametrize(("wearer", "status"), [("none", "ready"), ("dog", "failed")])
def test_garment_lying_on_its_side_is_used_when_back_fails(db, maker, wearer, status):
    maker.picked[False] = [PickedColor(name="빨강", back=0, belly=1, side=5)]
    maker.looks[5] = look("side", wearer=wearer)
    maker.errors = [CannotMakeError("cannot_make: back uneven")] * 2
    assert asyncio.run(make.make_model(add_product(db))) == status
    assert (maker.read[-1][0] == {"side": 5}) == (status == "ready")


def test_making_again_replaces_old_textures(db, maker):
    product_id = add_product(db)
    asyncio.run(make.make_model(product_id))
    old = list(maker.saved)
    assert asyncio.run(make.make_model(product_id, again=True)) == "ready"
    assert maker.deleted == old


def test_failure_keeps_old_clothes_and_leaves_no_files(db, maker, monkeypatch):
    product_id = add_product(db)
    asyncio.run(make.make_model(product_id))
    before, old = model_of(db, product_id).clothes, len(maker.saved)

    def broken(_db, _product_id, _clothes):
        raise RuntimeError("DB가 끊겼다")

    monkeypatch.setattr(service, "save_ready", broken)
    assert asyncio.run(make.make_model(product_id, again=True)) == "failed"
    model = model_of(db, product_id)
    assert (model.status, model.failure_reason, model.clothes) == ("failed", "RuntimeError", before)
    assert maker.deleted == maker.saved[old:]


@pytest.mark.parametrize(
    ("error", "cause", "status", "reason"),
    [
        (AiCallError("rate_limited", "429"), None, "busy", "ai_rate_limited"),
        (AiCallError("validation_error", "모양이 다르다"), None, "failed", "ai_validation_error"),
        # 보낸 내용이 잘못됐다. 다시 만들어도 같으므로 AI를 계속 부르지 않는다
        (AiCallError("provider_error", "400"), REJECTED, "failed", "ai_rejected"),
    ],
)
def test_ai_failure_is_written_down(db, maker, monkeypatch, error, cause, status, reason):
    async def fail(*_args, **_kwargs):
        raise error from cause

    monkeypatch.setattr(choose_photos, "pick_photos", fail)
    product_id = add_product(db)
    assert asyncio.run(make.make_model(product_id)) == status
    assert model_of(db, product_id).failure_reason == reason


def test_colors_are_not_dropped_when_the_ai_limit_is_reached(db, maker, monkeypatch):
    """두 번째 색에서 한도가 차면 첫 색만 저장하지 않는다. 그러면 빠진 색을 다시 만들지 않는다."""

    async def views_of(photos):
        return photos

    async def read(_views, _more):
        maker.reads += 1
        if maker.reads == 2:
            raise AiCallError("rate_limited", "429")
        return READING

    maker.poses = (("빨강",), ("파랑",))
    monkeypatch.setattr(make, "read_photos", read)
    product_id = add_product(db)
    assert asyncio.run(make.make_model(product_id)) == "busy"
    model = model_of(db, product_id)
    assert (model.status, model.failure_reason) == ("failed", "ai_rate_limited")


def test_product_deleted_while_making(db, maker, monkeypatch):
    product_id = add_product(db)

    async def views_of(photos):
        return photos

    async def read(_views, _more):
        db.execute(delete(ProductSize).where(ProductSize.product_id == product_id))
        db.execute(delete(Product).where(Product.id == product_id))
        return READING

    monkeypatch.setattr(make, "read_photos", read)
    assert asyncio.run(make.make_model(product_id)) == "failed"
    assert maker.deleted == maker.saved != []
    assert asyncio.run(make.make_model(uuid4())) == "failed"


@pytest.mark.parametrize(
    ("found", "is_on", "status", "made", "wait"),
    [
        (None, True, None, 0, watch.EVERY_SECONDS),
        ("상품", False, None, 0, watch.REST_SECONDS),
        ("상품", True, "ready", 1, 0),
        ("상품", True, "failed", 1, 0),
        ("상품", True, "busy", 1, watch.REST_SECONDS),
    ],
)
def test_watch_makes_one_when_the_maker_is_on(monkeypatch, found, is_on, status, made, wait):
    done = []

    async def is_ready():
        return is_on

    async def make_model(product_id):
        done.append(product_id)
        return status

    monkeypatch.setattr(watch, "_find", lambda: found)
    monkeypatch.setattr(watch, "is_maker_ready", is_ready)
    monkeypatch.setattr(watch, "make_model", make_model)
    assert asyncio.run(watch._make_next()) == wait
    assert len(done) == made
