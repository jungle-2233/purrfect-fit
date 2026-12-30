from bisect import bisect_right
from collections import defaultdict
from collections.abc import Collection
from datetime import UTC, datetime
from uuid import UUID

from fastapi import HTTPException
from sqlalchemy import ColumnElement, Select, and_, case, delete, exists, func, or_, select
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.community.models import (
    CommunityPost,
    CommunityPostImage,
    CommunityPostProduct,
    CommunityReaction,
    CommunityReport,
)
from app.community.schemas import PostCreate, PostList, PostProductRead, PostRead, ReactionKind
from app.core import storage
from app.core.images import Image, build_public_image_url
from app.orders.models import Order, OrderItem
from app.penpals.models import UserBlock
from app.pets import service as pets_service
from app.pets.schemas import PetRead
from app.products.models import Product
from app.reviews.summary import WEIGHT_EDGES_KG

REPORTS_TO_HIDE = 3


def list_posts(
    db: Session, viewer_id: UUID | None, pet: PetRead | None, limit: int, offset: int
) -> PostList:
    query = select(CommunityPost).where(_visible_to(viewer_id))
    if pet is not None and pet.weight_kg is not None:
        query = query.order_by(case((_similar_to(pet), 0), else_=1))
    query = query.order_by(CommunityPost.created_at.desc(), CommunityPost.id)
    return _page(db, query, viewer_id, limit, offset, pet)


def list_my_posts(db: Session, user_id: UUID, limit: int, offset: int) -> PostList:
    query = (
        select(CommunityPost)
        .where(CommunityPost.user_id == user_id, CommunityPost.deleted_at.is_(None))
        .order_by(CommunityPost.created_at.desc(), CommunityPost.id)
    )
    return _page(db, query, user_id, limit, offset)


def list_saved_posts(db: Session, user_id: UUID, limit: int, offset: int) -> PostList:
    query = (
        select(CommunityPost)
        .join(CommunityReaction, CommunityReaction.post_id == CommunityPost.id)
        .where(
            CommunityReaction.user_id == user_id,
            CommunityReaction.kind == "save",
            _visible_to(user_id),
        )
        .order_by(CommunityReaction.created_at.desc(), CommunityPost.id)
    )
    return _page(db, query, user_id, limit, offset)


def create_post(db: Session, user_id: UUID, data: PostCreate, photos: list[Image]) -> PostRead:
    if (saved := _already_sent(db, user_id, data.post_id)) is not None:
        return saved
    pet = pets_service.get_pet(db, user_id, data.pet_id)
    tags = _tags(db, user_id, data.order_item_ids)
    db.commit()  # 파일을 저장하는 동안 DB 연결을 붙잡지 않는다

    keys: list[str] = []
    try:
        for photo in photos:
            keys.append(storage.save_image(f"community/{data.post_id}", photo))
        db.add(
            CommunityPost(
                id=data.post_id,
                user_id=user_id,
                pet_id=pet.pet_id,
                # 강아지 정보가 나중에 바뀌어도 글에는 쓸 때의 값을 남긴다
                pet_name=pet.name,
                breed=pet.breed,
                weight_kg=pet.weight_kg,
                content=data.content or None,
            )
        )
        db.flush()  # 사진과 태그가 가리킬 글을 먼저 넣는다
        db.add_all(
            CommunityPostImage(post_id=data.post_id, s3_key=key, sort_order=order)
            for order, key in enumerate(keys)
        )
        db.add_all(
            CommunityPostProduct(post_id=data.post_id, product_id=product_id, order_item_id=item_id)
            for product_id, item_id in tags.items()
        )
        db.commit()
    except Exception as error:
        db.rollback()
        for key in keys:
            storage.delete_image(key)
        # 같은 글이 동시에 두 번 온 경우. 먼저 저장된 글을 돌려준다
        if isinstance(error, IntegrityError):
            saved = _already_sent(db, user_id, data.post_id)
            if saved is not None:
                return saved
        raise
    return _read(db, [db.get_one(CommunityPost, data.post_id)], user_id)[0]


def delete_post(db: Session, user_id: UUID, post_id: UUID) -> None:
    post = _lock(db, post_id)
    if post.user_id != user_id:  # 남의 글도 있는지 알 수 없게 똑같이 404로 답한다
        raise _not_found()
    if db.scalar(select(exists().where(CommunityReport.post_id == post_id))):
        post.deleted_at = datetime.now(UTC)  # 신고를 확인할 수 있게 남긴다
        db.commit()
        return
    keys = [row.s3_key for row in _images(db, [post_id])]
    db.delete(post)  # 사진, 태그, 좋아요·저장 줄은 DB가 함께 지운다
    db.commit()
    for key in keys:
        storage.delete_image(key)


def add_reaction(db: Session, user_id: UUID, post_id: UUID, kind: ReactionKind) -> None:
    # 글을 잠가, 보고 나서 저장하는 사이에 글이 지워지지 않게 한다
    query = select(CommunityPost.id).where(CommunityPost.id == post_id, _visible_to(user_id))
    if db.scalar(query.with_for_update(read=True, of=CommunityPost)) is None:
        raise _not_found()
    values = {"post_id": post_id, "user_id": user_id, "kind": kind}
    db.execute(insert(CommunityReaction).values(values).on_conflict_do_nothing())
    db.commit()


def remove_reaction(db: Session, user_id: UUID, post_id: UUID, kind: ReactionKind) -> None:
    db.execute(
        delete(CommunityReaction).where(
            CommunityReaction.post_id == post_id,
            CommunityReaction.user_id == user_id,
            CommunityReaction.kind == kind,
        )
    )
    db.commit()


def report_post(db: Session, user_id: UUID, post_id: UUID, reason: str) -> None:
    post = _lock(db, post_id)  # 동시에 신고해도 빠짐없이 세도록 글을 잠근다
    if post.user_id == user_id:
        raise HTTPException(409, "내 글은 신고할 수 없습니다.")
    reported = exists().where(
        CommunityReport.post_id == post_id, CommunityReport.reporter_user_id == user_id
    )
    if db.scalar(select(reported)):  # 두 번 눌러도 한 번만 남는다
        return
    visible = exists().where(CommunityPost.id == post_id, _visible_to(user_id))
    if not db.scalar(select(visible)):  # 숨긴 글이나 차단한 사이의 글은 신고할 수 없다
        raise _not_found()
    values = {"post_id": post_id, "reporter_user_id": user_id, "reason": reason}
    db.execute(insert(CommunityReport).values(values))
    # 팀이 확인한 신고는 세지 않는다. 다시 공개한 글이 예전 신고 때문에 또 숨지 않는다
    waiting = db.scalar(
        select(func.count())
        .select_from(CommunityReport)
        .where(CommunityReport.post_id == post_id, CommunityReport.handled_at.is_(None))
    )
    if waiting >= REPORTS_TO_HIDE and post.hidden_at is None:
        post.hidden_at = datetime.now(UTC)
    db.commit()


def _visible_to(viewer_id: UUID | None) -> ColumnElement[bool]:
    """숨기거나 지운 글, 내가 신고한 글, 서로 차단한 회원의 글을 뺀다."""
    shown = and_(CommunityPost.hidden_at.is_(None), CommunityPost.deleted_at.is_(None))
    if viewer_id is None:
        return shown
    reported = exists().where(
        CommunityReport.post_id == CommunityPost.id, CommunityReport.reporter_user_id == viewer_id
    )
    blocked = exists().where(
        or_(
            and_(
                UserBlock.blocker_user_id == viewer_id,
                UserBlock.blocked_user_id == CommunityPost.user_id,
            ),
            and_(
                UserBlock.blocked_user_id == viewer_id,
                UserBlock.blocker_user_id == CommunityPost.user_id,
            ),
        )
    )
    return and_(shown, ~reported, ~blocked)


def _similar_to(pet: PetRead) -> ColumnElement[bool]:
    """후기와 같은 몸무게 구간의 다른 아이가 쓴 글."""
    edges = (0, *WEIGHT_EDGES_KG, float("inf"))
    index = bisect_right(WEIGHT_EDGES_KG, pet.weight_kg)
    return and_(
        CommunityPost.weight_kg >= edges[index],
        CommunityPost.weight_kg < edges[index + 1],
        CommunityPost.pet_id.is_distinct_from(pet.pet_id),
    )


def _is_similar(post: CommunityPost, pet: PetRead | None) -> bool:
    if pet is None or pet.weight_kg is None or post.weight_kg is None:
        return False
    return post.pet_id != pet.pet_id and (
        bisect_right(WEIGHT_EDGES_KG, post.weight_kg)
        == bisect_right(WEIGHT_EDGES_KG, pet.weight_kg)
    )


def _tags(db: Session, user_id: UUID, order_item_ids: Collection[UUID]) -> dict[UUID, UUID]:
    """태그할 상품과 그 구매. 같은 상품을 여러 번 샀어도 한 번만 태그한다."""
    items = db.scalars(
        select(OrderItem)
        .join(Order, Order.id == OrderItem.order_id)
        .where(OrderItem.id.in_(order_item_ids), Order.user_id == user_id)
    ).all()
    if len(items) != len(set(order_item_ids)):  # 남의 구매도 똑같이 404로 답한다
        raise HTTPException(404, "구매한 상품을 찾을 수 없습니다.")
    if any(item.status != "delivered" for item in items):
        raise HTTPException(409, "배송이 끝난 상품만 태그할 수 있습니다.")
    return {item.product_id: item.id for item in items}


def _already_sent(db: Session, user_id: UUID, post_id: UUID) -> PostRead | None:
    """화면이 같은 글을 다시 보냈으면 저장된 글을 돌려준다."""
    post = db.get(CommunityPost, post_id)
    if post is None:
        return None
    if post.user_id != user_id or post.deleted_at is not None:
        raise HTTPException(409, "이미 쓴 글 번호입니다.")
    return _read(db, [post], user_id)[0]


def _lock(db: Session, post_id: UUID) -> CommunityPost:
    post = db.scalar(
        select(CommunityPost)
        .where(CommunityPost.id == post_id, CommunityPost.deleted_at.is_(None))
        .with_for_update()
    )
    if post is None:
        raise _not_found()
    return post


def _not_found() -> HTTPException:
    return HTTPException(404, "글을 찾을 수 없습니다.")


def _images(db: Session, post_ids: Collection[UUID]) -> list[CommunityPostImage]:
    rows = db.scalars(
        select(CommunityPostImage)
        .where(CommunityPostImage.post_id.in_(post_ids))
        .order_by(CommunityPostImage.sort_order)
    )
    return list(rows)


def _page(
    db: Session,
    query: Select[tuple[CommunityPost]],
    viewer_id: UUID | None,
    limit: int,
    offset: int,
    pet: PetRead | None = None,
) -> PostList:
    # 한 개 더 읽어 다음 글이 있는지 안다
    posts = list(db.scalars(query.limit(limit + 1).offset(offset)))
    return PostList(posts=_read(db, posts[:limit], viewer_id, pet), has_more=len(posts) > limit)


def _read(
    db: Session, posts: list[CommunityPost], viewer_id: UUID | None, pet: PetRead | None = None
) -> list[PostRead]:
    ids = [post.id for post in posts]
    image_urls: dict[UUID, list[str]] = defaultdict(list)
    for row in _images(db, ids):
        image_urls[row.post_id].append(storage.image_url(row.s3_key))
    products: dict[UUID, list[PostProductRead]] = defaultdict(list)
    tagged = db.execute(
        select(CommunityPostProduct.post_id, Product)
        .join(Product, Product.id == CommunityPostProduct.product_id)
        .where(CommunityPostProduct.post_id.in_(ids))
        .order_by(Product.name, Product.id)
    )
    for post_id, product in tagged:
        products[post_id].append(
            PostProductRead(
                product_id=product.id,
                name=product.name,
                brand=product.brand,
                price=product.price,
                image_url=build_public_image_url(product.s3_key),
                is_active=product.is_active,
            )
        )
    likes = {
        post_id: count
        for post_id, count in db.execute(
            select(CommunityReaction.post_id, func.count())
            .where(CommunityReaction.post_id.in_(ids), CommunityReaction.kind == "like")
            .group_by(CommunityReaction.post_id)
        )
    }
    mine = set()
    if viewer_id is not None:
        mine = {
            (post_id, kind)
            for post_id, kind in db.execute(
                select(CommunityReaction.post_id, CommunityReaction.kind).where(
                    CommunityReaction.post_id.in_(ids), CommunityReaction.user_id == viewer_id
                )
            )
        }
    return [
        PostRead(
            post_id=post.id,
            pet_name=post.pet_name,
            breed=post.breed,
            weight_kg=post.weight_kg,
            content=post.content,
            image_urls=image_urls[post.id],
            products=products[post.id],
            like_count=likes.get(post.id, 0),
            is_liked=(post.id, "like") in mine,
            is_saved=(post.id, "save") in mine,
            is_mine=post.user_id == viewer_id,
            is_similar=_is_similar(post, pet),
            is_hidden=post.hidden_at is not None,
            created_at=post.created_at,
        )
        for post in posts
    ]
