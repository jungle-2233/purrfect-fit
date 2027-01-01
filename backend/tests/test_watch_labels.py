"""AI와 사진 저장소는 부르지 않는다. 정해 둔 답으로 고르기, 저장, 추천까지 본다."""

import asyncio
from datetime import UTC, datetime, timedelta
from uuid import uuid4

import pytest
from pydantic_ai.exceptions import ModelHTTPError, ModelQuotaExceededError
from sqlalchemy import delete, event, select, update

from app.core.ai import AiCallError
from app.core.config import settings
from app.core.images import Image
from app.pets.schemas import Allergy, PetRead
from app.products import label_checks, watch_labels
from app.products.label_photo import LabelText
from app.products.models import IngredientAlias, Product, ProductIngredient, ProductOption
from app.products.service import read_with_saved_aliases, save_label_ingredients
from app.recommendations.policies.product_suitability import evaluate_products
from app.recommendations.ports import build_db_ports, load_visible_products
from app.seller.models import SellerAiInspection

PHOTO = Image(b"\xff\xd8\xffphoto", "jpg")
NOT_LISTED = LabelText(status="not_listed", raw_ingredients=None)
UNREADABLE = LabelText(status="unreadable", raw_ingredients=None)


def read(text):
    return LabelText(status="read", raw_ingredients=text)


def add_product(db, name="바삭 간식", *, raw=None, details=1, category="snack", hours=0, **more):
    product = Product(
        name=name, brand="테스트", category=category, price=1000, s3_key="products/a/main.jpg",
        raw_ingredients=raw,
        description=[{"type": "text", "text": "설명"}]
        + [{"type": "image", "s3_key": f"products/a/{n}.jpg"} for n in range(details)],
        created_at=datetime.now(UTC) - timedelta(hours=hours),
        **more,
    )  # fmt: skip
    db.add(product)
    db.flush()
    db.add(ProductOption(product_id=product.id, name="단일 상품", stock=5, sort_order=0))
    db.flush()
    return product


def check_of(db, product):
    return db.scalar(
        select(SellerAiInspection).where(SellerAiInspection.product_id == product.id)
    )


def rows_of(db, product):
    rows = db.scalars(select(ProductIngredient).where(ProductIngredient.product_id == product.id))
    return {(row.raw_name, row.ingredient_code) for row in rows}


@pytest.fixture(autouse=True)
def empty_shop(db, monkeypatch):
    """내 DB에 있던 상품과 읽은 기록은 뺀다. 테스트가 끝나면 되돌아간다."""
    db.execute(update(Product).values(is_active=False))
    db.execute(delete(SellerAiInspection))
    monkeypatch.setattr(settings, "read_labels_per_day", 10)


@pytest.fixture
def ai(db, monkeypatch):
    """answers를 차례로 답하고, 받은 상품 이름을 seen에 남긴다."""

    class Ai:
        answers, seen, photo = [], [], PHOTO

    ai = Ai()
    ai.answers, ai.seen = [], []

    async def with_db(work, *args):
        return work(db, *args)

    async def read_label(name, photos):
        ai.seen.append((name, len(photos)))
        answer = ai.answers.pop(0)
        if isinstance(answer, Exception):
            raise answer
        return answer

    monkeypatch.setattr(watch_labels, "with_db", with_db)
    monkeypatch.setattr(watch_labels, "load_image", lambda _key: ai.photo)
    monkeypatch.setattr(watch_labels, "read_label", read_label)
    return ai


def step(watcher=None):
    return asyncio.run((watcher or watch_labels.Watcher()).step())


def test_saves_when_two_readings_agree(db, ai):
    product = add_product(db)
    ai.answers = [read("닭고기 60%, 정제소금"), read("닭 고기 60 %, 정제소금")]
    assert step() == 0
    assert ai.seen == [("바삭 간식", 2)] * 2  # 대표 사진과 상세 사진을 함께 읽는다
    assert product.raw_ingredients == "닭고기 60%, 정제소금"
    assert rows_of(db, product) == {("닭고기 60%", "chicken"), ("정제소금", None)}
    assert check_of(db, product).status == "approved"
    assert step() == watch_labels.EVERY_SECONDS  # 다시 읽지 않는다


@pytest.mark.parametrize(
    ("name", "answers", "reason"),
    [
        ("간식", [read("닭고기, 소"), read("소")], "두 번 읽은 원료가 달라요"),
        ("간식", [read("닭고기"), UNREADABLE], "끝까지 읽지 못했어요"),
        ("간식", [read("닭고기"), NOT_LISTED], "끝까지 읽지 못했어요"),
        ("간식", [UNREADABLE], "끝까지 읽지 못했어요"),
        ("간식", [NOT_LISTED], "원료 목록이 없어요"),
        ("간식", [read("상세페이지 참조")] * 2, "이름이 적혀 있지 않아요"),
        ("치킨 간식", [read("소")] * 2, "상품 이름에 있는 원료"),
        ("간식", [AiCallError("validation_error", "답이 이상함")], "읽지 못했어요"),
    ],
)
def test_unsure_reading_is_left_for_a_person(db, ai, name, answers, reason):
    product = add_product(db, name)
    ai.answers = list(answers)
    assert step() == 0
    assert not ai.answers
    assert product.raw_ingredients is None
    assert not rows_of(db, product)
    check = check_of(db, product)
    assert check.status == "pending"
    assert reason in check.evidence_summary
    assert step() == watch_labels.EVERY_SECONDS  # 같은 상품에 AI를 또 쓰지 않는다
    assert any(str(product.id) in line for line in label_checks.list_checks(db))


def test_written_ingredients_need_no_ai(db, ai, monkeypatch):
    monkeypatch.setattr(settings, "read_labels_per_day", 1)
    add_check(db, add_product(db, category="clothes"))  # 오늘 한도를 다 썼어도 저장한다
    product = add_product(db, raw="닭고기, 소", details=0)
    assert step() == 0
    assert rows_of(db, product) == {("닭고기", "chicken"), ("소", "beef")}
    assert not ai.seen


def add_check(db, product, *, hours=0):
    label_checks.save_needs_check(db, product.id, "시험", None)
    check = check_of(db, product)
    check.created_at = datetime.now(UTC) - timedelta(hours=hours)
    db.flush()


def test_picks_newest_edible_product_with_detail_photos(db):
    old = add_product(db, hours=2)
    new = add_product(db, hours=1, category="food")
    add_product(db, category="clothes")
    add_product(db, details=0)
    add_product(db, is_active=False)
    assert label_checks.next_label(db, [], 10).product_id == new.id
    assert label_checks.next_label(db, [new.id], 10).product_id == old.id
    assert label_checks.next_label(db, [new.id, old.id], 10) is None


def test_example_product_is_not_read(db, monkeypatch):
    product = add_product(db)
    monkeypatch.setattr(label_checks, "example_product_ids", lambda: {product.id})
    assert label_checks.next_label(db, [], 10) is None


def test_daily_limit_counts_the_last_24_hours(db):
    add_product(db)
    done = add_product(db)
    add_check(db, done)
    assert label_checks.next_label(db, [], 1) is None
    assert label_checks.next_label(db, [], 2) is not None
    check_of(db, done).created_at = datetime.now(UTC) - timedelta(hours=25)
    db.flush()
    assert label_checks.next_label(db, [], 1) is not None


@pytest.fixture
def loaded(db):
    """DB에서 불러온 상품의 이름"""
    names = []

    def remember(product, _context):
        names.append(product.name)

    event.listen(Product, "load", remember)
    yield names
    event.remove(Product, "load", remember)


def test_daily_limit_does_not_load_photo_only_products(db, loaded):
    for n in range(3):
        add_product(db, f"사진 간식 {n}")
    written = add_product(db, "글자 간식", raw="소", details=0, hours=1)
    add_product(db, "안내 간식", raw="상세페이지 참조")
    written_id = written.id
    db.expunge_all()
    assert label_checks.next_label(db, [], 0).product_id == written_id
    assert sorted(loaded) == ["글자 간식", "안내 간식"]
    db.expunge_all()
    loaded.clear()
    assert label_checks.next_label(db, [written_id], 0) is None
    assert loaded == ["안내 간식"]


def test_loads_only_a_few_products_at_once(db, loaded, monkeypatch):
    monkeypatch.setattr(label_checks, "READ_AT_ONCE", 2)
    ids = [add_product(db, f"간식 {n}", hours=n).id for n in range(5)]
    add_product(db, "안내 간식", raw="상세페이지 참조", details=0)  # 읽을 것이 없어 지나간다
    db.expunge_all()
    assert label_checks.next_label(db, [], 10).product_id == ids[0]
    assert len(loaded) == 2
    db.expunge_all()
    assert label_checks.next_label(db, ids[:3], 10).product_id == ids[3]  # 다음 묶음에서도 찾는다


@pytest.mark.parametrize(
    ("name", "codes"),
    [
        ("오리지널 소프트 영양 간식", set()),
        ("오리 간식", {"duck"}),
        ("닭 간식", {"chicken"}),
        ("양고기 간식", {"lamb"}),
    ],
)
def test_ingredients_in_the_name(db, name, codes):
    for alias, code in {"오리": "duck", "양": "lamb", "양고기": "lamb"}.items():
        db.merge(IngredientAlias(alias=alias, ingredient_code=code))
    add_product(db, name)
    assert label_checks.next_label(db, [], 10).named_codes == codes


def test_empty_dictionary_stops_before_ai(db, ai):
    add_product(db)
    db.execute(delete(IngredientAlias))
    assert step() == watch_labels.REST_SECONDS
    assert not ai.seen


def rate_limited(kind=None):
    error = AiCallError("rate_limited", "HTTP 429")
    error.__cause__ = (
        ModelHTTPError.for_category(kind, status_code=429, model_name="gemini")
        if kind
        else ModelHTTPError(status_code=429, model_name="gemini")
    )
    return error


def test_waits_longer_each_time_ai_is_blocked(db, ai):
    product = add_product(db)
    ai.answers = [rate_limited(), rate_limited(), rate_limited(ModelQuotaExceededError)]
    watcher = watch_labels.Watcher()
    rests = [step(watcher) for _ in range(3)]
    assert rests == [60, 120, watch_labels.LONGEST_REST]
    assert check_of(db, product) is None  # 상품 탓이 아니므로 나중에 다시 읽는다
    ai.answers = [read("소")] * 2
    assert step(watcher) == 0
    assert product.raw_ingredients == "소"


def test_slow_product_does_not_block_others(db, ai):
    slow, other = add_product(db, "느린 간식"), add_product(db, "다른 간식", hours=1)
    ai.answers = [AiCallError("timeout", "90s"), read("소"), read("소")]
    watcher = watch_labels.Watcher()

    async def two_steps():
        return [await watcher.step(), await watcher.step()]

    assert asyncio.run(two_steps()) == [60, 0]
    assert slow.raw_ingredients is None
    assert other.raw_ingredients == "소"


def test_missing_or_big_photos_never_reach_ai(db, ai):
    product = add_product(db)
    ai.photo = None  # 아직 올라오는 중
    assert step() == 0
    assert check_of(db, product) is None
    ai.photo = Image(b"\xff\xd8\xff" + bytes(watch_labels.MAX_PHOTO_BYTES), "jpg")
    step()
    assert "너무 커서" in check_of(db, product).evidence_summary
    assert not ai.seen


def test_keeps_ingredients_written_meanwhile(db):
    product = add_product(db, raw="소")
    rows = read_with_saved_aliases(db, "닭고기")
    assert not label_checks.save_read(db, product.id, "닭고기", rows)
    assert product.raw_ingredients == "소"
    assert check_of(db, product) is None


def test_saving_by_hand_closes_the_check(db):
    product = add_product(db)
    add_check(db, product)
    save_label_ingredients(db, product.id, "소", read_with_saved_aliases(db, "소"))
    db.expire_all()
    check = check_of(db, product)
    assert (check.status, check.applied_value) == ("modified", "소")
    assert not label_checks.list_checks(db)


def test_read_again(db):
    product = add_product(db)
    assert not label_checks.read_again(db, product.id)
    add_check(db, product)
    assert label_checks.next_label(db, [], 10) is None
    assert label_checks.read_again(db, product.id)
    assert label_checks.next_label(db, [], 10).product_id == product.id


def test_allergic_dog_gets_only_safe_products(db, ai):
    """등록만 하면 원료를 읽고, 닭 알레르기 강아지의 추천이 달라진다."""
    chicken, beef, unknown = (
        add_product(db, name) for name in ("가 간식", "나 간식", "다 간식")
    )
    texts = {"가 간식": "닭고기 60%, 소", "나 간식": "소 100%", "다 간식": "소, 가금류"}
    pet = PetRead.model_construct(
        pet_id=uuid4(), allergy_status="has", allergies=[Allergy(code="chicken", name="닭")],
        preferences=None,
    )  # fmt: skip

    def buckets():
        result = evaluate_products(
            products=load_visible_products(db, category="snack"),
            pet=pet,
            ports=build_db_ports(db, uuid4()),
            use_profile_preferences=False,
        )
        return [
            {item.product_id for item in bucket}
            for bucket in (result.recommended, result.needs_check, result.excluded)
        ]

    assert buckets() == [set(), {chicken.id, beef.id, unknown.id}, set()]

    async def answer(name, _photos):
        return read(texts[name])

    with pytest.MonkeyPatch.context() as patch:
        patch.setattr(watch_labels, "read_label", answer)
        while step() == 0:
            pass
    assert buckets() == [{beef.id}, {unknown.id}, {chicken.id}]
