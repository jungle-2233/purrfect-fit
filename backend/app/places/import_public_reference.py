"""검토한 공공데이터 참고 정보와 확인된 이용 규정을 기존 업체에 반영한다."""

import argparse
import csv
import re
from collections import Counter, defaultdict
from datetime import date
from pathlib import Path
from urllib.parse import urlsplit

from sqlalchemy import create_engine, select
from sqlalchemy.engine import make_url
from sqlalchemy.orm import Session

from app.core.db import import_models
from app.places.models import Place
from app.places.public_reference import BLOCK, END, PRICE_PREFIX, START

SOURCE_KEY = re.compile(r"data-go-kr:15111389:20250324:\d+")
ImportRows = dict[str, tuple[dict[str, str], list[dict[str, str]]]]


def read_csv(path: Path) -> list[dict[str, str]]:
    with path.open(encoding="utf-8-sig", newline="") as file:
        return list(csv.DictReader(file))


def load_rows(places_file: Path, changes_file: Path) -> ImportRows:
    rows = {}
    for row in read_csv(places_file):
        key = row["source_key"]
        if not SOURCE_KEY.fullmatch(key) or key in rows:
            raise ValueError(f"잘못되었거나 중복된 업체 식별자: {key}")
        rows[key] = row

    changes = defaultdict(list)
    for row in read_csv(changes_file):
        key = row["source_key"]
        place = rows[key]
        if any(row[field] != place[field] for field in ("업체명", "주소")):
            raise ValueError(f"변경 파일의 업체명 또는 주소가 다릅니다: {key}")
        source = urlsplit(row["공식출처"])
        if source.scheme != "https" or not source.hostname:
            raise ValueError(f"HTTPS 출처가 필요합니다: {key}")
        date.fromisoformat(row["확인일"])
        if row["항목"] != "미용 예약 규정" or not row["현재값"].strip():
            raise ValueError(f"검토되지 않은 변경 항목: {key}")
        changes[key].append(row)
    return {key: (row, changes[key]) for key, row in rows.items()}


def update_places(db: Session, rows: ImportRows) -> Counter[str]:
    counts = Counter()
    places = {
        place.source_key: place
        for place in db.scalars(
            select(Place)
            .where(Place.source_key.in_(rows))
            .order_by(Place.source_key)
            .with_for_update()
        )
    }
    for key, (row, changes) in rows.items():
        place = places.get(key)
        if place is None:
            counts["missing"] += 1
            continue
        if place.store_id or place.is_demo or not place.is_active or not (
            set(place.categories) & {"grooming", "hotel"}
        ):
            counts["protected"] += 1
            continue
        if place.name != row["업체명"] or place.address != row["주소"]:
            counts["identity_mismatch"] += 1
            continue

        lines = [f"공공데이터 참고 · 자료 작성일 {row['작성일']} · 현재 조건은 업체 확인 필요"]
        if row["이용조건후보"]:
            lines.append(f"이용 규정 참고 · {row['이용조건후보']}")
        if row["참고요금원문"]:
            lines.append(f"{PRICE_PREFIX}{row['참고요금원문']}")
        requirements = list(place.requirements)
        for change in changes:
            requirement = change["현재값"].strip()
            if requirement not in requirements:
                requirements.append(requirement)
            lines.append(
                f"확인한 미용 예약 규정 · {requirement} "
                f"({change['확인일']}, {change['공식출처']})"
            )
        previous = place.description or ""
        base = BLOCK.sub("", previous)
        if START in base or END in base:
            raise ValueError(f"기존 설명에 해석할 수 없는 참고 정보 구역이 있습니다: {key}")
        block = "\n".join([START, *lines, END])
        description = f"{base}\n\n{block}" if base else block
        if (description, requirements) == (place.description, place.requirements):
            counts["unchanged"] += 1
            continue
        place.description = description
        place.requirements = requirements
        counts["updated"] += 1
    db.flush()
    return counts


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("places", type=Path)
    parser.add_argument("changes", type=Path)
    parser.add_argument("--database-url", required=True)
    parser.add_argument("--apply", action="store_true")
    args = parser.parse_args()
    url = make_url(args.database_url)
    if (
        url.get_backend_name() != "postgresql"
        or url.host not in ("127.0.0.1", "::1")
        or url.query
        or url.database != "issue745"
    ):
        parser.error("격리 PostgreSQL의 로컬 issue745 데이터베이스만 사용할 수 있습니다.")
    rows = load_rows(args.places, args.changes)
    import_models()
    with Session(create_engine(url)) as db:
        counts = update_places(db, rows)
        if args.apply:
            db.commit()
        else:
            db.rollback()
    print(f"{'반영' if args.apply else '검증 후 롤백'} {len(rows)}건 {dict(counts)}")


if __name__ == "__main__":
    main()
