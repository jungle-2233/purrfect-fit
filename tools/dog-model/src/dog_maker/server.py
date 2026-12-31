"""사진으로 3D 강아지를 만드는 서버. 이 컴퓨터에서만 열린다. 실행: python -m dog_maker.server

한 마리에 수십 초 걸려서, 부탁을 받으면 번호를 먼저 주고 뒤에서 한 마리씩 만든다. DOG_MAKERS를 2 이상으로 하면 여러 마리를 함께 만든다.
사진을 고르는 동안에도 미리 만들어 둔다(isEarly). 확인을 누르고 기다리는 사람이 있으면 미리 만들기는 멈추고 비켜 준다.
사진은 메모리에서만 다루고 디스크나 로그에 남기지 않는다. 다 만든 dog.bin만 폴더와 S3(store.py)에 둔다.
DOG_GPU_URL을 넣으면 GPU가 있는 서버가 켜져 있는 동안 그쪽에 맡긴다(gpu_server.py). 비워 두면 모두 여기서 만든다.
"""

import os

# numpy와 torch보다 먼저 정한다. 안 그러면 스레드끼리 다투고, 화면이 3D를 그리는 동안 열 배까지 느려진다
os.environ.setdefault("OPENBLAS_NUM_THREADS", "1")
os.environ.setdefault("OMP_WAIT_POLICY", "PASSIVE")

import hashlib
import logging
import threading
import time
import uuid
from collections import deque
from collections.abc import AsyncIterator, Callable
from concurrent.futures import ThreadPoolExecutor
from contextlib import asynccontextmanager
from dataclasses import dataclass, field
from itertools import pairwise
from pathlib import Path
from typing import Annotated

import uvicorn
from anyio import CapacityLimiter, move_on_after, to_thread
from dog_look.gpu import DEVICE
from dog_look.reader import open_image
from dog_look.server import LookRequest, Photo, bad_request, limit_body, look, open_photo
from fastapi import FastAPI, Header, Request, Response
from fastapi.exceptions import RequestValidationError
from fastapi.responses import FileResponse, JSONResponse
from PIL import Image
from pydantic import Field

from . import store
from .gpu_server import READ_WAIT
from .gpu_server import URL as GPU_URL
from .gpu_server import GpuServers
from .helper import Helper
from .memory import give_back, share_heap
from .stopping import Stopped, stop_when

HOST, PORT = "127.0.0.1", 8200
MAKERS = int(os.environ.get("DOG_MAKERS") or 1)  # 함께 만드는 강아지 수. 메모리도 그만큼 더 쓴다
MAX_WAITING = 200  # 이보다 많이 밀리면 받지 않는다. 미리 만들기는 따로 센다
MAX_HELD = 600_000_000  # 기다리는 강아지들의 사진을 모두 더한 크기. 보통 한 마리에 1~3MB라 200마리가 들어간다
ONE_SHARE = 0.75  # 한 주소(IP)가 차지할 수 있는 몫. 여러 명이 같은 와이파이를 쓰면 주소가 하나로 보여 넉넉하게 둔다
MAX_TAKING = 300_000_000  # 지금 받고 있는 사진을 모두 더한 크기. 90명이 3MB씩 한꺼번에 보내도 들어간다. 만들기와 읽기를 따로 세고, 한 주소는 ONE_SHARE만큼만 쓴다
MAX_EARLY = 10  # 미리 읽을 사진이나 미리 만들 강아지가 이만큼 밀리면 더 받지 않는다. 확인을 누른 뒤에 해도 된다
EARLY_PATIENCE = 60  # 미리 읽을 사진이 기다리는 사람에게 비켜 주는 가장 긴 시간(초)
VERSION = 10  # 만드는 방법을 고쳐 결과가 달라지면 1을 더한다. 화면은 새로 만드는 동안 전에 만든 것을 보여 준다
OLDEST = 2  # 이때부터 만든 파일은 지금 화면에서도 보인다. dog.bin 형식을 바꾸면 VERSION과 맞춘다
KEEP_SECONDS = 90 * 24 * 3600  # 마지막으로 본 뒤 이만큼 지나면 지운다. 그 뒤에 열면 다시 만든다
JOB_SECONDS = 7 * 24 * 3600  # 끝난 부탁을 기억하는 시간. 다 만든 파일은 이것과 상관없이 남는다
FOLDER = store.FOLDER

log = logging.getLogger("uvicorn.error")

# 오래 걸리는 사진 읽기는 스레드를 따로 쓴다. 같이 쓰면 여러 명이 한꺼번에 올 때 스레드를 다 차지해, 만들어 달라거나 어디까지 됐는지 묻는 부탁까지 멈춘다
# READING은 여기서 읽는 일이고(AI는 어차피 거의 하나씩 돈다), PASSING은 GPU 서버의 답을 기다리기만 하는 일이다
READING = {"/look": CapacityLimiter(2), "/sticker": CapacityLimiter(2)}
PASSING = CapacityLimiter(100)


DraftId = Annotated[str, Field(pattern=r"^[0-9a-f]{32}$")]


class DogRequest(LookRequest):
    weightKg: Annotated[float, Field(gt=0, lt=120)] | None = None
    draftId: DraftId | None = None
    """사진을 고르는 화면의 이름표. 한 화면에서는 마지막에 고른 사진의 강아지만 만든다. 저장한 강아지면 비운다"""
    isEarly: bool = False
    """아직 확인을 누르지 않아 기다리는 사람이 없으면 True"""
    sender: str | None = None
    """보낸 주소(IP). 화면이 적는 것이 아니라 지금 서버가 적는다. GPU 서버에 맡길 때도 함께 간다"""


@dataclass(eq=False)
class Job:
    ids: list[str]  # 이 강아지의 번호들. 몸무게를 넣기 전에 시작했으면 넣은 뒤의 번호가 더해진다
    body: dict | None  # 화면이 보낸 것. 사진은 만들 때 연다. 다 만들었으면 비운다
    weight_kg: float | None
    is_early: bool = False
    is_bad: bool = False  # GPU 서버가 만들지 못한 강아지. 다시 넘기지 않는다
    is_saved: bool = False  # 저장한 강아지. 화면에서 사진을 바꿔도 끝까지 만든다
    drafts: set[str] = field(default_factory=set)  # 이 강아지를 고르고 있는 화면들
    status: str = "waiting"  # waiting → working → done | failed
    step: str | None = None
    reason: str | None = None
    made: float = field(default_factory=time.time)
    maker: int | None = None  # 만들던 자리. 멈췄어도 같은 자리에서 하면 이어서 한다

    @property
    def is_wanted(self) -> bool:
        return self.is_saved or bool(self.drafts)


jobs: dict[str, Job] = {}
waiting: list[Job] = []
makers: set[int] = set()  # AI를 다 불러와 만들 수 있는 자리
idle: set[int] = set()  # 할 일이 없어 쉬고 있는 자리(0부터 MAKERS - 1)
is_ready = threading.Event()
is_broken = False  # AI를 불러오지 못했는지. GPU 서버가 그러면 지금 서버가 일을 맡기지 않는다
lock = threading.Lock()
changed = threading.Condition(lock)  # waiting에 더하거나 확인을 기다리는 강아지가 끝나면 알린다
early = ThreadPoolExecutor(2)  # 고르는 대로 미리 읽는 일. 사진 한 장에 코어를 하나씩 쓴다
early_room = threading.BoundedSemaphore(MAX_EARLY)
# 최근에 한 마리를 만드는 데 걸린 시간(초)
paces: deque[float] = deque([12.0 if DEVICE == "cuda" else 35.0], maxlen=5)


def _open(images: list[dict]) -> dict[str, Image.Image | None]:
    return {photo["angle"]: open_photo(photo["imageUrl"]) for photo in images}


def _id_of(body: DogRequest) -> str:
    """같은 사진과 몸무게면 같은 번호. 두 번 눌러도 한 번만 만든다. 사진이 없으면 알아낼 수 없다."""
    text = f"{VERSION}:{body.model_dump_json(include={'images', 'weightKg'})}".encode()
    return uuid.UUID(bytes=hashlib.sha256(text).digest()[:16]).hex


def _file(dog_id: str) -> Path:
    return FOLDER / f"v{VERSION}-{dog_id}.bin"


def _use_file(dog_id: str) -> bool:
    """다 만든 파일이 있는지. 있으면 지금 본 것으로 적어, 계속 보는 강아지는 지워지지 않게 한다"""
    try:
        os.utime(_file(dog_id))
    except FileNotFoundError:
        return False
    store.touch(_file(dog_id))
    return True


def _old_file(dog_id: str) -> Path | None:
    """만드는 방법을 고치기 전에 만들어 둔 파일"""
    return next((file for file in _old_places(dog_id) if file.exists()), None)


def _old_places(dog_id: str) -> list[Path]:
    versions = range(VERSION - 1, OLDEST - 1, -1)
    return [FOLDER / f"v{version}-{dog_id}.bin" for version in versions]


def _bring(files: list[Path]) -> Path | None:
    """폴더에 없는 파일을 S3에서 받아 폴더에 둔다. 다른 서버가 만들었거나 폴더가 비워진 강아지다"""
    for file in files:
        data = store.load(file.name)
        if data:
            _write(file, data)
            return file
    return None


def _write(file: Path, data: bytes) -> None:
    part = file.with_suffix(f".{uuid.uuid4().hex}.part")  # 둘이 같은 파일을 함께 받아도 섞이지 않게
    part.write_bytes(data)
    part.replace(file)  # 반쯤 쓴 파일이 나가지 않게


def _someone_waits() -> bool:
    """확인을 누르고 기다리는 사람이 줄에 있는지"""
    return any(not job.is_early for job in tuple(waiting))


def _must_stop(job: Job) -> bool:
    """사진이 바뀌어 쓸모없어졌거나, 미리 만드는 사이에 기다리는 사람이 왔는지.
    쉬는 자리가 있으면 비키지 않는다. 비켜야 하면 가장 늦게 맡은 것부터 필요한 만큼만 비킨다"""
    if not job.is_wanted:
        return True
    need = sum(not other.is_early for other in tuple(waiting)) - len(idle)
    if not job.is_early or need <= 0:
        return False
    early = [other for other in set(jobs.values()) if other.is_early and other.status == "working"]
    return job in sorted(early, key=lambda other: -other.made)[:need]


def _forget(job: Job) -> None:
    for dog_id in job.ids:
        if jobs.get(dog_id) is job:
            del jobs[dog_id]
    job.body = None


def _leave(draft_id: str | None, but: Job | None = None) -> None:
    """이 화면이 전에 고른 사진의 강아지를 놓는다. 다른 데서도 안 쓰면 만들지 않는다. 만드는 중인 것은 _must_stop을 보고 멈춘다"""
    for job in set(jobs.values()):
        if job is not but and draft_id in job.drafts:
            job.drafts.remove(draft_id)
            if not job.is_wanted and job in waiting:
                waiting.remove(job)
                _forget(job)


def _make_here(photos: dict, on_step: Callable, weight_of: Callable, must_stop: Callable) -> bytes:
    from .maker import make_dog

    with stop_when(must_stop):
        return make_dog(photos, on_step, weight_of)


def _make(job: Job, make: Callable[..., bytes]) -> None:
    from .maker import NoDog  # 불러오는 데 오래 걸려서, 서버가 먼저 열리게 여기서 부른다

    steps = []

    def on_step(step: str) -> None:
        job.step = step
        steps.append((step, time.time()))

    try:
        photos = _open(job.body["images"])
        while job.status != "done":
            weight = job.weight_kg
            data = make(photos, on_step, lambda: job.weight_kg, lambda: _must_stop(job))
            with lock:
                ids = job.ids
                if job.weight_kg != weight:  # 만드는 동안 몸무게가 바뀌었으면 맞는지 다시 본다
                    continue
            on_step("save")
            # 폴더에 두면 바로 "완성"이 된다. 그래서 S3에 다 올라간 다음에 둔다. S3가 안 되면 폴더에만 둔다
            store.save([_file(dog_id).name for dog_id in ids], data)
            on_step("done")
            with lock:
                if job.ids is ids:  # 올리는 동안에도 몸무게가 바뀔 수 있다
                    for dog_id in ids:
                        _write(_file(dog_id), data)
                    job.status = "done"
                    _log_time(job, steps)
    except Stopped:
        with lock:
            if job.is_wanted:  # 비켜 준 것이다. 다시 차례가 오면 하던 데부터 이어서 만든다
                job.status = "waiting"
                waiting.insert(0, job)
            else:
                _forget(job)
    except NoDog:
        job.status, job.reason = "failed", "no_dog"
    except Exception as error:  # 에러 내용에 사진 정보가 섞일 수 있어 종류만 남긴다
        log.error("3D를 만들다 실패함: %s", type(error).__name__)
        job.status, job.reason = "failed", "error"


def _log_time(job: Job, steps: list[tuple[str, float]]) -> None:
    """어디서 오래 걸렸는지 서버 로그에 한 줄로 남긴다"""
    parts = [f"{step} {after - at:.1f}" for (step, at), (_, after) in pairwise(steps)]
    took = time.time() - job.made
    paces.append(steps[-1][1] - steps[0][1])
    log.info(
        "3D를 만듦: 사진 %d장, 맡은 뒤 %.0f초 (%s)", len(job.body["images"]), took, ", ".join(parts)
    )


def _clean() -> None:
    now = time.time()
    with lock:
        old = now - JOB_SECONDS
        for dog_id in [k for k, job in jobs.items() if job.made < old and job.body is None]:
            del jobs[dog_id]
    for file in FOLDER.glob("*.bin"):
        if file.stat().st_mtime < now - KEEP_SECONDS and store.is_safe(file.name):
            file.unlink(missing_ok=True)


def _next(maker: int = 0) -> Job:
    """다음에 만들 강아지. 기다리는 사람이 있으면 그 사람 것부터, 없으면 미리 만들 것을 고른다.
    여러 자리가 쉬고 있으면 번호가 작은 자리가 맡는다. 0번은 사진을 미리 읽는 프로세스라 읽은 답을 바로 쓴다"""
    with changed:
        idle.add(maker)
        changed.wait_for(lambda: waiting and maker == min(idle))
        idle.remove(maker)
        job = min(waiting, key=lambda job: (job.is_early, job.maker not in (None, maker)))
        waiting.remove(job)
        job.status, job.maker = "working", maker
        changed.notify_all()
        return job


def work_on(job: Job, make: Callable[..., bytes] = _make_here) -> None:
    _make(job, make)
    if job.status != "waiting":
        job.body = None
    with changed:
        changed.notify_all()
    give_back()
    _clean()


def _get_ready() -> None:
    """서버를 켤 때 AI를 미리 불러와, 첫 번째 사용자가 그만큼 더 기다리지 않게 한다. 그 사이에 온 부탁은 이어서 만든다"""
    global is_broken
    try:
        from .read_photos import ready

        began = time.time()
        ready()
        log.info("AI를 불러옴: %.0f초 (%s)", time.time() - began, DEVICE)
    except Exception as error:  # 인터넷이 끊기는 등으로 못 불러오면 부탁을 받았을 때 다시 해 본다
        log.error("AI를 미리 불러오지 못함: %s", type(error).__name__)
        is_broken = True
    makers.add(0)
    is_ready.set()


def _work() -> None:
    """부탁을 한 번에 하나씩 처리한다. MAKERS가 2 이상이면 나머지 자리는 다른 프로세스가 맡는다"""
    _get_ready()
    for maker in range(1, MAKERS):
        threading.Thread(target=_work_beside, args=(maker,), daemon=True).start()
    while True:
        work_on(_next())


def _work_beside(maker: int) -> None:
    helper = Helper()
    while True:
        try:
            helper.get_ready()
            makers.add(maker)
        except Exception as error:  # 메모리가 모자라는 등. 이 자리 없이 나머지가 만든다
            makers.discard(maker)
            log.error("옆에서 만드는 프로세스를 켜지 못함: %s", type(error).__name__)
            time.sleep(60)
            continue
        work_on(_next(maker), helper.make)


@asynccontextmanager
async def _lifespan(_: FastAPI) -> AsyncIterator[None]:
    share_heap()
    FOLDER.mkdir(parents=True, exist_ok=True)
    threading.Thread(target=_work, daemon=True).start()
    if store.BUCKET:
        threading.Thread(target=store.keep_sending, args=(FOLDER,), daemon=True).start()
    if gpu:
        gpu.watch()
    yield


app = FastAPI(lifespan=_lifespan, docs_url=None, redoc_url=None, openapi_url=None)
taking: list[tuple[str, str | None, int]] = []  # 지금 받고 있는 사진들(하는 일, 보낸 주소, 크기)


def _sender_of(forwarded: str | None) -> str | None:
    """보낸 주소(IP). 마지막 것은 Caddy가 적은 것이라 화면이 속일 수 없다. 지금 서버가 GPU 서버에 보낼 때는 없다"""
    return forwarded.split(",")[-1].strip() if forwarded else None


@app.middleware("http")
async def limit_taking(request: Request, call_next: Callable) -> Response:
    """한꺼번에 받는 사진이 너무 많으면 메모리에 올리지 않고 바쁘다고 답한다.
    사진 읽기는 답할 때까지 오래 걸려서, 만들어 달라는 부탁까지 막지 않게 따로 센다.
    다 오기 전에 자리부터 잡으므로, 한 주소가 보내지도 않으면서 자리를 다 차지하지 못하게 주소마다도 센다"""
    if request.method != "POST":
        return await call_next(request)
    kind = "make" if request.url.path == "/dogs" else "read"
    size = int(request.headers["content-length"])  # limit_body가 먼저 확인했다
    sender = _sender_of(request.headers.get("x-forwarded-for"))
    same = [(whose, much) for what, whose, much in taking if what == kind]
    mine = sum(much for whose, much in same if whose == sender) if sender else 0
    if sum(much for _, much in same) + size > MAX_TAKING or mine + size > MAX_TAKING * ONE_SHARE:
        # 다 받아서 버린다. 받다가 끊으면 화면은 서버가 꺼진 줄 안다
        async for _ in request.stream():
            pass
        return _fail(503, "busy")
    one = (kind, sender, size)
    taking.append(one)
    try:
        return await call_next(request)
    finally:
        taking.remove(one)


app.middleware("http")(limit_body)  # 나중에 더한 것이 먼저 본다
app.exception_handler(RequestValidationError)(bad_request)


def _fail(status: int, reason: str) -> Response:
    return JSONResponse({"failureReason": reason}, status_code=status)


async def _read(path: str, body: LookRequest, work: Callable[[LookRequest], Response]) -> Response:
    """사진을 읽는 일을 GPU 서버에 맡기거나 여기서 한다. 차례를 기다리는 동안 스레드를 쓰지 않는다.
    차례가 제때 안 오면 바쁘다고 답한다. 화면이 조금 뒤에 다시 부탁한다"""
    until = time.time() + READ_WAIT[path]
    with move_on_after(READ_WAIT[path]):
        if gpu:
            given = body.model_dump()
            answer = await to_thread.run_sync(gpu.pass_on, path, given, until, limiter=PASSING)
            if answer:
                return _pass(answer)
        return await to_thread.run_sync(work, body, limiter=READING[path])
    return _fail(503, "busy")


@app.post("/look")
async def look_when_ready(body: LookRequest) -> Response:
    """비슷한 강아지 고르기(dog_look). 같은 서버에서 하면 두 일이 사진을 한 번만 읽고 답을 나눠 쓴다"""
    return await _read("/look", body, _look)


def _look(body: LookRequest) -> Response:
    is_ready.wait()
    return look(body)


def _pass(answer: tuple[int, bytes, str]) -> Response:
    """GPU 서버의 답을 화면에 그대로 준다"""
    status, data, kind = answer
    return Response(data, status, media_type=kind)


def _is_busy() -> bool:
    """쉬는 자리가 없고, 확인을 누르고 기다리는 사람의 것을 만들고 있는지"""
    return _someone_waits() or (
        not idle
        and any(job.status == "working" and not job.is_early for job in tuple(jobs.values()))
    )


def _read_early(photo: Image.Image) -> None:
    try:
        is_ready.wait()
        from .read_photos import see_early

        with changed:  # 확인을 누르고 기다리는 사람이 있으면 그 사람 것을 다 만든 뒤에 읽는다
            changed.wait_for(lambda: not _is_busy(), timeout=EARLY_PATIENCE)
        see_early(photo)
    except Exception as error:  # 못 읽어도 만들 때 다시 읽는다
        log.warning("사진을 미리 읽지 못함: %s", type(error).__name__)
    finally:
        early_room.release()


@app.post("/photos")
async def read_early(body: Photo) -> Response:
    """화면이 사진을 고를 때마다 한 장씩 보낸다. 미리 읽어 두면 다 고르고 만들기 시작할 때 읽을 것이 없다. 답은 메모리에만 잠깐 둔다"""
    photo = open_photo(body.imageUrl)
    if photo is None:
        return _fail(422, "bad_photo")
    if gpu and await to_thread.run_sync(gpu.pass_on, "/photos", body.model_dump(), limiter=PASSING):
        return Response(status_code=202)
    if early_room.acquire(blocking=False):
        early.submit(_read_early, photo)
    return Response(status_code=202)


check_room = threading.BoundedSemaphore(MAX_EARLY)  # 한꺼번에 많이 오면 확인하지 않고 쓰게 한다
opening = threading.Lock()  # 큰 사진은 줄이기 전에 메모리를 100MB 넘게 쓴다. 한 장씩만 줄인다


@app.post("/check")
def check(body: Photo) -> Response:
    """고른 사진이 3D를 만들기에 좋은지 보고 문제를 하나만 답한다(photo_check). 괜찮으면 problem이 null이다.
    강아지와 얼굴을 찾은 답은 만들 때 그대로 다시 쓴다. 답을 주는 동안 나머지도 뒤에서 미리 읽는다"""
    photo = open_photo(body.imageUrl)
    if photo is None:
        return _fail(422, "bad_photo")
    if not check_room.acquire(blocking=False):
        return _fail(503, "busy")  # 화면은 확인하지 않고 그대로 쓴다
    try:
        if gpu and (answer := gpu.pass_on("/check", body.model_dump())):
            return _pass(answer)
        if not is_ready.is_set():
            return _fail(503, "busy")
        from .photo_check import problem_of

        with opening:
            photo = open_image(photo)
        problem = problem_of(photo, body.angle)
    except Exception as error:  # 에러 내용에 사진 정보가 섞일 수 있어 종류만 남긴다
        log.error("사진을 확인하지 못함: %s", type(error).__name__)
        return _fail(500, "error")
    finally:
        check_room.release()
    if problem != "no_dog" and early_room.acquire(blocking=False):
        early.submit(_read_early, photo)
    return JSONResponse({"problem": problem})


@app.post("/sticker")
async def sticker(body: LookRequest) -> Response:
    """3D를 만드는 동안 보여 줄, 강아지만 오려 낸 그림. 이미 읽은 사진이면 바로 나오고, 읽는 중이면 그 답을 같이 기다린다"""
    return await _read("/sticker", body, _sticker)


def _sticker(body: LookRequest) -> Response:
    photos = _open(body.model_dump()["images"])
    if None in photos.values():
        return _fail(422, "bad_photo")
    is_ready.wait()
    try:
        from .sticker import make_sticker

        picture = make_sticker(photos)
    except Exception as error:  # 에러 내용에 사진 정보가 섞일 수 있어 종류만 남긴다
        log.error("사진을 오려 내지 못함: %s", type(error).__name__)
        return _fail(500, "error")
    if picture is None:
        return _fail(422, "no_dog")
    return Response(picture, media_type="image/webp")


@app.post("/dogs")
def start(body: DogRequest, x_forwarded_for: Annotated[str | None, Header()] = None) -> Response:
    # 다른 기기에서 열면 저장된 사진이 다른 차례로 온다. 차례를 맞춰 같은 번호가 되게 한다
    body.images.sort(key=lambda photo: photo.angle)
    if None in _open(body.model_dump()["images"]).values():
        return _fail(422, "bad_photo")
    if x_forwarded_for:
        body.sender = _sender_of(x_forwarded_for)
    dog_id = _id_of(body)
    without_weight = _id_of(body.model_copy(update={"weightKg": None}))
    if dog_id not in jobs and not _file(dog_id).exists():
        _bring([_file(dog_id)])  # 오래 걸릴 수 있어 lock을 잡기 전에 한다
    is_here = _file(dog_id).exists() or _is_made_here(dog_id, without_weight)
    if not is_here and not _has_room(body, dog_id):
        return _fail(503, "busy")
    if gpu:
        if not is_here and gpu.make(dog_id, body.model_dump()):
            with changed:
                _leave(body.draftId)  # GPU 서버가 켜지기 전에 여기서 만들던 전 사진의 강아지
            return JSONResponse({"id": dog_id}, status_code=202)
        gpu.leave(body.draftId)
        if not is_here and body.isEarly and gpu.is_up:
            return _fail(503, "busy")  # 느린 여기서 시작하면 저장한 뒤에도 여기서 만들게 된다
    return _start_here(body, dog_id, without_weight)


def _is_made_here(*ids: str) -> bool:
    """이 서버가 이미 맡고 있는지. 아직 만들기 전이면 _hand_over가 나중에 GPU 서버로 옮긴다"""
    with lock:
        return any(jobs[i].status in ("waiting", "working") for i in ids if i in jobs)


def _has_room(body: DogRequest, dog_id: str) -> bool:
    """새 강아지의 사진을 더 들고 있어도 되는지. GPU 서버에 맡긴 강아지의 사진도 여기 메모리에 있어 함께 센다"""
    given = body.model_dump()
    if gpu and gpu.has(dog_id, given):
        return True  # 이미 들고 있는 사진이다
    with lock:
        held = [job.body | {"isEarly": job.is_early} for job in set(jobs.values()) if job.body]
    if gpu:
        held += gpu.held()
    mine = [other for other in held if other["sender"] == body.sender] if body.sender else []
    size = _size_of([given])
    return (
        _size_of(held) + size <= MAX_HELD
        and _size_of(mine) + size <= MAX_HELD * ONE_SHARE
        and (body.isEarly or sum(not i["isEarly"] for i in mine) < MAX_WAITING * ONE_SHARE)
    )


def _size_of(bodies: list[dict]) -> int:
    return sum(len(photo["imageUrl"]) for body in bodies for photo in body["images"])


def _hand_over() -> None:
    """여기서 차례를 기다리던 강아지를 GPU 서버에 넘긴다. 이미 만들고 있는 것은 여기서 끝까지 만든다.
    GPU 서버가 켜져 있는 동안 몇 초마다 부른다. 그래서 줄이 꽉 차 거절된 것도 자리가 나면 넘어간다"""
    with changed:
        line = [job for job in waiting if job.maker is None and not job.is_bad]
    refused = set()  # 거절된 쪽. 미리 만들기와 기다리는 사람은 GPU 서버에서도 줄이 따로다
    for job in sorted(line, key=lambda job: job.is_early):  # 기다리는 사람 것부터
        with changed:
            if job not in waiting or job.is_early in refused:
                continue
            at = waiting.index(job)
            # 넘기는 사이에 여기서 만들기 시작하지 않게 뺀다. 화면에는 계속 기다리는 중으로 보인다
            waiting.remove(job)
            before = _wanted_by(job)
        dog_id, weight, is_early, is_saved, drafts = before
        body = job.body | {"weightKg": weight, "isEarly": is_early}
        screens = [None] * is_saved + sorted(drafts)
        is_given = all(gpu.make(dog_id, body | {"draftId": screen}) for screen in screens)
        with changed:
            if is_given and _wanted_by(job) == before:
                _forget(job)
            elif job.is_wanted:  # 못 넘겼거나, 그 사이 몸무게가 바뀌었다
                waiting.insert(min(at, len(waiting)), job)
                changed.notify_all()
            else:
                _forget(job)
        if not is_given:
            refused.add(is_early)


def _wanted_by(job: Job) -> tuple:
    return job.ids[-1], job.weight_kg, job.is_early, job.is_saved, frozenset(job.drafts)


def _take_back(given: dict, is_bad: bool) -> None:
    """GPU 서버에 맡겼던 강아지를 여기서 처음부터 만든다. 이미 기다리던 사람이라 줄이 길어도 받는다.
    is_bad: GPU 서버가 꺼진 것이 아니라 이 강아지를 만들지 못했다"""
    body = DogRequest.model_validate(given)
    without_weight = _id_of(body.model_copy(update={"weightKg": None}))
    dog_id = _id_of(body)
    _start_here(body, dog_id, without_weight, is_new=False)
    with lock:
        if job := jobs.get(dog_id):
            job.is_bad |= is_bad


def _start_here(
    body: DogRequest, dog_id: str, without_weight: str, is_new: bool = True
) -> Response:
    """is_new: 줄이 길면 받지 않는다. 이미 받은 부탁이면 False"""
    with changed:
        job = jobs.get(dog_id)
        if job is None or job.status == "failed":
            job = jobs.get(without_weight)
        if job and job.status not in ("waiting", "working"):
            job = None
        if job and job.is_saved and job.weight_kg and dog_id not in job.ids:
            job = None  # 저장한 몸무게로 만들고 있다. 다른 화면에서 적는 몸무게로 바꾸지 않는다
        _leave(body.draftId, but=job)
        if _file(dog_id).exists():
            return JSONResponse({"id": dog_id}, status_code=202)
        if job is None:
            line = [other for other in waiting if other.is_early == body.isEarly]
            if is_new and len(line) >= (MAX_EARLY if body.isEarly else MAX_WAITING):
                return _fail(503, "busy")
            job = Job([dog_id], body.model_dump(), body.weightKg, is_early=body.isEarly)
            waiting.append(job)
        elif dog_id not in job.ids:
            # 몸무게를 넣기 전에 만들기 시작했거나 적은 몸무게를 고친 강아지다. 새로 맡지 않고 몸무게만 알려 준다
            for old in job.ids:
                if old != without_weight:
                    jobs.pop(old, None)
            job.weight_kg = body.weightKg
            job.ids = [without_weight, dog_id]
        jobs[dog_id] = job
        if body.draftId:
            job.drafts.add(body.draftId)
        job.is_saved |= body.draftId is None
        job.is_early &= body.isEarly
        changed.notify_all()
    return JSONResponse({"id": dog_id}, status_code=202)


@app.delete("/drafts/{draft_id}")
def leave_draft(draft_id: uuid.UUID) -> Response:
    """화면에서 사진을 바꾸거나 지웠다. 그 화면에서 고르던 사진으로 하던 일을 바로 멈춘다. 새 사진은 다시 보내온다"""
    with changed:
        _leave(draft_id.hex)
    if gpu:
        gpu.leave(draft_id.hex)
    return Response(status_code=204)


@app.get("/dogs/{dog_id}")
def status(dog_id: uuid.UUID) -> Response:
    # 화면은 열 때마다 이 주소로 먼저 묻는다. 서버를 껐다 켜도 다 만든 파일은 남아 있다
    if _use_file(dog_id.hex):
        return JSONResponse({"status": "done"})
    if gpu and (progress := gpu.progress(dog_id.hex)):
        return JSONResponse(progress)
    job = jobs.get(dog_id.hex)
    if job is None or job.status == "done":
        if _bring([_file(dog_id.hex)]):
            return JSONResponse({"status": "done"})
        # 전에 만든 것이라도 있으면 그것을 보여 주면서 새로 맡기면 된다
        if _old_file(dog_id.hex) or _bring(_old_places(dog_id.hex)):
            return JSONResponse({"status": "old"})
        return _fail(404, "unknown")
    return JSONResponse(
        {"status": job.status, "step": job.step, "failureReason": job.reason, **_wait_of(job)}
    )


def _wait_of(job: Job) -> dict[str, int]:
    """기다리는 중이면 ahead: 먼저 만들 강아지 수, waitSeconds: 다 될 때까지 걸릴 어림 시간(초)"""
    with lock:
        if job not in waiting:
            return {}
        first = sum(not other.is_early for other in waiting) if job.is_early else 0
        line = [other for other in waiting if other.is_early == job.is_early]
        ahead = first + line.index(job)
    seats = max(1, len(makers))
    pace = sum(paces) / len(paces)
    return {"ahead": ahead, "waitSeconds": round((ahead / seats + 1.5) * pace)}


@app.get("/dogs/{dog_id}/dog.bin")
def dog_bin(dog_id: uuid.UUID) -> Response:
    file = _file(dog_id.hex)
    if not file.exists():
        file = _old_file(dog_id.hex) or _bring([file, *_old_places(dog_id.hex)])
    if file is None:
        return _fail(404, "unknown")
    return FileResponse(
        file,
        media_type="application/octet-stream",
        headers={"Cache-Control": "private, max-age=86400"},
    )


@app.get("/health")
async def health() -> dict[str, str | int | bool | None]:
    """async라 스레드가 모자라도 답한다. 바쁠 때 답이 없으면 꺼진 것으로 오해받는다.
    version, isReady, device: GPU 서버의 것을 지금 서버가 보고 맡길지 정한다. commit: GPU 서버가 지금 서버를 보고 같은 코드로 맞춘다.
    isBroken: GPU 서버가 이것을 보고 스스로 다시 켠다. makers: 지금 함께 만들 수 있는 강아지 수,
    waiting: 기다리는 강아지 수(미리 만들기는 뺀다), gpuServers: 지금 쓰는 GPU 서버 수"""
    return {
        "status": "ok",
        "version": VERSION,
        "isReady": is_ready.is_set() and not is_broken,
        "isBroken": is_broken,
        "device": DEVICE,
        "makers": len(makers),
        "commit": os.environ.get("DOG_COMMIT") or None,
        "waiting": sum(not job.is_early for job in tuple(waiting)),
        "isGpuServerUsed": bool(gpu and gpu.is_up),
        "gpuServers": gpu.count_up() if gpu else 0,
    }


def _keep(dog_id: str, data: bytes) -> None:
    _write(_file(dog_id), data)


gpu = GpuServers(GPU_URL, VERSION, _take_back, _keep, _hand_over) if GPU_URL else None


if __name__ == "__main__":
    # 화면은 1초마다 묻는다. 기본값(5초)이면 이어 쓰던 연결이 묻는 순간에 끊길 때가 있다
    uvicorn.run(app, host=HOST, port=PORT, timeout_keep_alive=30)
