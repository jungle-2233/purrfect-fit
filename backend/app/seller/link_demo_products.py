"""데모 스토어에 기존 상품만 연결한다. 계정과 상품 생성은 각 시드가 담당한다."""

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.core.db import engine
from app.products.models import Product
from app.products.seed import load_products
from app.seller.models import SellerProductConfig, SellerStore
from app.seller.seed import DEMO_SELLER_EMAIL
from app.users.models import User


def link_demo_products(db: Session) -> int:
    """호출자가 트랜잭션을 관리한다. 같은 스토어의 동시 실행은 순서대로 처리한다."""
    store_id = db.execute(
        select(SellerStore.id)
        .join(User, User.id == SellerStore.user_id)
        .where(func.lower(User.email) == DEMO_SELLER_EMAIL.lower())
        .with_for_update(of=SellerStore)
    ).scalar_one_or_none()
    if store_id is None:
        raise ValueError("데모 스토어가 없습니다. python -m app.seller.seed 실행 후 확인하세요.")

    targets = {row.product_id: row.name for row in load_products()}
    if len(targets) != 18:
        raise ValueError("초기 상품 UUID 18개를 확인하세요.")
    ids = set(db.scalars(select(Product.id).where(Product.id.in_(targets))))
    missing = targets.keys() - ids
    if missing:
        names = ", ".join(f"{targets[pid]} ({pid})" for pid in sorted(missing))
        raise ValueError(f"상품 누락: {names}. python -m app.products.seed 실행 후 확인하세요.")

    configs = db.scalars(
        select(SellerProductConfig).where(SellerProductConfig.product_id.in_(ids)).with_for_update()
    )
    for config in configs:
        if config.store_id != store_id:
            name = targets[config.product_id]
            raise ValueError(f"다른 스토어 소유 상품: {name} ({config.product_id})")
        ids.remove(config.product_id)

    db.add_all(
        SellerProductConfig(
            product_id=pid, store_id=store_id, sale_status="on_sale", search_keywords=[]
        )
        for pid in sorted(ids)
    )
    db.flush()
    return len(ids)


if __name__ == "__main__":
    try:
        with Session(engine) as session, session.begin():
            added = link_demo_products(session)
    except ValueError as error:
        raise SystemExit(str(error)) from None
    print(f"데모 스토어에 상품 {added}개를 새로 연결했습니다.")
