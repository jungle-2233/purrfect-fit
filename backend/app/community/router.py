from typing import Annotated, Literal
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Query, Request
from sqlalchemy.orm import Session

from app.auth.dependencies import ACCESS_COOKIE_NAME, ensure_allowed_origin, get_current_claims
from app.auth.security import AccessTokenClaims
from app.community import service
from app.community.photos import POST_BODY, PostUpload, clean_one
from app.community.product_photo import find_product
from app.community.schemas import (
    FoundProduct,
    PostList,
    PostRead,
    ReactionKind,
    ReportCreate,
)
from app.core.ai import AiCallError
from app.core.db import DbSession, engine
from app.core.images import IMAGE_BODY, ImageUpload
from app.pets import service as pets_service
from app.users.service import CurrentUserId

router = APIRouter(
    prefix="/community/posts", tags=["커뮤니티"], dependencies=[Depends(ensure_allowed_origin)]
)


def get_viewer_id(request: Request) -> UUID | None:
    """로그인하지 않았으면 None이다. 로그인 정보가 있는데 만료됐으면 401로 알린다."""
    if "authorization" not in request.headers and ACCESS_COOKIE_NAME not in request.cookies:
        return None
    return get_current_claims(request).user_id


Limit = Annotated[int, Query(ge=1, le=50)]
Offset = Annotated[int, Query(ge=0)]


@router.get("")
def list_posts(
    db: DbSession,
    viewer_id: Annotated[UUID | None, Depends(get_viewer_id)],
    limit: Limit = 20,
    offset: Offset = 0,
    pet_id: Annotated[UUID | None, Query(alias="petId")] = None,
    who: Literal["all", "similar", "saved"] = "all",
    sort: Literal["latest", "popular", "similar"] = "latest",
    query: Annotated[str, Query(max_length=100, pattern=r"^[^\x00]*$")] = "",
) -> PostList:
    """글 목록. petId를 보내면 그 강아지와 비슷한 점을 함께 준다.

    who가 similar면 비슷한 아이의 글만, saved면 내가 저장한 글만 최근에 저장한 것부터 준다.
    sort가 similar면 비슷한 아이의 글을 먼저, 그 안에서 최신순으로 준다.
    petId, similar, saved는 로그인해야 쓸 수 있다.
    """
    if viewer_id is None and (pet_id is not None or who != "all" or sort == "similar"):
        raise HTTPException(401, "로그인이 필요합니다.")
    if "similar" in (who, sort) and pet_id is None:
        raise HTTPException(422, "비슷한 친구를 보려면 petId가 필요합니다.")
    pet = None
    if viewer_id is not None and pet_id is not None:
        pet = pets_service.get_pet(db, viewer_id, pet_id)
    return service.list_posts(db, viewer_id, pet, who, sort, query, limit, offset)


@router.get("/me")
def list_my_posts(
    db: DbSession, user_id: CurrentUserId, limit: Limit = 20, offset: Offset = 0
) -> PostList:
    """내가 쓴 글. 신고로 숨긴 글도 isHidden과 함께 보여 준다."""
    return service.list_my_posts(db, user_id, limit, offset)


@router.post("", status_code=201, openapi_extra=POST_BODY)
def create_post(db: DbSession, user_id: CurrentUserId, form: PostUpload) -> PostRead:
    """사진 글을 쓴다. 사진의 위치 정보는 저장하기 전에 지운다."""
    return service.create_post(db, user_id, form.data, form.photos)


def get_tag_candidates(
    claims: Annotated[AccessTokenClaims, Depends(get_current_claims)],
) -> list[service.TagCandidate]:
    """AI를 기다리는 동안 DB 연결을 잡지 않게, 산 상품을 먼저 읽고 닫는다."""
    with Session(engine) as db:
        return service.list_tag_candidates(db, claims.user_id)


@router.post("/find-product", openapi_extra=IMAGE_BODY)
async def find_product_in_photo(
    # 로그인하지 않은 요청의 파일을 받지 않게 image보다 앞에 둔다
    candidates: Annotated[list[service.TagCandidate], Depends(get_tag_candidates)],
    image: ImageUpload,
) -> FoundProduct:
    """사진 속 상품을 배송이 끝난 내 구매 상품에서 찾는다. 사진은 저장하지 않는다."""
    if not candidates:
        return FoundProduct(order_item_id=None)
    photo = await clean_one(image.data)  # 찍은 장소를 AI 회사에 보내지 않는다
    try:
        found = await find_product(photo, candidates)
    except AiCallError as error:
        raise HTTPException(503, "사진 속 상품을 찾지 못했습니다. 직접 골라 주세요.") from error
    return FoundProduct(order_item_id=found)


@router.delete("/{post_id}", status_code=204)
def delete_post(post_id: UUID, db: DbSession, user_id: CurrentUserId) -> None:
    service.delete_post(db, user_id, post_id)


@router.put("/{post_id}/reactions/{kind}", status_code=204)
def add_reaction(post_id: UUID, kind: ReactionKind, db: DbSession, user_id: CurrentUserId) -> None:
    """좋아요 또는 저장. 두 번 눌러도 한 번만 남는다."""
    service.add_reaction(db, user_id, post_id, kind)


@router.delete("/{post_id}/reactions/{kind}", status_code=204)
def remove_reaction(
    post_id: UUID, kind: ReactionKind, db: DbSession, user_id: CurrentUserId
) -> None:
    service.remove_reaction(db, user_id, post_id, kind)


@router.post("/{post_id}/report", status_code=204)
def report_post(post_id: UUID, data: ReportCreate, db: DbSession, user_id: CurrentUserId) -> None:
    """신고하면 나에게 바로 숨긴다. 서로 다른 3명이 신고하면 모두에게 숨긴다."""
    service.report_post(db, user_id, post_id, data.reason)
