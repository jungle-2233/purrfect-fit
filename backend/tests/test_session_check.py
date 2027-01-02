import asyncio
from threading import Lock
from time import sleep
from types import SimpleNamespace
from uuid import uuid4

from app.users import service


def test_only_five_requests_check_the_session_at_once(monkeypatch):
    lock, running, most, done = Lock(), 0, 0, 0

    def check(_claims):
        nonlocal running, most, done
        with lock:
            running += 1
            most = max(most, running)
        sleep(0.02)
        with lock:
            running -= 1
            done += 1

    monkeypatch.setattr(service, "check_session", check)
    monkeypatch.setattr(service, "_checks", asyncio.Semaphore(5))
    claims = SimpleNamespace(user_id=uuid4())

    async def send(method: str):
        request = SimpleNamespace(method=method)
        await asyncio.gather(*(service.get_current_user_id(request, claims) for _ in range(30)))

    asyncio.run(send("GET"))
    assert done == 0
    asyncio.run(send("POST"))
    assert (most, done) == (5, 30)
