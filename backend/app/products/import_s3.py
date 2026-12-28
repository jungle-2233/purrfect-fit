"""python -m app.products.import_s3 raw/products-617-v2.json [--apply]

신규 상품과 원료를 검증하고 롤백한다. --apply를 붙이면 별칭 동기화까지 한 번에 커밋한다.
"""

import argparse
import re
from contextlib import closing

from sqlalchemy.orm import Session

from app.core.config import settings
from app.core.db import engine
from app.core.storage import _s3
from app.products.aliases import sync_aliases
from app.products.seed import ImageBlock, insert_products, parse_products
from app.products.service import save_ingredients

MAX_BYTES = 16 * 1024 * 1024


def read_catalog(key: str) -> bytes:
    if not re.fullmatch(r"raw/[a-z0-9-]+\.json", key) or not settings.s3_bucket:
        raise ValueError("S3_BUCKET 설정과 raw/ 아래의 JSON 파일명을 확인하세요.")
    response = _s3().get_object(Bucket=settings.s3_bucket, Key=key)
    with closing(response["Body"]) as body:
        data = body.read(MAX_BYTES + 1)
    if len(data) > MAX_BYTES:
        raise ValueError("상품 JSON이 16 MiB를 초과했습니다.")
    return data


def import_catalog(data: bytes, *, apply: bool = False) -> tuple[int, int]:
    rows = parse_products(data)
    if not rows:
        raise ValueError("상품 목록이 비어 있습니다.")
    for p in rows:
        if p.source_image_path != "/" + p.main_image_key:
            raise ValueError(f"{p.product_id}: 대표 이미지 경로 오류")
        for block in p.description:
            if isinstance(block, ImageBlock) and not re.fullmatch(
                rf"products/{p.product_id}/detail/[0-9]{{2}}\.(jpg|png|webp)", block.s3_key
            ):
                raise ValueError(f"{p.product_id}: 상세 이미지 경로 오류")
    with Session(engine) as db, db.begin() as transaction:
        inserted = insert_products(db, rows)
        targets = [p for p in inserted if p.raw_ingredients]
        if targets:
            sync_aliases(db)
        for product in targets:
            # save_ingredients의 commit은 저장점까지만 적용한다.
            with Session(db.connection(), join_transaction_mode="create_savepoint") as nested:
                save_ingredients(nested, product.product_id)
        if not apply:
            transaction.rollback()
    return len(inserted), len(rows) - len(inserted)


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("key", help="예: raw/products-617.json")
    parser.add_argument("--apply", action="store_true", help="검증 후 DB에 저장")
    args = parser.parse_args()
    added, skipped = import_catalog(read_catalog(args.key), apply=args.apply)
    mode = "저장 완료" if args.apply else "검증 후 롤백"
    print(f"{mode} | 신규 {added}개, 기존 {skipped}개 유지")


if __name__ == "__main__":
    main()
