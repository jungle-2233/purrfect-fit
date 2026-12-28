"""새로 등록된 옷 상품을 찾아 3D 옷을 만든다. 서버가 켜져 있는 동안 main.py가 뒤에서 돌린다.

상품을 어떻게 등록했는지(판매자 화면, 크롤링한 자료 넣기)와 상관없이 DB에 들어온 상품이면 만든다.
DOG_CLOTHES_URL이 비어 있으면 돌지 않는다.
"""

import asyncio
import logging

from sqlalchemy.exc import SQLAlchemyError
from sqlalchemy.orm import Session

from app.core.db import engine
from app.product_models import service
from app.product_models.make import make_model
from app.product_models.maker import is_maker_ready

EVERY_SECONDS = 5
REST_SECONDS = 60  # 옷 만드는 서버가 꺼져 있거나, DB에 연결하지 못했거나, AI가 막혔을 때

logger = logging.getLogger(__name__)


async def watch() -> None:
    while True:
        try:
            wait = await _make_next()
        except SQLAlchemyError as error:
            logger.error("새 상품을 찾지 못했습니다: %s", type(error).__name__)
            wait = REST_SECONDS
        await asyncio.sleep(wait)


async def _make_next() -> float:
    """상품 하나를 만든다. 돌려주는 값: 다음에 찾아볼 때까지 쉴 시간(초)"""
    product_id = await asyncio.to_thread(_find)
    if product_id is None:
        return EVERY_SECONDS
    if not await is_maker_ready():
        logger.warning("옷 만드는 서버(tools/dog-clothes)가 꺼져 있어 기다립니다.")
        return REST_SECONDS
    status = await make_model(product_id)
    logger.info("3D 옷 %s: %s", status, product_id)
    return REST_SECONDS if status == "busy" else 0  # 막혔으면 다음 상품도 바로 막힌다


def _find():
    with Session(engine) as db:
        return service.next_product(db)
