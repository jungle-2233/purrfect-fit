"""검증된 후기 4264건을 적재한다. 기본 실행은 검증 후 롤백한다."""

import argparse
import hashlib
from pathlib import Path
from typing import Literal
from uuid import UUID

from pydantic import AwareDatetime, BaseModel, ConfigDict, Field, TypeAdapter
from sqlalchemy import select
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.orm import Session

from app.core.db import engine, import_models
from app.products.models import Product
from app.reviews.models import Review

CATALOG_SHA256 = "b44af2227313b2edb2ab43b348b975a796268b7a5aedb88b4b707906ef7965bf"
REVIEW_COUNT = 4264
PRODUCT_COUNT = 327
BATCH_SIZE = 500


class CollectedReview(BaseModel):
    model_config = ConfigDict(extra="forbid")

    product_id: UUID
    source: Literal["collected"]
    external_id: str = Field(pattern=r"^petfriends:[0-9a-f]{64}$")
    rating: int = Field(strict=True, ge=1, le=5)
    content: str = Field(min_length=1)
    breed: str | None
    weight_kg: float | None = Field(gt=0, allow_inf_nan=False)
    created_at: AwareDatetime


def load_catalog(path: Path) -> list[CollectedReview]:
    data = path.read_bytes()
    if hashlib.sha256(data).hexdigest() != CATALOG_SHA256:
        raise ValueError("검증된 후기 JSON의 SHA-256과 일치하지 않습니다.")
    rows = TypeAdapter(list[CollectedReview]).validate_json(data)
    if (
        len(rows) != REVIEW_COUNT
        or len({row.external_id for row in rows}) != REVIEW_COUNT
        or len({row.product_id for row in rows}) != PRODUCT_COUNT
    ):
        raise ValueError("후기 또는 상품 수가 검증 결과와 일치하지 않습니다.")
    return rows


def import_catalog(path: Path, *, apply: bool = False) -> tuple[int, int]:
    rows = load_catalog(path)
    import_models()
    product_ids = {row.product_id for row in rows}
    inserted = 0
    with Session(engine) as db, db.begin() as transaction:
        missing = product_ids.difference(
            db.scalars(select(Product.id).where(Product.id.in_(product_ids)))
        )
        if missing:
            raise ValueError(f"미등록 상품 {len(missing)}개. 예: {min(missing)}")
        for start in range(0, len(rows), BATCH_SIZE):
            batch = rows[start : start + BATCH_SIZE]
            statement = insert(Review).values([row.model_dump() for row in batch])
            statement = statement.on_conflict_do_nothing(index_elements=[Review.external_id])
            inserted += len(db.scalars(statement.returning(Review.id)).all())

            # 같은 원본 ID가 다른 상품에 연결돼 있으면 이번 적재는 취소한다.
            expected = {row.external_id: row.product_id for row in batch}
            actual = dict(
                db.execute(
                    select(Review.external_id, Review.product_id).where(
                        Review.external_id.in_(expected)
                    )
                ).all()
            )
            if actual != expected:
                raise ValueError("기존 후기의 원본 ID와 상품 연결이 일치하지 않습니다.")
        if not apply:
            transaction.rollback()
    return inserted, len(rows) - inserted


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("path", type=Path, help="검증된 reviews-4264-local.json 경로")
    parser.add_argument("--apply", action="store_true", help="검증 후 한 번에 저장")
    args = parser.parse_args()
    inserted, skipped = import_catalog(args.path, apply=args.apply)
    mode = "저장 완료" if args.apply else "검증 후 롤백"
    print(f"{mode} | 신규 {inserted}건, 기존 {skipped}건 유지")


if __name__ == "__main__":
    main()
