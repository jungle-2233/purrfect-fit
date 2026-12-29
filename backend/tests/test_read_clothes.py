"""진짜 AI는 부르지 않는다. 답을 걸러 내고 잘못된 답을 다시 묻는지만 본다."""

import asyncio
import io
import json
from urllib.error import HTTPError, URLError

import pytest
from pydantic_ai import models
from pydantic_ai.messages import ModelResponse, ToolCallPart
from pydantic_ai.models.function import FunctionModel

from app.core.ai import AiCallError
from app.core.config import settings
from app.core.images import Image
from app.product_models import maker, measure, read_clothes

models.ALLOW_MODEL_REQUESTS = False

PHOTO = Image(b"\xff\xd8\xffphoto", "jpg")
BACK = {
    "neck_left": [300, 100],
    "neck_middle": [500, 120],
    "neck_right": [700, 100],
    "hem_left": [250, 900],
    "hem_middle": [500, 920],
    "hem_right": [750, 900],
}
BODY = [240, 90, 760, 930]  # [왼쪽, 위, 오른쪽, 아래]
DETAILS = {
    **dict.fromkeys(("worn", "sleeves", "legs", "strappy", "fluffy"), False),
    **dict.fromkeys(("collarFluffy", "hoodFluffy", "hoodFurRim", "insideFluffy"), False),
    **dict.fromkeys(("collar", "hood", "hoodEars", "skirt", "quilt"), "none"),
    **{"kind": "tee", "trims": [], "thickMm": 1.5},
}


def places(points=BACK, boxes=(("body", BODY),), turn=True):
    """AI의 답. turn이면 부탁한 대로 [y, x] 순서"""
    boxes = [
        (name, [y0, x0, y1, x1] if turn else [x0, y0, x1, y1]) for name, (x0, y0, x1, y1) in boxes
    ]
    return {
        "points": [
            {"label": name, "point": spot[::-1] if turn else spot} for name, spot in points.items()
        ],
        "boxes": [{"label": name, "box_2d": box} for name, box in boxes],
    }


@pytest.fixture
def ai(monkeypatch):
    """answers에 넣은 답을 차례로 돌려준다. 부품을 묻는 질문에는 늘 같은 답을 한다.

    사진이 여러 장이면 동시에 물어서 묻는 차례가 그때그때 다르다. 그때는 (쪽, 답)으로 넣는다.
    튀어나온 부품의 답은 (쪽, {"parts": […]})로 넣고, 안 넣으면 없다고 답한다.
    """
    answers = []

    def next_raised(info):
        for at, answer in enumerate(answers):
            if isinstance(answer, tuple) and "parts" in answer[1]:
                if info.instructions == read_clothes.RAISED[answer[0]].strip():
                    del answers[at]
                    return answer[1]
        return {"parts": []}

    def next_answer(info):
        for at, answer in enumerate(answers):
            side, told = answer if isinstance(answer, tuple) else (None, answer)
            if "parts" in told:
                continue
            if side is None or info.instructions == read_clothes.PLACES[side].strip():
                del answers[at]
                return told
        raise AssertionError("넣어 둔 답보다 많이 물었다")

    def reply(_messages, info):
        tool = info.output_tools[0]
        asked = tool.parameters_json_schema["properties"]
        if "kind" in asked:
            answer = DETAILS
        else:
            answer = next_raised(info) if "parts" in asked else next_answer(info)
        return ModelResponse(parts=[ToolCallPart(tool.name, answer)])

    model = FunctionModel(reply)
    monkeypatch.setattr(read_clothes, "resolve_photo_model", lambda: (model, "fake"))
    # 실패해도 기다렸다가 다시 부르지 않는다. 그 일은 patience의 테스트에서 본다
    monkeypatch.setattr(read_clothes, "patiently", lambda ask, _purpose: ask())
    return answers


def color(name, back=None, belly=None, side=None):
    return {"name": name, "back": back, "belly": belly, "side": side}


def test_pick_drops_wrong_numbers_and_puts_the_best_first(ai):
    ai.append(
        {
            "colors": [
                color("옆모습", side=5),
                color("등만", back=2),
                color("없는 번호", back=9),
                color("둘 다", back=0, belly=1, side=5),
                color("같은 사진", back=0),
            ]
        }
    )
    picked = asyncio.run(read_clothes.pick_photos("티", PHOTO, 6))
    assert [(c.name, c.back, c.belly, c.side) for c in picked] == [
        ("둘 다", 0, 1, 5),
        ("등만", 2, None, None),
        ("옆모습", None, None, 5),
    ]


@pytest.mark.parametrize("turn", [True, False])
def test_places_are_read_in_either_order(ai, turn):
    ai.append(places(turn=turn))
    reading = asyncio.run(read_clothes.read_photos({"back": PHOTO}))
    assert reading.back.points == BACK
    assert [(part.label, part.box) for part in reading.back.boxes] == [("body", BODY)]
    assert (reading.belly, reading.side, reading.details.kind) == (None, None, "tee")


def test_left_and_right_of_the_dog_are_swapped_back():
    mirrored = {
        name.replace("left", "?").replace("right", "left").replace("?", "right"): spot
        for name, spot in BACK.items()
    }
    sleeve = [100, 200, 240, 400]
    answer = places(mirrored, [("body", BODY), ("sleeve_right", sleeve)])
    marks = read_clothes.to_marks(read_clothes.Places.model_validate(answer), "back")
    assert marks.points == BACK
    assert marks.boxes[1].model_dump() == {"label": "sleeve_left", "box": sleeve}


def test_broken_places_are_dropped():
    answer = places(BACK | {"ring": [500, 1200]}, [("body", BODY), ("patch", [500, 400, 500, 450])])
    answer["points"].append({"label": "side_left", "point": [500]})
    marks = read_clothes.to_marks(read_clothes.Places.model_validate(answer), "back")
    assert marks.points == BACK
    assert [part.label for part in marks.boxes] == ["body"]


def test_missing_or_upside_down_points_are_asked_again(ai):
    upside_down = {name: [x, 1000 - y] for name, (x, y) in BACK.items()}
    for wrong in ({"neck_left": [300, 100]}, upside_down):
        ai += [places(wrong), places()]
        reading = asyncio.run(read_clothes.read_photos({"back": PHOTO}))
        assert (reading.back.points, ai) == (BACK, [])


def test_belly_hem_at_the_bottom_is_asked_once_more(ai):
    belly = BACK | {"hem_middle": [500, 500]}
    inside = [250, 500, 750, 930]
    found = [("body", BODY), ("inside", inside)]
    for first, second in ((places(), places(belly)), (places(), places())):
        ai += [("back", places()), ("belly", first), ("belly", second)]
        reading = asyncio.run(read_clothes.read_photos({"back": PHOTO, "belly": PHOTO}))
        assert (reading.belly is not None, ai) == (True, [])
    # 안쪽 면의 네모가 있으면 다시 묻지 않는다
    ai += [("back", places()), ("belly", places(boxes=found))]
    reading = asyncio.run(read_clothes.read_photos({"back": PHOTO, "belly": PHOTO}))
    assert (reading.belly.boxes[1].box, ai) == (inside, [])


def raised(what="wing", box=(300, 400, 480, 520), **more):
    left, top, right, low = box
    return {"what": what, "on": "body", "fluffy": False, "box_2d": [top, left, low, right]} | more


def test_raised_parts_are_read_from_each_flat_photo(ai):
    belly = places(boxes=(("body", BODY), ("inside", [300, 700, 700, 920])))
    ai += [
        ("back", places()),
        ("belly", belly),
        (
            "back",
            {"parts": [raised(), raised("ball", (400, 60, 460, 120), on="hood", fluffy=True)]},
        ),
        ("belly", {"parts": [raised("button", (490, 300, 520, 330))]}),
    ]
    reading = asyncio.run(read_clothes.read_photos({"back": PHOTO, "belly": PHOTO}))
    assert [part.model_dump() for part in reading.back.raised] == [
        {"what": "wing", "on": "body", "fluffy": False, "box": [300, 400, 480, 520]},
        {"what": "ball", "on": "hood", "fluffy": True, "box": [400, 60, 460, 120]},
    ]
    assert [part.what for part in reading.belly.raised] == ["button"]


def test_broken_raised_parts_are_dropped(ai):
    upside_down, outside = raised(box=(300, 520, 480, 400)), raised(box=(300, 400, 480, 1200))
    ai += [("back", places()), ("back", {"parts": [upside_down, outside, raised("toy")]})]
    reading = asyncio.run(read_clothes.read_photos({"back": PHOTO}))
    assert [part.what for part in reading.back.raised] == ["toy"]


def test_clothes_are_read_without_raised_parts_when_the_answer_is_wrong(ai):
    wrong = ("back", {"parts": [raised("spaceship")]})
    ai += [("back", places()), wrong, wrong]
    reading = asyncio.run(read_clothes.read_photos({"back": PHOTO}))
    assert reading.back.raised == []
    assert reading.back.points["neck_middle"] == [500, 120]


def test_wrong_twice_fails(ai):
    ai += [places({})] * 2
    with pytest.raises(AiCallError):
        asyncio.run(read_clothes.read_photos({"back": PHOTO}))


def test_unread_answers_are_logged(ai, caplog):
    ai += [places({}), places({"ring": [500, 300]}, [])]
    with pytest.raises(AiCallError):
        asyncio.run(read_clothes.read_photos({"back": PHOTO}))
    first, second = [text for text in caplog.messages if "읽지 못한 AI의 답" in text]
    assert "clothes_back 1번째" in first
    assert '"box_2d":[90,240,930,760]' in first.replace(" ", "")
    assert '"label":"ring"' in second.replace(" ", "")


def test_side_photo_has_its_own_points(ai):
    side = {
        **{"neck_top": [800, 200], "neck_middle": [810, 300], "neck_bottom": [780, 420]},
        **{"hem_top": [200, 220], "hem_middle": [180, 320], "hem_bottom": [220, 430]},
        **{"back_middle": [500, 190], "belly_middle": [500, 450]},
    }
    ai.append(places(side, [], turn=False))
    reading = asyncio.run(read_clothes.read_photos({"side": PHOTO}))
    assert (reading.side.points, reading.back) == (side, None)


@pytest.mark.parametrize(
    ("error", "reason"),
    [
        (
            HTTPError("", 422, "", None, io.BytesIO(b'{"detail": "cannot_make"}')),
            "cannot_make",
        ),
        (HTTPError("", 500, "", None, io.BytesIO(b"<html>")), "http_500"),
        (URLError("연결 거부"), "maker_off"),
        (TimeoutError(), "maker_off"),
    ],
)
def test_maker_errors_become_reasons(monkeypatch, error, reason):
    def fail(*_args, **_kwargs):
        raise error

    monkeypatch.setattr(settings, "dog_clothes_url", "http://localhost:8101")
    monkeypatch.setattr(maker, "urlopen", fail)
    with pytest.raises(maker.CannotMakeError, match=f"^{reason}$"):
        asyncio.run(maker.ask_maker("/make", {}))
    assert not asyncio.run(maker.is_maker_ready())


def test_maker_needs_an_address():
    with pytest.raises(maker.CannotMakeError, match="maker_unconfigured"):
        asyncio.run(maker.ask_maker("/make", {}))


def test_measure_compares_with_the_answer(ai, tmp_path, capsys, monkeypatch):
    square = [[0, 0], [1000, 0], [1000, 1000], [0, 1000]]
    assert measure.overlap(square, square) == 1
    assert measure.overlap(square, [[0, 0], [500, 0], [500, 1000], [0, 1000]]) == 0.5
    lines = {
        "neck": [[200, 100], [800, 100]],
        "left": [[200, 100], [200, 900]],
        "right": [[800, 100], [800, 900]],
        "hem": [[200, 900], [800, 900]],
    }
    details = DETAILS | dict.fromkeys(("hood", "lapel", "skirt", "ring"))

    async def draw(path, body):
        assert (path, body["reading"]["back"]["points"]) == ("/outline", BACK)
        return {"back": lines, "details": details}

    async def views_of(photos):
        return photos

    monkeypatch.setattr(measure, "ask_maker", draw)
    monkeypatch.setattr(measure, "views_of", views_of)
    (tmp_path / "back.jpg").write_bytes(PHOTO.data)
    reading = {"back": lines, "details": details | {"sleeves": True}}
    parts = [{"what": what, "box": [300, 400, 480, 520]} for what in ("wing", "ball")]
    told = {"photos": {"back": "back.jpg"}, "reading": reading, "raised": {"back": parts}}
    (tmp_path / "티.json").write_text(json.dumps(told), encoding="utf-8")
    ai += [places(), ("back", {"parts": [raised(box=(310, 400, 480, 530)), raised("bow")]})]
    asyncio.run(measure._main(tmp_path, ["티"], tmp_path / "answers"))
    shown = capsys.readouterr().out
    assert "티: back 100%, 틀린 부품: sleeves" in shown
    assert "찾음 wing / 빠뜨림 ball / 정답에 없음 bow" in shown
    assert "2개 가운데 1개 찾음, 정답에 없는 것 1개" in shown
    saved = json.loads((tmp_path / "answers" / "티.json").read_text(encoding="utf-8"))
    assert saved["back"]["points"] == BACK
