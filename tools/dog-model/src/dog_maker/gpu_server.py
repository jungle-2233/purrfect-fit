"""GPU가 있는 다른 서버에 만들기를 맡긴다. 그 서버가 꺼지거나 답이 없으면 맡겼던 것까지 이 서버가 처음부터 만든다.

화면은 늘 이 서버하고만 말한다. 그래서 GPU 서버가 켜지고 꺼져도 화면은 모른다.
맡긴 사진은 다 될 때까지 이 서버의 메모리에도 둔다. 사용자가 사진을 다시 보내지 않아도 되게 하려는 것이다.
다 만든 파일은 이 서버가 바로 받아 둔다. GPU 서버가 S3에 못 올리고 꺼져도 남는다.
DOG_GPU_URL이 비어 있으면 이 파일은 아무 일도 하지 않는다. GPU 서버도 같은 코드(server.py)이고 이 값만 비워 둔다.
"""

import json
import logging
import os
import threading
import time
from collections.abc import Callable
from dataclasses import dataclass, field
from http.client import HTTPException
from urllib import error, request

URL = os.environ.get("DOG_GPU_URL", "").rstrip("/")
ASK_EVERY = 0.5  # 맡긴 강아지가 어디까지 됐는지 묻는 간격(초)
CHECK_EVERY = 2  # 맡긴 것이 없을 때 켜져 있는지 보는 간격(초)
SHORT, LONG = 3, 20  # 답을 기다리는 시간(초). LONG은 사진을 보내거나 AI로 읽는 일
MAX_MISSES = 3  # 잇따라 이만큼 답이 없으면 꺼진 것으로 본다
MAX_ERRORS = 2  # 잇따라 이만큼 만들다 실패하면 고장 난 것으로 본다
STUCK = 120  # 만들던 것이 이만큼 그대로면 멈춘 것으로 본다. 한 단계가 보통 몇 초다
REST = 300  # 고장 난 GPU 서버에 다시 맡기기까지 쉬는 시간(초)
KEEP_FAILED = 3600  # 강아지를 못 찾은 사진의 답을 기억하는 시간(초)

log = logging.getLogger("uvicorn.error")
_open = request.build_opener(request.ProxyHandler({})).open  # 안쪽 주소라 프록시를 거치지 않는다


class NoAnswer(Exception):
    """GPU 서버가 꺼졌거나 답이 없음"""


@dataclass(eq=False)
class Away:
    """GPU 서버에 맡긴 강아지 한 마리"""

    body: dict | None  # 화면이 보낸 것. 이 서버가 다시 켜지기 전에 맡긴 것이면 모른다
    drafts: set[str] = field(default_factory=set)
    is_saved: bool = False
    is_early: bool = True
    status: str = "waiting"
    step: str | None = None
    reason: str | None = None
    since: float = field(default_factory=time.time)  # 지금 단계가 시작된 때

    def has_photos_of(self, body: dict) -> bool:
        return self.body is not None and self.body["images"] == body["images"]

    def requests(self) -> list[dict]:
        """이 서버가 이어서 만들 때 다시 처리할 부탁들"""
        if self.body is None:
            return []
        drafts = [None] * self.is_saved + sorted(self.drafts)
        return [self.body | {"draftId": draft, "isEarly": self.is_early} for draft in drafts]


class GpuServer:
    def __init__(
        self, url: str, version: int, make_here: Callable[[dict], None], keep: Callable
    ) -> None:
        """make_here(body): 이 서버가 만든다. keep(번호, 파일 내용): 다 만든 것을 이 서버에 둔다"""
        self._url, self._version = url, version
        self._make_here, self._keep = make_here, keep
        self._away: dict[str, Away] = {}  # 맡긴 차례대로
        self._lock = threading.Lock()
        self._misses = self._errors = 0
        self._rest_until = 0.0
        self.is_up = False

    # ── 화면의 부탁을 받을 때 부르는 것. 맡기지 못하면 False나 None이고, 그러면 이 서버가 한다

    def make(self, dog_id: str, body: dict) -> bool:
        if not self.is_up:
            return False
        try:
            status, data, _ = self._ask("POST", "/dogs", body, LONG)
        except NoAnswer:
            return False
        if status != 202 or json.loads(data).get("id") != dog_id:
            return False  # 줄이 꽉 찼거나 코드가 서로 다르다
        draft = body.get("draftId")
        with self._lock:
            self._let_go(draft, but=dog_id)
            one = self._away.get(dog_id)
            if one is None or one.body is None or one.status == "failed":
                one = self._away[dog_id] = Away(body)
            one.is_early &= body["isEarly"]
            one.is_saved |= draft is None
            if draft:
                one.drafts.add(draft)
            # 몸무게를 적거나 고친 것이다. GPU 서버도 같은 사진으로 만들던 것에 몸무게만 바꾼다
            for other_id, other in list(self._away.items()):
                if other is not one and not other.is_saved and other.has_photos_of(body):
                    one.drafts |= other.drafts
                    del self._away[other_id]
        return True

    def pass_on(self, path: str, body: dict) -> tuple[int, bytes, str] | None:
        """사진을 읽는 일(/look, /sticker, /photos)을 맡기고 답을 그대로 준다 → (상태 번호, 내용, 형식)"""
        if not self.is_up:
            return None
        try:
            answer = self._ask("POST", path, body, LONG)
        except NoAnswer:
            return None
        return answer if answer[0] in (200, 202, 422) else None  # 422: 강아지가 없는 사진 등

    def leave(self, draft: str | None) -> None:
        """이 화면이 고르던 강아지를 GPU 서버에서도 놓는다"""
        if not draft:
            return
        with self._lock:
            self._let_go(draft)
        if self.is_up:
            try:
                self._ask("DELETE", f"/drafts/{draft}")
            except NoAnswer:
                pass  # 꺼졌으면 멈출 것도 없다

    def progress(self, dog_id: str) -> dict | None:
        """맡긴 강아지가 어디까지 됐는지. 맡긴 적이 없으면 None"""
        with self._lock:
            one = self._away.get(dog_id)
        if one is None and self.is_up:
            one = self._find(dog_id)
        return one and {"status": one.status, "step": one.step, "failureReason": one.reason}

    # ── 뒤에서 도는 것

    def watch(self) -> None:
        checked = 0.0
        while True:
            try:
                if time.time() - checked >= CHECK_EVERY:
                    self.check()
                    checked = time.time()
                self.follow()
            except Exception as problem:  # 여기서 멈추면 맡긴 강아지가 영영 안 끝난다
                log.error("GPU 서버를 살피다 실패함: %s", type(problem).__name__)
            time.sleep(ASK_EVERY)

    def check(self) -> None:
        """켜져 있고, AI를 다 불러왔고, 만드는 방법이 이 서버와 같을 때만 맡긴다"""
        try:
            _, data, _ = self._ask("GET", "/health")
            health = json.loads(data)
        except NoAnswer:
            return
        except ValueError:
            health = {}
        if not health.get("isReady"):
            self._turn(False, "준비 중")
        elif health.get("version") != self._version:
            self._turn(False, "만드는 방법의 번호(VERSION)가 다름")
        elif time.time() >= self._rest_until:
            self._turn(True, str(health.get("device")))

    def follow(self) -> None:
        """맡긴 강아지마다 어디까지 됐는지 본다. 다 됐으면 받아 두고, 못 하게 됐으면 이 서버가 만든다"""
        for dog_id, one in self._list():
            if not self.is_up:
                break
            if one.status == "failed":
                if time.time() - one.since > KEEP_FAILED:
                    self._drop(dog_id, one)
                continue
            try:
                self._follow(dog_id, one)
            except NoAnswer:
                continue
        if not self.is_up:
            self._take_back(self._list())

    def _follow(self, dog_id: str, one: Away) -> None:
        code, data, _ = self._ask("GET", f"/dogs/{dog_id}")
        now = json.loads(data) if code == 200 else {}
        status = now.get("status")
        if status == "done":
            code, data, _ = self._ask("GET", f"/dogs/{dog_id}/dog.bin", wait=LONG)
            if code == 200:
                self._keep(dog_id, data)
                self._errors = 0
                self._drop(dog_id, one)
        elif status in ("waiting", "working"):
            if (status, now.get("step")) != (one.status, one.step):
                one.status, one.step, one.since = status, now.get("step"), time.time()
            elif status == "working" and time.time() - one.since > STUCK:
                self._break(f"{one.step}에서 {STUCK}초 넘게 멈춤")
        elif now.get("failureReason") == "no_dog":
            one.status, one.reason, one.since, one.body = "failed", "no_dog", time.time(), None
        else:  # 만들다 실패했거나, 다시 켜져서 잊었거나, 다른 몸무게로 바뀌어 버린 것이다
            if status == "failed":
                self._errors += 1
                if self._errors >= MAX_ERRORS:
                    self._break(f"{self._errors}마리를 잇따라 실패함")
            if status == "failed" or one.is_saved:
                self._take_back([(dog_id, one)])
            else:
                self._drop(dog_id, one)

    def _find(self, dog_id: str) -> Away | None:
        """이 서버가 다시 켜지기 전에 맡긴 강아지면 이어서 지켜본다"""
        try:
            code, data, _ = self._ask("GET", f"/dogs/{dog_id}")
        except NoAnswer:
            return None
        now = json.loads(data) if code == 200 else {}
        if now.get("status") not in ("waiting", "working", "done"):
            return None
        with self._lock:
            return self._away.setdefault(dog_id, Away(None, status="working", step=now.get("step")))

    def _take_back(self, dogs: list[tuple[str, Away]]) -> None:
        """맡긴 차례대로 이 서버의 줄에 넣는다. 먼저 넣고 나서 지워야, 그 사이에 물어본 화면이 모른다는 답을 받지 않는다"""
        for dog_id, one in dogs:
            for body in one.requests():
                self._make_here(body)
            if one.status != "failed":
                self._drop(dog_id, one)
        if count := sum(bool(one.requests()) for _, one in dogs):
            log.warning("GPU 서버에 맡긴 %d마리를 이 서버가 처음부터 만듦", count)

    def _list(self) -> list[tuple[str, Away]]:
        with self._lock:
            return list(self._away.items())

    def _drop(self, dog_id: str, one: Away) -> None:
        with self._lock:
            if self._away.get(dog_id) is one:
                del self._away[dog_id]

    def _let_go(self, draft: str | None, but: str | None = None) -> None:
        for dog_id, one in list(self._away.items()):
            if draft in one.drafts and dog_id != but:
                one.drafts.remove(draft)
                if not one.drafts and not one.is_saved:
                    del self._away[dog_id]

    def _break(self, why: str) -> None:
        self._rest_until, self._errors = time.time() + REST, 0
        self._turn(False, f"{why}. {REST}초 쉼")

    def _turn(self, is_up: bool, why: str) -> None:
        if is_up != self.is_up:
            self.is_up = is_up
            if is_up:
                log.info("GPU 서버에 맡기기 시작함 (%s)", why)
            else:
                log.warning("GPU 서버를 안 씀: %s. 이 서버가 만든다", why)

    def _ask(
        self, method: str, path: str, body: dict | None = None, wait: float = SHORT
    ) -> tuple[int, bytes, str]:
        """→ (상태 번호, 내용, 형식). 에러에 사진 정보가 섞일 수 있어 종류만 남긴다"""
        data = None if body is None else json.dumps(body).encode()
        ask = request.Request(self._url + path, data, method=method)  # noqa: S310
        ask.add_header("Content-Type", "application/json")
        try:
            try:
                answer = _open(ask, timeout=wait)
            except error.HTTPError as refused:  # 4xx, 5xx도 답이다
                answer = refused
            with answer:
                got = answer.status, answer.read(), answer.headers.get("Content-Type", "")
        except (OSError, HTTPException) as problem:
            self._misses += 1
            if self._misses >= MAX_MISSES:
                self._turn(False, f"답이 없음({type(problem).__name__})")
            raise NoAnswer from problem
        self._misses = 0
        return got
