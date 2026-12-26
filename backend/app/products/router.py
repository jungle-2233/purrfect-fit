from typing import Annotated
from uuid import UUID

from fastapi import APIRouter, HTTPException, Path, Query

from app.core.db import DbSession
from app.products import service
from app.products.schemas import ProductDetail, ProductPage, ProductSort

router = APIRouter(prefix="/products", tags=["상품"])


@router.get("")
def list_products(
    db: DbSession,
    page: Annotated[int, Query(ge=1)] = 1,
    q: Annotated[str, Query(max_length=100)] = "",
    category: Annotated[str, Query(max_length=50)] = "",
    sort: ProductSort = "latest",
) -> ProductPage:
    return service.list_products(db, page, q.strip(), category.strip(), sort)


@router.get("/{productId}")
def get_product(
    db: DbSession, product_id: Annotated[UUID, Path(alias="productId")]
) -> ProductDetail:
    product = service.get_product(db, product_id)
    if product is None:
        raise HTTPException(status_code=404, detail="상품을 찾을 수 없습니다.")
    return product
