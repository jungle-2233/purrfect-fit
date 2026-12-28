"""상품 사진에서 3D 옷을 만드는 데 쓸 자리와 부품을 읽는다. DB는 모른다.

AI는 고르고 대강 짚기만 한다. 짚은 자리를 옷의 실제 가장자리에 맞추고, 색과 치수를 재는 일은
tools/dog-clothes의 계산 코드가 한다. 사이즈가 맞는지 판정하는 데는 쓰지 않는다.
"""

import asyncio
from collections.abc import Sequence
from dataclasses import replace
from typing import Annotated, Any, Literal

from pydantic import BaseModel, ConfigDict, Field
from pydantic_ai import Agent, BinaryContent, ModelRetry, RunContext
from pydantic_ai.capabilities import PrepareOutputTools
from pydantic_ai.models.google import GoogleModel
from pydantic_ai.tools import ToolDefinition

from app.core.ai import resolve_model, run_agent_guarded
from app.core.images import CONTENT_TYPES, Image
from app.product_models.patience import patiently
from app.product_models.prompts import (
    BACK,
    BELLY,
    COVERS,
    DETAILS,
    DETAILS_SIDE,
    KINDS,
    OUTLINE,
    PICK,
    SIDE,
)

TIMEOUT_SECONDS = 120.0  # 사진은 글보다 오래 걸린다
# 사진을 줄이면 솔기와 번호가 뭉개진다. 회사마다 자기 설정만 읽는다
FULL_SIZE: dict[str, Any] = {
    "detail": "original",  # OpenAI
    "media_resolution": {"level": "MEDIA_RESOLUTION_ULTRA_HIGH"},  # Google
}

Unit = Annotated[int, Field(ge=0, le=1000)]
Point = Annotated[list[Unit], Field(min_length=2, max_length=2)]
Quad = Annotated[list[Point], Field(min_length=4, max_length=4)]
# 점의 수가 부탁한 것과 조금 달라도 받는다. 계산할 때 고르게 다시 나눈다
Line = Annotated[list[Point], Field(min_length=3, max_length=16)]


class _Answer(BaseModel):
    model_config = ConfigDict(extra="forbid")


class PickedColor(_Answer):
    name: str
    back: int | None
    belly: int | None
    side: int | None  # 펼친 등 쪽 사진이 없는 색만


class Picked(_Answer):
    colors: Annotated[list[PickedColor], Field(max_length=12)]


class Cover(_Answer):
    what: Literal["sleeve", "armhole", "hood", "strap", "button", "label", "other"]
    outline: Annotated[list[Point], Field(min_length=3, max_length=20)]


class BackOutline(_Answer):
    neck: Line
    left: Line
    right: Line
    hem: Line
    sleeve: Quad | None
    covers: Annotated[list[Cover], Field(max_length=16)]


class BellyOutline(BackOutline):
    inside: Annotated[list[Point], Field(min_length=4, max_length=20)] | None


class SideOutline(_Answer):
    facing: Literal["left", "right"]
    worn: bool
    neck: Line
    collar: Line | None
    back: Line
    hem: Line
    belly: Line
    arm: Point | None
    sleeve: Quad | None
    covers: Annotated[list[Cover], Field(max_length=16)]


class Hood(_Answer):
    laid: Literal["up", "down"]
    quad: Quad | None
    furRim: Point | None
    fluffy: bool
    ears: Literal["none", "round", "pointed", "long"]


class Lapel(_Answer):
    at: Point
    fluffy: bool
    pointed: bool
    quad: Quad | None


class Skirt(_Answer):
    quad: Quad
    tulle: bool


class Inside(_Answer):
    at: Point
    fluffy: bool


class Edge(_Answer):
    where: Literal["arm", "neck", "hem", "cuff"]
    photo: Literal["back", "belly"]
    at: Point
    knit: bool


class Details(_Answer):
    kind: Literal[tuple(KINDS)]
    sleeves: bool
    legs: bool
    strappy: bool
    plainBelly: bool
    collarSeam: Annotated[list[Point], Field(min_length=3, max_length=3)] | None
    hood: Hood | None
    lapel: Lapel | None
    skirt: Skirt | None
    leg: Quad | None
    ring: Point | None
    inside: Inside | None
    edges: Annotated[list[Edge], Field(max_length=8)]
    quilt: Literal["none", "rows", "diamond"]
    fluffy: bool
    thickMm: Annotated[float, Field(ge=1, le=12)]


class Reading(BaseModel):
    """한 색상의 사진에서 읽은 값. tools/dog-clothes의 /make가 이 모양 그대로 받는다."""

    back: BackOutline | None = None
    belly: BellyOutline | None = None
    side: SideOutline | None = None  # 펼친 사진이 없을 때 back 대신 읽는다
    details: Details


# Google은 개수와 숫자 범위의 제한이 많은 답 형식을 400 "too many states"로 거절한다
LIMITS = ("minItems", "maxItems", "minimum", "maximum")


def _without_limits(schema: Any) -> Any:
    if isinstance(schema, dict):
        return {key: _without_limits(value) for key, value in schema.items() if key not in LIMITS}
    if isinstance(schema, list):
        return [_without_limits(value) for value in schema]
    return schema


async def _loosen_for_google(
    ctx: RunContext[None], tools: list[ToolDefinition]
) -> list[ToolDefinition]:
    """Google에 보내는 답 형식에서만 제한을 뺀다. 받은 답은 위의 클래스가 그대로 검사한다."""
    if not isinstance(ctx.model, GoogleModel):
        return tools
    return [
        replace(tool, parameters_json_schema=_without_limits(tool.parameters_json_schema))
        for tool in tools
    ]


# 자리를 짚는 형식만 거절된다. 나머지 형식은 그대로 보낸다
OUTLINE_FORMAT = PrepareOutputTools(_loosen_for_google)

pick_agent = Agent(output_type=Picked, instructions=PICK, retries=1)
back_agent = Agent(
    output_type=BackOutline,
    instructions=OUTLINE + BACK + COVERS,
    retries=1,
    capabilities=[OUTLINE_FORMAT],
)
belly_agent = Agent(
    output_type=BellyOutline,
    instructions=OUTLINE + BELLY + COVERS,
    retries=1,
    capabilities=[OUTLINE_FORMAT],
)
side_agent = Agent(
    output_type=SideOutline,
    instructions=SIDE,
    retries=1,
    capabilities=[OUTLINE_FORMAT],
)
details_agent = Agent(output_type=Details, instructions=DETAILS, retries=1)
side_details_agent = Agent(output_type=Details, instructions=DETAILS_SIDE, retries=1)


@back_agent.output_validator
@belly_agent.output_validator
def check_outline[TOutline: BackOutline](outline: TOutline) -> TOutline:
    """좌우나 위아래를 뒤집어 짚었으면 다시 묻는다."""
    if outline.neck[0][0] >= outline.neck[-1][0] or outline.hem[0][0] >= outline.hem[-1][0]:
        raise ModelRetry("neck과 hem은 사진의 왼쪽에서 오른쪽 순서로 적는다. 좌표는 [x, y]다.")
    if _middle(outline.neck) >= _middle(outline.hem):
        raise ModelRetry("neck은 옷의 위쪽, hem은 아래쪽에 있다. 좌표는 [x, y]다.")
    return outline


@side_agent.output_validator
def check_side(outline: SideOutline) -> SideOutline:
    """목 쪽을 반대로 적었거나 등과 배를 뒤집어 짚었으면 다시 묻는다."""
    ahead = _center(outline.neck, 0) - _center(outline.hem, 0)
    if ahead and (ahead > 0) != (outline.facing == "right"):
        raise ModelRetry("facing은 옷의 목이 있는 쪽이다. neck은 목, hem은 꼬리 쪽 밑단이다.")
    if _center(outline.back, 1) >= _center(outline.belly, 1):
        raise ModelRetry("back은 위쪽의 등 줄, belly는 아래쪽의 배 줄이다. 좌표는 [x, y]다.")
    return outline


def _center(line: list[list[int]], axis: int) -> float:
    return sum(point[axis] for point in line) / len(line)


def _middle(line: list[list[int]]) -> int:
    """선 가운데 점의 높이"""
    return line[len(line) // 2][1]


async def pick_photos(product_name: str, sheet: Image, count: int) -> list[PickedColor]:
    """번호를 붙여 모은 사진 한 장에서 색상마다 등 쪽과 배 쪽 사진의 번호를 고른다."""
    picked = await _ask(pick_agent, f"상품 이름: {product_name}", [sheet], "clothes_pick")
    colors, used = [], set()
    for color in picked.colors:
        # 없는 번호는 버린다. 등 쪽 사진이 있으면 옆모습은 쓰지 않는다
        back, belly, side = (
            number if number is not None and 0 <= number < count else None
            for number in (color.back, color.belly, color.side)
        )
        main = side if back is None else back
        if main is None or main in used:
            continue
        used.add(main)
        belly, side = (None, side) if back is None else (belly, None)
        colors.append(PickedColor(name=color.name, back=back, belly=belly, side=side))
    # 배 쪽 사진까지 있는 색을 맨 앞에 두고 읽는다. 다른 색은 그 자리를 옮겨 쓴다
    return sorted(colors, key=lambda color: (color.back is None, color.belly is None))


async def read_clothes(back: Image, belly: Image | None) -> Reading:
    """한 색상의 등 쪽과 배 쪽 사진을 읽는다. AI를 부르지 못하면 AiCallError를 낸다."""
    photos = [back] if belly is None else [back, belly]
    asks = [
        _ask(back_agent, "등 쪽 사진", [back], "clothes_back"),
        _ask(details_agent, f"사진 {len(photos)}장", photos, "clothes_details"),
    ]
    if belly is not None:
        asks.append(_ask(belly_agent, "배 쪽 사진", [belly], "clothes_belly"))
    outline, details, *rest = await asyncio.gather(*asks)
    return Reading(back=outline, belly=rest[0] if rest else None, details=details)


async def read_side(side: Image) -> Reading:
    """펼친 사진이 없는 색상의 옆모습 사진을 읽는다."""
    outline, details = await asyncio.gather(
        _ask(side_agent, "옆모습 사진", [side], "clothes_side"),
        _ask(side_details_agent, "사진 1장", [side], "clothes_details"),
    )
    return Reading(side=outline, details=details)


async def _ask[TOutput](
    agent: Agent[None, TOutput], text: str, photos: Sequence[Image], purpose: str
) -> TOutput:
    model, _ = resolve_model()
    contents = [
        BinaryContent(
            data=photo.data,
            media_type=CONTENT_TYPES[photo.extension],
            vendor_metadata=FULL_SIZE,
        )
        for photo in photos
    ]

    async def ask():
        return await run_agent_guarded(
            agent, [text, *contents], model=model, timeout_seconds=TIMEOUT_SECONDS, purpose=purpose
        )

    return (await patiently(ask, purpose)).output
