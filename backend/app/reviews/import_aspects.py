"""미리 뽑아 둔 후기 속성(aspects)을 파일에서 넣는다. AI를 부르지 않는다.

기본 실행은 검증 후 롤백하고, --apply를 붙이면 저장한다. 후기를 먼저 적재해야 한다.
uv run python -m app.reviews.import_aspects reviews-4264-aspects.json --apply
"""

import argparse
from pathlib import Path

from pydantic import BaseModel, TypeAdapter
from sqlalchemy import select, update
from sqlalchemy.orm import Session

from app.core.db import engine, import_models
from app.reviews import ai
from app.reviews.models import Review


class ReviewAspects(BaseModel):
    external_id: str
    content: str
    aspects: list[dict[str, str]]


def import_aspects(db: Session, path: Path) -> tuple[int, int]:
    """속성이 비어 있는 후기만 채우고 (채운 수, 이미 있어 그대로 둔 수)를 돌려준다."""
    rows = TypeAdapter(list[ReviewAspects]).validate_json(path.read_bytes())
    saved = dict(
        db.execute(
            select(Review.external_id, Review.content).where(
                Review.external_id.in_([row.external_id for row in rows])
            )
        ).all()
    )
    codes = ai._codes(db)
    filled = 0
    for row in rows:
        if row.external_id not in saved:
            raise ValueError(f"적재되지 않은 후기: {row.external_id}")
        if saved[row.external_id] != row.content:
            raise ValueError(f"DB의 후기 글과 다름: {row.external_id}")
        names = [aspect.get("aspect") for aspect in row.aspects if aspect.get("aspect") != "other"]
        if len(names) != len(set(names)):
            raise ValueError(f"같은 속성이 겹침: {row.external_id}")
        for aspect in row.aspects:
            if ai._checked(ai.Aspect(no=1, **aspect), row.content, codes) != aspect:
                raise ValueError(f"쓸 수 없는 속성: {row.external_id} {aspect}")
        filled += db.execute(
            update(Review)
            # 검사한 뒤에 글이 바뀌었으면 옛 글의 속성을 넣지 않는다
            .where(
                Review.external_id == row.external_id,
                Review.content == row.content,
                Review.aspects.is_(None),
            )
            # 수정 시각이 바뀌면 요약을 다시 만들게 되므로 그대로 둔다
            .values(aspects=row.aspects, updated_at=Review.updated_at)
        ).rowcount
    return filled, len(rows) - filled


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("path", type=Path, help="reviews-4264-aspects.json 경로")
    parser.add_argument("--apply", action="store_true", help="검증 후 한 번에 저장")
    args = parser.parse_args()
    import_models()
    with Session(engine) as db:
        filled, kept = import_aspects(db, args.path)
        if args.apply:
            db.commit()
    mode = "저장 완료" if args.apply else "검증 후 롤백"
    print(f"{mode} | 채움 {filled}건, 이미 있어 그대로 둠 {kept}건")


if __name__ == "__main__":
    main()
