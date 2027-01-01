"""기록과 사진을 form 하나로 받는다."""

from collections.abc import AsyncGenerator
from typing import Annotated, Any, NamedTuple

from fastapi import Depends, HTTPException, Request
from fastapi.exceptions import RequestValidationError
from pydantic import ValidationError
from python_multipart.exceptions import FormParserError
from starlette.datastructures import UploadFile
from starlette.formparsers import MultiPartException, MultiPartParser

from app.community.photos import clean_one
from app.core.images import FORM_BYTES, MAX_BYTES, Image
from app.visit_records.schemas import RecordCreate

MAX_PHOTOS = 5
FIELDS = {"memo": "memo", "specialNote": "special_note"}

# FastAPI의 File()을 쓰지 않아 API 문서에 직접 적는다
RECORD_BODY: dict[str, Any] = {
    "requestBody": {
        "required": True,
        "content": {
            "multipart/form-data": {
                "schema": {
                    "type": "object",
                    "properties": {
                        "checks": {"type": "array", "items": {"type": "string"}},
                        "memo": {"type": "string", "maxLength": 300},
                        "specialNote": {"type": "string", "maxLength": 500},
                        "files": {
                            "type": "array",
                            "maxItems": MAX_PHOTOS,
                            "items": {"type": "string", "format": "binary"},
                        },
                    },
                }
            }
        },
    }
}


class RecordForm(NamedTuple):
    data: RecordCreate
    photos: list[Image]


async def read_record_form(request: Request) -> RecordForm:
    """라우터 함수에서 가게를 확인하는 의존성보다 뒤에 적어야 남의 파일을 받지 않는다."""
    if "content-type" not in request.headers:  # 없으면 MultiPartParser가 KeyError를 낸다
        raise _wrong_form()
    parser = MultiPartParser(
        request.headers, _limited(request), max_files=MAX_PHOTOS, max_fields=20
    )
    try:
        form = await parser.parse()
    except (MultiPartException, FormParserError) as error:
        raise _wrong_form() from error
    try:
        try:
            data = RecordCreate(
                checks=form.getlist("checks"),
                **{name: form[key] for key, name in FIELDS.items() if key in form},
            )
        except ValidationError as error:
            raise RequestValidationError(error.errors(include_context=False)) from error
        photos = []
        for file in form.getlist("files"):
            if not isinstance(file, UploadFile):
                raise _wrong_form()
            content = await file.read()
            if len(content) > MAX_BYTES:
                raise _too_large()
            photos.append(await clean_one(content))  # 찍은 장소와 기기 정보를 지운다
    finally:
        await form.close()
    return RecordForm(data, photos)


RecordUpload = Annotated[RecordForm, Depends(read_record_form)]


async def _limited(request: Request) -> AsyncGenerator[bytes]:
    """너무 큰 요청은 끝까지 받지 않고 멈춘다."""
    size = 0
    async for chunk in request.stream():
        size += len(chunk)
        if size > MAX_BYTES * MAX_PHOTOS + FORM_BYTES:
            raise _too_large()
        yield chunk


def _wrong_form() -> HTTPException:
    return HTTPException(
        422, f"기록을 읽지 못했습니다. 사진은 {MAX_PHOTOS}장까지 보낼 수 있습니다."
    )


def _too_large() -> HTTPException:
    return HTTPException(413, f"사진은 한 장에 {MAX_BYTES // 1024 // 1024}MB까지 올릴 수 있습니다.")
