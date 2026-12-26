"""raw_ingredients가 있는 모든 상품의 원료를 읽어 product_ingredients에 저장한다.

상품을 넣거나 원료 사전을 고친 뒤 실행한다. 여러 번 실행해도 된다.

uv run python -m app.products.read_ingredients
"""

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.db import engine
from app.products.models import Product
from app.products.service import save_ingredients


def read_all(db: Session) -> list[str]:
    """상품마다 결과를 한 줄씩 돌려준다."""
    products = db.execute(
        select(Product.id, Product.name)
        .where(Product.raw_ingredients.is_not(None))
        .order_by(Product.name, Product.id)
    ).all()
    report = []
    for product_id, name in products:
        try:
            rows = save_ingredients(db, product_id)
        except Exception as error:
            raise RuntimeError(f"{name}({product_id})의 원료를 읽지 못했습니다. {error}") from error
        if not rows:
            report.append(f"{name}: 원료가 적혀 있지 않음")
            continue
        # "육류(닭고기, 쇠고기)"는 세 줄로 저장되지만 원료는 하나로 센다
        count = len({row.raw_name for row in rows})
        unknown = len({row.raw_name for row in rows if row.ingredient_code is None})
        report.append(f"{name}: 원료 {count}개, 모름 {unknown}개")
    return report


if __name__ == "__main__":
    with Session(engine) as session:
        lines = read_all(session)
    print("\n".join([*lines, f"상품 {len(lines)}개를 읽었습니다."]))
