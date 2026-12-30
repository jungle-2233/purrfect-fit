"""만들던 강아지를 도중에 멈춘다. 사용자가 사진을 바꿨거나, 기다리는 다른 사람의 강아지가 먼저일 때 쓴다.

만드는 일은 한 번에 하나라서 멈출지 묻는 함수들을 한곳에 둔다. 오래 걸리는 계산들이 사이사이에 check를 부른다.
"""

import functools
import threading
from collections.abc import Callable, Iterator
from contextlib import contextmanager


class Stopped(Exception):
    """더 만들 필요가 없어짐"""


_reasons: list[tuple[Callable[[], bool], type[Exception]]] = []
_mine = threading.local()  # 옆의 스레드에서 하는 일을 멈출 이유(with_reasons)


@contextmanager
def stop_when(must_stop: Callable[[], bool], error: type[Exception] = Stopped) -> Iterator[None]:
    """이 안에서 부르는 check는 must_stop이 참이면 error를 낸다"""
    _reasons.append((must_stop, error))
    try:
        yield
    finally:
        _reasons.pop()


def with_reasons[**P, T](work: Callable[P, T]) -> Callable[P, T]:
    """work를 다른 스레드에 맡겨도 지금의 이유로 멈추게 한다. 맡긴 쪽이 먼저 멈추고 떠난 뒤에도 그렇다"""
    now = _now()

    @functools.wraps(work)
    def run(*args: P.args, **more: P.kwargs) -> T:
        before, _mine.reasons = getattr(_mine, "reasons", None), now
        try:
            return work(*args, **more)
        finally:
            _mine.reasons = before

    return run


def _now() -> tuple[tuple[Callable[[], bool], type[Exception]], ...]:
    mine = getattr(_mine, "reasons", None)
    return tuple(_reasons) if mine is None else mine


def check() -> None:
    for must_stop, error in _now():
        if must_stop():
            raise error
