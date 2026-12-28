import pytest
from sqlalchemy import delete, select
from sqlalchemy.orm import Session

from app.codes.models import CommonCode
from app.codes.seed import sync_codes
from app.core.db import engine
from app.products.aliases import OTHERS, list_aliases, sync_aliases
from app.products.ingredients import (
    is_not_ingredient,
    normalize_name,
    read_ingredients,
    split_ingredients,
)
from app.products.models import IngredientAlias, Product, ProductIngredient
from app.products.read_ingredients import read_all
from app.products.service import save_ingredients

ALIASES = dict(list_aliases())

# (적힌 글자, 나와야 하는 코드, 모름으로 남아야 하는 원료)
CASES = {
    "06-salmon-ad-trap": (
        "계육 62%, 쌀가루 20%, 감자전분 12%, 식물성 글리세린 5%, 로즈마리 추출물 1%",
        {"chicken", "rice", "potato", "vegetable_glycerin", "rosemary"},
        [],
    ),
    "07-ambiguous": (
        "곡물류, 육분, 가금류 분말, 동물성 단백질, 계유, 식물성 단백질류, "
        "비타민 보충제(비타민 A, 비타민 D), 미네랄 보충제(철, 아연)",
        {"chicken", "additive"},
        [
            "곡물류",
            "육분",
            "가금류 분말",
            "동물성 단백질",
            "식물성 단백질류",
            "비타민 보충제(비타민 A, 비타민 D)",
            "미네랄 보충제(철, 아연)",
        ],
    ),
    "t1-canned": (
        "정제수, 육류(닭고기, 쇠고기), 겔화제(구아검, 카라기난 검), 해바라기유",
        {"chicken", "beef", "additive"},
        ["육류(닭고기, 쇠고기)", "겔화제(구아검, 카라기난 검)", "해바라기유"],
    ),
    "t2-chew": (
        "닭고기, 소 힘줄, 칠면조, 글리세린, 전분, 소금",
        {"chicken", "beef", "turkey", "additive"},
        ["글리세린", "전분"],
    ),
    "t3-hydrolyzed": (
        "가수분해단백질(닭), Chicken Fat 5%, 닭 고기",
        {"chicken"},
        ["가수분해단백질(닭)"],
    ),
    "t4-lookalike": ("닭새우, 연어 등, 기타", set(), ["닭새우", "연어 등", "기타"]),
    "t5-see-detail": ("상세페이지 참조", set(), []),
    "t6-empty": ("", set(), []),
}


@pytest.fixture
def db():
    # 저장 함수가 commit해도 바깥 트랜잭션을 되돌리므로 DB에 남지 않는다
    with engine.connect() as connection, connection.begin() as outer:
        with Session(connection, join_transaction_mode="create_savepoint") as session:
            sync_codes(session)
            sync_aliases(session)
            session.commit()
            yield session
        outer.rollback()


def add_product(db: Session, raw_ingredients: str | None, name: str = "간식") -> Product:
    product = Product(
        name=name,
        brand="테스트",
        category="snack",
        price=1000,
        s3_key="products/a.png",
        raw_ingredients=raw_ingredients,
    )
    db.add(product)
    db.commit()
    return product


def saved(db: Session, product: Product) -> list[tuple[str, str | None]]:
    rows = db.scalars(select(ProductIngredient).where(ProductIngredient.product_id == product.id))
    return sorted(((r.raw_name, r.ingredient_code) for r in rows), key=str)


def test_unclear_origin_stays_unknown():
    """무엇으로 만들었는지 이름으로 알 수 없으면 사전에 없어야 "안전"으로 나오지 않는다."""
    unclear = [
        *["가금류", "육분", "동물성단백질", "동물성지방", "가수분해단백질", "식물성단백질", "어분"],
        *["글리세린", "젤라틴", "콜라겐", "콘드로이친", "히알루론산", "레시틴", "전분", "향료"],
        *["혼합곡물", "산양유", "생선살", "비프향", "치즈향", "인산칼슘", "식용색소", "맥주효모"],
    ]
    assert not ALIASES.keys() & {normalize_name(name) for name in unclear}


@pytest.mark.parametrize(("raw", "codes", "unknown"), CASES.values(), ids=CASES.keys())
def test_reads_answers(raw, codes, unknown):
    rows = read_ingredients(raw, ALIASES)
    assert {r.ingredient_code for r in rows if r.ingredient_code} == codes
    assert [r.raw_name for r in rows if r.ingredient_code is None] == unknown


def test_split_matches_frontend():
    # frontend/src/features/catalog/ingredients.test.mjs와 같은 예시
    assert split_ingredients("육류(닭, 오리) 50%, 감자") == ["육류(닭, 오리) 50%", "감자"]
    for raw in ["", "  ", ",", "상세페이지 참조", "원료 별도 표기"]:
        assert split_ingredients(raw) == []
    for raw in ["100%", "국내산"]:
        assert read_ingredients(raw, ALIASES) == [(raw, None)]


def test_split_knows_every_separator_and_bracket():
    assert split_ingredients("닭，소、쌀;밀/감자\n당근") == ["닭", "소", "쌀", "밀", "감자", "당근"]
    raw = "가[나, 다], 라{마(바, 사), 아}, 자（차, 카）"
    assert split_ingredients(raw) == ["가[나, 다]", "라{마(바, 사), 아}", "자（차, 카）"]


@pytest.mark.parametrize("dot", "·ㆍ・")
def test_middle_dot_splits_like_comma(dot):
    # 괄호 밖에서는 원료를, 괄호 안에서는 이름을 나눈다
    assert read_ingredients(f"닭{dot}오리", ALIASES) == [("닭", "chicken"), ("오리", "duck")]
    raw = f"육류(닭{dot}오리)"
    assert read_ingredients(raw, ALIASES) == [(raw, "chicken"), (raw, "duck"), (raw, None)]


def test_ingredient_next_to_notice_is_not_hidden():
    for raw in ["닭고기(상세페이지 참조)", "닭고기, 상세페이지 참조"]:
        assert "chicken" in {r.ingredient_code for r in read_ingredients(raw, ALIASES)}


def test_origin_is_not_an_ingredient():
    raw = "쇠고기 86%[외국산(뉴질랜드, 호주, 미국 등)], 닭고기(정육, 국내산), 오리(원산지:중국산)"
    rows = read_ingredients(raw, ALIASES)
    assert rows[:2] == [(raw.split(", 닭")[0], "beef"), ("닭고기(정육, 국내산)", "chicken")]
    # "원산지"는 사전에 없는 이름이므로 모름으로 남는다
    assert [r.ingredient_code for r in rows[2:]] == ["duck", None]


@pytest.mark.parametrize(
    ("raw", "code"),
    [
        ("국내산 닭고기", "chicken"),
        ("호주산 소고기", "beef"),
        ("미국산 닭고기", "chicken"),
        ("닭고기 국내산", "chicken"),
        ("국내산닭고기 30%", "chicken"),
        ("닭고기 30% 중국산", "chicken"),
        ("뉴질랜드산 양고기", "lamb"),
        # 원산지를 떼도 사전에 없으면 모름
        ("국내산 닭새우", None),
        ("닭새우 국내산", None),
        # 산양(염소)을 양으로 읽지 않는다
        ("뉴질랜드 산양", None),
        ("뉴질랜드산양", None),
        # 가운데 있는 원산지는 떼지 않는다
        ("닭 국내산 고기", None),
    ],
)
def test_origin_next_to_name(raw, code):
    assert read_ingredients(raw, ALIASES) == [(raw, code)]


@pytest.mark.parametrize("origin", ["호주산등", "미국산 등", "국내산 등", "호주산, 미국산 등"])
def test_origin_and_others_is_not_an_ingredient(origin):
    raw = f"소고기({origin})"
    assert read_ingredients(raw, ALIASES) == [(raw, "beef")]


def test_ingredient_and_others_stays_unknown():
    raw = "생선(연어 등)"
    assert read_ingredients("연어 등", ALIASES) == [("연어 등", None)]
    assert read_ingredients(raw, ALIASES) == [(raw, None)]


def test_aliases_are_clean_and_have_one_code():
    pairs = list_aliases()
    assert len(pairs) == len(ALIASES)
    for alias in ALIASES:
        assert alias == normalize_name(alias)
        assert not is_not_ingredient(alias)
    assert normalize_name("Chicken 30%") == "chicken"
    assert normalize_name("닭 고기") == "닭고기"  # 자음과 모음이 나뉜 글자(NFD)


def test_saving_twice_does_not_add_rows(db):
    raw = "육류(닭고기, 쇠고기) 50%, 고구마"
    product = add_product(db, raw)
    save_ingredients(db, product.id)
    save_ingredients(db, product.id)
    assert saved(db, product) == [
        ("고구마", "sweet_potato"),
        ("육류(닭고기, 쇠고기) 50%", "beef"),
        ("육류(닭고기, 쇠고기) 50%", "chicken"),
        ("육류(닭고기, 쇠고기) 50%", None),
    ]
    assert product.raw_ingredients == raw


def test_not_listed_removes_old_rows(db):
    product = add_product(db, "닭고기")
    save_ingredients(db, product.id)
    product.raw_ingredients = "상세페이지 참조"
    db.commit()
    assert save_ingredients(db, product.id) == []
    assert saved(db, product) == []


def test_unknown_code_saves_nothing(db):
    product = add_product(db, "닭고기")
    save_ingredients(db, product.id)
    db.add(IngredientAlias(alias="캥거루", ingredient_code="kangaroo"))
    product.raw_ingredients = "고구마, 캥거루"
    db.commit()
    with pytest.raises(ValueError, match="kangaroo"):
        save_ingredients(db, product.id)
    db.rollback()
    assert saved(db, product) == [("닭고기", "chicken")]  # 예전 줄이 그대로 남는다


def test_empty_dictionary_saves_nothing(db):
    product = add_product(db, "닭고기")
    db.execute(delete(IngredientAlias))
    db.commit()
    with pytest.raises(ValueError, match="사전이 비어"):
        save_ingredients(db, product.id)


def test_aliases_need_codes_and_can_run_twice(db):
    before = len(db.scalars(select(IngredientAlias)).all())
    sync_aliases(db)
    assert len(db.scalars(select(IngredientAlias)).all()) == before
    db.execute(delete(CommonCode).where(CommonCode.code == "chicken"))
    with pytest.raises(ValueError, match="chicken"):
        sync_aliases(db)


def test_same_alias_is_merged(db, monkeypatch):
    # "닭 지방"은 ANIMALS와 BODY_PARTS로 이미 만들어진다
    monkeypatch.setitem(OTHERS, "chicken", [*OTHERS["chicken"], "닭 지방", "닭지방"])
    assert [pair for pair in list_aliases() if pair[0] == "닭지방"] == [("닭지방", "chicken")]
    assert sync_aliases(db) == len(ALIASES)


def test_alias_with_two_codes_saves_nothing(db, monkeypatch):
    db.execute(delete(IngredientAlias))
    monkeypatch.setitem(OTHERS, "duck", [*OTHERS["duck"], "닭 지방"])
    with pytest.raises(ValueError, match=r"닭지방\(chicken, duck\)"):
        sync_aliases(db)
    assert db.scalars(select(IngredientAlias)).all() == []


def test_read_all_error_names_product(db):
    db.add(IngredientAlias(alias="캥거루", ingredient_code="kangaroo"))
    product = add_product(db, "캥거루", name="시험 캥거루 간식")
    with pytest.raises(RuntimeError) as caught:
        read_all(db)
    message = str(caught.value)
    assert "시험 캥거루 간식" in message and str(product.id) in message
    assert "kangaroo" in message  # 원래 에러 내용도 남는다


def test_read_all_reports_counts(db):
    add_product(db, "육류(닭고기, 쇠고기), 고구마", name="시험 간식 1")
    add_product(db, "상세페이지 참조", name="시험 간식 2")
    add_product(db, None, name="시험 간식 3")
    report = [line for line in read_all(db) if line.startswith("시험 간식")]
    assert report == ["시험 간식 1: 원료 2개, 모름 1개", "시험 간식 2: 원료가 적혀 있지 않음"]


def test_reviewed_aliases_are_exact():
    raw = "생닭고기, 돈피, 발아현미, 정제닭기름, 훈연 참치 분말, 양의 간, 연어유"
    assert [r.ingredient_code for r in read_ingredients(raw, ALIASES)] == [
        "chicken",
        "pork",
        "rice",
        "chicken",
        "tuna",
        "lamb",
        "salmon",
    ]
    for name in ["비프향", "가수분해단백질", "생닭고기향", "산양유"]:
        assert read_ingredients(name, ALIASES) == [(name, None)]


def test_wet_food_label_keeps_decimal_points_and_nested_ingredients():
    group = "채소10% (건조감자.당근.완두콩1.8%에서)"
    raw = f"치킨55.0%.현미18.5%(건조현미8%에서){group}.미네랄"
    assert split_ingredients(raw) == ["치킨55.0%", "현미18.5%(건조현미8%에서)", group, "미네랄"]
    assert read_ingredients(group, ALIASES) == [
        (group, "potato"),
        (group, "carrot"),
        (group, "pea"),
        (group, None),
    ]
    assert read_ingredients("건조감자", ALIASES) == [("건조감자", None)]
    assert split_ingredients("이스트0.04%연어유0.3%.비타민A2.500IU. 비타민D3 350IU") == [
        "이스트0.04%",
        "연어유0.3%",
        "비타민A2.500IU",
        "비타민D3 350IU",
    ]
    assert split_ingredients("철15mg아연24mg.구리4mg") == ["철15mg", "아연24mg", "구리4mg"]
    assert split_ingredients("L. casei, 유산균 1.5×10^9") == ["L. casei", "유산균 1.5×10^9"]


def test_processed_ingredient_sources():
    raw = (
        "홍국쌀분말, 가수분해오리, 가수분해 닭고기분, 가수분해닭간, 가수분해닭고기, 가수분해 연어분"
    )
    assert [r.ingredient_code for r in read_ingredients(raw, ALIASES)] == [
        "rice",
        "duck",
        "chicken",
        "chicken",
        "chicken",
        "salmon",
    ]
    for name in ["소비장", "난각분말", "밀싹", "가쓰오부시농축액"]:
        assert read_ingredients(name, ALIASES) == [(name, None)]
