from typing import Annotated
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Query, Request

from app.auth.dependencies import ACCESS_COOKIE_NAME, ensure_allowed_origin, get_current_claims
from app.community import service
from app.community.photos import POST_BODY, PostUpload
from app.community.schemas import PostList, PostRead, ReactionKind, ReportCreate
from app.core.db import DbSession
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
) -> PostList:
    """최신순. petId를 보내면 몸무게 구간이 같은 아이의 글을 앞에 둔다. 이때는 로그인해야 한다."""
    pet = None
    if pet_id is not None:
        if viewer_id is None:
            raise HTTPException(401, "로그인이 필요합니다.")
        pet = pets_service.get_pet(db, viewer_id, pet_id)
    return service.list_posts(db, viewer_id, pet, limit, offset)


@router.get("/me")
def list_my_posts(
    db: DbSession, user_id: CurrentUserId, limit: Limit = 20, offset: Offset = 0
) -> PostList:
    """내가 쓴 글. 신고로 숨긴 글도 isHidden과 함께 보여 준다."""
    return service.list_my_posts(db, user_id, limit, offset)


@router.get("/saved")
def list_saved_posts(
    db: DbSession, user_id: CurrentUserId, limit: Limit = 20, offset: Offset = 0
) -> PostList:
    """내가 저장한 글. 최근에 저장한 것부터 준다."""
    return service.list_saved_posts(db, user_id, limit, offset)


@router.post("", status_code=201, openapi_extra=POST_BODY)
def create_post(db: DbSession, user_id: CurrentUserId, form: PostUpload) -> PostRead:
    """사진 글을 쓴다. 사진의 위치 정보는 저장하기 전에 지운다."""
    return service.create_post(db, user_id, form.data, form.photos)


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
