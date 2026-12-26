"""스노우팝과 올인원 후리스의 기존 옵션에 시드 실측을 연결한다."""

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.db import engine
from app.products.models import Product, ProductOption, ProductSize
from app.products.seed import SeedProduct, load_products

TARGETS = {"prod-baileypet-snowpop", "prod-fleece-allinone"}


def fill_sizes(db: Session, row: SeedProduct) -> int:
    product = db.get(Product, row.product_id, with_for_update=True)
    if product is None:
        raise ValueError(f"{row.name}: app.products.seed를 먼저 실행하세요.")
    if product.is_stretchy not in (None, row.is_stretchy) or product.size_measure_type not in (
        None,
        "garment",
    ):
        raise ValueError(f"{row.name}: 기존 신축성 또는 치수 기준이 다릅니다.")
    product.is_stretchy = row.is_stretchy
    product.size_measure_type = "garment"
    added = 0
    sizes = {}
    for spec in row.sizes:
        size = db.scalar(
            select(ProductSize)
            .filter_by(product_id=product.id, size_label=spec.size_label)
            .with_for_update()
        )
        if size is None:
            size = ProductSize(
                product_id=product.id, **spec.model_dump(exclude={"adjustable_parts"})
            )
            db.add(size)
            added += 1
        else:
            for part in ("neck", "chest", "back"):
                field = f"{part}_cm"
                value = getattr(spec, field)
                if getattr(size, field) not in (None, value) or getattr(size, f"{part}_min_cm"):
                    raise ValueError(f"{row.name} {spec.size_label}: 기존 치수가 다릅니다.")
                setattr(size, field, value)
        sizes[spec.size_label] = size
    db.flush()
    for spec_option in row.options:
        options = db.scalars(
            select(ProductOption)
            .filter_by(product_id=product.id, name=spec_option.name)
            .with_for_update()
        ).all()
        size_id = sizes[spec_option.size_label].id
        if len(options) != 1 or options[0].size_id not in (None, size_id):
            raise ValueError(f"{row.name} {spec_option.name}: 기존 옵션 연결을 확인하세요.")
        options[0].size_id = size_id
    return added


def backfill_sizes(db: Session) -> int:
    targets = [p for p in load_products() if p.source_product_id in TARGETS]
    if len(targets) != 2 or any(
        p.is_stretchy is None
        or p.size_measure_type != "garment"
        or [s.size_label for s in p.sizes] != list("SML")
        or [o.size_label for o in p.options] != list("SML")
        for p in targets
    ):
        raise ValueError("대상 상품 2개의 S/M/L 실측 및 옵션을 확인하세요.")
    return sum(fill_sizes(db, row) for row in targets)


if __name__ == "__main__":
    try:
        with Session(engine) as db, db.begin():
            count = backfill_sizes(db)
    except ValueError as error:
        raise SystemExit(str(error)) from None
    print(f"상품 2개 신축성 및 옵션 연결 확인, 신규 치수 {count}개")
