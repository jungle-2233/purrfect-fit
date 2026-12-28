"""화면 확인용 예시 후기를 넣는다. 사이즈가 있는 옷 상품마다 12개씩 넣는다.

uv run python -m app.reviews.seed

source가 example이라 화면에 "예시 데이터"로 표시된다. 여러 번 실행해도 두 번 들어가지 않는다.
"""

from typing import Any
from uuid import UUID

from sqlalchemy import select
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.orm import Session

from app.core.db import engine, import_models
from app.products.models import Product, ProductSize
from app.reviews.models import Review

MAX_PRODUCTS = 5
# (견종, 몸무게 kg, 가슴둘레 cm, 사이즈 순번, 사이즈 답, 착용감 답, 별점, 글)
# 견종, 몸무게 구간, 가슴둘레 구간이 같은 아이가 3마리 넘게 모이도록 세 무리로 몰아 넣는다
DOGS = [
    ("maltese", 3.1, 31.0, 0, "just_right", "comfortable", 5, "가슴이 딱 맞고 산책할 때 편해해요."),
    ("maltese", 3.4, 32.0, 0, "just_right", "comfortable", 5, "입히기 쉽고 따뜻해 보여요."),
    ("maltese", 3.6, 33.5, 0, "small", "awkward", 3, "가슴이 껴서 한 치수 크게 살 걸 그랬어요."),
    ("maltese", 3.8, 34.0, 1, "just_right", "comfortable", 4, "한 치수 크게 샀더니 넉넉히 맞아요."),
    ("maltese", 3.2, 30.5, 0, "just_right", "awkward", 4, "처음엔 어색해했는데 금방 적응했어요."),
    ("poodle", 4.3, 36.0, 1, "just_right", "comfortable", 5, "등 길이도 가슴도 잘 맞아요."),
    ("poodle", 4.8, 38.0, 1, "just_right", "comfortable", 4, "털이 눌리지 않아서 좋아요."),
    ("poodle", 5.2, 39.5, 1, "small", "disliked", 2, "가슴이 꽉 껴서 벗으려고 해요."),
    ("poodle", 4.6, 37.0, 2, "large", "comfortable", 3, "한 치수 크게 샀더니 헐렁해요."),
    ("pomeranian", 2.3, 27.0, 0, "large", "awkward", 3, "제일 작은 사이즈인데도 조금 커요."),
    ("pomeranian", 2.6, 28.5, 0, "just_right", "comfortable", 5, "가볍고 정전기가 없어요."),
    ("pomeranian", 2.8, 29.0, 0, "just_right", "comfortable", 4, "세탁해도 줄지 않았어요."),
]


def example_reviews(product_id: UUID, size_labels: list[str]) -> list[dict[str, Any]]:
    """상품 하나에 넣을 예시 후기. size_labels는 작은 사이즈부터 적는다."""
    return [
        {
            "product_id": product_id,
            "source": "example",
            "external_id": f"example:{product_id}:{number}",
            "answers": {"size": fit, "comfort": comfort},
            "rating": rating,
            "content": content,
            "breed": breed,
            "weight_kg": weight_kg,
            "chest_cm": chest_cm,
            "size_label": size_labels[min(size, len(size_labels) - 1)],
        }
        for number, (breed, weight_kg, chest_cm, size, fit, comfort, rating, content) in enumerate(
            DOGS
        )
    ]


def seed_reviews(db: Session) -> int:
    """넣은 후기 수를 돌려준다. 호출자가 트랜잭션을 관리한다."""
    products = db.scalars(
        select(Product.id)
        .where(Product.category == "clothes", Product.is_active)
        .where(select(ProductSize.id).where(ProductSize.product_id == Product.id).exists())
        .order_by(Product.created_at, Product.id)
        .limit(MAX_PRODUCTS)
    )
    rows = []
    for product_id in products:
        sizes = db.scalars(
            select(ProductSize.size_label)
            .where(ProductSize.product_id == product_id)
            .order_by(ProductSize.sort_order)
        )
        rows += example_reviews(product_id, list(sizes))
    if not rows:
        return 0
    statement = insert(Review).values(rows).on_conflict_do_nothing(index_elements=["external_id"])
    return len(db.execute(statement.returning(Review.id)).all())


if __name__ == "__main__":
    import_models()
    with Session(engine) as session, session.begin():
        count = seed_reviews(session)
    print(f"예시 후기 {count}개를 넣었습니다.")
