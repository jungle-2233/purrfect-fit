from datetime import datetime
from typing import Annotated, Literal
from uuid import UUID

from pydantic import Field, StringConstraints

from app.core.schemas import ApiModel

ReactionKind = Literal["like", "save"]
Similarity = Literal["breed", "weight"]
# PostgreSQL은 NUL 문자를 저장하지 못한다
Reason = Annotated[
    str,
    StringConstraints(strip_whitespace=True, min_length=1, max_length=200, pattern=r"^[^\x00]*$"),
]
Content = Annotated[
    str, StringConstraints(strip_whitespace=True, max_length=500, pattern=r"^[^\x00]*$")
]

# "#" 없이 글자, 숫자, _만. 화면의 addHashtags와 같다
Hashtag = Annotated[str, StringConstraints(max_length=20, pattern=r"^[\p{L}\p{N}_]+$")]


class PostCreate(ApiModel):
    post_id: UUID  # 화면이 만든다. 같은 번호로 다시 보내면 새 글이 생기지 않는다
    pet_id: UUID
    content: Content | None = None
    hashtags: Annotated[list[Hashtag], Field(max_length=10)] = []
    order_item_ids: Annotated[list[UUID], Field(max_length=10)] = []


class ReportCreate(ApiModel):
    reason: Reason


class PostProductRead(ApiModel):
    product_id: UUID
    name: str
    brand: str
    price: int
    image_url: str
    is_active: bool  # 거짓이면 판매가 끝난 상품이다


class PostRead(ApiModel):
    """글쓴이의 이름, 회원 번호, 주문 번호는 보내지 않는다."""

    post_id: UUID
    pet_name: str  # 화면은 "콩이 보호자"로 보여 준다
    breed: str | None
    weight_kg: float | None
    content: str | None
    hashtags: list[str]
    image_urls: list[str]
    products: list[PostProductRead]
    like_count: int
    is_liked: bool
    is_saved: bool
    is_mine: bool
    similar_by: list[Similarity]  # petId로 보낸 강아지와 비슷한 점. 내 글이면 비어 있다
    is_hidden: bool  # 신고가 쌓여 숨긴 글. 내 글 목록에서만 참일 수 있다
    created_at: datetime


class PostList(ApiModel):
    posts: list[PostRead]
    has_more: bool


class FoundProduct(ApiModel):
    """사진 속 상품을 산 주문 상품 번호. 찾지 못했으면 null이다."""

    order_item_id: UUID | None
