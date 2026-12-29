"""만들던 강아지를 도중에 멈춘다. 사용자가 사진을 바꿨거나, 기다리는 다른 사람의 강아지가 먼저일 때 쓴다.

만드는 일은 한 번에 하나라서 멈출지 묻는 함수들을 한곳에 둔다. 오래 걸리는 계산들이 사이사이에 check를 부른다.
"""

from collections.abc import Callable, Iterator
from contextlib import contextmanager


class Stopped(Exception):
    """더 만들 필요가 없어짐"""


_reasons: list[tuple[Callable[[], bool], type[Exception]]] = []


@contextmanager
def stop_when(must_stop: Callable[[], bool], error: type[Exception] = Stopped) -> Iterator[None]:
    """이 안에서 부르는 check는 must_stop이 참이면 error를 낸다"""
    _reasons.append((must_stop, error))
    try:
        yield
    finally:
        _reasons.pop()


def check() -> None:
    for must_stop, error in tuple(_reasons):
        if must_stop():
            raise error
