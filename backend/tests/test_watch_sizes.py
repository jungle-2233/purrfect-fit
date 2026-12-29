"""AI와 사진 저장소는 부르지 않는다. 정해 둔 답으로 고르기, 저장, 추천, 3D 옷 차례까지 본다."""

import asyncio
import json
from datetime import UTC, datetime, timedelta
from uuid import uuid4

import pytest
from pydantic_ai.messages import BinaryContent, ModelResponse, ToolCallPart
from pydantic_ai.models.function import FunctionModel
from sqlalchemy import delete, select, update

from app.core.ai import AiCallError
from app.core.config import settings
from app.core.images import Image
from app.pets.schemas import PetRead
from app.product_models import service as models
from app.product_models.maker import CannotMakeError
from app.products import measure_sizes, size_checks, size_photo, watch_sizes
from app.products.models import Product, ProductOption, ProductSize
from app.products.service import get_product
from app.products.size_photo import Area, FoundTable, ReadRow, ReadTable, read_size_table
from app.products.size_table import (
    SizeTableError,
    read_cell,
    says_garment,
    size_in_option,
    size_name,
)
from app.products.watch_labels import EVERY_SECONDS
from app.seller.models import SellerAiInspection
from app.size_verdicts.service import judge_product

PHOTO = Image(b"\xff\xd8\xffphoto", "jpg")
S, M, L = ("S", "22", "34", "24"), ("M", "26", "39", "26"), ("L", "30", "44", "32")


FOUND = FoundTable(status="found", areas=[Area(photo=1, top=100, bottom=300)])


def table(*rows, notes=("제품 실측 사이즈입니다.",), status="read"):
    """줄은 (사이즈, 목, 가슴, 등)이나 (사이즈, 목, 가슴, 등, 줄의 이름)"""
    return ReadTable(
        status=status, notes=list(notes),
        rows=[
            ReadRow(
                size=size, neck=neck, chest=chest, back=back,
                line=line[0] if line else None, neck_flat=None, chest_flat=None,
            )
            for size, neck, chest, back, *line in rows
        ],
    )  # fmt: skip


def add_product(db, name="체리 가디건", options=("S", "M", "L"), *, details=1, hours=0, **more):
    product = Product(
        name=name, brand="테스트", price=1000, s3_key="products/a/main.jpg",
        description=[{"type": "text", "text": "설명"}]
        + [{"type": "image", "s3_key": f"products/a/{n}.jpg"} for n in range(details)],
        created_at=datetime.now(UTC) - timedelta(hours=hours),
        **{"category": "clothes"} | more,
    )  # fmt: skip
    db.add(product)
    db.flush()
    for number, option in enumerate(options):
        db.add(
            ProductOption(
                product_id=product.id, name=option, stock=5, extra_price=100, sort_order=number
            )
        )
    db.flush()
    return product


def check_of(db, product):
    return db.scalar(select(SellerAiInspection).where(SellerAiInspection.product_id == product.id))


def sizes_of(db, product):
    mine = select(ProductSize).where(ProductSize.product_id == product.id)
    rows = db.scalars(mine.order_by(ProductSize.sort_order))
    return {row.size_label: row for row in rows}


@pytest.fixture(autouse=True)
def empty_shop(db, monkeypatch):
    """내 DB에 있던 상품과 읽은 기록은 뺀다. 테스트가 끝나면 되돌아간다."""
    db.execute(update(Product).values(is_active=False))
    db.execute(delete(SellerAiInspection))
    monkeypatch.setattr(settings, "read_sizes_per_day", 10)


@pytest.fixture
def ai(db, monkeypatch):
    """answers를 차례로 답하고, 받은 상품 이름과 사진 수를 seen에 남긴다."""

    class Ai:
        photo, found, is_maker_on = PHOTO, FOUND, True

        def __init__(self):
            self.answers, self.seen = [], []

    ai = Ai()

    async def with_db(work, *args):
        return work(db, *args)

    async def read(name, photos):
        ai.seen.append((name, len(photos)))
        answer = ai.answers.pop(0)
        if isinstance(answer, Exception):
            raise answer
        return answer

    async def find(name, photos):
        ai.seen.append((name, len(photos)))
        return ai.found

    async def ask_maker(path, body):
        assert path == "/enlarge"
        if not ai.is_maker_on:
            raise CannotMakeError("maker_off")
        return {"photos": [body["photo"]]}

    async def is_maker_ready():
        return ai.is_maker_on

    monkeypatch.setattr(watch_sizes, "find_size_table", find)
    monkeypatch.setattr(size_photo, "ask_maker", ask_maker)
    monkeypatch.setattr(watch_sizes, "is_maker_ready", is_maker_ready)
    monkeypatch.setattr(watch_sizes, "with_db", with_db)
    monkeypatch.setattr(watch_sizes, "load_image", lambda _key: ai.photo)
    monkeypatch.setattr(watch_sizes, "read_size_table", read)
    return ai


def step():
    return asyncio.run(watch_sizes.SizeWatcher().step())


def test_registering_is_enough_for_sizes_verdict_and_3d(db, ai):
    """등록만 하면 사이즈를 읽고, 옵션과 이어지고, 추천이 나오고, 3D 옷을 만들 차례가 된다."""
    product = add_product(db, options=("[품절] 핑크 S", "핑크 M", "블루 M", "블루 L"))
    assert models.next_product(db) is None
    ai.answers = [table(S, M, L)] * 2
    assert step() == 0
    # 대표 사진과 상세 사진에서 표를 찾고, 잘라 키운 한 장을 두 번 읽는다
    assert ai.seen == [("체리 가디건", 2)] + [("체리 가디건", 1)] * 2
    sizes = sizes_of(db, product)
    assert [(s.neck_cm, s.chest_cm, s.back_cm) for s in sizes.values()] == [
        (22, 34, 24), (26, 39, 26), (30, 44, 32),
    ]  # fmt: skip
    options = db.scalars(select(ProductOption).where(ProductOption.product_id == product.id)).all()
    assert {o.name: o.size_id for o in options} == {
        "[품절] 핑크 S": sizes["S"].id, "핑크 M": sizes["M"].id,
        "블루 M": sizes["M"].id, "블루 L": sizes["L"].id,
    }  # fmt: skip
    assert {(o.stock, o.extra_price) for o in options} == {(5, 100)}
    assert check_of(db, product).status == "approved"

    pet = PetRead.model_construct(pet_id=uuid4(), neck_cm=24, chest_cm=36, back_cm=25)
    verdict = judge_product(pet, get_product(db, product.id))
    assert (verdict.verdict, verdict.recommended_size_id) == ("fit", sizes["M"].id)
    assert models.next_product(db) == product.id
    assert step() == EVERY_SECONDS  # 다시 읽지 않는다


@pytest.mark.parametrize(
    ("answers", "reason"),
    [
        ([table(S, M, L), table(S, M, ("L", "30", "45", "32"))], "달라요. L: 목 30, 가슴 44"),
        ([table(S, M, L), table(S, M)], "두 번 읽은 표가 달라요"),
        ([table(S, M, L), table(status="unreadable")], "끝까지 읽지 못했어요"),
        ([table(status="not_listed")], "끝까지 읽지 못했어요"),
        ([table(S, ("M", "26", "31", "26"), L)] * 2, "작아지는 치수"),
        ([table(L, M, S)] * 2, "작아지는 치수"),
        ([table(S, ("S", "26", "39", "26"))], "같은 사이즈가 두 번"),
        ([table(("S", "24", "18", "36"))] * 2, "등길이보다 너무 작음"),
        ([table(("S", "25~30", None, None))] * 2, "저장할 수 있는 사이즈가 없어요"),
        ([table(("10호", "22", "34", "24"))] * 2, "저장할 수 있는 사이즈가 없어요"),
        ([table(("S", "22", "약 34", "24"))], "숫자가 아닌 칸"),
        ([AiCallError("validation_error", "답이 이상함")], "읽지 못했어요"),
    ],
)  # fmt: skip
def test_unsure_table_is_left_for_a_person(db, ai, answers, reason):
    product = add_product(db)
    ai.answers = list(answers)
    assert step() == 0
    assert not ai.answers
    assert not sizes_of(db, product)
    assert product.size_measure_type is None
    check = check_of(db, product)
    assert check.status == "pending"
    assert reason in check.evidence_summary
    assert models.next_product(db) is None
    assert step() == EVERY_SECONDS  # 같은 상품에 AI를 또 쓰지 않는다
    assert any(str(product.id) in line for line in size_checks.list_checks(db, "pending"))


def test_typo_leaves_out_only_that_size(db, ai):
    """가게 표의 2XL 등길이가 330으로 적힌 실제 상품이 있다."""
    product = add_product(db, options=("S", "M", "2XL", "3XL"))
    ai.answers = [table(S, M, L, ("2XL", "32", "54", "330"))] * 2
    step()
    assert list(sizes_of(db, product)) == ["S", "M"]  # 팔지 않는 L도 넣지 않는다
    summary = check_of(db, product).evidence_summary
    assert "2XL: 치수가 이상함(back)" in summary
    assert "3XL: 표에 없음" in summary
    sized = select(ProductOption.size_id).where(ProductOption.product_id == product.id)
    linked = db.scalars(sized.order_by(ProductOption.sort_order)).all()
    assert [size_id is not None for size_id in linked] == [True, True, False, False]


@pytest.mark.parametrize(
    ("status", "areas", "reason"),
    [
        ("not_listed", [], "사이즈표가 없어요"),
        ("not_clothes", [], "몸통에 입는 옷이 아니에요"),
        ("found", [Area(photo=3, top=0, bottom=9)], "자리를 찾지 못했어요"),
        ("found", [Area(photo=1, top=9, bottom=9)], "자리를 찾지 못했어요"),
    ],
)
def test_table_that_is_not_found(db, ai, status, areas, reason):
    product = add_product(db)
    ai.found = FoundTable(status=status, areas=areas)
    assert step() == 0
    assert reason in check_of(db, product).evidence_summary


@pytest.mark.parametrize(
    ("notes", "kind", "chest"),
    [
        (["제품 실측 사이즈입니다."], "garment", (None, 35.3)),  # 오차 범위에서는 작은 값만
        (["가슴둘레를 확인해 주세요."], None, (35.3, 37.3)),
        ([], None, (35.3, 37.3)),
    ],
)
def test_ranges_follow_what_was_measured(db, ai, notes, kind, chest):
    product = add_product(db, options=("S",))
    ai.answers = [table(("S", "24", "35.3 - 37.3cm", "24"), notes=notes)] * 2
    step()
    size = sizes_of(db, product)["S"]
    assert (size.chest_min_cm, size.chest_cm) == chest
    assert product.size_measure_type == kind


@pytest.mark.parametrize(
    ("note", "is_garment"),
    [
        ("제품 사이즈는 평평한 바닥에 단면을 측정하므로\n±1~3cm 오차가 발생 할 수 있습니다.", True),
        ("위 표는 권장 사이즈가 아닌, 제품의 실측 치수입니다.", True),
        ("실측 사이즈로 재는 방법에 따라 1~3cm 오차가 있을 수 있습니다.", True),
        ("평소 착용 중인 의류의 실측 사이즈를 상세페이지의 표와 비교해 주세요.", False),
        ("반드시 등길이, 목둘레, 가슴둘레를 실측 후 구매해 주세요.", False),
        ("상품마다 사이즈 치수가 상이하므로 반드시 사이즈 표를 참고해주세요.", False),
        ("우리 아이 실측 사이즈로 골라 주세요.", False),
        ("모델의 실측 사이즈입니다.", False),
        ("제품 실측 사이즈가 아닌 권장 사이즈입니다.", False),
        ("제품 실측 치수가 아니라 권장 치수예요.", False),
        ("위 표는 제품 실측 사이즈가\n아닌 권장 사이즈입니다.", False),
        ("표의 숫자는 제품 실측 사이즈와 다를 수 있습니다.", False),
        ("단면 기준이 아닙니다.", False),
        ("특수 횡단면 구조를 가지고 있어 땀을 빠르게 흡수합니다.", False),
    ],
)
def test_only_words_about_clothes_mean_garment(note, is_garment):
    assert says_garment([note]) is is_garment


def test_two_lines_for_one_size(db, ai):
    """한 사이즈에 옷 치수와 추천 치수가 두 줄이면 옷 치수를 쓴다."""
    product = add_product(db, options=("S", "M"))
    rows = [
        ("S", "24-26", "35-37", "25-27", "의류"), ("S", "22-24", "32-34", "24-26", "추천"),
        ("M", "27-29", "40-42", "28-30", "의류"), ("M", "25-27", "37-39", "27-29", "추천"),
    ]  # fmt: skip
    ai.answers = [table(*rows, notes=[])] * 2
    step()
    sizes = sizes_of(db, product)
    assert [(s.neck_cm, s.chest_cm, s.back_cm) for s in sizes.values()] == [
        (24, 35, 25), (27, 40, 28),
    ]  # fmt: skip
    assert product.size_measure_type == "garment"
    with pytest.raises(SizeTableError):
        table(*rows[:3], (*rows[3][:4], "의류")).numbers()
    with pytest.raises(SizeTableError):
        table(*(row[:4] for row in rows)).numbers()


def test_never_recommends_when_what_was_measured_is_unsure(db, ai):
    product = add_product(db)
    ai.answers = [table(S, M, L), table(S, M, L, notes=[])]
    step()
    assert len(sizes_of(db, product)) == 3
    assert product.size_measure_type is None
    pet = PetRead.model_construct(pet_id=uuid4(), neck_cm=24, chest_cm=36, back_cm=25)
    assert judge_product(pet, get_product(db, product.id)).verdict == "unknown"
    assert models.next_product(db) == product.id  # 3D 옷은 만든다


@pytest.mark.parametrize("notes", [["제품 실측 사이즈입니다."], []])
def test_different_written_kind_is_left_for_a_person(db, ai, notes):
    """사람이 적어 둔 기준과 다르면 저장하지 않는다. 기록이 남아 다시 읽지 않고 한도에도 잡힌다."""
    product = add_product(db, size_measure_type="body")
    ai.answers = [table(S, M, L, notes=notes)] * 2
    assert step() == 0
    assert not sizes_of(db, product)
    assert product.size_measure_type == "body"
    check = check_of(db, product)
    assert check.status == "pending"
    assert "기준이 달라요" in check.evidence_summary
    assert "L: 목 30, 가슴 44, 등 32" in check.proposed_value
    assert step() == EVERY_SECONDS
    add_product(db)
    assert size_checks.next_unsized(db, [], 1) is None


def flat(chest_flat):
    row = ReadRow(
        size="s", line=None, neck=None, chest=None, back="23", neck_flat="11",
        chest_flat=chest_flat,
    )  # fmt: skip
    return ReadTable(status="read", rows=[row], notes=[])


def test_flat_width_is_doubled_and_means_garment():
    (row,), kind = flat("16").numbers()
    assert (row.label, row.neck, row.chest, kind) == ("S", (None, 22), (None, 32), "garment")
    with pytest.raises(SizeTableError):  # 둘레를 폭으로 잘못 읽었다
        flat("32").numbers()


def test_picks_newest_unsized_clothes_with_photos(db):
    old, new = add_product(db, hours=2), add_product(db, hours=1)
    add_product(db, category="snack")
    add_product(db, details=0)
    add_product(db, options=("1개",))  # 모자나 케이프
    add_product(db, is_active=False)
    sized = add_product(db)
    db.add(ProductSize(product_id=sized.id, size_label="S", sort_order=0))
    db.flush()
    assert size_checks.next_unsized(db, [], 10).product_id == new.id
    assert size_checks.next_unsized(db, [new.id], 10).product_id == old.id
    assert size_checks.next_unsized(db, [new.id, old.id], 10) is None


def test_daily_limit_and_read_again(db):
    product, done = add_product(db), add_product(db, hours=1)
    size_checks.save_needs_check(db, product.id, "시험", None)
    assert size_checks.next_unsized(db, [], 1) is None
    assert size_checks.next_unsized(db, [], 2).product_id == done.id
    assert size_checks.read_again(db, product.id)
    assert not size_checks.read_again(db, product.id)
    assert size_checks.next_unsized(db, [], 1).product_id == product.id


def test_keeps_sizes_written_meanwhile_and_undo(db, ai):
    product = add_product(db)
    ai.answers = [table(S, M, L)] * 2
    step()
    before = {label: row.id for label, row in sizes_of(db, product).items()}
    outcome_table = asyncio.run(_read_again(ai, product))
    assert size_checks.save_table(db, product.id, outcome_table, []) == "has_sizes"
    assert check_of(db, product).status == "approved"
    assert {label: row.id for label, row in sizes_of(db, product).items()} == before

    assert size_checks.undo(db, product.id)
    db.expire_all()
    assert not sizes_of(db, product)
    assert product.size_measure_type is None
    assert check_of(db, product).status == "pending"
    assert size_checks.next_unsized(db, [], 10) is None  # 지운 값을 바로 또 넣지 않는다
    assert not size_checks.undo(db, product.id)


async def _read_again(ai, product):
    ai.answers = [table(S, M)] * 2
    return (await watch_sizes.read_twice(product.name, [PHOTO], {"S", "M"})).table


def test_blocked_ai_is_not_the_products_fault(db, ai):
    product = add_product(db)
    ai.answers = [AiCallError("rate_limited", "HTTP 429")]
    assert step() == 60
    assert check_of(db, product) is None
    ai.is_maker_on = False
    assert step() == 60
    assert check_of(db, product) is None
    ai.is_maker_on, ai.photo = True, None  # 사진이 아직 올라오는 중
    assert step() == 0
    assert check_of(db, product) is None


@pytest.mark.parametrize(
    ("name", "size"),
    [
        ("[품절] 핑크 2XL", "2XL"), ("크림 / XXL", "2XL"), ("S (813150146)", "S"), ("sm", "SM"),
        ("브라운", None), ("1개", None), ("S / M", None), ("Small", "S"),
    ],
)  # fmt: skip
def test_size_in_option(name, size):
    assert size_in_option(name) == size


def test_cells():
    assert size_name(" xxxl ") == "3XL"
    assert size_name("4XL(퍼플그레이)") == "4XL"
    assert read_cell("28～32") == read_cell("28cm~32cm") == (28, 32)
    assert read_cell("30 cm") == (None, 30)
    assert read_cell("34cm (카라 제외)") == (None, 34)
    assert read_cell("28 (±2)") == (None, 28)
    assert read_cell("-") == (None, None)
    with pytest.raises(SizeTableError):
        read_cell("32~28")


@pytest.fixture
def fake_model(monkeypatch):
    """정해 둔 답을 차례로 돌려주는 가짜 AI. 받은 메시지를 돌려준다."""
    answers, seen = [], []

    def reply(messages, info):
        seen.append(messages)
        answer = answers.pop(0).model_dump()
        return ModelResponse([ToolCallPart(info.output_tools[0].name, answer)])

    monkeypatch.setattr(size_photo, "resolve_photo_model", lambda: (FunctionModel(reply), "fake"))
    return answers, seen


def test_sends_name_and_photos_and_asks_again(fake_model):
    answers, seen = fake_model
    answers += [table(status="read"), table(S)]  # 첫 답은 읽었다면서 표가 비었다
    read = asyncio.run(read_size_table("체리 가디건", [PHOTO, PHOTO]))
    assert [row.size for row in read.rows] == ["S"]
    content = seen[0][0].parts[0].content
    assert content[0] == "상품 이름: 체리 가디건"
    assert content[1::2] == ["사진 1", "사진 2"]
    assert sum(isinstance(part, BinaryContent) for part in content) == 2
    assert len(seen) == 2


def test_measure_tells_right_wrong_and_unsaved(fake_model, monkeypatch, tmp_path, capsys):
    async def is_maker_ready():
        return True

    async def enlarge(photos, _areas):
        return photos

    monkeypatch.setattr(measure_sizes, "is_maker_ready", is_maker_ready)
    monkeypatch.setattr(watch_sizes, "enlarge", enlarge)
    rows = [{"size": size, "neck": 22, "chest": 34, "back": 24} for size in "SM"]
    (tmp_path / "a.jpg").write_bytes(PHOTO.data)
    small, big = ("S", "22", "34", "24"), ("M", "22", "34", "24")
    right = table(small, big)
    wrong = table(small, ("M", "22", "35", "24"))
    unknown = table(small, big, notes=[])
    asked = [
        ("garment", right, right), ("garment", wrong, wrong), (None, right, wrong),
        (None, unknown, unknown), (None, right, right), ("garment", unknown, unknown),
        ("garment", table(small), table(small)),
    ]  # fmt: skip
    for number, (measure, *answers) in enumerate(asked):
        answer = {"name": "옷", "photos": ["a.jpg"], "sizes": rows, "measure": measure}
        (tmp_path / f"{number}.json").write_text(json.dumps(answer), encoding="utf-8")
        fake_model[0].extend([FOUND, *answers])
    asyncio.run(measure_sizes._main(tmp_path, None))
    out = capsys.readouterr().out
    assert "맞게 저장 3(그중 기준을 놓친 옷 1), 일부만 저장 1, 확인으로 넘김 1, 막힘 0" in out
    assert "틀린 채 저장될 옷: 2" in out
