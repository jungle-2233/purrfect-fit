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


class ProductPage(ApiModel):
    items: list[ProductSummary]
    total: int
    page: int
    page_size: int
