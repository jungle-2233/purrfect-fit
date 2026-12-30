from typing import Annotated
from uuid import UUID

from fastapi import APIRouter, Depends
from sqlalchemy.orm import Session

from app.auth.dependencies import (
    CurrentUserStrict,
    ensure_allowed_origin,
    get_current_claims,
    get_current_user_strict,
)
from app.auth.security import AccessTokenClaims
from app.core.db import DbSession, engine
from app.places import seller_service as service
from app.places.review import suggest_fixes
from app.places.seller_schemas import (
    AvailabilityInput,
    AvailabilityRead,
    PlaceCreate,
    PlaceRead,
    PlaceReview,
    PlaceUpdate,
    ServiceInput,
)

router = APIRouter(
    prefix="/seller/places", tags=["입점"], dependencies=[Depends(ensure_allowed_origin)]
)


@router.get("")
def list_places(db: DbSession, user: CurrentUserStrict) -> list[PlaceRead]:
    """내 가게. 아직 등록하지 않았으면 빈 목록이다."""
    return service.list_places(db, user.user_id)


@router.post("", status_code=201)
def create_place(data: PlaceCreate, db: DbSession, user: CurrentUserStrict) -> PlaceRead:
    return service.create_place(db, user.user_id, data)


@router.get("/{place_id}")
def get_place(place_id: UUID, db: DbSession, user: CurrentUserStrict) -> PlaceRead:
    return service.get_place(db, user.user_id, place_id)


@router.patch("/{place_id}")
def update_place(
    place_id: UUID, data: PlaceUpdate, db: DbSession, user: CurrentUserStrict
) -> PlaceRead:
    return service.update_place(db, user.user_id, place_id, data)


def read_place_briefly(
    place_id: UUID, claims: Annotated[AccessTokenClaims, Depends(get_current_claims)]
) -> PlaceRead:
    """AI를 기다리는 동안 DB 연결을 잡지 않게, 로그인 확인과 읽기를 먼저 끝내고 닫는다."""
    with Session(engine) as db:
        user = get_current_user_strict(db, claims)
        return service.get_place(db, user.user_id, place_id)


@router.post("/{place_id}/review")
async def review_place(
    place: Annotated[PlaceRead, Depends(read_place_briefly)],
) -> PlaceReview:
    """공개하기 전에 어색한 곳을 알려 준다. 공개를 막지는 않는다."""
    return PlaceReview(suggestions=await suggest_fixes(place))


@router.post("/{place_id}/publish")
def publish_place(place_id: UUID, db: DbSession, user: CurrentUserStrict) -> PlaceRead:
    """빠진 것이 있으면 422와 함께 무엇이 필요한지 알려 준다."""
    return service.set_public(db, user.user_id, place_id, True)


@router.post("/{place_id}/unpublish")
def unpublish_place(place_id: UUID, db: DbSession, user: CurrentUserStrict) -> PlaceRead:
    return service.set_public(db, user.user_id, place_id, False)


@router.post("/{place_id}/services", status_code=201)
def add_service(
    place_id: UUID, data: ServiceInput, db: DbSession, user: CurrentUserStrict
) -> PlaceRead:
    return service.add_service(db, user.user_id, place_id, data)


@router.put("/{place_id}/services/{service_id}")
def replace_service(
    place_id: UUID, service_id: UUID, data: ServiceInput, db: DbSession, user: CurrentUserStrict
) -> PlaceRead:
    """값 전체를 바꾼다. 그만 받으려면 isActive를 false로 보낸다."""
    return service.replace_service(db, user.user_id, place_id, service_id, data)


@router.get("/{place_id}/availability")
def list_availability(
    place_id: UUID, db: DbSession, user: CurrentUserStrict
) -> list[AvailabilityRead]:
    return service.list_availability(db, user.user_id, place_id)


@router.post("/{place_id}/availability", status_code=201)
def add_availability(
    place_id: UUID, data: AvailabilityInput, db: DbSession, user: CurrentUserStrict
) -> AvailabilityRead:
    return service.add_availability(db, user.user_id, place_id, data)


@router.delete("/{place_id}/availability/{availability_id}", status_code=204)
def delete_availability(
    place_id: UUID, availability_id: UUID, db: DbSession, user: CurrentUserStrict
) -> None:
    service.delete_availability(db, user.user_id, place_id, availability_id)
