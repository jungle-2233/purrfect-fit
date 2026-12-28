from typing import Literal
from uuid import UUID

from app.core.schemas import ApiModel

ProductSort = Literal["latest", "priceAsc", "priceDesc"]


class ProductSummary(ApiModel):
    product_id: UUID
    name: str
    brand: str
    category: str
    price: int
    image_url: str
    is_sold_out: bool
    # 후기 수를 세지 않고 상품을 만드는 곳(추천 등)이 있어 기본값을 둔다
    review_count: int = 0
    rating_average: float | None = None  # 별점이 있는 후기만으로 낸 평균. 하나도 없으면 null


class ProductPage(ApiModel):
    items: list[ProductSummary]
    total: int
    page: int
    page_size: int


class Size(ApiModel):
    size_id: UUID
    size_label: str
    neck_min_cm: float | None
    neck_cm: float | None
    chest_min_cm: float | None
    chest_cm: float | None
    back_min_cm: float | None
    back_cm: float | None
    sleeve_cm: float | None
    width_cm: float | None


class Option(ApiModel):
    option_id: UUID
    size_id: UUID | None
    name: str
    extra_price: int
    stock: int


class Ingredient(ApiModel):
    raw_name: str
    ingredient_code: str | None


class TextBlock(ApiModel):
    type: Literal["text"]
    text: str


class ImageBlock(ApiModel):
    type: Literal["image"]
    image_url: str


class ProductDetail(ProductSummary):
    sizes: list[Size]
    options: list[Option]
    ingredients: list[Ingredient]
    raw_ingredients: str | None
    raw_materials: str | None
    tags: list[str]
    description: list[TextBlock | ImageBlock] | None
    is_stretchy: bool | None
    size_measure_type: Literal["garment", "body"] | None
