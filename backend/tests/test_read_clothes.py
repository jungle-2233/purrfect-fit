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
TOP, BOTTOM = [[200, 100], [500, 120], [800, 100]], [[200, 900], [500, 920], [800, 900]]
LEFT, RIGHT = [[200, 100], [180, 500], [200, 900]], [[800, 100], [820, 500], [800, 900]]
OUTLINE = {"neck": TOP, "left": LEFT, "right": RIGHT, "hem": BOTTOM, "sleeve": None, "covers": []}
DETAILS = {
    **dict.fromkeys(("collarSeam", "hood", "lapel", "skirt", "leg", "ring", "inside")),
    **dict.fromkeys(("sleeves", "legs", "strappy", "plainBelly", "fluffy"), False),
    **{"kind": "tee", "edges": [], "quilt": "none", "thickMm": 1.5},
}


@pytest.fixture
def ai(monkeypatch):
    """answers에 넣은 답을 차례로 돌려준다. 부품을 묻는 질문에는 늘 같은 답을 한다."""
    answers = []

    def reply(_messages, info):
        tool = info.output_tools[0]
        is_details = "kind" in tool.parameters_json_schema["properties"]
        return ModelResponse(
            parts=[ToolCallPart(tool.name, DETAILS if is_details else answers.pop(0))]
        )

    model = FunctionModel(reply)
    monkeypatch.setattr(read_clothes, "resolve_model", lambda: (model, "fake"))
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
        ("둘 다", 0, 1, None),
        ("등만", 2, None, None),
        ("옆모습", None, None, 5),
    ]


def test_upside_down_outline_is_asked_again(ai):
    ai += [OUTLINE | {"neck": BOTTOM, "hem": TOP}, OUTLINE]
    reading = asyncio.run(read_clothes.read_clothes(PHOTO, None))
    assert reading.back.neck == TOP
    assert (reading.belly, reading.side, reading.details.kind) == (None, None, "tee")
    assert ai == []


@pytest.mark.parametrize("is_google", [True, False])
def test_only_google_gets_outlines_without_limits(ai, monkeypatch, is_google):
    sent = {}

    def reply(_messages, info):
        schema = info.output_tools[0].parameters_json_schema
        name = "details" if "kind" in schema["properties"] else "back"
        sent[name] = json.dumps(schema)
        answer = DETAILS if name == "details" else OUTLINE
        return ModelResponse(parts=[ToolCallPart(info.output_tools[0].name, answer)])

    monkeypatch.setattr(read_clothes, "resolve_model", lambda: (FunctionModel(reply), "fake"))
    if is_google:
        monkeypatch.setattr(read_clothes, "GoogleModel", FunctionModel)
    asyncio.run(read_clothes.read_clothes(PHOTO, None))
    limits = {name: [word for word in read_clothes.LIMITS if word in sent[name]] for name in sent}
    everything = list(read_clothes.LIMITS)
    assert limits == {"back": [] if is_google else everything, "details": everything}


@pytest.mark.parametrize("neck", [TOP[:2], [[200, 100], [500, 1001], [800, 100]], [[1], [2], [3]]])
def test_answer_is_still_checked_without_limits(ai, monkeypatch, neck):
    monkeypatch.setattr(read_clothes, "GoogleModel", FunctionModel)
    ai += [OUTLINE | {"neck": neck}, OUTLINE]
    reading = asyncio.run(read_clothes.read_clothes(PHOTO, None))
    assert (reading.back.neck, ai) == (TOP, [])


def test_outline_wrong_twice_fails(ai):
    ai += [OUTLINE | {"neck": TOP[::-1]}] * 2
    with pytest.raises(AiCallError):
        asyncio.run(read_clothes.read_clothes(PHOTO, None))


def test_side_facing_the_wrong_way_is_asked_again(ai):
    side = {
        **{"facing": "left", "worn": True, "collar": None, "arm": None, "sleeve": None},
        **{"neck": [[200, 200], [180, 300], [200, 400]], "back": TOP},
        **{"hem": [[800, 200], [820, 300], [800, 400]], "belly": BOTTOM, "covers": []},
    }
    ai += [side | {"facing": "right"}, side]
    reading = asyncio.run(read_clothes.read_side(PHOTO))
    assert (reading.side.facing, reading.back, ai) == ("left", None, [])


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


def test_measure_compares_with_the_answer(ai, tmp_path, capsys):
    square = [[0, 0], [1000, 0], [1000, 1000], [0, 1000]]
    assert measure.overlap(square, square) == 1
    assert measure.overlap(square, [[0, 0], [500, 0], [500, 1000], [0, 1000]]) == 0.5
    (tmp_path / "back.jpg").write_bytes(PHOTO.data)
    reading = {"back": OUTLINE, "details": DETAILS | {"sleeves": True}}
    told = {"photos": {"back": "back.jpg"}, "reading": reading}
    (tmp_path / "티.json").write_text(json.dumps(told), encoding="utf-8")
    ai.append(OUTLINE)
    asyncio.run(measure._main(tmp_path))
    assert "티: back 100%, 틀린 부품: sleeves" in capsys.readouterr().out
