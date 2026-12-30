"""급하지 않은 일을 미뤄 둔다. 사진을 다 읽은 뒤에 쉬는 코어에서 하고, 답이 먼저 필요해지면 그 자리에서 한다."""

import threading
from collections.abc import Callable, Iterator
from concurrent.futures import ThreadPoolExecutor
from contextlib import contextmanager
from functools import partial

import torch
from dog_look.models import CORES

from .stopping import with_reasons

_urgent = 0  # 지금 하고 있는 급한 일(사진 읽기)의 수
_changed = threading.Condition()
_spare = ThreadPoolExecutor(1)


@contextmanager
def urgent() -> Iterator[None]:
    """급한 일을 감싼다. 코어가 모자라면 그동안 미룬 일을 시작하지 않는다"""
    global _urgent
    with _changed:
        _urgent += 1
    try:
        yield
    finally:
        with _changed:
            _urgent -= 1
            _changed.notify_all()


class Later[T]:
    """미뤄 둔 일 하나. 부르면 답을 준다. pool: 이 일을 할 스레드"""

    def __init__(self, work: Callable[[], T], pool: ThreadPoolExecutor = _spare):
        self._work: Callable[[], T] | None = work
        self._lock = threading.Lock()
        pool.submit(self._do_when_idle)

    def _do_when_idle(self) -> None:
        with _changed:
            _changed.wait_for(lambda: _urgent < max(1, CORES - 1))
        self()

    @property
    def is_waiting(self) -> bool:
        """아직 아무도 시작하지 않았는지"""
        return self._work is not None and not self._lock.locked()

    @property
    def is_running(self) -> bool:
        return self._work is not None and self._lock.locked()

    def __call__(self) -> T:
        with self._lock:
            if self._work is not None:
                threads = torch.get_num_threads()
                torch.set_num_threads(1)
                try:
                    self._answer = self._work()
                finally:
                    torch.set_num_threads(threads)
                self._work = None
            return self._answer


class Aside:
    """main이 기다리지 않아도 되는 일을 옆의 스레드 하나에 차례로 맡긴다. 맡기면 답을 주는 함수가 나온다.
    답이 아직 나오는 중이면, main은 기다리는 동안 아직 시작 안 한 일을 뒤에서부터 한다"""

    def __init__(self) -> None:
        self._pool = ThreadPoolExecutor(1)
        self._all: list[Later] = []

    def __enter__(self) -> "Aside":
        return self

    def __exit__(self, *error: object) -> None:
        """도중에 멈추면 시작 안 한 일은 버리고, 하던 일은 스스로 멈추게(stopping) 두고 기다리지 않는다"""
        self._pool.shutdown(wait=False, cancel_futures=True)

    def __call__[T](self, work: Callable[..., T], *args: object) -> Callable[[], T]:
        one = Later(with_reasons(partial(work, *args)), self._pool)
        self._all.append(one)

        def answer() -> T:
            while one.is_running:
                other = next((x for x in reversed(self._all) if x.is_waiting), None)
                if other is None:
                    break
                other()
            return one()

        return answer
