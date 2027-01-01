"""올라온 사진을 받아 크기와 형식을 확인한다. 강아지, 상품, 후기 사진이 함께 쓴다."""

import asyncio
from collections.abc import AsyncGenerator
from dataclasses import dataclass
from io import BytesIO
from typing import Annotated, Any
from urllib.parse import quote

import PIL.Image
import PIL.ImageOps
from fastapi import Depends, HTTPException, Request
from fastapi.concurrency import run_in_threadpool
from python_multipart.exceptions import FormParserError
from starlette.datastructures import UploadFile
from starlette.formparsers import MultiPartException, MultiPartParser

from app.core.config import settings

MAX_BYTES = 15 * 1024 * 1024
MAX_PIXELS = 50_000_000  # 4,800만 화소 휴대폰 사진까지 받는다
PHOTO_SIDE = 1600  # 긴 변의 최대 길이
FORM_BYTES = 16 * 1024  # 사진 말고 form 형식 자체가 차지하는 몫
CONTENT_TYPES = {"jpg": "image/jpeg", "png": "image/png", "webp": "image/webp"}

# 큰 사진을 여러 장 동시에 펼치면 서버 메모리가 모자랄 수 있어 한 장씩 처리한다
_one_at_a_time = asyncio.Semaphore(1)

# FastAPI의 File()을 쓰지 않아 API 문서에 직접 적는다
IMAGE_BODY: dict[str, Any] = {
    "requestBody": {
        "required": True,
        "content": {
            "multipart/form-data": {
                "schema": {
                    "type": "object",
                    "required": ["file"],
                    "properties": {"file": {"type": "string", "format": "binary"}},
                }
            }
        },
    }
}


def build_public_image_url(key: str) -> str:
    """공개 이미지(S3 객체 키)를 IMAGE_BASE_URL 기준 공개 주소로 변환한다."""
    return f"{settings.image_base_url.rstrip('/')}/{quote(key.lstrip('/'))}"


@dataclass(frozen=True)
class Image:
    data: bytes
    extension: str  # CONTENT_TYPES의 이름. 올린 파일의 이름이 아니라 내용을 보고 정한다


async def read_image(request: Request) -> Image:
    """form의 file 칸에서 사진 한 장을 꺼낸다.

    FastAPI의 File()은 로그인을 확인하기 전에 파일을 끝까지 받는다. 그래서 직접 읽으며,
    라우터 함수에서 로그인 의존성보다 뒤에 적어야 로그인하지 않은 요청의 파일을 받지 않는다.
    """
    if "content-type" not in request.headers:  # 없으면 MultiPartParser가 KeyError를 낸다
        raise HTTPException(422, "file 칸에 사진 한 장을 보내야 합니다.")
    parser = MultiPartParser(request.headers, _limited(request), max_files=1, max_fields=0)
    try:
        form = await parser.parse()
    except (MultiPartException, FormParserError) as error:
        raise HTTPException(422, "file 칸에 사진 한 장을 보내야 합니다.") from error
    try:
        file = form.get("file")
        if not isinstance(file, UploadFile):
            raise HTTPException(422, "file 칸에 사진 한 장을 보내야 합니다.")
        data = await file.read()
    finally:
        await form.close()
    if len(data) > MAX_BYTES:
        raise _too_large()
    extension = _extension(data)
    if extension is None:
        raise HTTPException(415, "JPG, PNG, WebP 사진만 올릴 수 있습니다.")
    return Image(data, extension)


ImageUpload = Annotated[Image, Depends(read_image)]


async def clean_one(data: bytes) -> Image:
    async with _one_at_a_time:
        return await run_in_threadpool(clean_photo, data)


def clean_photo(data: bytes) -> Image:
    """사진을 새로 그려 찍은 장소와 기기 정보를 없애고, 화면에 맞게 줄인 JPG로 바꾼다."""
    try:
        with PIL.Image.open(BytesIO(data), formats=("JPEG", "PNG", "WEBP")) as photo:
            if photo.width * photo.height > MAX_PIXELS:
                raise HTTPException(413, "사진이 너무 큽니다. 크기를 줄여서 올려 주세요.")
            # 큰 JPG는 처음부터 줄여서 펼친다. 4,800만 화소 사진의 메모리가 260MB에서 75MB로 준다
            photo.draft("RGB", (PHOTO_SIDE, PHOTO_SIDE))
            photo.thumbnail((PHOTO_SIDE, PHOTO_SIDE))  # 원본보다 키우지는 않는다
            # 사진을 돌려 둔 표시도 함께 지워지므로 먼저 바로 세운다
            upright = PIL.ImageOps.exif_transpose(photo).convert("RGBA")
    except (OSError, ValueError, SyntaxError, PIL.Image.DecompressionBombError) as error:
        raise HTTPException(415, "JPG, PNG, WebP 사진만 올릴 수 있습니다.") from error
    # 새 그림에 색만 옮겨 원본에 붙어 있던 정보가 따라오지 않게 한다. 투명한 곳은 흰색이 된다
    clean = PIL.Image.new("RGB", upright.size, "white")
    clean.paste(upright, mask=upright)
    output = BytesIO()
    clean.save(output, "JPEG", quality=85)
    return Image(output.getvalue(), "jpg")


async def read_clean_image(image: ImageUpload) -> Image:
    """모르는 사람에게 보여 줄 사진. 찍은 장소와 기기 정보를 지운다."""
    return await clean_one(image.data)


CleanImageUpload = Annotated[Image, Depends(read_clean_image)]


async def _limited(request: Request) -> AsyncGenerator[bytes]:
    """너무 큰 파일은 끝까지 받지 않고 멈춘다."""
    size = 0
    async for chunk in request.stream():
        size += len(chunk)
        if size > MAX_BYTES + FORM_BYTES:
            raise _too_large()
        yield chunk


def to_image(data: bytes) -> Image | None:
    """파일 내용을 보고 형식을 정한다. 이름은 .jpg인데 내용은 WebP인 상품 사진이 많다."""
    extension = _extension(data)
    return None if extension is None else Image(data, extension)


def _too_large() -> HTTPException:
    return HTTPException(413, f"사진은 {MAX_BYTES // 1024 // 1024}MB까지 올릴 수 있습니다.")


def _extension(data: bytes) -> str | None:
    """파일 첫머리의 표시로 형식을 알아낸다."""
    if data.startswith(b"\xff\xd8\xff"):
        return "jpg"
    if data.startswith(b"\x89PNG\r\n\x1a\n") and data[12:16] == b"IHDR":
        return "png"
    if data.startswith(b"RIFF") and data[8:15] == b"WEBPVP8":
        return "webp"
    return None
