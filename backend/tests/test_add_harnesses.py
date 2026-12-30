from uuid import uuid4

from sqlalchemy import select

from app.products.add_harnesses import DATA, add_harnesses
from app.products.models import Product, ProductOption, ProductSize
from app.products.seed import parse_products


def new_rows():
    rows = parse_products(DATA.read_bytes())
    for row in rows:  # 내 DB에 같은 상품이 있어도 겹치지 않게 한다
        row.product_id = uuid4()
    return rows


def test_harnesses_have_ranges_and_no_back():
    for row in parse_products(DATA.read_bytes()):
        for size in row.sizes:
            assert size.neck_min_cm < size.neck_cm and size.chest_min_cm < size.chest_cm
            assert size.back_cm is None  # 끈의 길이를 강아지 등길이로 적지 않는다


def test_only_harnesses_with_a_seller_body_guide_are_body():
    # 꿀벌과 펫베오의 판매자 표에는 강아지 몸을 쟀다는 그림이나 글이 없다
    rows = parse_products(DATA.read_bytes())
    assert {row.name for row in rows if row.size_measure_type is None} == {
        "펫볼루션 꿀벌 하네스",
        "펫베오 워크윗 H형 하네스",
    }
    assert {row.size_measure_type for row in rows} == {"body", None}


def test_adds_new_and_fills_only_empty_sizes(db):
    rows = new_rows()
    old = rows[-1]
    product = Product(
        id=old.product_id, name="그대로", brand="b", category="outdoor", price=1, s3_key="a.png"
    )
    db.add(product)
    db.flush()
    db.add(
        ProductOption(product_id=product.id, name="[품절] S", stock=3, extra_price=0, sort_order=0)
    )
    db.add(
        ProductOption(product_id=product.id, name="색상만", stock=3, extra_price=0, sort_order=0)
    )
    db.flush()

    assert add_harnesses(db, rows) == (len(rows) - 1, 1)
    sizes = db.scalars(select(ProductSize).filter_by(product_id=product.id)).all()
    small = next(size for size in sizes if size.size_label == "S")
    options = db.scalars(select(ProductOption).filter_by(product_id=product.id)).all()
    assert {o.name: o.size_id for o in options} == {"[품절] S": small.id, "색상만": None}
    assert (product.name, product.price, product.size_measure_type) == ("그대로", 1, None)

    assert add_harnesses(db, rows) == (0, 0)  # 다시 실행해도 바뀌지 않는다
