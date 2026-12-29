"""기존 S/M/L 재고를 착용 색상별로 분배한다. python -m app.products.backfill_colors"""

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.db import engine
from app.products.models import Product, ProductOption
from app.products.seed import SeedProduct, load_products

TARGETS = {
    "prod-dogi-neckwarmer",
    "prod-dogi-mustang",
    "prod-fleece-allinone",
    "prod-dogwag-tweed",
}


def split_colors(db: Session, row: SeedProduct) -> int:
    if row.source_product_id not in TARGETS:
        raise ValueError("색상 전환 대상이 아닙니다.")
    product = db.get(Product, row.product_id, with_for_update=True)
    if product is None:
        raise ValueError(f"{row.name}: 상품을 먼저 등록하세요.")
    active = db.scalars(
        select(ProductOption)
        .filter_by(product_id=product.id, is_active=True)
        .order_by(ProductOption.id)
        .with_for_update()
    ).all()
    if sorted(o.name for o in active) == sorted(o.name for o in row.options):
        return 0
    if sorted(o.name for o in active) != ["L", "M", "S"]:
        raise ValueError(f"{row.name}: 기존 옵션을 확인하세요.")
    if (
        row.source_product_id == "prod-dogi-neckwarmer"
        and product.name == "도그아이 넥워머패딩 카키"
    ):
        product.name = row.name
    for old in active:
        specs = [o for o in row.options if o.name.endswith(" " + old.name)]
        share, remainder = divmod(old.stock, len(specs))
        for index, spec in enumerate(specs):
            db.add(
                ProductOption(
                    product_id=product.id,
                    size_id=old.size_id,
                    name=spec.name,
                    stock=share + int(index < remainder),
                    extra_price=old.extra_price,
                    sort_order=spec.sort_order,
                )
            )
        # 기존 주문과 장바구니가 참조하는 ID에 특정 색상을 임의로 배정하지 않는다.
        old.is_active = False
        old.stock = 0
    db.flush()
    return len(row.options)


if __name__ == "__main__":
    with Session(engine) as session, session.begin():
        count = sum(
            split_colors(session, row)
            for row in load_products()
            if row.source_product_id in TARGETS
        )
    print(f"색상 옵션 {count}개 추가")
