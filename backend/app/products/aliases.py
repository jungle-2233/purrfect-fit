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
    "lamb": ["곱게갈린양의뼈", "양의간", "양의신장", "양의심장", "양의위", "양의폐"],
    "tuna": ["생참치", "훈연참치분말"],
    "chicken": [
        *["계육분", "계유"],  # 계유는 닭기름
        *["가수분해닭고기", "가수분해닭고기분말", "가수분해닭간", "닭고기국물", "닭간파우더"],
        *["정제닭기름", "무항생제닭가슴살"],
        *[
            "가수분해닭고기분",
            "닭고기분",
            "닭염통",
            "닭의간",
            "동결건조닭가슴살",
            "동결건조닭간",
            "미분닭뼈",
            "생닭고기",
            "신선한닭고기",
        ],
    ],
    "duck": [
        "오리가슴살",
        "오리안심",
        "가수분해오리",
        "오리고기국물",
        "건조된신선한오리고기",
        "동결건조오리안심",
        "오리고기분",
        "오리염통",
    ],
    "beef": ["비프", "소가죽", "소힘줄", "한우", "한우간"],
    "pork": ["돈피", "건조돼지고기"],
    "salmon": [
        "홍연어",
        "연어유",
        "가수분해연어",
        "가수분해연어분말",
        "건조된신선한연어",
        "뉴질랜드킹연어",
        "동결건조연어",
        "생연어",
        "신선한연어",
        "가수분해연어분",
    ],
    "egg": ["계란", "달걀", "난황", "난백", "계란분말", "egg", "난황분말"],
    "milk": ["우유", "치즈분말", "락토산크림치즈분말", "유청단백", "밀크프로테인", "milk"],
    "wheat": ["밀", "밀가루", "소맥분", "밀쌀", "wheat", "밀글루텐"],
    "corn": ["옥수수", "옥수수전분", "옥수수분말", "corn", "옥수수글루텐", "옥수수단백질"],
    "rice": [
        *["쌀", "쌀가루", "찹쌀가루", "현미", "발아현미", "흑미", "찰흑미", "미강분말", "쌀겨"],
        "rice",
        *["현미가루", "홍국쌀분말"],
    ],
    "soy": [
        *["대두", "대두단백", "농축대두단백", "농축대두단백질분말", "분리대두단백", "대두분"],
        *["soy", "soybean"],
        *["대두유"],
    ],
    "sweet_potato": ["고구마", "고구마분말", "자색고구마분말"],
    "potato": ["감자", "감자전분", "감자분말", "찐감자", "감자단백질"],
    "pea": ["완두콩", "완두", "완두전분", "완두콩단백질"],
    "carrot": ["당근", "유기농당근", "당근분말"],
    "pumpkin": ["단호박", "무농약단호박"],
    "tapioca": ["타피오카", "타피오카전분"],
    "rosemary": ["로즈마리", "로즈마리추출물", "로즈마리오일"],
    "vegetable_glycerin": ["식물성글리세린"],
    "barley": ["보리"],
    "millet": ["기장", "찰기장"],
    "banana": ["바나나"],
    "apple": ["사과", "사과식이섬유"],
    "blueberry": ["블루베리", "블루베리분말"],
    "cabbage": ["양배추", "유기농양배추"],
    "broccoli": ["브로콜리", "브로컬리", "유기농브로콜리"],
    "spinach": ["시금치"],
    "lotus_root": ["연근"],
    "ginseng": ["인삼", "산양삼", "홍삼", "홍삼분말"],
    "flaxseed": ["아마씨", "아마씨가루", "아마인"],
    "pollock": ["명태", "명태어육", "황태", "북어", "무염북어", "북어분말"],
    "green_mussel": [
        *["초록입홍합", "초록잎홍합", "초록입홍합분말", "초록입홍합오일", "뉴질랜드초록입홍합"],
    ],
    "venison": ["사슴고기"],
    "mealworm": ["밀웜"],
    "yeast": ["효모", "건조효모", "효모추출물"],
    # 고기, 생선, 곡물이 아닌 것만 넣는다. 무엇으로 만들었는지 이름으로 알 수 없으면 넣지 않는다.
    # 예: 글리세린, 젤라틴, 콜라겐, 콘드로이친, 히알루론산, 전분, 식물성단백질, 레시틴, 향료, 색소
    # 맥주효모는 맥주를 만든 보리가 남을 수 있어 효모에도 넣지 않는다
    "additive": [
        *["비타민a", "비타민b", "비타민b1", "비타민b2", "비타민b6", "비타민c", "비타민d"],
        *["비타민d3", "비타민e", "비타민합제", "비타민제합제", "토코페롤", "비오틴", "엽산"],
        *["나이아신", "판토텐산", "미네랄합제", "아연", "산화아연", "염화칼륨", "염화콜린"],
        *["탄산칼슘", "해조칼슘", "타우린", "l-라이신", "l-카르니틴", "dl-메티오닌", "dl-메치오닌"],
        *["소금", "천일염", "정제염", "정제소금", "정제수", "구연산", "젖산나트륨", "소르빈산칼륨"],
        *["소르빈산칼슘", "d-소르비톨", "이소말트", "이산화티타늄", "이산화규소"],
        *["프락토올리고당", "셀룰로오스", "결정셀룰로오스", "카라기난", "msm", "엠에스엠"],
        *["유카추출물", "보스웰리아", "치커리", "치커리이눌린", "치커리뿌리추출물"],
    ],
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
