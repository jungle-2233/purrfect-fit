"""급하지 않은 일을 미뤄 둔다. 사진을 다 읽은 뒤에 쉬는 코어에서 하고, 답이 먼저 필요해지면 그 자리에서 한다."""

import threading
from collections.abc import Callable, Iterator
from concurrent.futures import ThreadPoolExecutor
from contextlib import contextmanager

import torch
from dog_look.models import CORES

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
    """미뤄 둔 일 하나. 부르면 답을 준다"""

    def __init__(self, work: Callable[[], T]):
        self._work: Callable[[], T] | None = work
        self._lock = threading.Lock()
        _spare.submit(self._do_when_idle)

    def _do_when_idle(self) -> None:
        with _changed:
            _changed.wait_for(lambda: _urgent < max(1, CORES - 1))
        self()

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
