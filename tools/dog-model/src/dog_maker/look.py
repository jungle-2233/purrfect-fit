"""사진을 보는 일(paint.look)과, 본 것을 몸의 자리와 짝짓는 일(paint.match_cells)을 옆 프로세스(beside.py)에 맡긴다.
옆 프로세스가 없으면 전처럼 쉬는 스레드에서 한다."""

import itertools
import logging
from concurrent.futures import Future, ThreadPoolExecutor
from functools import partial
from types import SimpleNamespace

from . import beside, paint
from .later import Later

THREADS = 3  # 옆 프로세스가 사진을 함께 보는 수
KEEP = 3  # 옆 프로세스가 기억하는 강아지 수. maker.KEEP_JOBS와 같다

log = logging.getLogger("uvicorn.error")
_numbers = itertools.count()
_senders = ThreadPoolExecutor(2)  # 사진 오리기(job.cut)도 여기서 거들어, 오리는 대로 보낸다


class Asked:
    """옆 프로세스에 사진을 맡긴 강아지 한 마리"""

    def __init__(self, job, eyes) -> None:
        self._eyes = eyes
        self._number = next(_numbers)
        self._sent = {k: Later(partial(self._send, job, k), _senders) for k in job.cut}

    def _send(self, job, k) -> None:
        dog, cut = job.found[k], job.cut[k]()
        found = SimpleNamespace(points=dog.points, image=SimpleNamespace(width=dog.image.width))
        self._eyes.ask(_see, self._number, k, job.read, found, cut, answer=False)

    def look(self, job, cams, B):
        for send in self._sent.values():
            send()
        nose = SimpleNamespace(NOSE=B.NOSE, NOSE_S=B.NOSE_S)
        number = self._eyes.ask(_look, self._number, list(self._sent), job.weight_kg, cams, nose)
        return self._eyes.answer_to(number)

    def match(self, *args):
        return self._eyes.answer_to(self._eyes.ask(_match, self._number, *args))


def look_ahead(job):
    """paint.look_ahead와 같다. 옆 프로세스가 있으면 거기에 맡긴다"""
    eyes = beside.eyes()
    return Asked(job, eyes) if eyes else paint.look_ahead(job)


def look(job, cams, B):
    """paint.look과 같다"""
    if isinstance(job.ahead, Asked):
        try:
            return job.ahead.look(job, cams, B)
        except beside.Failed as error:
            log.warning("옆 프로세스가 사진을 못 봐서 여기서 봄: %s", error)
            job.ahead = paint.look_ahead(job)
    return paint.look(job, cams, B)


def match_cells(job, cams, B, seen, *body):
    """paint.match_cells와 같다. seen: look의 답"""
    if seen[-1] is None:  # 옆 프로세스가 본 것이라 칸마다의 점수는 거기에 있다
        try:
            return job.ahead.match(cams, *body)
        except beside.Failed as error:
            log.warning("옆 프로세스가 짝을 못 찾아서 여기서 함: %s", error)
            job.ahead = paint.look_ahead(job)
            seen = paint.look(job, cams, B)
    return paint.match_cells(cams, seen, *body)


# ── 옆 프로세스에서 도는 것

_jobs: dict[int, SimpleNamespace] = {}  # 사진을 보고 있는 강아지들
_pool: list[ThreadPoolExecutor] = []


def _see(key: int, k: str, read: dict, found, cut) -> None:
    """사진 k를 옆 스레드에서 보기 시작한다"""
    if not _pool:
        _pool.append(ThreadPoolExecutor(THREADS))
    if key not in _jobs:
        for old in list(_jobs)[: 1 - KEEP]:
            del _jobs[old]
        _jobs[key] = SimpleNamespace(read=read, found={}, cut={}, ahead={})
    job = _jobs[key]
    job.found[k], job.cut[k] = found, lambda: cut
    job.ahead[k] = _pool[0].submit(paint.look_alone, job, k)


def _look(key: int, names: list[str], weight_kg: float | None, cams: dict, nose):
    """paint.look의 답. 칸마다의 점수(수백 MB)는 짝을 찾을 때(_match)만 쓰여서 보내지 않고 둔다"""
    job = _jobs[key]
    seen: dict[str, Future] = {k: job.ahead[k] for k in names}
    ahead = {k: one.result for k, one in seen.items()}
    job.seen = paint.look(
        SimpleNamespace(read=job.read, weight_kg=weight_kg, ahead=ahead), cams, nose
    )
    return *job.seen[:-1], None


def _match(key: int, cams: dict, *body):
    return paint.match_cells(cams, _jobs[key].seen, *body)
