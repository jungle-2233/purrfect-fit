from typing import Annotated

from fastapi import APIRouter, Query

from app.core.db import DbSession
from app.products import service
from app.products.schemas import ProductPage, ProductSort

router = APIRouter(prefix="/products", tags=["상품"])


@router.get("")
def list_products(
    db: DbSession,
    page: Annotated[int, Query(ge=1)] = 1,
    q: str = "",
    category: str = "",
    sort: ProductSort = "latest",
) -> ProductPage:
    return service.list_products(db, page, q.strip(), category.strip(), sort)
