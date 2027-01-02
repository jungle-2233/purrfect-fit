import json
from decimal import Decimal
from io import BytesIO
from uuid import UUID, uuid4

import PIL.Image
import pytest
from sqlalchemy import func, select

from app.codes.product_tags import PRODUCT_TAGS
from app.codes.seed import CODES
from app.core import storage
from app.core.config import settings
from app.products import size_checks
from app.products.models import (
    Product,
    ProductIngredient,
    ProductOption,
    ProductSize,
    ProductSizeFitCondition,
)
from app.products.size_table import SizeRow, SizeTable, table_text
from app.seller import product_features, product_sizes
from app.seller.models import SellerAiInspection, SellerProductConfig, SellerStore
from app.users.models import AuthSession
from tests.test_consults import add, login, new_user


def photo(width=40, height=40, **options):
    output = BytesIO()
    PIL.Image.new("RGB", (width, height), "red").save(output, "JPEG", **options)
    return output.getvalue()


@pytest.fixture(autouse=True)
def uploads(tmp_path, monkeypatch):
    monkeypatch.setattr(storage, "UPLOAD_DIR", tmp_path)
    monkeypatch.setattr(settings, "s3_bucket", "")
    return tmp_path


def open_shop(db, name="콩이네 옷장"):
    user = new_user(db, name)
    add(db, SellerStore(user_id=user.id, store_name=name))
    return login(db, user)


@pytest.fixture
def shop(client, db):  # client가 API를 시험용 DB에 잇는다
    return open_shop(db)


SIZES = {
    "measureType": "garment",
    "rows": [
        {"label": "S", "neck": "", "chest": "34", "back": "24"},
        {"label": "M", "neck": "28~30", "chest": "40", "back": "29"},
    ],
}

FEET = {
    "measureType": "body",
    "rows": [
        {"label": "S", "footLength": "4.5", "footWidth": "3~3.5"},
        {"label": "M", "footLength": "", "footWidth": "4"},
    ],
}

BIG_FOOT = {"label": "M", "footWidth": "45"}
FLAT = SIZES | {"rows": [SIZES["rows"][0], {"label": "M", "chest": "20", "back": "29"}]}


def send(api, details=1, cover=None, **values):
    body = {
        "productId": str(uuid4()),
        "name": "포근 겨울 패딩",
        "brand": "콩이네",
        "category": "clothes",
        "price": 32000,
        "saleStatus": "on_sale",
        "options": [{"name": "S", "stock": 10}, {"name": "M", "stock": 8}],
    } | values
    files = [("cover", ("a.jpg", cover or photo()))]
    files += [("details", (f"{n}.jpg", photo())) for n in range(details)]
    return api.post("/api/seller/products", data={"data": json.dumps(body)}, files=files)


def created(api, **values):
    reply = send(api, **values)
    assert reply.status_code == 201, reply.text
    return UUID(reply.json()["productId"])


def sizes_of(db, product_id):
    return {
        size.size_label: size
        for size in db.scalars(select(ProductSize).where(ProductSize.product_id == product_id))
    }


def ask_check(db, product_id, chest_of_m=40.0):
    """AI가 확인을 부탁한 상태로 만든다."""
    rows = (
        SizeRow("S", (None, None), (None, 34.0), (None, 24.0)),
        SizeRow("M", (28.0, 30.0), (None, chest_of_m), (None, 29.0)),
    )
    size_checks.save_needs_check(
        db, product_id, "작아지는 치수가 있어요(chest).", table_text(SizeTable(rows, None))
    )
    return db.scalar(
        select(SellerAiInspection).where(SellerAiInspection.product_id == product_id)
    )


def test_product_is_saved_with_typed_sizes(client, db, shop):
    product_id = created(shop, sizes=SIZES, searchKeywords=["겨울옷", "겨울옷", "패딩"])
    product = db.get_one(Product, product_id)
    sizes = sizes_of(db, product_id)
    assert product.size_measure_type == "garment"
    assert (sizes["S"].neck_cm, sizes["S"].chest_cm, sizes["S"].back_cm) == (None, 34, 24)
    assert (sizes["M"].neck_min_cm, sizes["M"].neck_cm) == (None, 28)  # 옷 치수는 작은 값만
    options = db.scalars(select(ProductOption).where(ProductOption.product_id == product_id))
    assert {option.name: option.size_id for option in options} == {
        "S": sizes["S"].id, "M": sizes["M"].id,
    }  # fmt: skip
    config = db.scalar(
        select(SellerProductConfig).where(SellerProductConfig.product_id == product_id)
    )
    assert config.search_keywords == ["겨울옷", "패딩"]
    assert len(product.description) == 1
    assert client.get(f"/api/products/{product_id}").status_code == 200
    item = shop.get("/api/seller/dashboard").json()["products"][0]
    assert (item["productId"], item["stock"], item["sizeStatus"]) == (str(product_id), 18, "saved")


def test_same_product_twice_and_someone_elses_number(db, shop):
    product_id = created(shop)
    assert created(shop, productId=str(product_id)) == product_id
    assert db.scalar(select(func.count()).where(SellerProductConfig.product_id == product_id)) == 1
    assert send(open_shop(db, "다른 가게"), productId=str(product_id)).status_code == 409


@pytest.mark.parametrize(
    "values",
    [
        {"category": "없음"},
        {"name": " "},
        {"price": -1},
        {"options": []},
        {"options": [{"name": "S", "stock": 1}, {"name": "S", "stock": 2}]},
        {"category": "toy", "sizes": SIZES},
        {"rawIngredients": "닭"},
        {"details": 10},
        {"sizes": {**SIZES, "rows": [SIZES["rows"][0]]}},  # 옵션은 S, M
        {"sizes": {**SIZES, "rows": [{"label": "S"}, {"label": "M"}]}},
        {"sizes": {**SIZES, "rows": [SIZES["rows"][0], {"label": "M", "chest": "큼"}]}},
        {"sizes": {**SIZES, "rows": [SIZES["rows"][0], {"label": "M", "chest": "400"}]}},
        {"category": "toy", "isShoes": True},
        {"isShoes": True, "sizes": SIZES},  # 신발에 목·가슴·등
        {"sizes": FEET},  # 옷에 발 치수
        {"isShoes": True, "sizes": {**FEET, "rows": [FEET["rows"][0], BIG_FOOT]}},
        # 단면
        {"sizes": FLAT},
    ],
)
def test_wrong_product_leaves_nothing(db, shop, uploads, values):
    before = db.scalar(select(func.count(Product.id)))
    assert send(shop, **values).status_code == 422
    db.expire_all()
    assert db.scalar(select(func.count(Product.id))) == before
    assert [path for path in uploads.rglob("*") if path.is_file()] == []


def test_not_a_photo_and_not_a_seller(db, shop):
    assert send(shop, cover=b"<svg/>").status_code == 415
    assert send(login(db, new_user(db, "보호자"))).status_code == 403


def test_long_detail_photo_keeps_its_width(shop, db, uploads):
    body = {
        "productId": str(uuid4()), "name": "옷", "brand": "가게", "category": "toy",
        "price": 1000, "saleStatus": "on_sale", "options": [{"name": "단일 상품", "stock": 1}],
    }  # fmt: skip
    exif = PIL.Image.Exif()
    exif[271] = "My Phone"
    files = {"cover": photo(), "details": photo(860, 9000, exif=exif)}
    reply = shop.post("/api/seller/products", data={"data": json.dumps(body)}, files=files)
    assert reply.status_code == 201, reply.text
    assert reply.json()["sizeStatus"] is None
    key = db.get_one(Product, UUID(body["productId"])).description[0]["s3_key"]
    with PIL.Image.open(uploads / key) as saved:
        assert saved.size == (860, 9000)
        assert not saved.getexif()


def test_ingredients_are_read_at_once(db, shop):
    one = [{"name": "단일 상품", "stock": 3}]
    product_id = created(shop, category="snack", rawIngredients="닭고기, 고구마", options=one)
    rows = db.scalars(select(ProductIngredient).where(ProductIngredient.product_id == product_id))
    assert {row.raw_name: row.ingredient_code for row in rows}["닭고기"] == "chicken"


def test_start_selling(client, db, shop):
    product_id = created(shop, saleStatus="pending_review")
    assert client.get(f"/api/products/{product_id}").status_code == 404
    url = f"/api/seller/products/{product_id}/sale-status"
    body = {"saleStatus": "on_sale"}
    assert open_shop(db, "다른 가게").put(url, json=body).status_code == 404
    assert shop.put(url, json=body).status_code == 204
    assert client.get(f"/api/products/{product_id}").status_code == 200


def product_on_screen(api):
    return api.get("/api/seller/dashboard").json()["products"][0]


def test_stock_and_sold_out(client, db, shop):
    product_id = created(shop)
    small, medium = product_on_screen(shop)["options"]
    assert (small["name"], small["stock"], medium["name"]) == ("S", 10, "M")
    url = f"/api/seller/products/{product_id}"

    def save(api, stock, seen_stock, option=small):
        body = {"stock": stock, "seenStock": seen_stock}
        return api.put(f"{url}/options/{option['optionId']}/stock", json=body)

    assert save(shop, 25, 10).status_code == 204
    # 화면을 연 사이 주문이 들어와 줄어든 재고를 덮어쓰지 않는다
    late = save(shop, 30, 10)
    assert late.status_code == 409 and "25개" in late.json()["detail"]
    assert save(shop, -1, 25).status_code == 422
    assert save(open_shop(db, "옆집"), 0, 25).status_code == 404
    assert product_on_screen(shop)["stock"] == 33

    # 재고가 남아도 품절로 둘 수 있고, 다시 팔 수 있다
    for status in ("sold_out", "on_sale"):
        assert shop.put(f"{url}/sale-status", json={"saleStatus": status}).status_code == 204
        assert product_on_screen(shop)["saleStatus"] == status
        assert client.get(f"/api/products/{product_id}").json()["isSoldOut"] == (
            status == "sold_out"
        )

    assert save(shop, 0, 25).status_code == 204
    assert save(shop, 0, 8, medium).status_code == 204
    assert product_on_screen(shop)["saleStatus"] == "sold_out"


def test_size_status(db, shop, monkeypatch):
    product_id = created(shop)
    no_photo = created(shop, details=0)
    no_size = created(shop, options=[{"name": "대형", "stock": 1}])

    def status(number):
        return shop.get(f"/api/seller/products/{number}/sizes").json()["status"]

    assert status(product_id) == "by_hand"  # 읽기가 꺼져 있다
    monkeypatch.setattr(settings, "read_sizes_per_day", 10)
    monkeypatch.setattr(settings, "dog_clothes_url", "http://maker")
    assert [status(n) for n in (product_id, no_photo, no_size)] == ["reading", "by_hand", "by_hand"]
    ask_check(db, product_id)
    review = shop.get(f"/api/seller/products/{product_id}/sizes").json()
    assert (review["status"], review["measureType"], len(review["photos"])) == (
        "needs_check", None, 2,
    )  # fmt: skip
    assert "작아지는 치수가 있어요(가슴둘레)." in review["reason"]
    assert review["rows"][1] == {
        "label": "M", "neck": "28~30", "chest": "40", "back": "29",
        "footLength": "", "footWidth": "",
    }  # fmt: skip


def test_approve_saves_everything_at_once(db, shop):
    product_id = created(shop)
    check = ask_check(db, product_id)
    url = f"/api/seller/products/{product_id}/sizes"
    assert open_shop(db, "다른 가게").put(url, json=SIZES).status_code == 404
    unsure = SIZES | {"measureType": None}
    reply = shop.put(url, json=unsure)
    assert reply.status_code == 204, reply.text
    db.expire_all()
    assert (check.status, check.resolved_at is not None) == ("modified", True)
    assert "S: 목 없음, 가슴 34, 등 24" in check.applied_value
    assert db.get_one(Product, product_id).size_measure_type is None
    sizes = sizes_of(db, product_id)
    assert (sizes["M"].neck_min_cm, sizes["M"].neck_cm) == (28, 30)
    linked = select(ProductOption.size_id).where(ProductOption.product_id == product_id)
    assert set(db.scalars(linked)) == {size.id for size in sizes.values()}
    assert shop.get(url).json()["status"] == "saved"


def test_saved_sizes_can_be_fixed(client, db, shop):
    """저장한 값을 불러와 고친다. 안 고친 칸과 사이즈 번호는 그대로다."""
    product_id = created(shop, sizes=SIZES)
    url = f"/api/seller/products/{product_id}/sizes"
    before = sizes_of(db, product_id)
    before["M"].neck_min_cm, before["M"].neck_cm = 28, 30  # 목을 조이는 옷
    db.flush()
    review = shop.get(url).json()
    assert [(row["neck"], row["chest"]) for row in review["rows"]] == [("", "34"), ("28~30", "40")]
    fixed = {"measureType": review["measureType"], "rows": review["rows"]}
    fixed["rows"][0]["chest"] = "36"
    fixed["rows"][1]["back"] = ""
    assert open_shop(db, "다른 가게").put(url, json=fixed).status_code == 404
    reply = shop.put(url, json=fixed)
    assert reply.status_code == 204, reply.text
    db.expire_all()
    after = sizes_of(db, product_id)
    assert {label: size.id for label, size in after.items()} == {
        label: size.id for label, size in before.items()
    }
    assert (after["S"].chest_cm, after["M"].back_cm) == (36, None)
    assert (after["M"].neck_min_cm, after["M"].neck_cm) == (28, 30)
    shown = client.get(f"/api/products/{product_id}").json()["sizes"]
    assert [size["chestCm"] for size in shown] == [36, 40]
    fixed["rows"][0]["chest"] = "16"
    assert shop.put(url, json=fixed).status_code == 422
    db.expire_all()
    assert sizes_of(db, product_id)["S"].chest_cm == 36


def test_fix_sizes_ai_saved(db, shop):
    """AI가 저절로 저장하며 빼놓은 사이즈는 비워 두거나 채울 수 있다."""
    product_id = created(shop)
    row = SizeRow("M", (None, None), (None, 40.0), (None, 29.0))
    assert size_checks.save_table(db, product_id, SizeTable((row,), "garment"), []) == "saved"
    url = f"/api/seller/products/{product_id}/sizes"
    rows = shop.get(url).json()["rows"]
    assert [(row["label"], row["chest"]) for row in rows] == [("M", "40"), ("S", "")]
    rows[0]["chest"] = "42"
    assert shop.put(url, json={"measureType": "garment", "rows": rows}).status_code == 204
    assert list(sizes_of(db, product_id)) == ["M"]
    check = db.scalar(
        select(SellerAiInspection).where(SellerAiInspection.product_id == product_id)
    )
    db.refresh(check)
    assert "M: 목 없음, 가슴 42, 등 29" in check.applied_value
    rows[1] |= {"chest": "34", "back": "24"}
    assert shop.put(url, json={"measureType": "garment", "rows": rows}).status_code == 204
    db.expire_all()
    assert sizes_of(db, product_id)["S"].chest_cm == 34
    linked = select(ProductOption.size_id).where(ProductOption.product_id == product_id)
    assert None not in set(db.scalars(linked))


def test_undo_keeps_sizes_seller_saved(db, shop):
    """AI가 저장한 값을 지우는 명령은 판매자가 고치거나 확인한 값을 지우지 않는다."""
    fixed, confirmed = created(shop), created(shop)
    row = SizeRow("M", (None, None), (None, 40.0), (None, 29.0))
    assert size_checks.save_table(db, fixed, SizeTable((row,), "garment"), []) == "saved"
    ask_check(db, confirmed)
    db.commit()
    for product_id in (fixed, confirmed):
        url = f"/api/seller/products/{product_id}/sizes"
        rows = shop.get(url).json()["rows"]
        next(row for row in rows if row["label"] == "M")["chest"] = "42"
        assert shop.put(url, json={"measureType": "garment", "rows": rows}).status_code == 204
        assert not size_checks.undo(db, product_id)
        db.expire_all()
        assert sizes_of(db, product_id)["M"].chest_cm == 42
        assert db.get_one(Product, product_id).size_measure_type == "garment"


def test_rejected_check_stays_rejected(db, shop):
    product_id = created(shop)
    check = ask_check(db, product_id)
    check.status = "rejected"
    db.commit()
    assert shop.put(f"/api/seller/products/{product_id}/sizes", json=SIZES).status_code == 204
    db.refresh(check)
    assert (check.status, check.applied_value) == ("rejected", None)


def test_failed_approval_saves_nothing(db, shop, monkeypatch):
    product_id = created(shop)
    check = ask_check(db, product_id)
    db.commit()

    def fail(table):
        raise RuntimeError("마지막 단계에서 실패")

    monkeypatch.setattr(product_sizes, "_as_text", fail)
    with pytest.raises(RuntimeError):
        shop.put(f"/api/seller/products/{product_id}/sizes", json=SIZES)
    db.rollback()
    db.expire_all()
    assert check.status == "pending"
    assert sizes_of(db, product_id) == {}
    assert db.get_one(Product, product_id).size_measure_type is None
    linked = select(ProductOption.size_id).where(ProductOption.product_id == product_id)
    assert set(db.scalars(linked)) == {None}


def test_sizes_of_existing_color_options(db, shop):
    """색마다 옵션이 있는 상품은 같은 사이즈끼리 한 번만 적는다."""
    options = [{"name": name, "stock": 1} for name in ("핑크 S", "블루 S", "핑크 M", "블루 M")]
    product_id = created(shop, options=options)
    url = f"/api/seller/products/{product_id}/sizes"
    assert [row["label"] for row in shop.get(url).json()["rows"]] == ["S", "M"]
    assert shop.put(url, json=SIZES).status_code == 204
    linked = select(ProductOption.size_id).where(ProductOption.product_id == product_id)
    assert len(set(db.scalars(linked))) == 2


def test_logged_out_session_cannot_register(db, shop, uploads):
    """로그아웃하면 아직 만료되지 않은 토큰으로도 등록할 수 없다."""
    for session in db.scalars(select(AuthSession)):
        session.revoked_at = func.now()
    db.flush()
    assert send(shop).status_code == 401
    assert not [path for path in uploads.rglob("*") if path.is_file()]


def test_shoes_keep_foot_sizes(client, db, shop):
    """신발은 발길이와 발볼을 받고, 사이즈 판정은 보호자가 직접 재는 안내로 남는다."""
    product_id = created(shop, isShoes=True)
    url = f"/api/seller/products/{product_id}/sizes"
    ask_check(db, product_id)  # 신발을 옷처럼 읽은 결과는 보여 주지 않는다
    review = shop.get(url).json()
    assert (review["isShoes"], review["status"]) == (True, "by_hand")
    assert review["rows"][0]["chest"] == ""
    assert shop.put(url, json=SIZES).status_code == 422
    assert shop.put(url, json=FEET).status_code == 204

    saved = shop.get(url).json()
    assert (saved["status"], saved["measureType"]) == ("saved", "body")
    assert [(row["footLength"], row["footWidth"]) for row in saved["rows"]] == [
        ("4.5", "3~3.5"), ("", "4"),
    ]  # fmt: skip
    sizes = sizes_of(db, product_id)
    feet = {
        row.condition_code: (row.min_value, row.max_value, row.min_inclusive, row.max_inclusive)
        for row in db.scalars(
            select(ProductSizeFitCondition).where(ProductSizeFitCondition.size_id == sizes["S"].id)
        )
    }
    assert feet == {
        "foot_length_cm": (Decimal("4.5"), Decimal("4.5"), True, True),  # 숫자가 하나
        "foot_width_cm": (Decimal("3"), Decimal("3.5"), True, True),
    }
    assert sizes["S"].chest_cm is None

    saved["rows"][0] |= {"footLength": "5", "footWidth": ""}
    fixed = {"measureType": "body", "rows": saved["rows"]}
    assert shop.put(url, json=fixed).status_code == 204
    assert [(row["footLength"], row["footWidth"]) for row in shop.get(url).json()["rows"]] == [
        ("5", ""), ("", "4"),
    ]  # fmt: skip
    assert client.get(f"/api/products/{product_id}").json()["tags"] == ["shoes"]


def test_features_and_stretch_are_saved(client, db, shop):
    choices = shop.get("/api/seller/products/choices").json()
    categories = {row["code"]: row for row in choices["categories"]}
    assert categories["snack"]["name"] == "간식"
    assert {"code": "waterproof", "name": "방수"} in categories["clothes"]["features"]
    assert client.get("/api/seller/products/choices").status_code == 401

    coat = db.get_one(Product, created(shop, tags=["waterproof", "velcro"], isStretchy=False))
    assert (coat.tags, coat.is_stretchy) == (["waterproof", "velcro"], False)
    shoes = db.get_one(Product, created(shop, isShoes=True, tags=["non_slip"]))
    assert shoes.tags == ["shoes", "non_slip"]
    assert shop.get("/api/seller/dashboard").json()["products"][0]["categoryName"] == "의류·패션"


@pytest.mark.parametrize("values", [
    {"tags": ["grain_free"]},  # 옷에는 없는 특징
    {"tags": ["shoes"]},
    {"tags": ["velcro", "velcro"]},
    *({"tags": list(pair)} for pair in product_features.CONFLICTS),
    {"isShoes": True, "isStretchy": True},
    {"category": "toy", "isStretchy": False},
])
def test_wrong_features_are_refused(db, shop, values):
    assert send(shop, **values).status_code == 422
    assert shop.get("/api/seller/dashboard").json()["products"] == []


def test_every_offered_feature_is_a_known_tag():
    groups = [*product_features.FEATURES.values(), product_features.SHOE_FEATURES]
    assert {code for codes in groups for code in codes} <= PRODUCT_TAGS.keys()
    assert set(product_features.FEATURES) == {
        code for group, code, _ in CODES if group == "CATEGORY"
    }
