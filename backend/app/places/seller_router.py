from typing import Annotated
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.orm import Session

from app.auth.dependencies import (
    CurrentUserStrict,
    ensure_allowed_origin,
    get_current_claims,
    get_current_user_strict,
)
from app.auth.security import AccessTokenClaims
from app.core.ai import AiCallError
from app.core.db import DbSession, engine
from app.core.images import IMAGE_BODY, CleanImageUpload, ImageUpload
from app.places import seller_service as service
from app.places.price_photo import read_prices, to_draft
from app.places.review import suggest_fixes
from app.places.seller_schemas import (
    AvailabilityInput,
    AvailabilityRead,
    PlaceCreate,
    PlaceRead,
    PlaceReview,
    PlaceUpdate,
    PricePhotoRead,
    ServiceInput,
)
from app.users.service import CurrentUserId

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


def get_photo_target(
    place_id: UUID, claims: Annotated[AccessTokenClaims, Depends(get_current_claims)]
) -> service.PhotoTarget:
    """AI를 기다리는 동안 DB 연결을 잡지 않게, 로그인과 가게 확인을 먼저 끝내고 닫는다."""
    with Session(engine) as db:
        user = get_current_user_strict(db, claims)
        return service.get_photo_target(db, user.user_id, place_id)


@router.post("/{place_id}/price-photo", openapi_extra=IMAGE_BODY)
async def read_price_photo(
    # 내 가게가 아니면 파일을 받지 않게 image보다 앞에 둔다
    target: Annotated[service.PhotoTarget, Depends(get_photo_target)],
    image: ImageUpload,
) -> PricePhotoRead:
    """요금표 사진을 메뉴·객실 초안으로 바꾼다. 저장하지 않으므로 확인한 뒤 services로 보낸다."""
    try:
        prices = await read_prices(image, list(target.breed_codes))
    except AiCallError as error:
        raise HTTPException(
            503, "사진을 읽지 못했습니다. 잠시 후 다시 시도하거나 직접 입력해 주세요."
        ) from error
    if not prices.is_legible:
        raise HTTPException(
            422, "글자가 흐려 금액을 잘못 읽을 수 있습니다. 더 또렷한 사진을 올려 주세요."
        )
    draft = to_draft(prices, target.categories, target.breed_codes, target.today)
    if not draft.services:
        raise HTTPException(
            422, "사진에서 가게 업종에 맞는 요금표를 찾지 못했습니다. 다른 사진을 올려 주세요."
        )
    return draft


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


# 사진을 받는 동안 DB 자리를 잡지 않게, 로그인은 토큰만 보고 db는 image 뒤에 적는다
@router.post("/{place_id}/photos", status_code=201, openapi_extra=IMAGE_BODY)
def add_photo(
    place_id: UUID, user_id: CurrentUserId, image: CleanImageUpload, db: DbSession
) -> PlaceRead:
    """가게 사진을 맨 뒤에 한 장 넣는다. 첫 사진이 대표 사진이고 5장까지 받는다."""
    return service.add_photo(db, user_id, place_id, image)


@router.post("/{place_id}/photos/{photo_id}/cover")
def set_cover(place_id: UUID, photo_id: str, db: DbSession, user: CurrentUserStrict) -> PlaceRead:
    """대표 사진으로 바꾼다."""
    return service.set_cover(db, user.user_id, place_id, photo_id)


@router.delete("/{place_id}/photos/{photo_id}")
def delete_photo(
    place_id: UUID, photo_id: str, db: DbSession, user: CurrentUserStrict
) -> PlaceRead:
    """대표 사진을 지우면 다음 사진이 대표가 된다."""
    return service.delete_photo(db, user.user_id, place_id, photo_id)


@router.put("/{place_id}/services/{service_id}/photo", openapi_extra=IMAGE_BODY)
def set_service_photo(
    place_id: UUID,
    service_id: UUID,
    user_id: CurrentUserId,
    image: CleanImageUpload,
    db: DbSession,
) -> PlaceRead:
    """메뉴나 객실의 사진 한 장을 넣거나 바꾼다."""
    return service.set_service_photo(db, user_id, place_id, service_id, image)


@router.delete("/{place_id}/services/{service_id}/photo")
def delete_service_photo(
    place_id: UUID, service_id: UUID, db: DbSession, user: CurrentUserStrict
) -> PlaceRead:
    return service.delete_service_photo(db, user.user_id, place_id, service_id)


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
