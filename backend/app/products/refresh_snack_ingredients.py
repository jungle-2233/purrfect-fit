"""#8 간식 3종의 원문과 판정 행을 한 트랜잭션에서 갱신한다."""

from collections import Counter

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.db import engine
from app.products.models import Product, ProductIngredient
from app.products.seed import load_products
from app.products.service import read_with_saved_aliases, save_ingredients

# 이전 로컬 시드와 정확히 일치하는 값만 교체한다.
OLD_EXAMPLES = {
    "prod-drnuto-salmon": "연어 90%, 고구마 10%",
    "prod-thereal-salmon": "연어 70%, 고구마 20%, 완두콩 8%, 로즈마리 추출물 2%",
    "prod-penefit-chicken": "닭, 기타 원료 미기재",
}


def refresh(db: Session) -> int:
    targets = [r for r in load_products() if r.source_product_id in OLD_EXAMPLES]
    if len(targets) != len(OLD_EXAMPLES):
        raise ValueError("간식 3종의 시드 정보를 확인하세요.")
    count = 0
    for row in targets:
        product = db.get_one(Product, row.product_id, with_for_update=True)
        raw = product.raw_ingredients
        target = row.raw_ingredients
        if (
            not target
            or product.category != "snack"
            or raw not in (None, OLD_EXAMPLES[row.source_product_id], target)
        ):
            raise ValueError(f"{row.source_product_id}: 상품 분류 또는 기존 원문 확인 필요")
        saved = Counter(
            db.execute(
                select(ProductIngredient.raw_name, ProductIngredient.ingredient_code).where(
                    ProductIngredient.product_id == product.id
                )
            ).all()
        )
        expected = Counter(read_with_saved_aliases(db, target))
        if raw == target and saved == expected:
            continue
        if saved and saved != Counter(read_with_saved_aliases(db, raw or "")):
            raise ValueError(f"{row.source_product_id}: 기존 개별 원료 확인 필요")
        product.raw_ingredients = target
        db.flush()
        # save_ingredients의 commit은 저장점까지만 적용한다.
        with Session(db.connection(), join_transaction_mode="create_savepoint") as nested:
            save_ingredients(nested, product.id)
        count += 1
    return count


if __name__ == "__main__":
    with Session(engine) as db, db.begin():
        count = refresh(db)
    print(f"간식 원료 {count}개 갱신, {3 - count}개 유지")
