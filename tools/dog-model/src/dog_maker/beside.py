"""강아지 한 마리를 만드는 계산을 옆 프로세스들과 나눠 한다.

만드는 계산은 대부분 파이썬이라, 한 프로세스 안에서는 스레드를 나눠도 한 번에 하나씩만 돈다. 그래서 프로세스를 더 켜 두고 세 가지를 맡긴다.
- 사진만 보는 일(look.py). 얼굴을 맞추고 살을 만드는 동안 옆에서 한다
- 얼굴을 맞출 때 값을 하나씩 바꿔 보는 일과, 살까지의 거리를 재는 일. share로 조각을 나눠 함께 한다
옆 프로세스는 AI도 GPU도 쓰지 않는다. 계산이 같아서 답도 같다. 없거나 죽으면 이 프로세스에서 다 한다.
helper.py는 여러 마리를 함께 만들려고 나누는 것이고, 여기는 한 마리를 빨리 만들려고 나누는 것이다.
환경 변수 DOG_BESIDE=1이면 켜고 0이면 끈다. 안 적으면 GPU가 있는 서버에서만 켠다(메모리와 코어가 넉넉하다)."""

import logging
import os
import pickle
import signal
import socket
import subprocess
import sys
import threading
import time
from collections.abc import Callable
from itertools import accumulate
from mmap import mmap
from multiprocessing import Pipe
from multiprocessing.connection import Connection

from . import on_gpu
from .stopping import check

log = logging.getLogger("uvicorn.error")
WANT = os.environ.get("DOG_BESIDE")
ON = hasattr(os, "memfd_create") and (WANT == "1" if WANT else on_gpu.ON)
HANDS = int(
    os.environ.get("DOG_HANDS") or 2
)  # share를 함께 하는 프로세스 수. 사진을 보는 프로세스는 따로 하나다
LIMIT = 60  # 이만큼(초) 답이 없으면 고장 난 것으로 본다. 한 번에 맡기는 일은 길어야 2초쯤이다
TRIES = 3  # 이만큼 거듭 켜도 못 쓰면 그만 켠다
LOOK_EVERY = 0.02  # 답을 기다리는 동안 그만 만들어야 하는지 보는 간격(초)
LARGE = 16_000  # 이보다 큰 것(바이트)은 줄로 보내지 않고 메모리 파일에 담아 준다. 줄에는 200KB쯤만 쌓여서,
# 큰 것을 줄로 보내면 아무도 안 읽은 답이 남아 있을 때 양쪽이 서로 읽어 주기를 기다리며 멈춘다


class Failed(Exception):
    """옆 프로세스가 죽었거나 계산하다 에러가 남"""


class _Line:
    """옆 프로세스 하나와 주고받는 줄"""

    def __init__(self, line: Connection) -> None:
        self._line = line
        self._lock, self._reading = threading.Lock(), threading.Lock()  # 말이 섞이지 않게
        self._number = 0
        self._is_ready = False
        self.is_gone = False

    def is_ready(self) -> bool:
        with self._lock:
            try:
                if not self._is_ready and self._line.poll():
                    self._line.recv()
                    self._is_ready = True
            except EOFError, OSError:
                self.is_gone = True
            return self._is_ready and not self.is_gone

    def ask(self, work: Callable, *args, answer: bool = True) -> int:
        """work(*args)를 맡긴다 → 물음의 번호. work는 파일 맨 바깥에 있는 함수여야 한다"""
        with self._lock:
            self._number += 1
            try:
                _give(self._line, (self._number if answer else None, work, args))
            except OSError:
                self.is_gone = True
            return self._number

    def answer_to(self, number: int):
        """number번 물음의 답. 옆에서 못 했으면 Failed. 묻고 떠난 앞의 답은 버린다"""
        until = time.monotonic() + LIMIT
        with self._reading:
            while not self.is_gone:
                try:
                    while not self._line.poll(LOOK_EVERY):
                        check()
                        if time.monotonic() > until:
                            raise TimeoutError  # OSError의 하나
                    got, answer, error = _take(self._line)
                except EOFError, OSError:
                    self.is_gone = True
                    break
                if got == number:
                    if error:
                        raise Failed(error)
                    return answer
        raise Failed("꺼짐")

    def close(self) -> None:
        self._line.close()


class _Team:
    """옆 프로세스들. 첫째가 사진을 보고 나머지는 share를 함께 한다"""

    def __init__(self) -> None:
        self._process: subprocess.Popen | None = None
        self._lock = threading.Lock()
        self.lines: list[_Line] = []
        self.sharing = threading.Lock()
        self._tries = 0  # 쓸 수 있게 된 적 없이 거듭 켠 수

    def start(self) -> None:
        """켠다. 다 켜지기를 기다리지는 않는다"""
        # 하나만 켜면 그것이 저를 나눠 나머지가 된다. 불러온 것을 같이 써서 메모리를 아낀다.
        # multiprocessing.Process는 helper가 켠 프로세스 안에서는 못 쓴다
        pairs = [Pipe() for _ in range(1 + HANDS)]
        there = [b.fileno() for _, b in pairs]
        env = os.environ | {"DOG_DEVICE": "cpu", "DOG_MATH": "0", "DOG_BESIDE": "0"}
        command = [sys.executable, "-m", "dog_maker.beside", *map(str, there)]
        self._process = subprocess.Popen(command, env=env, pass_fds=there)
        self.lines = [_Line(a) for a, _ in pairs]
        for _, b in pairs:
            b.close()  # 저쪽이 죽으면 이쪽에서 바로 알 수 있게 한다

    def is_ready(self) -> bool:
        with self._lock:
            if any(line.is_gone for line in self.lines):
                self.stop()  # 하나라도 죽었으면 모두 다시 켠다
                if self._tries == TRIES:
                    log.warning("옆 프로세스가 안 켜져서 나누지 않고 만듦")
            if self._process is None and self._tries < TRIES:
                self._tries += 1
                self.start()
        if not self.lines or not all([line.is_ready() for line in self.lines]):
            return False
        self._tries = 0
        return True

    def stop(self) -> None:
        for line in self.lines:
            line.close()
        if self._process:
            self._process.kill()
            self._process.wait()
        self._process, self.lines = None, []


_team = _Team()


def get_ready() -> None:
    """서버를 켤 때 미리 켜 둔다"""
    if ON:
        _team.is_ready()


def eyes() -> _Line | None:
    """사진을 보는 프로세스. 아직 없으면 None"""
    lines = _team.lines if ON and _team.is_ready() else []
    return next(iter(lines), None)


def share(work: Callable, pieces: list[tuple]) -> list:
    """work에 pieces를 하나씩 준 답들. 옆 프로세스들과 나눠 한다. 답이 올 때까지 여기서도 한 조각을 한다"""
    if not (ON and _team.is_ready() and _team.sharing.acquire(blocking=False)):
        return [work(*piece) for piece in pieces]
    try:
        return _share(_team.lines[1:], work, pieces)
    finally:
        _team.sharing.release()


def _share(hands: list[_Line], work: Callable, pieces: list[tuple]) -> list:
    asked = [(one, one.ask(work, *piece)) for one, piece in zip(hands, pieces[1:])]
    answers = [work(*piece) for piece in (*pieces[:1], *pieces[1 + len(asked) :])]
    for i, (one, number) in enumerate(asked, 1):
        try:
            answer = one.answer_to(number)
        except Failed as error:
            log.warning("옆 프로세스가 계산을 못 해서 여기서 함: %s", error)
            answer = work(*pieces[i])
        answers.insert(i, answer)
    return answers


def how_many() -> int:
    """share에 줄 조각의 수"""
    return 1 + HANDS if ON and _team.is_ready() else 1


def _give(line: Connection, what) -> None:
    """배열들을 따로 떼어 보낸다. 크면 메모리 파일에 담는다. 받는 쪽은 그 자리를 그대로 쓴다"""
    parts: list[pickle.PickleBuffer] = []
    head = pickle.dumps(what, 5, buffer_callback=parts.append)
    arrays = [one.raw() for one in parts]
    sizes = [len(head), *map(len, arrays)]
    if sum(sizes) < LARGE:
        line.send((head, [bytearray(one) for one in arrays]))
        return
    file = os.memfd_create("dog")
    try:
        with open(file, "wb", closefd=False) as out:
            for at, one in zip(_places(sizes), (head, *arrays)):
                out.seek(at)
                out.write(one)
        line.send(sizes)
        # reduction.send_handle은 받았다는 신호를 기다려서, 안 읽은 답이 남아 있으면 그것을 신호로 잘못 읽는다
        with socket.socket(fileno=os.dup(line.fileno())) as to:
            socket.send_fds(to, [b"f"], [file])
    finally:
        os.close(file)


def _take(line: Connection):
    """_give로 보낸 것"""
    got = line.recv()
    if isinstance(got, tuple):
        head, arrays = got
        return pickle.loads(head, buffers=arrays)
    with socket.socket(fileno=os.dup(line.fileno())) as come:
        files = socket.recv_fds(come, 1, 1)[1]
    if not files:
        raise EOFError  # 보내다 죽었다
    file = files[0]
    try:
        memory = memoryview(mmap(file, 0))
    finally:
        os.close(file)
    head, *arrays = [memory[at : at + size] for at, size in zip(_places(got), got)]
    return pickle.loads(head, buffers=arrays)


def _places(sizes: list[int]) -> list[int]:
    """메모리 파일에서 하나하나가 놓일 자리. 배열은 64바이트에 맞아야 빠르다"""
    return [0, *accumulate(-(-size // 64) * 64 for size in sizes[:-1])]


# ── 옆 프로세스에서 도는 것


def serve(line: Connection) -> None:
    line.send("ready")
    while True:
        number, work, args = _take(line)
        answer = error = None
        try:
            answer = work(*args)
        except Exception as e:  # 에러 내용에 사진 정보가 섞일 수 있어 종류만 보낸다
            error = type(e).__name__
        if number is not None:
            _give(line, (number, answer, error))


def main() -> None:
    # 나누기 전에 다 불러와서 메모리를 같이 쓴다
    from . import known_dogs, look, warm  # noqa: F401
    from .memory import share_heap

    signal.signal(signal.SIGINT, signal.SIG_IGN)  # 서버를 Ctrl+C로 끄면 줄이 끊겨서 꺼진다
    share_heap()
    known_dogs.ready()
    lines = [Connection(int(one)) for one in sys.argv[1:]]
    mine = lines[0]
    for one in lines[1:]:
        if os.fork() == 0:
            mine = one
            break
    for one in lines:
        if one is not mine:
            one.close()
    warm.warm()  # 스레드를 켜기도 해서 나눈 뒤에 한다
    try:
        serve(mine)
    except EOFError, OSError:  # 서버가 꺼졌다
        os._exit(0)


if __name__ == "__main__":
    main()
