"""GPU가 있는 다른 서버에 만들기를 맡긴다. 그 서버가 꺼지거나 답이 없으면 맡겼던 것까지 이 서버가 처음부터 만든다.

화면은 늘 이 서버하고만 말한다. 그래서 GPU 서버가 켜지고 꺼져도 화면은 모른다.
맡긴 사진은 다 될 때까지 이 서버의 메모리에도 둔다. 사용자가 사진을 다시 보내지 않아도 되게 하려는 것이다.
다 만든 파일은 이 서버가 바로 받아 둔다. GPU 서버가 S3에 못 올리고 꺼져도 남는다.
여러 대면 DOG_GPU_URL에 쉼표로 이어 적는다. 덜 바쁜 서버에 맡기고, 한 대가 꺼지면 켜져 있는 다른 서버가 이어받는다.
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

URL = os.environ.get("DOG_GPU_URL", "").strip()  # 여러 대면 쉼표로 잇는다
ASK_EVERY = 0.5  # 맡긴 강아지가 어디까지 됐는지 묻는 간격(초)
CHECK_EVERY = 2  # 맡긴 것이 없을 때 켜져 있는지 보는 간격(초)
SHORT, LONG = 3, 20  # 답을 기다리는 시간(초). LONG은 사진을 보내는 일
# 사진 읽기의 답을 기다리는 시간(초). 화면이 기다리는 시간보다 조금 짧게
READ_WAIT = {"/look": 110, "/sticker": 55}
BUSY = (503, b'{"failureReason":"busy"}', "application/json")
MAX_MISSES = 3  # 잇따라 이만큼 답이 없으면 꺼진 것으로 본다
MAX_ERRORS = 2  # 잇따라 이만큼 만들다 실패하면 고장 난 것으로 본다
STUCK = 120  # 만들던 것이 이만큼 그대로면 멈춘 것으로 본다. 한 단계가 보통 몇 초다
REST = 300  # 고장 난 GPU 서버에 다시 맡기기까지 쉬는 시간(초)
KEEP_FAILED = 3600  # 강아지를 못 찾은 사진의 답을 기억하는 시간(초)

log = logging.getLogger("uvicorn.error")
_open = request.build_opener(request.ProxyHandler({})).open  # 안쪽 주소라 프록시를 거치지 않는다


class NoAnswer(Exception):
    """GPU 서버가 꺼졌거나 답이 없음"""


class Late(NoAnswer):
    """이어지기는 했는데 제때 답이 없음. 바쁜 것일 수 있다"""


@dataclass(eq=False)
class Away:
    """GPU 서버에 맡긴 강아지 한 마리"""

    body: dict | None  # 화면이 보낸 것. 이 서버가 다시 켜지기 전에 맡긴 것이면 모른다
    drafts: set[str] = field(default_factory=set)
    is_saved: bool = False
    is_early: bool = True
    is_bad: bool = False  # GPU 서버에서 실패했거나 멈춘 강아지. 다른 GPU 서버에도 맡기지 않는다
    status: str = "waiting"
    step: str | None = None
    reason: str | None = None
    since: float = field(default_factory=time.time)  # 지금 단계가 시작된 때
    wait: dict = field(default_factory=dict)  # 기다리는 중이면 앞에 몇 마리가 있고 얼마나 걸릴지

    def has_photos_of(self, body: dict) -> bool:
        return self.body is not None and self.body["images"] == body["images"]

    def has_any_of(self, images: list[dict]) -> bool:
        """images가 이 강아지 사진의 전부나 일부인지. 오려 내기는 세 방향만 보낸다"""
        return self.body is not None and all(image in self.body["images"] for image in images)

    def requests(self) -> list[dict]:
        """이 서버가 이어서 만들 때 다시 처리할 부탁들"""
        if self.body is None:
            return []
        drafts = [None] * self.is_saved + sorted(self.drafts)
        return [self.body | {"draftId": draft, "isEarly": self.is_early} for draft in drafts]


class GpuServers:
    """GPU 서버 여러 대. 한 대일 때도 이것을 쓴다"""

    def __init__(
        self,
        urls: str,
        version: int,
        make_here: Callable[[dict, bool], None],
        keep: Callable,
        on_room: Callable[[], None] = lambda: None,
    ) -> None:
        """make_here(body, is_bad): 이 서버가 만든다. is_bad면 다시 맡기지 않는다. keep(번호, 파일 내용): 다 만든 것을 이 서버에 둔다.
        on_room(): GPU 서버가 켜져 있는 동안 CHECK_EVERY초마다 부른다. 여기서 기다리던 것을 그때 맡긴다"""
        self._make_here = make_here
        self.all = [
            GpuServer(url.strip().rstrip("/"), version, self._move, keep, on_room)
            for url in urls.split(",")
            if url.strip()
        ]

    @property
    def is_up(self) -> bool:
        return any(one.is_up for one in self.all)

    def count_up(self) -> int:
        return sum(one.is_up for one in self.all)

    def _in_order(self, dog_id: str | None = None, body: dict | None = None) -> list["GpuServer"]:
        """맡겨 볼 차례. 이 강아지를 이미 맡은 서버가 먼저고, 그다음은 한 자리에 밀린 강아지가 적은 서버다"""
        return sorted(
            (one for one in self.all if one.is_up),
            key=lambda one: (not one.has(dog_id, body), one.load),
        )

    def make(self, dog_id: str, body: dict, but: "GpuServer | None" = None) -> bool:
        """but: 이 서버에는 맡기지 않는다"""
        for one in self._in_order(dog_id, body):
            if one is not but and one.make(dog_id, body):
                # 사진을 바꾼 화면이 전 사진을 다른 서버에 맡겨 두었을 수 있다
                for other in self.all:
                    if other is not one and other.has_draft(body.get("draftId")):
                        other.leave(body["draftId"])
                return True
        return False

    def has(self, dog_id: str, body: dict) -> bool:
        return any(one.has(dog_id, body) for one in self.all)

    def held(self) -> list[dict]:
        """맡긴 강아지마다 이 서버가 들고 있는 것(화면이 보낸 것)"""
        return [
            away.body | {"isEarly": away.is_early}
            for one in self.all
            for _, away in one._list()
            if away.body
        ]

    def pass_on(
        self, path: str, body: dict, until: float | None = None
    ) -> tuple[int, bytes, str] | None:
        for one in self._in_order(body=body):
            if answer := one.pass_on(path, body, until):
                return answer
        return None

    def leave(self, draft: str | None) -> None:
        for one in self.all:
            if one.has_draft(draft):
                one.leave(draft)

    def progress(self, dog_id: str) -> dict | None:
        for one in self.all:
            if one.has(dog_id):
                return one.progress(dog_id)
        return next((now for one in self.all if (now := one.progress(dog_id))), None)

    def watch(self) -> None:
        """서버마다 따로 살핀다. 한 대가 답이 없어도 나머지를 살피는 일이 늦어지지 않게 한다"""
        for one in self.all:
            threading.Thread(target=one.watch, daemon=True).start()

    def _move(self, gone: "GpuServer", dog_id: str, body: dict, is_bad: bool) -> None:
        """gone이 꺼졌거나 만들지 못한 강아지. 켜져 있는 다른 서버가 있으면 거기에, 없으면 이 서버에 맡긴다.
        is_bad면 바로 이 서버가 만든다. GPU 서버끼리 주고받으며 끝나지 않는 일이 없게 한다"""
        if is_bad or not self.make(dog_id, body, but=gone):
            self._make_here(body, is_bad)


class GpuServer:
    def __init__(
        self,
        url: str,
        version: int,
        move: Callable[["GpuServer", str, dict, bool], None],
        keep: Callable,
        on_room: Callable[[], None] = lambda: None,
    ) -> None:
        """move(이 서버, 번호, body, is_bad): 이 서버에 맡겼던 것을 다른 데서 만들게 한다. keep과 on_room은 GpuServers와 같다"""
        self._url, self._version = url, version
        self._move, self._keep, self._on_room = move, keep, on_room
        self._makers = 1
        self._away: dict[str, Away] = {}  # 맡긴 차례대로
        self._lock = threading.Lock()
        self._misses = self._errors = 0
        self._rest_until = 0.0
        self.is_up = False

    @property
    def load(self) -> float:
        """한 자리에 밀린 강아지 수. 사진을 고르는 중인 것도 곧 만들 것이라 같이 센다"""
        return sum(one.status != "failed" for _, one in self._list()) / self._makers

    def has(self, dog_id: str | None, body: dict | None = None) -> bool:
        """이 강아지나 같은 사진의 강아지를 맡고 있는지. 몸무게만 바뀌었으면 만들던 서버가 이어서 만든다"""
        if any(name == dog_id for name, _ in self._list()):
            return True
        images = (body or {}).get("images")
        return bool(images) and any(one.has_any_of(images) for _, one in self._list())

    def has_draft(self, draft: str | None) -> bool:
        return draft is not None and any(draft in one.drafts for _, one in self._list())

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

    def pass_on(
        self, path: str, body: dict, until: float | None = None
    ) -> tuple[int, bytes, str] | None:
        """사진을 읽는 일(/look, /sticker, /photos)을 맡기고 답을 그대로 준다 → (상태 번호, 내용, 형식).
        until: 이때까지만 답을 기다린다.
        켜져 있는데 답이 늦으면 바쁜 것이다. 더 느린 이 서버까지 밀리지 않게 바쁘다고 답한다"""
        if not self.is_up:
            return None
        try:
            wait = LONG if until is None else max(SHORT + 1, until - time.time())
            answer = self._ask("POST", path, body, wait)
        except Late:
            return BUSY
        except NoAnswer:
            return None
        # 422: 강아지가 없는 사진 등. 503: GPU 서버도 바쁘다. 더 느린 이 서버가 대신하지 않는다
        return answer if answer[0] in (200, 202, 422, 503) else None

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
        if one is None:
            return None
        return {"status": one.status, "step": one.step, "failureReason": one.reason, **one.wait}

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
            self._makers = max(1, health.get("makers") or 1)
            self._turn(True, str(health.get("device")))
            self._on_room()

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
            one.wait = {key: now[key] for key in ("ahead", "waitSeconds") if key in now}
            if (status, now.get("step")) != (one.status, one.step):
                one.status, one.step, one.since = status, now.get("step"), time.time()
            elif status == "working" and time.time() - one.since > STUCK:
                one.is_bad = True
                self._break(f"{one.step}에서 {STUCK}초 넘게 멈춤")
        elif now.get("failureReason") == "no_dog":
            one.status, one.reason, one.since, one.body = "failed", "no_dog", time.time(), None
        else:  # 만들다 실패했거나, 다시 켜져서 잊었거나, 다른 몸무게로 바뀌어 버린 것이다
            if status == "failed":
                one.is_bad = True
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
        """맡긴 차례대로 다른 서버의 줄에 넣는다. 먼저 넣고 나서 지워야, 그 사이에 물어본 화면이 모른다는 답을 받지 않는다"""
        for dog_id, one in dogs:
            for body in one.requests():
                self._move(self, dog_id, body, one.is_bad)
            if one.status != "failed":
                self._drop(dog_id, one)
        if count := sum(bool(one.requests()) for _, one in dogs):
            log.warning("GPU 서버에 맡긴 %d마리를 다른 데서 처음부터 만듦", count)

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
                log.warning("GPU 서버(%s)를 안 씀: %s", self._url, why)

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
            if wait > SHORT and isinstance(problem, TimeoutError):
                raise Late from problem  # 꺼진 것으로 세지 않는다. 꺼졌는지는 짧은 물음(/health)으로 안다
            self._misses += 1
            if self._misses >= MAX_MISSES:
                self._turn(False, f"답이 없음({type(problem).__name__})")
            raise NoAnswer from problem
        self._misses = 0
        return got
