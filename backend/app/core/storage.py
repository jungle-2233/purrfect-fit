"""사진 파일을 저장하고, 지우고, 화면에서 열 주소로 바꾼다. 강아지, 상품, 후기 사진이 함께 쓴다.

S3_BUCKET이 있으면 S3에, 없으면 이 컴퓨터의 폴더(개발용)에 저장한다.
운영(COOKIE_SECURE=true)에서는 폴더를 쓰지 않는다.
그때 S3_BUCKET이 없으면 서버는 켜지고 사진 올리기만 503이다.
어디에 저장되는지는 이 파일만 안다. 다른 코드는 s3_key만 주고받는다.
"""

import logging
import re
from functools import lru_cache
from pathlib import Path
from typing import Any
from uuid import uuid4

import boto3
from botocore.config import Config
from botocore.exceptions import BotoCoreError, ClientError
from fastapi import APIRouter, HTTPException
from fastapi.responses import FileResponse

from app.core.config import settings
from app.core.images import CONTENT_TYPES, Image, to_image

UPLOAD_DIR = Path(__file__).parents[2] / "uploads"
URL_SECONDS = 15 * 60  # S3 주소가 열려 있는 시간
_KEY = re.compile(r"[a-z]+(/[0-9a-z-]+)+\.(jpg|png|webp)")
_FAILURES = (BotoCoreError, ClientError, OSError)

logger = logging.getLogger(__name__)
router = APIRouter(prefix="/files", tags=["files"])


def save_image(folder: str, image: Image) -> str:
    """사진을 folder(예: pets/<강아지 번호>) 밑에 새 이름으로 저장하고 s3_key를 돌려준다."""
    key = f"{folder}/{uuid4()}.{image.extension}"
    if _is_missing_bucket():
        logger.error("S3_BUCKET이 비어 있어 사진을 저장하지 못했습니다.")
        raise _save_failed()
    try:
        if settings.s3_bucket:
            _s3().put_object(
                Bucket=settings.s3_bucket,
                Key=key,
                Body=image.data,
                ContentType=CONTENT_TYPES[image.extension],
            )
        else:
            path = UPLOAD_DIR / key
            path.parent.mkdir(parents=True, exist_ok=True)
            path.write_bytes(image.data)
    except _FAILURES as error:
        logger.error("사진을 저장하지 못했습니다: %s (%s)", key, _reason(error))
        delete_image(key)  # 저장됐는데 응답만 못 받았거나 쓰다 만 파일이 남았을 수 있다
        raise _save_failed() from error
    return key


def load_image(key: str) -> Image | None:
    """저장한 사진을 읽는다. 없거나 사진이 아니면 None이고 로그를 남긴다."""
    try:
        if settings.s3_bucket:
            data = _s3().get_object(Bucket=settings.s3_bucket, Key=key)["Body"].read()
        elif _KEY.fullmatch(key):  # 정해진 모양의 이름만 받아 폴더 밖의 파일을 읽지 못하게 한다
            data = (UPLOAD_DIR / key).read_bytes()
        else:
            data = b""
    except _FAILURES as error:
        logger.error("사진을 읽지 못했습니다: %s (%s)", key, _reason(error))
        return None
    image = to_image(data)
    if image is None:
        logger.error("사진이 아닙니다: %s", key)
    return image


def delete_image(key: str) -> None:
    """DB 저장이 끝난 뒤에 부른다. 지우지 못해도 요청은 성공으로 두고 로그만 남긴다."""
    if _is_missing_bucket():
        logger.error("S3_BUCKET이 비어 있어 사진 파일을 지우지 못했습니다: %s", key)
        return
    try:
        if settings.s3_bucket:
            _s3().delete_object(Bucket=settings.s3_bucket, Key=key)
        else:
            (UPLOAD_DIR / key).unlink(missing_ok=True)
    except _FAILURES as error:
        logger.error("사진 파일을 지우지 못해 남아 있습니다: %s (%s)", key, _reason(error))


def image_url(key: str) -> str:
    """s3_key를 화면에서 열리는 주소로 바꾼다. S3 주소는 URL_SECONDS가 지나면 열리지 않는다."""
    if settings.s3_bucket:
        return _s3().generate_presigned_url(
            "get_object",
            Params={"Bucket": settings.s3_bucket, "Key": key},
            ExpiresIn=URL_SECONDS,
        )
    return f"{settings.local_api_url}/api/files/{key}"


@router.get("/{key:path}", include_in_schema=False)
def read_local_file(key: str) -> FileResponse:
    """이 컴퓨터에 저장한 사진을 보여 준다. 운영이거나 S3를 쓸 때는 언제나 404다."""
    path = UPLOAD_DIR / key
    # 정해진 모양의 이름만 받아 폴더 밖의 파일을 읽지 못하게 한다
    is_local = not settings.s3_bucket and not settings.cookie_secure
    if not is_local or not _KEY.fullmatch(key) or not path.is_file():
        raise HTTPException(404, "사진을 찾을 수 없습니다.")
    return FileResponse(
        path,
        media_type=CONTENT_TYPES[path.suffix[1:]],
        headers={"X-Content-Type-Options": "nosniff"},
    )


@lru_cache
def _s3() -> Any:
    """로그인 정보는 boto3가 서버의 IAM 역할이나 AWS 환경 변수에서 스스로 찾는다."""
    return boto3.client(
        "s3",
        region_name=settings.s3_region,
        # 지역 주소를 적지 않으면 새 버킷의 presigned URL이 다른 주소로 넘어가다 깨진다
        endpoint_url=f"https://s3.{settings.s3_region}.amazonaws.com",
        config=Config(
            signature_version="s3v4",
            s3={"addressing_style": "virtual"},
            connect_timeout=5,
            read_timeout=20,
            retries={"total_max_attempts": 2},
        ),
    )


def _is_missing_bucket() -> bool:
    """운영인데 S3_BUCKET이 비어 있는지. 서버 폴더에 저장하면 배포할 때 사진이 사라진다."""
    return settings.cookie_secure and not settings.s3_bucket


def _save_failed() -> HTTPException:
    return HTTPException(503, "사진을 저장하지 못했습니다. 잠시 후 다시 시도해 주세요.")


def _reason(error: Exception) -> str:
    """로그에 남길 이유. 에러 전문에는 계정 정보가 섞일 수 있어 종류만 남긴다."""
    if isinstance(error, ClientError):
        return error.response.get("Error", {}).get("Code", "ClientError")
    return type(error).__name__
