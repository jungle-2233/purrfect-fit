"""글쓰기 form을 읽고, 사진을 모르는 사람에게 보여 줘도 되는 상태로 바꾼다."""

import asyncio
from collections.abc import AsyncGenerator
from io import BytesIO
from typing import Annotated, Any, NamedTuple

import PIL.Image
import PIL.ImageOps
from fastapi import Depends, HTTPException, Request
from fastapi.concurrency import run_in_threadpool
from fastapi.exceptions import RequestValidationError
from pydantic import ValidationError
from python_multipart.exceptions import FormParserError
from starlette.datastructures import UploadFile
from starlette.formparsers import MultiPartException, MultiPartParser

from app.community.schemas import PostCreate
from app.core.images import FORM_BYTES, MAX_BYTES, Image

MAX_PHOTOS = 5
MAX_PIXELS = 50_000_000  # 4,800만 화소 휴대폰 사진까지 받는다
PHOTO_SIDE = 1600  # 긴 변의 최대 길이
FIELDS = {"postId": "post_id", "petId": "pet_id", "content": "content"}

# FastAPI의 File()을 쓰지 않아 API 문서에 직접 적는다
POST_BODY: dict[str, Any] = {
    "requestBody": {
        "required": True,
        "content": {
            "multipart/form-data": {
                "schema": {
                    "type": "object",
                    "required": ["postId", "petId", "files"],
                    "properties": {
                        "postId": {"type": "string", "format": "uuid"},
                        "petId": {"type": "string", "format": "uuid"},
                        "content": {"type": "string", "maxLength": 500},
                        "hashtags": {
                            "type": "array",
                            "maxItems": 10,
                            "items": {"type": "string", "maxLength": 20},
                        },
                        "orderItemIds": {
                            "type": "array",
                            "items": {"type": "string", "format": "uuid"},
                        },
                        "files": {
                            "type": "array",
                            "minItems": 1,
                            "maxItems": MAX_PHOTOS,
                            "items": {"type": "string", "format": "binary"},
                        },
                    },
                }
            }
        },
    }
}

# 큰 사진을 여러 장 동시에 펼치면 서버 메모리가 모자랄 수 있어 한 장씩 처리한다
_one_at_a_time = asyncio.Semaphore(1)


class PostForm(NamedTuple):
    data: PostCreate
    photos: list[Image]


async def read_post_form(request: Request) -> PostForm:
    """글과 사진 1~5장을 함께 받는다.

    라우터 함수에서 로그인 의존성보다 뒤에 적어야 로그인하지 않은 요청의 파일을 받지 않는다.
    """
    if "content-type" not in request.headers:  # 없으면 MultiPartParser가 KeyError를 낸다
        raise _wrong_form()
    parser = MultiPartParser(
        request.headers, _limited(request), max_files=MAX_PHOTOS, max_fields=30
    )
    try:
        form = await parser.parse()
    except (MultiPartException, FormParserError) as error:
        raise _wrong_form() from error
    try:
        files = [file for file in form.getlist("files") if isinstance(file, UploadFile)]
        if not files:
            raise _wrong_form()
        values = {name: form[key] for key, name in FIELDS.items() if key in form}
        try:
            data = PostCreate(
                **values,
                hashtags=form.getlist("hashtags"),
                order_item_ids=form.getlist("orderItemIds"),
            )
        except ValidationError as error:
            raise RequestValidationError(error.errors(include_context=False)) from error
        photos = []
        for file in files:
            content = await file.read()
            if len(content) > MAX_BYTES:
                raise HTTPException(
                    413, f"사진은 한 장에 {MAX_BYTES // 1024 // 1024}MB까지 올릴 수 있습니다."
                )
            photos.append(await clean_one(content))
    finally:
        await form.close()
    return PostForm(data, photos)


PostUpload = Annotated[PostForm, Depends(read_post_form)]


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


async def _limited(request: Request) -> AsyncGenerator[bytes]:
    """너무 큰 요청은 끝까지 받지 않고 멈춘다."""
    size = 0
    async for chunk in request.stream():
        size += len(chunk)
        if size > MAX_BYTES * MAX_PHOTOS + FORM_BYTES:
            raise HTTPException(413, "사진 용량이 너무 큽니다.")
        yield chunk


def _wrong_form() -> HTTPException:
    return HTTPException(422, f"files 칸에 사진을 1장에서 {MAX_PHOTOS}장까지 보내야 합니다.")
