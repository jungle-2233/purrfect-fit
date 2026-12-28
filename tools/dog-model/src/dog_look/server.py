"""강아지 사진을 읽는 서버. 이 컴퓨터에서만 열린다. 실행: python -m dog_look.server

사진은 메모리에서만 다루고 디스크나 로그에 남기지 않는다.
"""

import base64
import binascii
import io
import logging
from collections.abc import AsyncIterator
from contextlib import asynccontextmanager
from typing import Annotated, Literal

import uvicorn
from fastapi import FastAPI, Request, Response
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse
from PIL import Image
from pydantic import AfterValidator, BaseModel, Field

from .models import load_models
from .reader import VIEWS, Failure, read_look

HOST, PORT = "127.0.0.1", 8100
MAX_PHOTOS = len(VIEWS)
MAX_BODY = 20 * 1024 * 1024  # 화면이 보내는 사진은 1280px로 줄인 것이라 다섯 장이 보통 3MB보다 작다
MAX_PIXELS = 40_000_000
FORMATS = ("JPEG", "PNG", "WEBP")

log = logging.getLogger("uvicorn.error")


class Photo(BaseModel):
    angle: Literal["front", "right", "left", "back", "belly"]
    imageUrl: str  # data URL


def _one_per_angle(images: list[Photo]) -> list[Photo]:
    if len({image.angle for image in images}) != len(images):
        raise ValueError("같은 방향 사진이 두 장임")
    return images


class LookRequest(BaseModel):
    images: Annotated[
        list[Photo], Field(min_length=1, max_length=MAX_PHOTOS), AfterValidator(_one_per_angle)
    ]


@asynccontextmanager
async def _lifespan(_: FastAPI) -> AsyncIterator[None]:
    load_models()
    yield


app = FastAPI(lifespan=_lifespan, docs_url=None, redoc_url=None, openapi_url=None)


def _fail(status: int, reason: Failure | Literal["bad_request", "too_large", "error"]) -> Response:
    return JSONResponse({"failureReason": reason}, status_code=status)


@app.middleware("http")
async def limit_body(request: Request, call_next) -> Response:
    """본문을 읽기 전에 크기를 본다. 크기를 안 알려 주는 요청은 받지 않는다."""
    if request.method == "POST":
        size = request.headers.get("content-length", "")
        if not size.isdecimal():
            return _fail(411, "bad_request")
        if int(size) > MAX_BODY:
            return _fail(413, "too_large")
    return await call_next(request)


@app.exception_handler(RequestValidationError)
async def bad_request(_: Request, __: RequestValidationError) -> Response:
    # 기본 답에는 받은 사진이 그대로 들어가서 이유 코드만 보낸다
    return _fail(422, "bad_request")


def open_photo(url: str) -> Image.Image | None:
    """data URL을 연다. 사진이 아니면 None. 그림은 읽을 때 풀리므로 크기부터 본다."""
    head, comma, data = url.partition(",")
    if not comma or not head.startswith("data:image/") or not head.endswith(";base64"):
        return None
    try:
        image = Image.open(io.BytesIO(base64.b64decode(data, validate=True)), formats=FORMATS)
    except binascii.Error, OSError, ValueError, SyntaxError, Image.DecompressionBombError:
        return None
    return image if image.width * image.height <= MAX_PIXELS else None


# async def가 아니어서 FastAPI가 다른 스레드에서 부른다. 오래 걸려도 서버가 멈추지 않는다
@app.post("/look")
def look(body: LookRequest) -> Response:
    photos = {photo.angle: open_photo(photo.imageUrl) for photo in body.images}
    if any(photo is None for photo in photos.values()):
        return _fail(422, "bad_photo")
    try:
        result = read_look(photos)
    except Exception as error:  # 에러 내용에 사진 정보가 섞일 수 있어 종류만 남긴다
        log.error("사진을 읽다 실패함: %s", type(error).__name__)
        return _fail(500, "error")
    if result["failure"]:
        return _fail(422, result["failure"])
    return JSONResponse({key: result[key] for key in ("look", "kind", "coat", "isSimilar")})


@app.get("/health")
def health() -> dict[str, str]:
    return {"status": "ok"}


if __name__ == "__main__":
    uvicorn.run(app, host=HOST, port=PORT)
