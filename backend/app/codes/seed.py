"""공통코드 목록. 코드를 추가하려면 CODES에 한 줄을 더하고 아래 명령을 실행한다.

uv run python -m app.codes.seed
"""

from collections import Counter

from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.orm import Session

from app.codes.models import CommonCode
from app.core.db import engine

# (group_code, code, name). 화면에는 같은 분류 안에서 적힌 순서대로 보인다.
# code는 다른 표에 저장되므로 한 번 정하면 바꾸지 않는다. name과 순서는 바꿔도 된다.
CODES = [
    ("CATEGORY", "food", "사료"),
    ("CATEGORY", "snack", "간식"),
    ("CATEGORY", "health", "영양제·건강"),
    ("CATEGORY", "clothes", "의류·패션"),
    ("CATEGORY", "outdoor", "산책·외출"),
    ("CATEGORY", "hygiene", "위생·배변·목욕"),
    ("CATEGORY", "living", "리빙·식기"),
    ("CATEGORY", "toy", "장난감·훈련"),
    ("INGREDIENT", "chicken", "닭"),
    ("INGREDIENT", "beef", "소"),
    ("INGREDIENT", "salmon", "연어"),
    ("INGREDIENT", "duck", "오리"),
    ("INGREDIENT", "milk", "우유"),
    ("INGREDIENT", "sweet_potato", "고구마"),
    ("INGREDIENT", "wheat", "밀"),
]


def sync_codes(db: Session) -> None:
    """CODES를 common_codes에 넣는다. 이미 있으면 이름과 순서만 고친다.

    목록에서 뺀 코드는 DB에서 지우지 않는다. 그 코드를 쓰는 상품이 남아 있을 수 있다.
    """
    # 순서는 분류마다 1부터 매긴다. 한 분류에 코드를 더해도 다른 분류의 번호는 그대로다
    counts: Counter[str] = Counter()
    rows = []
    for group_code, code, name in CODES:
        counts[group_code] += 1
        rows.append(
            {"group_code": group_code, "code": code, "name": name, "sort_order": counts[group_code]}
        )
    statement = insert(CommonCode).values(rows)
    db.execute(
        statement.on_conflict_do_update(
            index_elements=["group_code", "code"],
            set_={"name": statement.excluded.name, "sort_order": statement.excluded.sort_order},
        )
    )


if __name__ == "__main__":
    with Session(engine) as session:
        sync_codes(session)
        session.commit()
    print(f"공통코드 {len(CODES)}개를 반영했습니다.")
