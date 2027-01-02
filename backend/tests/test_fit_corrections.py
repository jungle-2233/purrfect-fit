from datetime import UTC, datetime, timedelta

import pytest
from sqlalchemy import event, select

from app.products import size_checks
from app.products.models import Product
from app.products.size_table import SizeRow, SizeTable
from app.reviews.models import Review
from app.seller.models import SellerAiInspection
from tests.test_consults import add
from tests.test_seller_products import (  # noqa: F401
    FEET,
    SIZES,
    created,
    open_shop,
    shop,
    sizes_of,
    uploads,
)

URL = "/api/seller/corrections"


def say(db, product_id, answer, count=1, size="M", days=0, **values):
    for _ in range(count):
        add(
            db,
            Review(
                product_id=product_id, source="form", answers={"size": answer}, size_label=size,
                created_at=datetime.now(UTC) + timedelta(days=days), **values,
            ),
        )  # fmt: skip


def waiting(api):
    return api.get(URL).json()["corrections"]


def offer(db, product_id, field="chest_cm", value="38"):
    """숫자가 있는 제안"""
    return add(
        db,
        SellerAiInspection(
            product_id=product_id, inspection_type="fit_correction", target_field=field,
            size_label="M", current_value="40", proposed_value=value, evidence_summary="후기 3건",
        ),
    )  # fmt: skip


def send(api, item, **cells):
    row = None if cells == {"keep": True} else item["row"] | cells
    return api.put(f"{URL}/{item['correctionId']}", json={"row": row})


def test_three_dogs_make_one_suggestion_without_numbers(db, shop):  # noqa: F811
    product_id = created(shop, sizes=SIZES)
    say(db, product_id, "small", 2)
    say(db, product_id, "small", size="S")
    say(db, product_id, "just_right", 2)
    assert waiting(shop) == []
    assert shop.get(URL).json()["issues"] == [
        {"productId": str(product_id), "small": 3, "large": 0}
    ]
    say(db, product_id, "small")
    assert shop.get("/api/seller/dashboard").json()["badges"]["fitCorrections"] == 1
    (item,) = waiting(shop)
    assert item["evidence"] == "M 후기 5마리 중 3마리가 '작았어요'라고 했어요."
    assert (item["part"], item["proposed"], item["row"]["chest"]) == (None, None, "40")
    assert sizes_of(db, product_id)["M"].chest_cm == 40  # 저절로 바꾸지 않는다
    assert waiting(open_shop(db, "다른 가게")) == []


def test_suggestion_goes_away_when_reviews_do(db, shop):  # noqa: F811
    product_id = created(shop, sizes=SIZES)
    say(db, product_id, "large", 3)
    assert len(waiting(shop)) == 1
    db.delete(db.scalars(select(Review).where(Review.product_id == product_id)).first())
    db.flush()
    assert waiting(shop) == []


def test_opening_again_saves_nothing(db, shop):  # noqa: F811
    first, second = created(shop, sizes=SIZES), created(shop, sizes=SIZES)
    say(db, first, "small", 3)
    for size in ("S", "M"):
        say(db, second, "large", 3, size=size)
    assert len(waiting(shop)) == 3
    seen = []

    def watch(conn, cursor, statement, *rest):
        seen.append(statement)

    event.listen(db.get_bind(), "before_cursor_execute", watch)
    try:
        assert shop.get("/api/seller/dashboard").status_code == 200
    finally:
        event.remove(db.get_bind(), "before_cursor_execute", watch)
    assert any("seller_ai_inspections" in text for text in seen)
    assert not [
        text
        for text in seen
        if "seller_ai_inspections" in text
        and not text.startswith("SELECT")
        or "FROM seller_stores" in text
        and "FOR NO KEY UPDATE" in text
    ]
    say(db, first, "small")  # 후기가 늘면 까닭만 고친다
    assert sorted(item["evidence"][:8] for item in waiting(shop))[1] == "M 후기 4마리"


def test_apply_numberless_suggestion(client, db, shop):  # noqa: F811
    product_id = created(shop, sizes=SIZES)
    say(db, product_id, "small", 3, days=-1)
    (item,) = waiting(shop)
    assert send(shop, item).status_code == 422  # 바뀐 것이 없다
    assert send(shop, item, label="S", chest="36").status_code == 422
    assert send(shop, item, chest="큼").status_code == 422
    assert send(open_shop(db, "다른 가게"), item, chest="38").status_code == 404
    db.expire_all()
    assert sizes_of(db, product_id)["M"].chest_cm == 40
    reply = send(shop, item, chest="38")
    assert reply.status_code == 204, reply.text
    db.expire_all()
    sizes = sizes_of(db, product_id)
    assert (sizes["M"].chest_cm, sizes["M"].back_cm, sizes["S"].chest_cm) == (38, 29, 34)
    assert db.get_one(Product, product_id).size_measure_type == "garment"
    shown = shop.get(URL).json()
    assert shown["corrections"] == []  # 같은 후기로 다시 제안하지 않는다
    (done,) = shown["resolved"]
    assert (done["status"], done["before"], done["after"]) == (
        "modified", "가슴둘레 40", "가슴둘레 38",
    )  # fmt: skip
    assert send(shop, item, chest="37").status_code == 409
    say(db, product_id, "small", 3, days=1)  # 바꾼 뒤에도 작다고 하면 다시 제안한다
    assert len(waiting(shop)) == 1


@pytest.mark.parametrize(
    ("cells", "status", "chest"),
    [
        ({"chest": "38cm"}, "approved", 38),
        ({"chest": "39"}, "modified", 39),
        ({"chest": "38", "back": "28"}, "modified", 38),
        ({"keep": True}, "rejected", 40),
    ],
)
def test_suggestion_with_number(db, shop, cells, status, chest):  # noqa: F811
    product_id = created(shop, sizes=SIZES)
    check = offer(db, product_id)
    say(db, product_id, "small", 3, days=-1)
    (item,) = waiting(shop)  # 숫자가 있는 제안이 있으면 또 만들지 않는다
    assert (item["part"], item["proposed"]) == ("chest", "38")
    reply = send(shop, item, **cells)
    assert reply.status_code == 204, reply.text
    db.expire_all()
    assert (check.status, check.resolved_at is not None) == (status, True)
    assert sizes_of(db, product_id)["M"].chest_cm == chest
    assert waiting(shop) == []


def test_undo_keeps_corrected_size(db, shop):  # noqa: F811
    """AI가 저장한 값을 지우는 명령은 제안으로 바꾼 값을 지우지 않는다."""
    product_id = created(shop)
    row = SizeRow("M", (None, None), (None, 40.0), (None, 29.0))
    assert size_checks.save_table(db, product_id, SizeTable((row,), "garment"), []) == "saved"
    offer(db, product_id)
    (item,) = waiting(shop)
    assert send(shop, item, chest="38").status_code == 204
    assert not size_checks.undo(db, product_id)
    assert sizes_of(db, product_id)["M"].chest_cm == 38


def test_shoes_and_products_that_are_not_clothes(db, shop):  # noqa: F811
    shoes = created(shop, isShoes=True, sizes=FEET)
    say(db, shoes, "small", 3, size="S", days=-1)
    (item,) = waiting(shop)
    assert (item["isShoes"], item["row"]["footLength"]) == (True, "4.5")
    assert send(shop, item, footLength="5").status_code == 204
    harness = created(shop, sizes=SIZES)
    db.get_one(Product, harness).category = "outdoor"
    offer(db, harness, "neck_cm", "31")
    (item,) = waiting(shop)
    assert send(shop, item, neck="31").status_code == 204
    db.expire_all()
    assert sizes_of(db, harness)["M"].neck_cm == 31
