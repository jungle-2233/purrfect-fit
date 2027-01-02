import asyncio
from collections.abc import AsyncIterator
from contextlib import asynccontextmanager, suppress

from fastapi import FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from sqlalchemy import text
from sqlalchemy.exc import SQLAlchemyError

from app.auth.cleanup import clean as clean_sessions
from app.auth.router import router as auth_router
from app.community.router import router as community_router
from app.consults.router import router as consults_router
from app.consults.seller_router import router as seller_consults_router
from app.core.ai import close_shared_models
from app.core.config import settings
from app.core.db import DbSession, import_models
from app.core.storage import router as files_router
from app.notifications.router import router as notifications_router
from app.orders.router import router as orders_router
from app.penpals.admin_router import router as penpal_reports_router
from app.penpals.cleanup import clean as clean_penpals
from app.penpals.router import router as penpals_router
from app.pet_agent.runtime.conversation import chat_pool
from app.pet_changes.router import router as pet_changes_router
from app.pet_models.router import router as pet_models_router
from app.pets.router import router as pets_router
from app.place_favorites.router import router as place_favorites_router
from app.place_reviews.router import router as place_reviews_router
from app.places.router import hospitals_router
from app.places.router import router as places_router
from app.places.seller_router import router as seller_places_router
from app.product_models.router import router as product_models_router
from app.product_models.watch import watch as watch_clothes
from app.products.router import router as products_router
from app.products.watch_labels import watch as watch_labels
from app.products.watch_sizes import watch as watch_sizes
from app.recommendations.router import agent_router
from app.recommendations.router import router as recommendations_router
from app.reservations.expiry import watch as watch_reservation_expiry
from app.reservations.router import router as reservations_router
from app.reservations.router import seller_router as seller_reservations_router
from app.reviews.router import router as reviews_router
from app.seller.router import router as seller_router
from app.size_verdicts.router import router as size_verdicts_router
from app.snack_verdicts.router import router as snack_verdicts_router
from app.users.router import router as users_router
from app.visit_records.router import router as visit_records_router
from app.walks.admin_router import router as walk_reports_router
from app.walks.cleanup import clean as clean_walks
from app.walks.live import router as walk_live_router
from app.walks.router import router as walks_router
from app.walks.weather import router as walk_weather_router

import_models()


@asynccontextmanager
async def lifespan(_app: FastAPI) -> AsyncIterator[None]:
    # 보관 기간이 지난 펜팔과 신고, 산책 모임, 만료된 로그인 세션을 뒤에서 지운다
    watching = [
        asyncio.create_task(clean_penpals()),
        asyncio.create_task(clean_walks()),
        asyncio.create_task(clean_sessions()),
    ]
    # 새로 등록된 옷 상품의 3D 옷을 뒤에서 만든다
    if settings.dog_clothes_url:
        watching.append(asyncio.create_task(watch_clothes()))
    # 새로 등록된 사료·간식의 원료를 뒤에서 읽는다
    if settings.read_labels_per_day:
        watching.append(asyncio.create_task(watch_labels()))
    # 새로 등록된 옷의 사이즈표를 뒤에서 읽는다
    if settings.read_sizes_per_day:
        watching.append(asyncio.create_task(watch_sizes()))
    watching.append(asyncio.create_task(watch_reservation_expiry()))
    async with chat_pool():
        yield
    for task in watching:
        task.cancel()
        with suppress(asyncio.CancelledError):
            await task
    await close_shared_models()


app = FastAPI(title="이렇개 딱맞냥 API", lifespan=lifespan)
app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.cors_origins,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

app.include_router(auth_router, prefix="/api")
app.include_router(pets_router, prefix="/api")
app.include_router(pet_changes_router, prefix="/api")
app.include_router(community_router, prefix="/api")
app.include_router(consults_router, prefix="/api")
app.include_router(seller_consults_router, prefix="/api")
app.include_router(pet_models_router, prefix="/api")
app.include_router(files_router, prefix="/api")
app.include_router(place_favorites_router, prefix="/api")
app.include_router(place_reviews_router, prefix="/api")
app.include_router(penpals_router, prefix="/api")
app.include_router(penpal_reports_router, prefix="/api")
app.include_router(walk_reports_router, prefix="/api")
app.include_router(places_router, prefix="/api")
app.include_router(hospitals_router, prefix="/api")
app.include_router(products_router, prefix="/api")
app.include_router(product_models_router, prefix="/api")
app.include_router(notifications_router, prefix="/api")
app.include_router(orders_router, prefix="/api")
app.include_router(reservations_router, prefix="/api")
app.include_router(seller_reservations_router, prefix="/api")
app.include_router(recommendations_router, prefix="/api")
app.include_router(agent_router, prefix="/api")
app.include_router(reviews_router, prefix="/api")
app.include_router(seller_router, prefix="/api")
app.include_router(seller_places_router, prefix="/api")
app.include_router(size_verdicts_router, prefix="/api")
app.include_router(snack_verdicts_router, prefix="/api")
app.include_router(users_router, prefix="/api")
app.include_router(visit_records_router, prefix="/api")
app.include_router(walks_router, prefix="/api")
app.include_router(walk_live_router, prefix="/api")
app.include_router(walk_weather_router, prefix="/api")


@app.get("/ready")
def ready(db: DbSession) -> dict[str, str]:
    """서버가 DB까지 연결됐는지 확인한다."""
    try:
        db.execute(text("SELECT 1"))
    except SQLAlchemyError as error:  # 커넥션 풀 고갈(TimeoutError)도 포함한다
        raise HTTPException(status_code=503, detail="DB에 연결할 수 없습니다.") from error
    return {"status": "ok"}
