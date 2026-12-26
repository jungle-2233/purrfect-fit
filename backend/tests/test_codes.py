from sqlalchemy import select
from sqlalchemy.orm import Session

from app.codes.models import CommonCode
from app.codes.seed import CODES, sync_codes
from app.core.db import engine


def test_codes_have_no_duplicates():
    keys = [(group_code, code) for group_code, code, _ in CODES]
    assert len(keys) == len(set(keys))


def test_sync_codes_can_run_twice_and_fixes_names():
    with Session(engine) as db:  # commit하지 않으므로 끝나면 되돌아간다
        sync_codes(db)
        food = db.get(CommonCode, ("CATEGORY", "food"))
        food.name = "옛 이름"
        db.flush()

        sync_codes(db)
        db.refresh(food)

        assert food.name == "사료"
        first_ingredient = next(code for group, code, _ in CODES if group == "INGREDIENT")
        assert db.get(CommonCode, ("INGREDIENT", first_ingredient)).sort_order == 1
        count = len(db.scalars(select(CommonCode)).all())
        assert count >= len(CODES)


def test_every_review_aspect_has_its_value_group():
    groups = {group_code for group_code, _, _ in CODES}
    names = {code for group_code, code, _ in CODES if group_code == "REVIEW_ASPECT"}
    assert names - {"other"} == {
        group.removeprefix("REVIEW_").lower() for group in groups if group.startswith("REVIEW_")
    } - {"aspect"}
