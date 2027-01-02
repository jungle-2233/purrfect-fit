"""다 쓴 메모리를 컴퓨터에 돌려준다.

파이썬은 다 쓴 메모리도 다음에 쓰려고 쥐고 있어서, 놔두면 실제로 쓰는 양보다 1GB 넘게 더 잡는다.
리눅스(glibc)에서만 되고, 윈도우와 맥에서는 아무것도 하지 않는다.
"""

import ctypes
import gc

import numpy as np
from dog_look import gpu

from . import on_gpu
from .shape import each
from .stopping import check

_ARENA_MAX = -8  # malloc.h의 M_ARENA_MAX


def _find_libc():
    try:
        libc = ctypes.CDLL(None)
        return libc if hasattr(libc, "malloc_trim") and hasattr(libc, "mallopt") else None
    except (OSError, TypeError):  # 윈도우
        return None


_libc = _find_libc()


def share_heap() -> None:
    """스레드마다 메모리를 따로 쥐지 않게 한다. 스레드를 만들기 전에 부른다"""
    if _libc:
        _libc.mallopt(_ARENA_MAX, 2)


def give_back() -> None:
    gc.collect()
    gpu.give_back()
    if _libc:
        _libc.malloc_trim(0)


def in_pieces(work, count: int, size: int = 8192):
    """work(slice)를 몇 줄씩 나눠 여러 코어에서 부르고 답을 잇는다. 줄마다 따로 하는 계산이라 한꺼번에 한 것과 답이 같다"""

    if on_gpu.on():
        return work(slice(None))

    def one(at):
        check()
        return work(slice(at, at + size))

    return np.concatenate(each(one, range(0, count, size)))
