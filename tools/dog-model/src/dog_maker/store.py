"""다 만든 dog.bin을 S3의 dogs/에 둔다. 서버를 바꾸거나 꺼도, 서버가 둘이어도 같은 파일을 본다.

S3_BUCKET이 비어 있으면(내 컴퓨터) 아무것도 하지 않고, 서버는 전처럼 폴더만 쓴다.
S3가 안 되어도 오류를 내지 않는다. 까닭은 로그에 남고, 폴더에 있는 파일은 나중에 다시 보낸다(send_all).
어느 파일이 S3에 있는지는 이 파일만 안다. 옮긴 뒤 확인: python -m dog_maker.store
"""

import base64
import hashlib
import logging
import os
import re
import sys
import tempfile
import threading
import time
from concurrent.futures import Future, ThreadPoolExecutor, wait
from functools import lru_cache
from pathlib import Path

FOLDER = Path(os.environ.get("DOG_MAKER_DIR") or Path(tempfile.gettempdir()) / "dog-maker")
BUCKET, REGION = os.environ.get("S3_BUCKET", ""), os.environ.get("S3_REGION", "")
PREFIX = "dogs/"  # products/ 아래는 CloudFront로 누구나 볼 수 있어 쓰지 않는다
NAME = re.compile(r"v\d+-[0-9a-f]{32}\.bin")
SAVE_SECONDS = 15  # 올리는 것을 이보다 오래 기다리지 않는다. 못 올린 것은 나중에 다시 보낸다
REST_SECONDS = 60  # S3에 연결되지 않으면 이만큼 쉰다. 물을 때마다 기다리지 않게 한다
FRESH_SECONDS = 24 * 3600  # 보는 강아지의 저장 날짜를 이만큼 지날 때마다 새로 고친다
SEND_EVERY = 600  # 아직 S3에 없는 파일을 다시 보내는 간격(초)
_TYPE = "application/octet-stream"

log = logging.getLogger("uvicorn.error")

_pool = ThreadPoolExecutor(4, thread_name_prefix="s3")
_checked: dict[str, float] = {}  # S3에 있는 것을 확인한 파일과 그 저장 날짜
_checking: set[str] = set()
_lock = threading.Lock()
_rest_until = 0.0
_told_403 = 0.0


class Unavailable(Exception):
    """S3가 답하지 않거나 받아 주지 않음"""


def save(names: list[str], data: bytes) -> bool:
    """다 올라갈 때까지 기다린다. 못 올렸으면 False"""
    if not BUCKET:
        return False
    for name in names:
        _checked.pop(name, None)
    jobs = [_pool.submit(_put, name, data) for name in names]
    done, late = wait(jobs, timeout=SAVE_SECONDS)
    if late:
        log.error("S3에 올리는 데 %d초가 넘어 기다리지 않음", SAVE_SECONDS)
    is_saved = not late and all([_is_ok(job) for job in done])
    if not is_saved:
        log.warning("만든 강아지를 폴더에만 둠. %d분마다 S3로 다시 보낸다", SEND_EVERY // 60)
    return is_saved


def load(name: str) -> bytes | None:
    """S3에 없거나 S3가 안 되면 None"""
    if not BUCKET:
        return None
    try:
        answer = _call("get_object", name)
        return answer and _read(answer["Body"])
    except Unavailable:
        return None


def touch(file: Path) -> None:
    """누가 본 강아지다. S3의 자동 삭제는 저장한 날부터 세므로, 하루에 한 번 저장 날짜를 새로 고친다. 뒤에서 한다"""
    if not BUCKET or time.time() - _checked.get(file.name, 0) < FRESH_SECONDS:
        return
    with _lock:
        if file.name in _checking:
            return
        _checking.add(file.name)
    _pool.submit(_touch, file)


def is_safe(name: str) -> bool:
    """폴더에서 지워도 되는지. S3를 쓰면 거기 있는 것을 확인한 파일만 지운다"""
    return not BUCKET or name in _checked


def send_all(folder: Path) -> None:
    """폴더에만 있는 파일을 S3로 보낸다. S3를 쓰기 전에 만든 것과, 그때 못 올린 것이다. 폴더의 파일은 지우지 않는다"""
    files = [file for file in folder.glob("v*.bin") if NAME.fullmatch(file.name)]
    left = [file for file in files if file.name not in _checked]
    sent = 0
    for file in left:
        try:
            sent += _keep(file, is_seen=False)
        except Unavailable:
            break
        except OSError as error:
            log.error("S3로 보낼 파일을 읽지 못함: %s", type(error).__name__)
    if left:
        safe = sum(file.name in _checked for file in files)
        log.info(
            "S3 옮기기: 폴더 %d개 가운데 %d개가 S3에 있음 (새로 보냄 %d개)", len(files), safe, sent
        )


def keep_sending(folder: Path) -> None:
    check_rights()
    while True:
        try:
            send_all(folder)
        except Exception as error:  # 여기서 멈추면 그 뒤로 못 올린 파일이 남는다
            log.error("S3로 보내다 실패함: %s", type(error).__name__)
        time.sleep(SEND_EVERY)


def check_rights() -> bool:
    """권한이 없을 때와 파일이 없을 때 S3의 답이 똑같이 403일 수 있다. 켤 때 한 번 써 보고 어느 쪽인지 로그에 남긴다"""
    try:
        _put("check", b"ok", is_dog=False)
        answer = _call("get_object", "check")
        if answer is None:
            log.error("S3 확인: 올리기는 되는데 읽기가 안 됨. s3:GetObject 권한을 확인하세요")
            return False
        _read(answer["Body"])
    except Unavailable:
        log.error("S3 확인: %s의 %s에 쓰지 못함. 만든 강아지를 폴더에만 둔다", BUCKET, PREFIX)
        return False
    status = _status_of_missing()
    if status == 404:
        log.info("S3 확인: 올리기, 읽기, 목록 보기 권한이 모두 있음")
    else:
        log.warning(
            "S3 확인: 올리기와 읽기는 됨. 없는 파일에 %s로 답함(s3:ListBucket 권한 없음)", status
        )
    return True


def _touch(file: Path) -> None:
    try:
        _keep(file, is_seen=True)
    except Unavailable:
        pass
    except Exception as error:
        log.error("S3의 저장 날짜를 고치지 못함: %s", type(error).__name__)
    finally:
        with _lock:
            _checking.discard(file.name)


def _keep(file: Path, is_seen: bool) -> bool:
    """S3에 같은 내용이 있는지 보고, 없으면 올린다. 누가 본 파일인데 오래됐으면 저장 날짜를 고친다. 올렸으면 True"""
    data = file.read_bytes()
    answer = _head(file.name)
    if answer is None or not _is_same(answer, file.name, data):
        _put(file.name, data)
        return True
    saved = answer["LastModified"].timestamp()
    if is_seen and time.time() - saved > FRESH_SECONDS:
        # 자기 자신에게 덮어 복사하면 저장 날짜가 오늘이 된다. 읽기와 쓰기 권한만 있으면 된다
        source = {"Bucket": BUCKET, "Key": PREFIX + file.name}
        more = {"MetadataDirective": "REPLACE", "ContentType": _TYPE, "ChecksumAlgorithm": "SHA256"}
        if _call("copy_object", file.name, CopySource=source, **more) is None:
            raise Unavailable
        saved = time.time()
    _checked[file.name] = saved
    return False


def _put(name: str, data: bytes, is_dog: bool = True) -> None:
    # 받은 내용이 이 값과 다르면 S3가 저장하지 않는다. 그래서 성공했으면 내용도 맞다
    more = {"ContentType": _TYPE, "ChecksumAlgorithm": "SHA256", "ChecksumSHA256": _sum(data)}
    if _call("put_object", name, Body=data, **more) is None:
        raise Unavailable
    if is_dog:
        _checked[name] = time.time()


def _head(name: str) -> dict | None:
    return _call("head_object", name, ChecksumMode="ENABLED")


def _is_same(answer: dict, name: str, data: bytes) -> bool:
    """S3가 저장할 때 잰 값으로 견준다. 손으로 올린 파일처럼 그 값이 없으면 받아서 견준다"""
    found = answer.get("ChecksumSHA256")
    return found == _sum(data) if found else load(name) == data


def _sum(data: bytes) -> str:
    return base64.b64encode(hashlib.sha256(data).digest()).decode()


def _call(work: str, name: str, **more) -> dict | None:
    """없는 파일이면 None. 목록 보기 권한이 없으면 없는 파일도 403이라 둘 다 없는 것으로 보고, 403만 로그에 남긴다"""
    global _told_403
    from botocore.exceptions import BotoCoreError, ClientError

    if time.time() < _rest_until:
        raise Unavailable
    try:
        return getattr(_s3(), work)(Bucket=BUCKET, Key=PREFIX + name, **more)
    except ClientError as error:
        status = error.response["ResponseMetadata"].get("HTTPStatusCode")
        if status == 404:
            return None
        if status == 403:
            if time.time() - _told_403 > REST_SECONDS:  # 옛 버전을 찾을 때 잇따라 나올 수 있다
                _told_403 = time.time()
                log.warning("S3가 %s에 403으로 답함: 없는 파일이거나 권한이 없음", work)
            return None
        reason = error.response.get("Error", {}).get("Code", "ClientError")
    except BotoCoreError as error:
        reason = type(error).__name__
    _rest(work, reason)
    raise Unavailable


def _read(body) -> bytes:
    """받는 도중에 끊기는 것도 S3가 안 되는 것으로 본다"""
    from botocore.exceptions import BotoCoreError

    try:
        return body.read()
    except (BotoCoreError, OSError) as error:
        _rest("get_object", type(error).__name__)
        raise Unavailable from error


def _rest(work: str, reason: str) -> None:
    """에러 전문에는 계정 정보가 섞일 수 있어 종류만 남긴다"""
    global _rest_until
    _rest_until = time.time() + REST_SECONDS
    log.error("S3가 안 됨: %s (%s). %d초 쉬고 다시 해 본다", work, reason, REST_SECONDS)


def _is_ok(job: Future) -> bool:
    error = job.exception()
    if error and not isinstance(error, Unavailable):
        log.error("S3에 올리지 못함: %s", type(error).__name__)
    return error is None


@lru_cache
def _s3():
    """로그인 정보는 boto3가 서버의 IAM 역할에서 스스로 찾는다. 백엔드의 app/core/storage.py와 같은 방식이다"""
    import boto3
    from botocore.config import Config

    return boto3.client(
        "s3",
        region_name=REGION,
        endpoint_url=f"https://s3.{REGION}.amazonaws.com",
        config=Config(
            signature_version="s3v4",
            connect_timeout=3,
            read_timeout=10,
            retries={"total_max_attempts": 2},
        ),
    )


def _status_of_missing() -> int | None:
    from botocore.exceptions import BotoCoreError, ClientError

    try:
        _s3().head_object(Bucket=BUCKET, Key=PREFIX + "no-such-file")
    except ClientError as error:
        return error.response["ResponseMetadata"].get("HTTPStatusCode")
    except BotoCoreError:
        return None
    return 200


def compare(folder: Path) -> bool:
    """폴더의 파일이 모두 S3에 같은 내용으로 있는지 하나씩 견준다. 아무것도 바꾸지 않는다"""
    files = sorted(file for file in folder.glob("v*.bin") if NAME.fullmatch(file.name))
    missing, different = [], []
    for file in files:
        answer = _head(file.name)
        if answer is None:
            missing.append(file.name)
        elif not _is_same(answer, file.name, file.read_bytes()):
            different.append(file.name)
    same = len(files) - len(missing) - len(different)
    print(
        f"폴더 {len(files)}개: S3에 같은 내용 {same}개, 없음 {len(missing)}개, 다름 {len(different)}개"
    )
    for title, names in (("없음", missing), ("다름", different)):
        for name in names:
            print(f"  {title}: {name}")
    return not missing and not different


if __name__ == "__main__":
    logging.basicConfig(format="%(message)s")
    if not BUCKET:
        sys.exit("S3_BUCKET이 비어 있어 S3를 쓰지 않는 서버입니다.")
    try:
        is_all_there = compare(FOLDER)
    except Unavailable:
        sys.exit("S3에 연결하지 못해 확인하지 못했습니다.")
    print(
        "모두 옮겨졌습니다."
        if is_all_there
        else "아직 다 옮겨지지 않았습니다. 10분마다 다시 보냅니다."
    )
    sys.exit(0 if is_all_there else 1)
