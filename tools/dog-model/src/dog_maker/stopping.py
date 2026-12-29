"""만들던 강아지를 도중에 멈춘다. 사용자가 사진을 바꿨거나, 기다리는 다른 사람의 강아지가 먼저일 때 쓴다.

만드는 일은 한 번에 하나라서 멈출지 묻는 함수도 하나만 둔다. 오래 걸리는 계산들이 사이사이에 check를 부른다.
"""

from collections.abc import Callable, Iterator
from contextlib import contextmanager


class Stopped(Exception):
    """더 만들 필요가 없어짐"""


_must_stop: Callable[[], bool] | None = None


@contextmanager
def stop_when(must_stop: Callable[[], bool]) -> Iterator[None]:
    """이 안에서 부르는 check는 must_stop이 참이면 Stopped를 낸다"""
    global _must_stop
    _must_stop = must_stop
    try:
        yield
    finally:
        _must_stop = None


def check() -> None:
    if _must_stop is not None and _must_stop():
        raise Stopped
