"""검토한 공공데이터만 source_key로 갱신한다. 파일에 없는 업체는 그대로 둔다."""

import argparse
from pathlib import Path
from typing import Literal, Self

from pydantic import BaseModel, ConfigDict, Field, TypeAdapter, model_validator
from sqlalchemy import case, func, or_, select
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.orm import Session

from app.core.db import engine, import_models
from app.places.models import Place


class PublicPlace(BaseModel):
    # 외부 파일이 id, store_id, is_demo, 요금·예약 설정을 바꾸지 못하게 한다.
    model_config = ConfigDict(extra="forbid", strict=True, str_strip_whitespace=True)
    source_key: str = Field(min_length=1)
    name: str = Field(min_length=1)
    categories: list[Literal["grooming", "hotel", "hospital"]] = Field(min_length=1)
    address: str = Field(min_length=1)
    latitude: float = Field(ge=-90, le=90)
    longitude: float = Field(ge=-180, le=180)
    phone: str | None = None
    description: str | None = None
    business_hours: dict | None = None
    is_active: bool = False

    @model_validator(mode="after")
    def validate_categories(self) -> Self:
        if len(set(self.categories)) != len(self.categories) or (
            "hospital" in self.categories and len(self.categories) != 1
        ):
            raise ValueError("업종 중복 또는 동물병원 겸업은 저장할 수 없습니다.")
        return self


def refresh_places(db: Session, rows: list[PublicPlace]) -> None:
    if len({item.source_key for item in rows}) != len(rows):
        raise ValueError("한 파일에 중복된 source_key가 있습니다.")
    skipped = []
    for item in sorted(rows, key=lambda row: row.source_key):
        values = item.model_dump(exclude_unset=True)
        stmt = insert(Place).values(**values)
        updates = {key: stmt.excluded[key] for key in values if key != "source_key"}
        differs = or_(
            *(Place.__table__.c[key].is_distinct_from(value) for key, value in updates.items())
        )
        if "business_hours" in values:
            changed = Place.business_hours.is_distinct_from(stmt.excluded.business_hours)
            updates["verified_at"] = case((changed, None), else_=Place.verified_at)
            updates["is_24_hours"] = case((changed, None), else_=Place.is_24_hours)
        result = db.scalar(
            stmt.on_conflict_do_update(
                index_elements=[Place.source_key],
                set_={**updates, "updated_at": func.now()},
                where=Place.is_demo.is_(False) & differs,
            ).returning(Place.id)
        )
        if result is None:
            skipped.append(item.source_key)
    # RETURNING에서 빠진 행 중 원본과 값이 같은 일반 업체는 정상이다.
    if skipped:
        collision = db.scalar(
            select(Place.source_key)
            .where(Place.source_key.in_(skipped), Place.is_demo.is_(True))
            .limit(1)
        )
        if collision is not None:
            raise ValueError(f"가상 업체와 원본 키가 겹칩니다: {collision}")
    db.expire_all()


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("file", type=Path, help="검토한 업체 JSON 배열")
    parser.add_argument("--apply", action="store_true", help="검증 후 변경을 커밋한다")
    args = parser.parse_args()
    rows = TypeAdapter(list[PublicPlace]).validate_json(args.file.read_bytes())
    import_models()
    with Session(engine) as db:
        refresh_places(db, rows)
        if args.apply:
            db.commit()
        else:
            db.rollback()
    print(f"{len(rows)}건 {'반영' if args.apply else '검증 후 롤백'}")


if __name__ == "__main__":
    main()
