import math
from threading import Lock
from time import monotonic

from fastapi import HTTPException, status

WINDOW_SECONDS = 600
# 이메일을 계속 바꿔 보내도 메모리가 늘지 않게 한다
MAX_KEYS = 10_000


class RateLimit:
    """10분 안에 limit번 시도하면 마지막 시도부터 10분 동안 막는다.

    shortcut: 횟수를 서버 메모리에만 둔다. 백엔드를 여러 개 켜면 DB나 Redis로 옮긴다.
    """

    def __init__(self, limit: int, message: str):
        self._limit = limit
        self._message = message
        self._times: dict[str, list[float]] = {}
        self._lock = Lock()

    def take(self, key: str) -> None:
        """시도를 한 번 센다. 비밀번호를 확인하기 전에 세야 한꺼번에 보내도 더 통과하지 못한다."""
        now = monotonic()
        with self._lock:
            times = self._times.get(key, [])
            if len(times) >= self._limit and (wait := times[-1] + WINDOW_SECONDS - now) > 0:
                raise HTTPException(
                    status.HTTP_429_TOO_MANY_REQUESTS,
                    f"{self._message} {math.ceil(wait / 60)}분 뒤에 다시 시도해 주세요.",
                    headers={"Retry-After": str(math.ceil(wait))},
                )
            # 다시 넣어 맨 뒤로 보낸다. 그래서 맨 앞이 늘 가장 오래된 것이다
            self._times.pop(key, None)
            if len(self._times) >= MAX_KEYS:
                del self._times[next(iter(self._times))]
            self._times[key] = [t for t in times if now - t < WINDOW_SECONDS] + [now]

    def forget(self, key: str) -> None:
        with self._lock:
            self._times.pop(key, None)

    def clear(self) -> None:
        with self._lock:
            self._times.clear()


login_limit = RateLimit(5, "로그인을 여러 번 실패했어요.")
# 학교나 회사처럼 여럿이 같은 인터넷 주소를 쓸 수 있어 넉넉하게 둔다
signup_limit = RateLimit(20, "가입 시도가 너무 많아요.")
