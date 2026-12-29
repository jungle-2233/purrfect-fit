"""시연 상품 원본과 변경 예정값을 한 파일에 보관한다."""

import hashlib
import json
import os
from copy import deepcopy
from pathlib import Path
from uuid import UUID, uuid4

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.products.models import Product, ProductIngredient, ProductOption
from app.products.service import check_ingredient_codes, read_with_saved_aliases

WISE_ID = UUID("196f2992-c674-406e-88fe-27974e82c5f3")
CHICKEN_ID = UUID("dc3e0d24-47f5-568a-808b-e78ded2023fb")
UNCLEAR_ID = UUID("591dc56a-0f0c-506e-b033-e0f5ca2b74af")
SALMON_ID = UUID("0a669ffb-1e94-59a8-b141-eecc197e41ed")
FOODS = (WISE_ID, CHICKEN_ID, UNCLEAR_ID, SALMON_ID)
CHANGES = {
    WISE_ID: ("와이즈테일 치킨 성견용 사료", "닭고기 45%, 고구마 25%, 완두콩 20%, 당근 10%"),
    UNCLEAR_ID: ("데일리 프로틴 성견용 사료", "동물성 단백질, 고구마, 완두콩"),
    SALMON_ID: ("연어와 고구마 성견용 사료", "연어 70%, 고구마 20%, 당근 10%"),
}
DIRECTORY = Path.home() / ".purrfect-fit" / "demo-products"


def snapshot(db: Session) -> dict:
    result = {}
    for pid in FOODS:
        p = db.get_one(Product, pid, with_for_update=True, populate_existing=True)

        def rows(model, pid=pid):
            return db.scalars(
                select(model)
                .filter_by(product_id=pid)
                .order_by(model.id)
                .with_for_update()
                .execution_options(populate_existing=True)
            )

        result[str(pid)] = {
            "name": p.name,
            "price": p.price,
            "raw": p.raw_ingredients,
            "category": p.category,
            "active": p.is_active,
            "ingredients": [
                [str(r.id), r.raw_name, r.ingredient_code] for r in rows(ProductIngredient)
            ],
            "options": [
                [str(o.id), o.name, o.extra_price, o.is_active] for o in rows(ProductOption)
            ],
        }
    return result


def digest(data: dict) -> str:
    return hashlib.sha256(json.dumps(data, sort_keys=True).encode()).hexdigest()


def backup(db: Session, target: str, path: Path) -> None:
    before = snapshot(db)
    after = deepcopy(before)
    for pid in FOODS:
        item = after[str(pid)]
        change = CHANGES.get(pid)
        if (
            item["category"] != "food"
            or not item["active"]
            or item["name"].startswith("[시연용]")
            or (change is not None and item["name"] == change[0] and item["raw"] == change[1])
        ):
            raise ValueError("활성 상태의 원본 사료만 백업할 수 있습니다.")
        if change is None:
            continue
        title, raw = change
        item.update(name=title, raw=raw)
        if pid == SALMON_ID:
            item["price"] = 28000
        rows = read_with_saved_aliases(db, raw)
        check_ingredient_codes(db, {r.ingredient_code for r in rows if r.ingredient_code})
        item["ingredients"] = sorted([str(uuid4()), r.raw_name, r.ingredient_code] for r in rows)
    data = {"version": 1, "target": target, "before": before, "after": after}
    path.parent.mkdir(parents=True, exist_ok=True)
    with path.open("x", encoding="utf8") as out:
        json.dump({"data": data, "checksum": digest(data)}, out, ensure_ascii=False, indent=2)
        out.flush()
        os.fsync(out.fileno())


def transition(db: Session, target: str, path: Path, action: str) -> str:
    """호출자가 시연 계정 처리와 같은 트랜잭션에서 커밋한다."""
    file = json.loads(path.read_text(encoding="utf8"))
    data = file["data"]
    if data["target"] != target or data["version"] != 1 or digest(data) != file["checksum"]:
        raise ValueError("백업 대상 또는 체크섬이 일치하지 않습니다.")
    current = snapshot(db)
    before, after = data["before"], data["after"]
    if action in ("restore", "verify"):
        # 변경하지 않은 값은 비교와 복구에서 제외한다.
        fields = {
            pid: [field for field in before[pid] if before[pid][field] != after[pid][field]]
            for pid in before
        }

        def project(state):
            return {
                pid: {field: state[pid][field] for field in keys} for pid, keys in fields.items()
            }
    else:

        def project(state):
            return state

    if project(current) == project(before):
        state = "원본"
    elif project(current) == project(after):
        state = "시연"
    else:
        raise ValueError("백업 이후 상품·원료·옵션 변경이 있어 덮어쓰지 않습니다.")
    if action == "verify":
        return state
    if action == "reset":
        if state != "시연":
            raise ValueError("원본 복구 전에만 시연 주문을 초기화할 수 있습니다.")
        return state
    desired = {"reuse": "after", "restore": "before"}[action]
    expected = data[desired]
    if project(current) == project(expected):
        return state
    for pid in CHANGES:
        p = db.get_one(Product, pid)
        item = expected[str(pid)]
        for field, attribute in (("name", "name"), ("price", "price"), ("raw", "raw_ingredients")):
            if before[str(pid)][field] != after[str(pid)][field]:
                setattr(p, attribute, item[field])
        if before[str(pid)]["ingredients"] == after[str(pid)]["ingredients"]:
            continue
        for row in db.scalars(select(ProductIngredient).filter_by(product_id=pid)):
            db.delete(row)
        db.flush()
        for rid, raw, code in item["ingredients"]:
            db.add(
                ProductIngredient(id=UUID(rid), product_id=pid, raw_name=raw, ingredient_code=code)
            )
    db.flush()
    if project(snapshot(db)) != project(expected):
        raise ValueError("상품 복원 또는 적용 결과가 백업과 다릅니다.")
    return "원본" if desired == "before" else "시연"
