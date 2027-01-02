"""글쓰기 form을 읽고, 사진을 모르는 사람에게 보여 줘도 되는 상태로 바꾼다."""

from collections.abc import AsyncGenerator
from typing import Annotated, Any, NamedTuple

from fastapi import Depends, HTTPException, Request
from fastapi.exceptions import RequestValidationError
from pydantic import ValidationError
from python_multipart.exceptions import FormParserError
from starlette.datastructures import UploadFile
from starlette.formparsers import MultiPartException, MultiPartParser

from app.community.schemas import PostCreate
from app.core.images import FORM_BYTES, MAX_BYTES, Image, clean_one

MAX_PHOTOS = 5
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
