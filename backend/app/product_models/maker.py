"""3D 옷을 만드는 서버(tools/dog-clothes)를 부른다. 사진 나누기와 계산은 그 서버가 한다."""

import asyncio
import base64
import json
from typing import Any
from urllib.error import HTTPError, URLError
from urllib.request import Request, urlopen

from app.core.config import settings
from app.core.images import Image, to_image

MAKE_SECONDS = 180  # 색상이 많은 상품은 한 색에 2초쯤 걸린다
HEALTH_SECONDS = 5


class CannotMakeError(RuntimeError):
    """이 상품으로는 3D 옷을 만들 수 없다. 글자가 product_models.failure_reason에 남는다."""


async def ask_maker(path: str, body: dict[str, Any]) -> dict[str, Any]:
    return await asyncio.to_thread(_call, path, body, MAKE_SECONDS)


async def views_of(photos: dict[str, Image]) -> dict[str, Image]:
    """AI가 자리를 짚기 좋게 넓히고 늘린 사진. AI가 답한 자리는 이 사진의 자리다."""
    made = await ask_maker("/views", {side: pack(photo) for side, photo in photos.items()})
    return {side: unpack(made[side]) for side in photos}


async def is_maker_ready() -> bool:
    try:
        await asyncio.to_thread(_call, "/health", None, HEALTH_SECONDS)
    except CannotMakeError:
        return False
    return True


def pack(photo: Image) -> str:
    return base64.b64encode(photo.data).decode()


def unpack(data: str) -> Image:
    photo = to_image(base64.b64decode(data))
    if photo is None:
        raise CannotMakeError("bad_photo")
    return photo


def _call(path: str, body: dict[str, Any] | None, seconds: float) -> dict[str, Any]:
    """주소는 서버 설정에서만 정한다."""
    url = settings.dog_clothes_url.rstrip("/")
    if not url.startswith(("http://", "https://")):
        raise CannotMakeError("maker_unconfigured")
    data = None if body is None else json.dumps(body).encode()
    request = Request(url + path, data, {"Content-Type": "application/json"})  # noqa: S310
    try:
        with urlopen(request, timeout=seconds) as response:  # noqa: S310
            return json.load(response)
    except HTTPError as error:
        try:
            detail = json.load(error)["detail"]
        except ValueError, KeyError, TypeError:
            detail = f"http_{error.code}"
        raise CannotMakeError(str(detail)[:100]) from error
    except (URLError, TimeoutError, ConnectionError) as error:
        raise CannotMakeError("maker_off") from error
