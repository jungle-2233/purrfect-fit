"""상품 사진으로 3D 옷 자료를 만드는 서버. 이 컴퓨터에서만 열린다. 실행: python src/server.py

백엔드(backend/app/product_models)가 상품 하나마다 세 번 부른다.
- /panels: 상세 사진을 조각으로 나누고 번호를 붙여 한 장에 모은다. 백엔드의 AI가 이 한 장에서 쓸 사진을 고른다.
- /views: 고른 사진을 AI가 자리를 짚기 좋게 정사각형으로 넓히고 늘린다.
- /make: 고른 사진과 AI가 짚은 자리로 색상마다 3D 옷 자료를 만든다.
사이즈표를 읽을 때(backend/app/products/size_photo.py)는 /enlarge로 표가 있는 자리만 잘라 키운다.
/outline은 정확도를 잴 때만 쓴다(backend의 measure.py).
AI는 부르지 않는다. 사진은 메모리에서만 다루고 디스크나 로그에 남기지 않는다.
"""

import base64
import binascii
import logging
from typing import Annotated, Any, Literal

import cv2
import numpy as np
import uvicorn
from fastapi import FastAPI, HTTPException, Request, Response
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse
from pydantic import BaseModel, Field

from doubt import Misread
from make_product import garment_sizes, make_clothes
from panels import contact_sheet, likely, split
from places import fill
from views import square_view

HOST, PORT = "127.0.0.1", 8101
MAX_BODY = 200 * 1024 * 1024  # 상세 사진은 세로로 길고 여러 장이다
MAX_PANELS = 48
AROUND = 200, 0.025  # AI가 짚은 자리는 조금씩 어긋난다. 위아래로 더 넣을 길이(px, 사진 높이의 비율)
LONGEST = 4000  # 키운 사진의 긴 쪽(px)
# 잘못 읽은 자리로 계산하면 여러 모양으로 깨진다. 그 상품만 실패로 두고 서버는 계속 돈다
BROKEN = cv2.error, ValueError, IndexError, KeyError, TypeError

log = logging.getLogger("uvicorn.error")
app = FastAPI(docs_url=None, redoc_url=None, openapi_url=None)


class PanelsRequest(BaseModel):
    photos: Annotated[list[str], Field(min_length=1, max_length=40)]  # base64


class Photos(BaseModel):
    back: str | None = None
    belly: str | None = None
    side: str | None = None  # 펼친 등 쪽 사진이 없을 때만


class EnlargeRequest(BaseModel):
    photo: str
    # (위, 아래). 사진의 맨 위가 0, 맨 아래가 1000
    areas: Annotated[list[tuple[float, float]], Field(min_length=1, max_length=20)]


class OutlineRequest(BaseModel):
    photos: Photos
    reading: dict[str, Any]


class Color(BaseModel):
    name: str
    photos: Photos


class MakeRequest(BaseModel):
    colors: Annotated[list[Color], Field(min_length=1, max_length=12)]  # 첫 색이 AI가 읽은 사진
    reading: dict[str, Any]
    sizes: list[dict[str, Any]]
    sizeMeasureType: Literal["garment", "body"] | None = None


@app.middleware("http")
async def limit_body(request: Request, call_next) -> Response:
    """본문을 읽기 전에 크기를 본다. 크기를 안 알려 주는 요청은 받지 않는다."""
    size = request.headers.get("content-length", "")
    if request.method == "POST" and (not size.isdecimal() or int(size) > MAX_BODY):
        return JSONResponse({"detail": "too_large"}, status_code=413)
    return await call_next(request)


@app.exception_handler(RequestValidationError)
async def bad_request(_: Request, __: RequestValidationError) -> Response:
    # 기본 답에는 받은 사진이 그대로 들어가서 이유만 보낸다
    return JSONResponse({"detail": "bad_request"}, status_code=422)


# async def가 아니어서 FastAPI가 다른 스레드에서 부른다. 오래 걸려도 서버가 멈추지 않는다
@app.post("/panels")
def panels(body: PanelsRequest) -> dict[str, Any]:
    pieces = likely([piece for photo in body.photos for piece in split(_open(photo))], MAX_PANELS)
    if not pieces:
        raise HTTPException(422, "no_photo")
    return {"sheet": _pack(contact_sheet(pieces)), "panels": [_pack(piece) for piece in pieces]}


@app.post("/views")
def views(photos: Photos) -> dict[str, str]:
    return {side: _pack(square_view(_open(photo))) for side, photo in photos if photo}


@app.post("/enlarge")
def enlarge(body: EnlargeRequest) -> dict[str, Any]:
    """작은 글자를 읽기 좋게 두 배로 키운 사진들. 겹치는 자리는 한 장으로 합친다."""
    photo = _open(body.photo)
    height, width = photo.shape[:2]
    around = max(AROUND[0], AROUND[1] * height)
    parts: list[list[int]] = []
    for top, bottom in sorted(body.areas):
        start = int(max(0, top / 1000 * height - around))
        end = int(min(height, bottom / 1000 * height + around))
        if parts and start <= parts[-1][1]:
            parts[-1][1] = max(parts[-1][1], end)
        elif start < end:
            parts.append([start, end])
    if not parts:
        raise HTTPException(422, "bad_photo")
    scales = [min(2, LONGEST / max(width, end - start)) for start, end in parts]
    return {"photos": [_pack(_scaled(photo[a:b], scale)) for (a, b), scale in zip(parts, scales, strict=True)]}


@app.post("/outline")
def outline(body: OutlineRequest) -> dict[str, Any]:
    """AI가 짚은 점과 네모로 그린 선과 꼭짓점"""
    try:
        return fill(body.reading, {side: _open(photo) for side, photo in body.photos if photo})
    except BROKEN as error:
        raise _cannot_make(error) from error


@app.post("/make")
def make(body: MakeRequest) -> dict[str, Any]:
    sizes = garment_sizes(body.sizes, body.sizeMeasureType)
    if not sizes:
        raise HTTPException(422, "no_sizes")
    colors = [
        {"name": color.name, "photos": {side: _open(photo) for side, photo in color.photos if photo}}
        for color in body.colors
    ]
    try:
        clothes = make_clothes(colors, body.reading, sizes)
    except BROKEN as error:
        raise _cannot_make(error) from error
    return {"clothes": [made | {"texture": _pack(made["texture"], 88)} for made in clothes]}


@app.get("/health")
def health() -> dict[str, str]:
    return {"status": "ok"}


def _scaled(photo: np.ndarray, scale: float) -> np.ndarray:
    way = cv2.INTER_CUBIC if scale > 1 else cv2.INTER_AREA
    return cv2.resize(photo, None, fx=scale, fy=scale, interpolation=way)


def _cannot_make(error: Exception) -> HTTPException:
    # 우리가 쓴 이유(doubt.py)만 그대로 남긴다. 다른 에러의 글에는 받은 값이 들어 있을 수 있다
    reason = str(error) if isinstance(error, Misread) else type(error).__name__
    log.error("옷을 만들다 실패함: %s", reason)
    return HTTPException(422, f"cannot_make: {reason}")


def _open(data: str) -> np.ndarray:
    try:
        raw = np.frombuffer(base64.b64decode(data, validate=True), np.uint8)
    except (binascii.Error, ValueError) as error:
        raise HTTPException(422, "bad_photo") from error
    photo = cv2.imdecode(raw, cv2.IMREAD_UNCHANGED) if len(raw) else None
    if photo is None:
        raise HTTPException(422, "bad_photo")
    if photo.dtype != np.uint8:
        photo = (photo / 257).astype(np.uint8)
    if photo.ndim == 2:
        return cv2.cvtColor(photo, cv2.COLOR_GRAY2BGR)
    if photo.shape[2] == 4:  # 투명한 배경은 흰색으로
        clear = photo[..., 3:] / 255
        return np.uint8(photo[..., :3] * clear + 255 * (1 - clear))
    return photo


def _pack(photo: np.ndarray, quality: int = 92) -> str:
    """WebP로 줄여 base64로 적는다."""
    done, data = cv2.imencode(".webp", photo, [cv2.IMWRITE_WEBP_QUALITY, quality])
    if not done:
        raise HTTPException(500, "error")
    return base64.b64encode(data).decode()


if __name__ == "__main__":
    uvicorn.run(app, host=HOST, port=PORT)
