"""사진으로 3D 강아지를 만드는 서버. 이 컴퓨터에서만 열린다. 실행: python -m dog_maker.server

한 마리에 1~2분 걸려서, 부탁을 받으면 번호를 먼저 주고 뒤에서 한 마리씩 만든다.
사진은 메모리에서만 다루고 디스크나 로그에 남기지 않는다. 다 만든 dog.bin만 폴더에 둔다.
"""

import os

# numpy와 torch보다 먼저 정한다. 안 그러면 스레드끼리 다투고, 화면이 3D를 그리는 동안 열 배까지 느려진다
os.environ.setdefault("OPENBLAS_NUM_THREADS", "1")
os.environ.setdefault("OMP_WAIT_POLICY", "PASSIVE")

import hashlib
import logging
import tempfile
import threading
import time
import uuid
from collections.abc import AsyncIterator
from concurrent.futures import ThreadPoolExecutor
from contextlib import asynccontextmanager
from dataclasses import dataclass, field
from pathlib import Path
from queue import Queue
from typing import Annotated

import uvicorn
from dog_look.server import LookRequest, Photo, bad_request, limit_body, look, open_photo
from fastapi import FastAPI, Response
from fastapi.exceptions import RequestValidationError
from fastapi.responses import FileResponse, JSONResponse
from PIL import Image
from pydantic import Field

from .memory import give_back, share_heap

HOST, PORT = "127.0.0.1", 8200
MAX_WAITING = 5  # 이보다 많이 밀리면 받지 않는다
MAX_EARLY = 10  # 미리 읽을 사진이 이만큼 밀리면 더 읽지 않는다. 만들 때 읽어도 된다
VERSION = 3  # 만드는 방법을 고쳐 결과가 달라지면 1을 더한다. 전에 만든 것을 쓰지 않고 새로 만든다
KEEP_SECONDS = 90 * 24 * 3600  # 마지막으로 본 뒤 이만큼 지나면 지운다. 그 뒤에 열면 다시 만든다
JOB_SECONDS = 7 * 24 * 3600  # 끝난 부탁을 기억하는 시간. 다 만든 파일은 이것과 상관없이 남는다
FOLDER = Path(os.environ.get("DOG_MAKER_DIR") or Path(tempfile.gettempdir()) / "dog-maker")

log = logging.getLogger("uvicorn.error")


class DogRequest(LookRequest):
    weightKg: Annotated[float, Field(gt=0, lt=120)] | None = None


@dataclass
class Job:
    ids: list[str]  # 이 강아지의 번호들. 몸무게를 넣기 전에 시작했으면 넣은 뒤의 번호가 더해진다
    photos: dict | None
    weight_kg: float | None
    status: str = "waiting"  # waiting → working → done | failed
    step: str | None = None
    reason: str | None = None
    made: float = field(default_factory=time.time)


jobs: dict[str, Job] = {}
waiting: Queue[str] = Queue()
is_ready = threading.Event()
lock = threading.Lock()
early = ThreadPoolExecutor(2)  # 고르는 대로 미리 읽는 일. 사진 한 장에 코어를 하나씩 쓴다
early_room = threading.BoundedSemaphore(MAX_EARLY)


def _id_of(body: DogRequest) -> str:
    """같은 사진과 몸무게면 같은 번호. 두 번 눌러도 한 번만 만든다. 사진이 없으면 알아낼 수 없다."""
    text = f"{VERSION}:{body.model_dump_json()}".encode()
    return uuid.UUID(bytes=hashlib.sha256(text).digest()[:16]).hex


def _file(dog_id: str) -> Path:
    return FOLDER / f"v{VERSION}-{dog_id}.bin"


def _use_file(dog_id: str) -> bool:
    """다 만든 파일이 있는지. 있으면 지금 본 것으로 적어, 계속 보는 강아지는 지워지지 않게 한다"""
    try:
        os.utime(_file(dog_id))
    except FileNotFoundError:
        return False
    return True


def _save(ids: list[str], data: bytes) -> None:
    for dog_id in ids:
        part = _file(dog_id).with_suffix(".part")
        part.write_bytes(data)
        part.replace(_file(dog_id))  # 반쯤 쓴 파일이 나가지 않게


def _make(job: Job) -> None:
    from .maker import (  # 불러오는 데 오래 걸려서, 서버가 먼저 열리게 여기서 부른다
        NoDog,
        make_dog,
    )

    def on_step(step: str) -> None:
        job.step = step

    try:
        while job.status != "done":
            weight = job.weight_kg
            data = make_dog(job.photos, on_step, lambda: job.weight_kg)
            with lock:
                if job.weight_kg == weight:  # 만드는 동안 몸무게가 바뀌었으면 맞는지 다시 본다
                    _save(job.ids, data)
                    job.status = "done"
    except NoDog:
        job.status, job.reason = "failed", "no_dog"
    except Exception as error:  # 에러 내용에 사진 정보가 섞일 수 있어 종류만 남긴다
        log.error("3D를 만들다 실패함: %s", type(error).__name__)
        job.status, job.reason = "failed", "error"


def _clean() -> None:
    now = time.time()
    with lock:
        old = now - JOB_SECONDS
        for dog_id in [k for k, job in jobs.items() if job.made < old and job.photos is None]:
            del jobs[dog_id]
    for file in FOLDER.glob("*.bin"):
        if file.stat().st_mtime < now - KEEP_SECONDS:
            file.unlink(missing_ok=True)


def work_on(dog_id: str) -> None:
    job = jobs[dog_id]
    job.status = "working"
    _make(job)
    job.photos = None
    give_back()
    _clean()


def _get_ready() -> None:
    """서버를 켤 때 AI를 미리 불러와, 첫 번째 사용자가 그만큼 더 기다리지 않게 한다. 그 사이에 온 부탁은 이어서 만든다"""
    try:
        from .read_photos import ready

        began = time.time()
        ready()
        log.info("AI를 불러옴: %.0f초", time.time() - began)
    except Exception as error:  # 인터넷이 끊기는 등으로 못 불러오면 부탁을 받았을 때 다시 해 본다
        log.error("AI를 미리 불러오지 못함: %s", type(error).__name__)
    is_ready.set()


def _work() -> None:
    """부탁을 한 번에 하나씩 처리한다. 둘을 같이 돌리면 메모리가 두 배로 들고 훨씬 느려진다."""
    _get_ready()
    while True:
        work_on(waiting.get())


@asynccontextmanager
async def _lifespan(_: FastAPI) -> AsyncIterator[None]:
    share_heap()
    FOLDER.mkdir(parents=True, exist_ok=True)
    threading.Thread(target=_work, daemon=True).start()
    yield


app = FastAPI(lifespan=_lifespan, docs_url=None, redoc_url=None, openapi_url=None)
app.middleware("http")(limit_body)
app.exception_handler(RequestValidationError)(bad_request)


def _fail(status: int, reason: str) -> Response:
    return JSONResponse({"failureReason": reason}, status_code=status)


@app.post("/look")
def look_when_ready(body: LookRequest) -> Response:
    """비슷한 강아지 고르기(dog_look). 같은 서버에서 하면 두 일이 사진을 한 번만 읽고 답을 나눠 쓴다"""
    is_ready.wait()
    return look(body)


def _read_early(photo: Image.Image) -> None:
    try:
        is_ready.wait()
        from .read_photos import see_early

        see_early(photo)
    except Exception as error:  # 못 읽어도 만들 때 다시 읽는다
        log.warning("사진을 미리 읽지 못함: %s", type(error).__name__)
    finally:
        early_room.release()


@app.post("/photos")
def read_early(body: Photo) -> Response:
    """화면이 사진을 고를 때마다 한 장씩 보낸다. 미리 읽어 두면 다 고르고 만들기 시작할 때 읽을 것이 없다. 답은 메모리에만 잠깐 둔다"""
    photo = open_photo(body.imageUrl)
    if photo is None:
        return _fail(422, "bad_photo")
    if early_room.acquire(blocking=False):
        early.submit(_read_early, photo)
    return Response(status_code=202)


@app.post("/dogs")
def start(body: DogRequest) -> Response:
    # 다른 기기에서 열면 저장된 사진이 다른 차례로 온다. 차례를 맞춰 같은 번호가 되게 한다
    body.images.sort(key=lambda photo: photo.angle)
    photos = {photo.angle: open_photo(photo.imageUrl) for photo in body.images}
    if any(photo is None for photo in photos.values()):
        return _fail(422, "bad_photo")
    dog_id = _id_of(body)
    with lock:
        job = jobs.get(dog_id)
        if _file(dog_id).exists() or (job and job.status != "failed"):
            return JSONResponse({"id": dog_id}, status_code=202)
        early = jobs.get(_id_of(body.model_copy(update={"weightKg": None})))
        if early and early.status in ("waiting", "working"):
            # 몸무게를 넣기 전에 만들기 시작한 강아지다. 새로 맡지 않고 몸무게만 알려 준다
            early.weight_kg = body.weightKg
            early.ids.append(dog_id)
            jobs[dog_id] = early
            return JSONResponse({"id": dog_id}, status_code=202)
        if waiting.qsize() >= MAX_WAITING:
            return _fail(503, "busy")
        jobs[dog_id] = Job([dog_id], photos, body.weightKg)
        waiting.put(dog_id)
    return JSONResponse({"id": dog_id}, status_code=202)


@app.get("/dogs/{dog_id}")
def status(dog_id: uuid.UUID) -> Response:
    # 화면은 열 때마다 이 주소로 먼저 묻는다. 서버를 껐다 켜도 다 만든 파일은 남아 있다
    if _use_file(dog_id.hex):
        return JSONResponse({"status": "done"})
    job = jobs.get(dog_id.hex)
    if job is None or job.status == "done":
        return _fail(404, "unknown")
    return JSONResponse({"status": job.status, "step": job.step, "failureReason": job.reason})


@app.get("/dogs/{dog_id}/dog.bin")
def dog_bin(dog_id: uuid.UUID) -> Response:
    file = _file(dog_id.hex)
    if not file.exists():
        return _fail(404, "unknown")
    return FileResponse(
        file,
        media_type="application/octet-stream",
        headers={"Cache-Control": "private, max-age=86400"},
    )


@app.get("/health")
def health() -> dict[str, str]:
    return {"status": "ok"}


if __name__ == "__main__":
    # 화면은 1초마다 묻는다. 기본값(5초)이면 이어 쓰던 연결이 묻는 순간에 끊길 때가 있다
    uvicorn.run(app, host=HOST, port=PORT, timeout_keep_alive=30)
