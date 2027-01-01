"""AI 건강 상담의 근거 자료. 담당자가 검토한 자료만 AI에 준다.

자료 넣기:      uv run python -m app.consults.sources load
검토 표시하기:  uv run python -m app.consults.sources review 검토한-사람의-이메일 1 2 5

번호는 sources.json의 순서다. 원문과 요약을 직접 비교한 사람만 검토 표시를 한다.
"""

import json
import sys
from collections.abc import Iterable
from datetime import UTC, datetime
from pathlib import Path
from typing import Any

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.consults.models import ConsultSource
from app.consults.schemas import SourceRead
from app.core.db import engine, import_models
from app.users.models import User

FILE = Path(__file__).with_name("sources.json")


def find_usable(db: Session, topic: str | None) -> list[SourceRead]:
    """AI에 줄 수 있는 자료. 주제를 모르면 모든 주제에서 찾는다.

    보충 자료는 단독 근거가 아니라서, 기관 자료가 있는 주제에서만 준다.
    """
    usable = (ConsultSource.reviewed_at.is_not(None), ConsultSource.is_active)
    official = select(ConsultSource.topic).where(*usable, ConsultSource.kind == "official")
    query = select(ConsultSource).where(*usable, ConsultSource.topic.in_(official))
    if topic is not None:
        query = query.where(ConsultSource.topic == topic)
    rows = db.scalars(query.order_by(ConsultSource.topic, ConsultSource.title, ConsultSource.id))
    return [
        SourceRead(
            source_id=row.id,
            title=row.title,
            publisher=row.publisher,
            url=row.url,
            summary=row.summary,
        )
        for row in rows
    ]


def load(db: Session, items: list[dict[str, Any]]) -> None:
    """파일의 자료를 넣는다. 내용이 바뀐 자료는 다시 검토받고, 파일에 없는 자료는 끈다."""
    saved = {(row.topic, row.url): row for row in db.scalars(select(ConsultSource))}
    for item in items:
        row = saved.pop((item["topic"], item["url"]), None)
        if row is None:
            db.add(ConsultSource(**item))
            continue
        if _is_changed(row, item):
            for name, value in item.items():
                setattr(row, name, value)
            row.reviewed_by = row.reviewed_at = None
        row.is_active = True
    for row in saved.values():
        row.is_active = False
    db.flush()


def review(db: Session, items: list[dict[str, Any]], email: str, numbers: Iterable[int]) -> None:
    reviewer = db.scalar(select(User.id).where(func.lower(User.email) == email.strip().lower()))
    if reviewer is None:
        raise ValueError("검토한 사람의 회원 계정을 찾을 수 없습니다.")
    for number in numbers:
        if not 1 <= number <= len(items):
            raise ValueError(f"{number}번 자료가 없습니다. 1부터 {len(items)}까지 적으세요.")
        item = items[number - 1]
        row = db.scalar(
            select(ConsultSource).where(
                ConsultSource.topic == item["topic"], ConsultSource.url == item["url"]
            )
        )
        if row is None or _is_changed(row, item):
            raise ValueError(f"{number}번 자료가 DB와 다릅니다. load를 먼저 실행하세요.")
        row.reviewed_by, row.reviewed_at = reviewer, datetime.now(UTC)
    db.flush()


def _is_changed(row: ConsultSource, item: dict[str, Any]) -> bool:
    return any(getattr(row, name) != value for name, value in item.items())


def main(args: list[str]) -> None:
    items = json.loads(FILE.read_text(encoding="utf-8"))
    import_models()
    with Session(engine) as db:
        match args:
            case ["load"]:
                load(db, items)
            case ["review", email, *numbers] if numbers and all(n.isdecimal() for n in numbers):
                review(db, items, email, map(int, numbers))
            case _:
                raise ValueError(__doc__)
        db.commit()
        reviewed = {
            (row.topic, row.url) for row in db.scalars(select(ConsultSource)) if row.reviewed_at
        }
    for number, item in enumerate(items, 1):
        state = "검토함" if (item["topic"], item["url"]) in reviewed else "검토 전"
        print(f"{number:>2}. [{state}] {item['topic']}: {item['title']}")


if __name__ == "__main__":
    try:
        main(sys.argv[1:])
    except ValueError as error:
        sys.exit(str(error))
