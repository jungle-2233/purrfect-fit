"""다른 프로세스에서 강아지를 만든다. 여러 명이 한꺼번에 맡기면 한 서버가 여러 마리를 함께 만들게 하려는 것이다.

만드는 계산은 대부분 파이썬이라, 한 프로세스 안에서는 스레드를 늘려도 한 번에 하나씩만 돈다. 그래서 프로세스를 나눈다.
프로세스마다 AI를 따로 불러와 메모리를 그만큼 더 쓴다. 몇 마리를 함께 만들지는 server.py의 MAKERS가 정한다.
"""

import logging
import multiprocessing
import threading
from collections.abc import Callable
from multiprocessing.connection import Connection
from queue import SimpleQueue

LOOK_EVERY = 0.1  # 몸무게가 바뀌었거나 그만 만들어야 하는지 보는 간격(초)

log = logging.getLogger("uvicorn.error")


class Helper:
    """옆에서 만드는 프로세스 하나. 한 번에 한 마리만 만든다"""

    def __init__(self, run: Callable[[Connection], None] | None = None) -> None:
        """run: 그 프로세스가 할 일. 시험할 때만 바꾼다"""
        self._run = run or _run
        self._process: multiprocessing.process.BaseProcess | None = None
        self._number = 0

    def get_ready(self) -> None:
        """AI를 다 불러올 때까지 기다린다. 죽었으면 다시 켠다"""
        if self._process and self._process.is_alive():
            return
        start = multiprocessing.get_context("spawn")
        self._line, there = start.Pipe()
        self._process = start.Process(target=self._run, args=(there,), daemon=True)
        self._process.start()
        there.close()  # 저쪽이 죽으면 이쪽에서 바로 알 수 있게 한다
        self._line.recv()

    def make(
        self,
        photos: dict,
        on_step: Callable[[str], None],
        weight_of: Callable[[], float | None],
        must_stop: Callable[[], bool],
    ) -> bytes:
        """maker.make_dog와 같다. must_stop이 참이 되면 Stopped를 낸다"""
        self.get_ready()
        try:
            return self._make(photos, on_step, weight_of, must_stop)
        except EOFError, OSError:  # 메모리가 모자라는 등으로 죽었다. 다음에 다시 켠다
            self._process.kill()
            self._process.join()
            raise

    def _make(
        self, photos: dict, on_step: Callable, weight_of: Callable, must_stop: Callable
    ) -> bytes:
        self._number += 1
        told = weight_of(), False
        self._line.send((self._number, photos, *told))
        while True:
            if self._line.poll(LOOK_EVERY):
                kind, value = self._line.recv()
                if kind == "step":
                    on_step(value)
                elif kind == "done":
                    return value
                else:
                    raise value
            now = weight_of(), must_stop()
            if now != told:
                self._line.send((self._number, None, *now))
                told = now


class _Orders:
    """맡긴 쪽이 보내는 말을 듣는다. 만드는 동안에도 몸무게를 고치거나 그만두라고 할 수 있다"""

    def __init__(self, line: Connection) -> None:
        self._line = line
        self._new: SimpleQueue = SimpleQueue()
        self._told: dict[int, tuple[float | None, bool]] = {}
        threading.Thread(target=self._listen, daemon=True).start()

    def _listen(self) -> None:
        try:
            while True:
                number, photos, *told = self._line.recv()
                self._told[number] = tuple(told)
                if photos is not None:
                    self._new.put((number, photos))
        except EOFError, OSError:  # 서버가 꺼졌다
            self._new.put(None)

    def __iter__(self):
        while order := self._new.get():
            number, photos = order
            yield photos, lambda: self._told[number][0], lambda: self._told[number][1]
            del self._told[number]


def _run(line: Connection) -> None:
    """옆 프로세스에서 도는 것"""
    from .memory import share_heap

    share_heap()
    from .maker import make_dog
    from .read_photos import ready

    ready()
    serve(line, make_dog)


def serve(line: Connection, make_dog: Callable[..., bytes]) -> None:
    from .maker import NoDog
    from .memory import give_back
    from .stopping import Stopped, stop_when

    line.send(None)  # 준비됐다
    for photos, weight_of, must_stop in _Orders(line):
        try:
            with stop_when(must_stop):
                data = make_dog(photos, lambda step: line.send(("step", step)), weight_of)
            line.send(("done", data))
        except (Stopped, NoDog) as reason:
            line.send(("stop", type(reason)()))
        except Exception as error:  # 에러 내용에 사진 정보가 섞일 수 있어 종류만 남긴다
            log.error("옆에서 3D를 만들다 실패함: %s", type(error).__name__)
            line.send(("stop", RuntimeError(type(error).__name__)))
        del photos
        give_back()
