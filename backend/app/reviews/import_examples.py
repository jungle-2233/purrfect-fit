"""지어낸 예시 후기를 파일에서 넣는다. 화면에는 "예시 데이터"로 표시된다.

기본 실행은 검증 후 롤백하고, --apply를 붙이면 저장한다. 상품을 먼저 적재해야 한다.
uv run python -m app.reviews.import_examples vest-reviews-kong.json [--apply]
S3에 올린 파일은 raw/vest-reviews-kong.json처럼 적는다.
"""

import argparse
from pathlib import Path
from typing import Literal
from uuid import UUID

from pydantic import AwareDatetime, BaseModel, ConfigDict, Field, TypeAdapter
from sqlalchemy import select
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.orm import Session

from app.codes.models import CommonCode
from app.core.db import engine, import_models
from app.products.import_s3 import read_catalog
from app.products.models import Product, ProductSize
from app.reviews import service
from app.reviews.models import Review


class ExampleReview(BaseModel):
    model_config = ConfigDict(extra="forbid")

    product_id: UUID
    source: Literal["example"]  # 지어낸 후기가 실제 후기로 들어가지 않게 막는다
    external_id: str = Field(pattern=r"^example:.+$")
    answers: dict[str, str]
    rating: int = Field(strict=True, ge=1, le=5)
    content: str = Field(min_length=1)
    breed: str | None
    weight_kg: float = Field(gt=0, allow_inf_nan=False)
    chest_cm: float | None = Field(gt=0, allow_inf_nan=False)
    size_label: str | None
    created_at: AwareDatetime


def import_examples(db: Session, data: bytes) -> tuple[int, int]:
    """(넣은 수, 이미 있어 그대로 둔 수)를 돌려준다. 실패 시 호출자가 전체를 롤백한다."""
    rows = TypeAdapter(list[ExampleReview]).validate_json(data)
    if not rows:
        raise ValueError("후기 목록이 비어 있습니다.")
    if len({row.external_id for row in rows}) != len(rows):
        raise ValueError("파일에 같은 external_id가 두 번 있습니다.")
    for row in rows:
        _check(db, row)
    statement = insert(Review).values([row.model_dump() for row in rows])
    statement = statement.on_conflict_do_nothing(index_elements=[Review.external_id])
    inserted = len(db.scalars(statement.returning(Review.id)).all())
    return inserted, len(rows) - inserted


def _check(db: Session, row: ExampleReview) -> None:
    """DB가 검사하지 않는 상품의 사이즈와 공통코드를 확인한다."""
    if db.get(Product, row.product_id) is None:
        raise ValueError(f"적재되지 않은 상품: {row.external_id} {row.product_id}")
    if row.breed is not None and db.get(CommonCode, ("BREED", row.breed)) is None:
        raise ValueError(f"BREED 공통코드에 없는 값: {row.external_id} {row.breed}")
    sizes = db.scalars(
        select(ProductSize.size_label).where(ProductSize.product_id == row.product_id)
    ).all()
    if row.size_label not in (sizes or [None]):
        raise ValueError(f"상품에 없는 사이즈: {row.external_id} {row.size_label}")
    service._check_answers(db, row.answers, row.product_id, row.size_label)


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("path", help="예시 후기 JSON 경로 또는 S3의 raw/ 파일명")
    parser.add_argument("--apply", action="store_true", help="검증 후 한 번에 저장")
    args = parser.parse_args()
    data = read_catalog(args.path) if args.path.startswith("raw/") else Path(args.path).read_bytes()
    import_models()
    with Session(engine) as db:
        inserted, kept = import_examples(db, data)
        if args.apply:
            db.commit()
    mode = "저장 완료" if args.apply else "검증 후 롤백"
    print(f"{mode} | 신규 {inserted}건, 이미 있어 그대로 둠 {kept}건")


if __name__ == "__main__":
    main()
