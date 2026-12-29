"""상품 사진에서 3D 옷을 만드는 데 쓸 자리와 부품을 읽는다. DB는 모른다.

AI에게는 이름 있는 점 몇 개, 부품을 둘러싼 네모, 부품이 있는지 없는지만 묻는다.
긴 선을 그리게 하면 자주 어긋난다. 점을 네모와 윤곽에 맞춰 바로잡는 일, 점을 잇는 윤곽, 색, 치수는
tools/dog-clothes가 사진에서 계산한다.
사이즈가 맞는지 판정하는 데는 쓰지 않는다.
"""

import asyncio
import logging
from collections.abc import Sequence
from typing import Annotated, Any, Literal

from pydantic import BaseModel, ConfigDict, Field
from pydantic_ai import Agent, BinaryContent, ModelRetry, RunContext, capture_run_messages
from pydantic_ai.messages import ModelMessage, ModelResponse, TextPart, ToolCallPart

from app.core.ai import AiCallError, resolve_photo_model, run_agent_guarded
from app.core.images import CONTENT_TYPES, Image
from app.product_models.patience import is_misread, is_rejected, patiently
from app.product_models.prompts import (
    DETAILS,
    KINDS,
    LOOK,
    PICK,
    PICK_AGAIN,
    PLACES,
    RAISED,
)

TIMEOUT_SECONDS = 120.0  # 사진은 글보다 오래 걸린다
# 사진을 줄이면 솔기와 번호가 뭉개진다. 회사마다 자기 설정만 읽는다
FULL_SIZE: dict[str, Any] = {
    "detail": "original",  # OpenAI
    "media_resolution": {"level": "MEDIA_RESOLUTION_ULTRA_HIGH"},  # Google
}

# 이 점이 없으면 몸판을 그릴 수 없다. 옆모습 사진은 이름이 다르다
NEEDED = {
    "back": ("neck_left", "neck_middle", "neck_right", "hem_left", "hem_middle", "hem_right"),
    "belly": ("neck_left", "neck_middle", "neck_right", "hem_left", "hem_middle", "hem_right"),
    "side": ("neck_top", "neck_middle", "neck_bottom", "hem_top", "hem_middle", "hem_bottom"),
}
# 나란히 놓인 점의 짝: 0이면 옆으로, 1이면 위아래로
ACROSS = {
    "flat": (
        ("neck_left", "neck_right", 0),
        ("side_left", "side_right", 0),
        ("hem_left", "hem_right", 0),
        ("neck_left", "hem_left", 1),
        ("neck_middle", "hem_middle", 1),
        ("neck_right", "hem_right", 1),
    ),
    "side": (("neck_middle", "hem_middle", 0), ("back_middle", "belly_middle", 1)),
}

WHOLE = 0.88  # 배판의 밑단이 옷 길이의 이만큼보다 아래면 옷의 맨 아래를 짚은 것이다

PICKS = PICK, PICK_AGAIN

LONGEST_LOG = 4000  # 로그에 남길 답 하나의 글자 수

logger = logging.getLogger(__name__)

type Point = list[int]  # [x, y]


class _Answer(BaseModel):
    model_config = ConfigDict(extra="forbid")


class PickedColor(_Answer):
    name: str
    back: int | None
    belly: int | None
    side: int | None


class Picked(_Answer):
    colors: Annotated[list[PickedColor], Field(max_length=12)]


class Look(_Answer):
    """고른 사진 한 장에 실제로 보이는 모습"""

    wearer: Literal["none", "dog", "hand"]
    view: Literal["back", "belly", "side", "other"]
    whole: bool
    count: int


class Spot(_Answer):
    label: str
    point: list[int]  # [y, x]. Gemini가 배운 순서다


class Box(_Answer):
    label: str
    box_2d: list[int]  # [ymin, xmin, ymax, xmax]


class Places(_Answer):
    """사진 한 장에서 짚은 자리.

    개수나 범위까지 답 형식에 적으면 Gemini가 거절한다(HTTP 400). 그래서 받은 뒤에 거른다.
    """

    points: list[Spot]
    boxes: list[Box]


class RaisedPart(_Answer):
    what: Literal[
        "wing",
        "ear",
        "horn",
        "spike",
        "tail",
        "ball",
        "toy",
        "bow",
        "pocket",
        "patch",
        "zipper",
        "zipper_pull",
        "button",
        "lace",
    ]
    on: Literal["body", "hood"]
    fluffy: bool
    box_2d: list[int]  # [ymin, xmin, ymax, xmax]


class RaisedParts(_Answer):
    """사진 한 장에서 찾은, 옷에서 튀어나온 부품"""

    parts: list[RaisedPart]


class Trim(_Answer):
    where: Literal["arm", "neck", "hem", "cuff"]
    knit: bool


class Details(_Answer):
    kind: Literal[tuple(KINDS)]
    worn: bool
    sleeves: bool
    legs: bool
    strappy: bool
    collar: Literal["none", "stand", "flat", "pointed"]
    collarFluffy: bool
    hood: Literal["none", "up", "down"]
    hoodFluffy: bool
    hoodFurRim: bool
    hoodEars: Literal["none", "round", "pointed", "long"]
    skirt: Literal["none", "cloth", "tulle"]
    insideFluffy: bool
    trims: list[Trim]
    quilt: Literal["none", "rows", "diamond"]
    fluffy: bool
    thickMm: float


class Part(BaseModel):
    label: str
    box: list[int]  # [왼쪽, 위, 오른쪽, 아래]


class Raised(BaseModel):
    what: str
    on: str
    fluffy: bool
    box: list[int]  # [왼쪽, 위, 오른쪽, 아래]


class Marks(BaseModel):
    points: dict[str, Point]
    boxes: list[Part]
    raised: list[Raised] = []  # 입체로 만들 부품(날개, 방울, 지퍼, 단추 …)


class Reading(BaseModel):
    """한 색상의 사진에서 읽은 값. tools/dog-clothes의 /make가 이 모양 그대로 받는다."""

    back: Marks | None = None
    belly: Marks | None = None
    side: Marks | None = None  # 펼친 사진으로 만들 수 없을 때 back 대신 읽는다
    details: Details


pick_agents = [Agent(output_type=Picked, instructions=told, retries=1) for told in PICKS]
look_agent = Agent(output_type=Look, instructions=LOOK, retries=1)
details_agent = Agent(output_type=Details, instructions=DETAILS, retries=1)
raised_agents = {
    side: Agent(output_type=RaisedParts, instructions=told, retries=1)
    for side, told in RAISED.items()
}


def _places_agent(side: str) -> Agent[None, Places]:
    agent = Agent(output_type=Places, instructions=PLACES[side], retries=1)

    @agent.output_validator
    def check(context: RunContext[None], places: Places) -> Places:
        """빠진 점이 있거나 위아래를 뒤집어 짚었으면 다시 묻는다."""
        marks = to_marks(places, side)
        points = marks.points
        if missing := [name for name in NEEDED[side] if name not in points]:
            raise ModelRetry(f"These points are missing: {', '.join(missing)}")
        if side != "side" and points["neck_middle"][1] >= points["hem_middle"][1]:
            raise ModelRetry("The neck is at the top and the hem is below it. Points are [y, x].")
        if side == "belly" and context.retry == 0 and _is_whole(marks):
            raise ModelRetry(
                "hem_middle is at the bottom of the whole garment. Find the lower edge of the "
                "belly panel above it, and box the inner side below that edge as inside."
            )
        return places

    return agent


places_agents = {side: _places_agent(side) for side in PLACES}


def to_marks(places: Places, side: str) -> Marks:
    """자리를 모두 [x, y] 순서로 맞추고, 사진의 왼쪽과 오른쪽을 뒤집어 부른 이름을 바로잡는다."""
    spots = {spot.label: spot.point for spot in places.points if _is_places(spot.point, 2)}
    flipped = {name: point[::-1] for name, point in spots.items()}
    # [y, x]로 부탁해도 [x, y]로 답할 때가 있다. 옷의 폭은 옆으로, 길이는 위아래로 놓인 쪽을 고른다
    points = flipped if _upright(flipped, side) >= _upright(spots, side) else spots
    boxes = [(part.label, part.box_2d) for part in places.boxes if _is_places(part.box_2d, 4)]
    turned = [(label, [left, top, right, low]) for label, (top, left, low, right) in boxes]
    boxes = turned if _holding(points, turned) >= _holding(points, boxes) else boxes
    if side != "side" and _is_mirrored(points):
        points = {_other_hand(name): point for name, point in points.items()}
        boxes = [(_other_hand(label), box) for label, box in boxes]
    return Marks(
        points=points,
        boxes=[
            Part(label=label, box=box)
            for label, box in boxes
            if box[0] < box[2] and box[1] < box[3]
        ],
    )


def _is_whole(marks: Marks) -> bool:
    """배판의 밑단 대신 옷의 맨 아래를 짚었는지. 안쪽 면의 네모가 있으면 그것으로 바로잡는다."""
    boxes = {part.label: part.box for part in marks.boxes}
    if "body" not in boxes or "inside" in boxes:
        return False
    _, top, _, low = boxes["body"]
    return marks.points["hem_middle"][1] > top + WHOLE * (low - top)


def _is_places(numbers: list[int], count: int) -> bool:
    return len(numbers) == count and all(0 <= number <= 1000 for number in numbers)


def _upright(points: dict[str, Point], side: str) -> int:
    """폭의 짝은 옆으로, 길이의 짝은 위아래로 놓일수록 크다."""
    total = 0
    for first, last, axis in ACROSS["side" if side == "side" else "flat"]:
        if first in points and last in points:
            far = [abs(b - a) for a, b in zip(points[first], points[last], strict=True)]
            total += far[axis] - far[1 - axis]
    return total


def _is_mirrored(points: dict[str, Point]) -> bool:
    """강아지의 왼쪽과 오른쪽으로 부른 답이다."""
    pairs = [(points.get(f"{at}_left"), points.get(f"{at}_right")) for at in ("neck", "hem")]
    return sum(right[0] - left[0] for left, right in pairs if left and right) < 0


def _other_hand(name: str) -> str:
    hands = {"left": "right", "right": "left"}
    return "_".join(hands.get(word, word) for word in name.split("_"))


def _holding(points: dict[str, Point], boxes: list[tuple[str, list[int]]]) -> int:
    """몸판의 네모 안에 든 점의 수. 네모의 가로세로가 뒤바뀌었는지 가려낸다."""
    body = next((box for label, box in boxes if label == "body"), None)
    if body is None:
        return 0
    left, top, right, low = body
    return sum(left <= x <= right and top <= y <= low for x, y in points.values())


async def pick_photos(
    product_name: str, sheet: Image, count: int, *, again: bool = False
) -> list[PickedColor]:
    """번호를 붙여 모은 사진 한 장에서 색상마다 등 쪽, 배 쪽, 옆모습 사진의 번호를 고른다.

    서로 바꿔 고를 때가 있어 choose_photos.py가 다시 본다. again이면 다른 글로 묻는다.
    """
    agent = pick_agents[again]
    picked = await _ask(agent, f"상품 이름: {product_name}", [sheet], "clothes_pick")
    colors, used = [], set()
    for color in picked.colors:
        # 없는 번호는 버린다
        back, belly, side = (
            number if number is not None and 0 <= number < count else None
            for number in (color.back, color.belly, color.side)
        )
        main = side if back is None else back
        if main is None or main in used:
            continue
        used.add(main)
        colors.append(PickedColor(name=color.name, back=back, belly=belly, side=side))
    # 배 쪽 사진까지 있는 색을 맨 앞에 두고 읽는다. 다른 색은 그 자리를 옮겨 쓴다
    return sorted(colors, key=lambda color: (color.back is None, color.belly is None))


async def look_at(photo: Image) -> Look:
    """사진 한 장에 옷의 어느 쪽이 보이는지 읽는다."""
    return await _ask(look_agent, "사진 1장", [photo], "clothes_look")


async def read_photos(views: dict[str, Image], more: Sequence[Image] = ()) -> Reading:
    """한 색상의 사진(maker.py의 views_of)을 읽는다. 하나라도 못 읽으면 AiCallError를 낸다.

    more = 자리를 짚기에는 모자라지만 부품을 알아보는 데 도움이 되는 같은 옷의 사진
    """
    names = ", ".join([*views, *["more"] * len(more)])
    details, places, raised = await asyncio.gather(
        _ask(details_agent, f"사진: {names}", [*views.values(), *more], "clothes_details"),
        asyncio.gather(
            *(
                _ask(places_agents[side], "사진 1장", [view], f"clothes_{side}")
                for side, view in views.items()
            )
        ),
        asyncio.gather(*(_find_raised(side, view) for side, view in views.items())),
    )
    marks = {
        side: to_marks(found, side).model_copy(update={"raised": parts})
        for side, found, parts in zip(views, places, raised, strict=True)
    }
    return Reading(**marks, details=details)


async def _find_raised(side: str, view: Image) -> list[Raised]:
    """옷에서 튀어나온 부품을 찾는다.

    AI가 잘못 답하거나 거절하면 부품 없이 만든다. 그 부품은 사진의 무늬로 남는다.
    """
    if side not in raised_agents:
        return []
    try:
        found = await _ask(raised_agents[side], "사진 1장", [view], f"clothes_{side}_raised")
    except AiCallError as error:
        if not (is_misread(error) or is_rejected(error)):
            raise  # 잠깐 막힌 것이면 나중에 통째로 다시 만든다
        return []
    return [
        Raised(what=part.what, on=part.on, fluffy=part.fluffy, box=[left, top, right, low])
        for part in found.parts
        if _is_places(part.box_2d, 4)
        for top, left, low, right in [part.box_2d]
        if left < right and top < low
    ]


async def _ask[TOutput](
    agent: Agent[None, TOutput], text: str, photos: Sequence[Image], purpose: str
) -> TOutput:
    model, _ = resolve_photo_model()
    contents = [
        BinaryContent(
            data=photo.data,
            media_type=CONTENT_TYPES[photo.extension],
            vendor_metadata=FULL_SIZE,
        )
        for photo in photos
    ]

    async def ask():
        with capture_run_messages() as messages:
            try:
                return await run_agent_guarded(
                    agent,
                    [text, *contents],
                    model=model,
                    timeout_seconds=TIMEOUT_SECONDS,
                    purpose=purpose,
                )
            except AiCallError as error:
                if error.code == "validation_error":
                    _log_answers(messages, purpose)
                raise

    return (await patiently(ask, purpose)).output


def _log_answers(messages: list[ModelMessage], purpose: str) -> None:
    """쓰지 못한 AI의 답을 그대로 남긴다. 상품 사진에서 읽은 값이라 비밀이나 개인 정보는 없다."""
    answers = [message for message in messages if isinstance(message, ModelResponse)]
    for number, answer in enumerate(answers, 1):
        parts = [
            part.args_as_json_str() if isinstance(part, ToolCallPart) else part.content
            for part in answer.parts
            if isinstance(part, ToolCallPart | TextPart)
        ]
        logger.warning(
            "읽지 못한 AI의 답 (%s %d번째, 끝난 이유 %s): %s",
            purpose,
            number,
            answer.finish_reason,
            " ".join(parts)[:LONGEST_LOG] or "빈 답",
        )
