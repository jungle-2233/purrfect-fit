"""상품 등록 form을 읽고, 사진을 손님에게 보여 줘도 되는 상태로 바꾼다."""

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

from app.core.images import FORM_BYTES, MAX_BYTES, Image, clean_one
from app.seller.product_schemas import ProductCreate

MAX_DETAILS = 9
MAX_TOTAL = 50 * 1024 * 1024
DETAIL_WIDTH = 1600
DETAIL_PIXELS = 25_000_000  # 폭 860px이면 길이 29,000px까지

PRODUCT_BODY: dict[str, Any] = {
    "requestBody": {
        "required": True,
        "content": {
            "multipart/form-data": {
                "schema": {
                    "type": "object",
                    "required": ["data", "cover"],
                    "properties": {
                        "data": {"type": "string", "description": "ProductCreate JSON"},
                        "cover": {"type": "string", "format": "binary"},
                        "details": {
                            "type": "array",
                            "maxItems": MAX_DETAILS,
                            "items": {"type": "string", "format": "binary"},
                        },
                    },
                }
            }
        },
    }
}

# 긴 상세 사진을 여러 장 동시에 펼치면 서버 메모리가 모자랄 수 있다
_one_at_a_time = asyncio.Semaphore(1)


class ProductForm(NamedTuple):
    data: ProductCreate
    cover: Image
    details: list[Image]


async def read_product_form(request: Request) -> ProductForm:
    """라우터 함수에서 로그인보다 뒤, db보다 앞에 적는다.

    그래야 로그인하지 않은 요청의 파일을 받지 않고, 사진을 받는 동안 DB 자리를 잡지 않는다.
    """
    if "content-type" not in request.headers:  # 없으면 MultiPartParser가 KeyError를 낸다
        raise _wrong_form()
    parser = MultiPartParser(
        request.headers, _limited(request), max_files=MAX_DETAILS + 1, max_fields=1
    )
    try:
        form = await parser.parse()
    except (MultiPartException, FormParserError) as error:
        raise _wrong_form() from error
    try:
        text, cover = form.get("data"), form.get("cover")
        details = [file for file in form.getlist("details") if isinstance(file, UploadFile)]
        if not isinstance(text, str) or not isinstance(cover, UploadFile):
            raise _wrong_form()
        try:
            data = ProductCreate.model_validate_json(text)
        except ValidationError as error:
            raise RequestValidationError(error.errors(include_context=False)) from error
        return ProductForm(
            data,
            await clean_one(await _read(cover)),
            [await _clean_detail(await _read(file)) for file in details],
        )
    finally:
        await form.close()


ProductUpload = Annotated[ProductForm, Depends(read_product_form)]


async def _clean_detail(data: bytes) -> Image:
    async with _one_at_a_time:
        return await run_in_threadpool(clean_detail, data)


def clean_detail(data: bytes) -> Image:
    """찍은 장소와 기기 정보를 없앤 JPG로 바꾼다.

    세로로 긴 상세 사진을 긴 변에 맞춰 줄이면 사이즈표를 읽을 수 없어서 폭만 맞춘다.
    """
    try:
        with PIL.Image.open(BytesIO(data), formats=("JPEG", "PNG", "WEBP")) as photo:
            if photo.width * photo.height > DETAIL_PIXELS:
                raise HTTPException(413, "상세 사진이 너무 큽니다. 나누거나 줄여서 올려 주세요.")
            upright = PIL.ImageOps.exif_transpose(photo)
            upright.thumbnail((DETAIL_WIDTH, upright.height))
            clean = PIL.Image.new("RGB", upright.size, "white")
            if upright.has_transparency_data:
                layer = upright.convert("RGBA")
                clean.paste(layer, mask=layer)
            else:
                clean.paste(upright.convert("RGB"))
    except (OSError, ValueError, SyntaxError, PIL.Image.DecompressionBombError) as error:
        raise HTTPException(415, "JPG, PNG, WebP 사진만 올릴 수 있습니다.") from error
    output = BytesIO()
    clean.save(output, "JPEG", quality=85)
    return Image(output.getvalue(), "jpg")


async def _read(file: UploadFile) -> bytes:
    data = await file.read()
    if len(data) > MAX_BYTES:
        raise HTTPException(
            413, f"사진은 한 장에 {MAX_BYTES // 1024 // 1024}MB까지 올릴 수 있습니다."
        )
    return data


async def _limited(request: Request) -> AsyncGenerator[bytes]:
    """너무 큰 요청은 끝까지 받지 않고 멈춘다."""
    size = 0
    async for chunk in request.stream():
        size += len(chunk)
        if size > MAX_TOTAL + FORM_BYTES:
            raise HTTPException(
                413, f"사진은 모두 합쳐 {MAX_TOTAL // 1024 // 1024}MB까지 올릴 수 있습니다."
            )
        yield chunk


def _wrong_form() -> HTTPException:
    return HTTPException(
        422, f"상품 정보와 대표 사진 1장이 필요하고, 상세 사진은 {MAX_DETAILS}장까지입니다."
    )
