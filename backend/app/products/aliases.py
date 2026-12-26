"""원료 사전. 이름을 추가하려면 아래 목록에 더하고 이 명령을 실행한다. 여러 번 실행해도 된다.

uv run python -m app.products.aliases

공통코드에 없는 원료는 넣을 수 없다. app.codes.seed를 먼저 실행한다.
"""

from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.orm import Session

from app.core.db import engine
from app.products.ingredients import normalize_name
from app.products.models import IngredientAlias
from app.products.service import check_ingredient_codes

# 고기와 생선. 이름 뒤에 아래 BODY_PARTS가 붙어도 같은 원료로 본다. 예: 닭 지방, 연어 오일
# "닭새우"처럼 다른 원료일 수 있어, 앞 글자만 보지 않고 BODY_PARTS가 붙은 이름만 넣는다.
ANIMALS = {
    "chicken": ["닭", "닭고기", "닭가슴살", "닭안심", "치킨", "계육", "chicken"],
    "duck": ["오리", "오리고기", "duck"],
    "turkey": ["칠면조", "칠면조고기", "turkey"],
    "beef": ["소", "소고기", "쇠고기", "우육", "beef"],
    "pork": ["돼지", "돼지고기", "돈육", "pork"],
    "lamb": ["양", "양고기", "lamb"],
    "salmon": ["연어", "salmon"],
    "tuna": ["참치", "tuna"],
}
BODY_PARTS = [
    *["지방", "기름", "오일", "간", "심장", "껍질", "연골", "뼈", "육수", "분말"],
    *["fat", "oil", "liver", "meal"],
]

# 적힌 이름만 넣는다. "비프분말"은 고기가 아닌 맛내기 재료일 수 있어
# 비프에는 BODY_PARTS를 붙이지 않는다.
OTHERS = {
    "chicken": ["계육분", "계유"],  # 계유는 닭기름
    "duck": ["오리가슴살", "오리안심"],
    "beef": ["비프", "소가죽", "소힘줄"],
    "egg": ["계란", "달걀", "난황", "난백", "egg"],
    "milk": ["우유", "milk"],
    "wheat": ["밀", "밀가루", "소맥분", "wheat"],
    "corn": ["옥수수", "옥수수전분", "corn"],
    "rice": ["쌀", "쌀가루", "rice"],
    "soy": ["대두", "대두단백", "soy", "soybean"],
    "sweet_potato": ["고구마"],
    "potato": ["감자", "감자전분"],
    "pea": ["완두콩", "완두"],
    "carrot": ["당근"],
    "pumpkin": ["단호박"],
    "tapioca": ["타피오카", "타피오카전분"],
    "rosemary": ["로즈마리", "로즈마리추출물"],
    "vegetable_glycerin": ["식물성글리세린"],
}


def list_aliases() -> list[tuple[str, str]]:
    """(정리한 이름, 원료 코드) 목록. 같은 이름은 하나로 합치고, 코드가 서로 다르면 에러를 낸다."""
    pairs = [
        (name + part, code)
        for code, names in ANIMALS.items()
        for name in names
        for part in ["", *BODY_PARTS]
    ]
    pairs += [(name, code) for code, names in OTHERS.items() for name in names]
    codes: dict[str, set[str]] = {}
    for name, code in pairs:
        codes.setdefault(normalize_name(name), set()).add(code)
    conflicts = [f"{name}({', '.join(sorted(c))})" for name, c in codes.items() if len(c) > 1]
    if conflicts:
        raise ValueError(f"원료 사전에서 한 이름이 여러 코드를 가리킵니다: {', '.join(conflicts)}")
    return [(name, code) for name, (code,) in codes.items()]


def sync_aliases(db: Session) -> int:
    """사전을 ingredient_aliases에 넣고 이름 수를 돌려준다. 이미 있는 이름은 코드만 고친다.

    목록에서 뺀 이름은 DB에서 지우지 않는다. 잘못 넣은 이름은 직접 지워야 한다.
    """
    pairs = list_aliases()
    check_ingredient_codes(db, {code for _, code in pairs})
    statement = insert(IngredientAlias).values(
        [{"alias": alias, "ingredient_code": code} for alias, code in pairs]
    )
    db.execute(
        statement.on_conflict_do_update(
            index_elements=["alias"],
            set_={"ingredient_code": statement.excluded.ingredient_code},
        )
    )
    return len(pairs)


if __name__ == "__main__":
    with Session(engine) as session:
        count = sync_aliases(session)
        session.commit()
    print(f"원료 이름 {count}개를 반영했습니다.")
