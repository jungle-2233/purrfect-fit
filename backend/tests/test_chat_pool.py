import asyncio
from contextlib import AsyncExitStack
from uuid import uuid4

import pytest

from app.recommendations.io import chat_store


def test_first_write_replaces_disconnected_idle_connection():
    async def check():
        chat = await chat_store.load_chat(uuid4(), uuid4(), None)
        async with chat_store.chat_pool() as pool:
            async with pool.connection() as connection:
                assert not connection.closed

            # 반환된 연결을 끊어 다음 쓰기에서 교체되는지 확인한다.
            await connection.close()
            with pytest.raises(ValueError, match="rollback test data"):
                async with chat_store._open_store(write=True) as store:
                    await store.save(chat.conversation, scope=chat.scope)
                    assert await store.read_record(str(chat.session_id)) is not None
                    raise ValueError("rollback test data")

            async with chat_store._open_store() as store:
                assert await store.read_record(str(chat.session_id)) is None

    asyncio.run(check())


def test_chat_pool_limits_concurrent_stores_and_releases_after_rollback():
    async def check():
        async with chat_store.chat_pool() as pool:
            assert pool.get_stats()["pool_size"] == 0
            async with AsyncExitStack() as stack:
                for _ in range(10):
                    await stack.enter_async_context(chat_store._open_store())

                async def write():
                    async with chat_store._open_store(write=True):
                        raise ValueError("rollback")

                waiting = asyncio.create_task(write())
                await asyncio.sleep(0)
                assert pool.get_stats()["requests_waiting"] == 1
                assert pool.get_stats()["pool_size"] == 10

            with pytest.raises(ValueError, match="rollback"):
                await waiting

            async with chat_store._open_store():
                assert pool.get_stats()["connections_num"] == 10

        assert pool.closed

    asyncio.run(check())


def test_standalone_chat_operations_share_pool_until_last_exit():
    async def check():
        async with AsyncExitStack() as first:
            pool = await first.enter_async_context(chat_store.chat_pool())
            async with chat_store.chat_pool() as second:
                await first.aclose()
                assert second is pool
                assert not pool.closed

        assert pool.closed

    asyncio.run(check())
