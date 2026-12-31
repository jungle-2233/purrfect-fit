from asyncio import Semaphore
from concurrent.futures import ThreadPoolExecutor

import pytest
from fastapi import BackgroundTasks, FastAPI
from fastapi.testclient import TestClient
from sqlalchemy import create_engine, text

from app.core import db as core
from app.core.config import settings


@pytest.fixture
def small_pool(monkeypatch):
    engine = create_engine(
        settings.database_url.get_secret_value(), pool_size=2, max_overflow=0, pool_timeout=3
    )
    monkeypatch.setattr(core, "engine", engine)
    monkeypatch.setattr(core, "_slots", Semaphore(2))
    yield engine
    engine.dispose()


def test_crowded_requests_take_turns(small_pool):
    app = FastAPI()

    @app.get("/")
    def read(db: core.DbSession) -> int:
        return db.scalar(text("SELECT 1 FROM pg_sleep(0.01)"))

    # 요청 스레드(40개)보다 많이 몰려도 서로 기다리다 멈추지 않는다
    with TestClient(app, raise_server_exceptions=False) as client, ThreadPoolExecutor(100) as crowd:
        codes = list(crowd.map(lambda _: client.get("/").status_code, range(200)))
    assert codes == [200] * 200


def test_connection_is_returned_before_background_work(small_pool):
    app = FastAPI()
    in_use = []

    @app.get("/")
    def read(db: core.DbSession, background: BackgroundTasks) -> int:
        background.add_task(lambda: in_use.append(small_pool.pool.checkedout()))
        return db.scalar(text("SELECT 1"))

    assert TestClient(app).get("/").status_code == 200
    assert in_use == [0]
