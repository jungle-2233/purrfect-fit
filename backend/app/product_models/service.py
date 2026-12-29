"""상품의 3D 옷을 DB에서 읽고 저장한다. AI와 옷 만드는 서버는 부르지 않는다."""

from dataclasses import dataclass
from datetime import timedelta
from typing import Any
from uuid import UUID

from sqlalchemy import ColumnElement, and_, case, exists, func, or_, select, update
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.orm import Session

from app.core.storage import image_url
from app.product_models.models import ProductModel
from app.product_models.schemas import ProductCloth, ProductClothes
from app.products.models import Product, ProductSize

CLOTHES = "clothes"  # 공통코드 CATEGORY의 의류·패션
REST = timedelta(minutes=15)  # 만들다가 멈춘 상품은 이만큼 지나면 다시 만든다
GIVE_UP = timedelta(days=1)  # 처음 만들기 시작하고 이만큼 지나면 저절로는 다시 만들지 않는다
# 잠깐 막혀서 실패한 이유. 사진이나 사이즈표가 문제면 다시 해도 같으므로 넣지 않는다
PASSING = ("maker_off", "ai_timeout", "ai_rate_limited", "ai_provider_error")
# 사진을 바꿔 골라도 바로잡지 못하던 때의 이유. 지금은 뒤에 까닭이 붙는다.
# 그래서 저절로 한 번만 다시 만든다
OLD_FAILURE = "cannot_make"


@dataclass(frozen=True)
class Source:
    """3D 옷을 만드는 데 쓰는 상품 정보. DB 세션을 닫은 뒤에 쓴다."""

    product_id: UUID
    name: str
    photo_keys: list[str]  # 대표 사진, 상세 사진 순서
    sizes: list[dict[str, Any]]
    size_measure_type: str | None


def get_clothes(db: Session, product_id: UUID) -> ProductClothes:
    model = db.scalar(select(ProductModel).where(ProductModel.product_id == product_id))
    if model is None:
        return ProductClothes(status="none", clothes=[])
    return ProductClothes(
        status=model.status,
        clothes=[
            ProductCloth(
                color=cloth["color"],
                hex=cloth["hex"],
                item=cloth["item"],
                texture_url=image_url(cloth["s3_key"]),
            )
            for cloth in model.clothes or []
        ],
    )


def next_product(db: Session) -> UUID | None:
    """3D 옷을 만들 차례인 옷 상품 하나. 없으면 None. 사이즈가 아직 없는 상품은 기다린다."""
    return db.scalar(
        select(Product.id)
        .outerjoin(ProductModel, ProductModel.product_id == Product.id)
        .where(
            Product.category == CLOTHES,
            Product.is_active,
            exists().where(ProductSize.product_id == Product.id),
            or_(ProductModel.id.is_(None), _is_due()),
        )
        .order_by(ProductModel.id.is_not(None), Product.created_at)
        .limit(1)
    )


def start(db: Session, product_id: UUID, *, again: bool = False) -> bool:
    """만들기 시작했다고 적는다. 다른 곳에서 이미 만들고 있으면 False.

    again = 이미 만들었거나 실패한 상품도 다시 만들지
    """
    row = insert(ProductModel).values(product_id=product_id, status="processing")
    is_free = or_(ProductModel.status != "processing", _has_rested()) if again else _is_due()
    started = db.scalar(
        row.on_conflict_do_update(
            index_elements=[ProductModel.product_id],
            set_={
                "status": "processing",
                "failure_reason": None,
                "updated_at": func.now(),
                # 예전 실패를 다시 만들다가 AI가 막혀도 하루 동안은 이어서 해 본다
                "created_at": case((_is_old_failure(), func.now()), else_=ProductModel.created_at),
            },
            where=is_free,
        ).returning(ProductModel.id)
    )
    db.commit()
    return started is not None


def load_source(db: Session, product_id: UUID) -> Source | None:
    product = db.get(Product, product_id)
    if product is None:
        return None
    blocks = product.description or []
    keys = [product.s3_key, *(block.get("s3_key") for block in blocks if block["type"] == "image")]
    sizes = db.scalars(
        select(ProductSize)
        .where(ProductSize.product_id == product_id)
        .order_by(ProductSize.sort_order)
    )
    return Source(
        product_id=product.id,
        name=product.name,
        photo_keys=[key for key in keys if isinstance(key, str) and key],
        sizes=[_size(size) for size in sizes],
        size_measure_type=product.size_measure_type,
    )


def save_ready(db: Session, product_id: UUID, clothes: list[dict[str, Any]]) -> list[str]:
    """새 3D 옷으로 바꾼다. 돌려주는 값: 이제 쓰지 않는 무늬 그림의 s3_key"""
    model = db.scalars(select(ProductModel).where(ProductModel.product_id == product_id)).one()
    old = [cloth["s3_key"] for cloth in model.clothes or []]
    model.clothes, model.status, model.failure_reason = clothes, "ready", None
    db.commit()
    return old


def save_failed(db: Session, product_id: UUID, reason: str) -> None:
    """만드는 사이에 상품이 지워졌으면 아무것도 하지 않는다."""
    db.execute(
        update(ProductModel)
        .where(ProductModel.product_id == product_id)
        .values(status="failed", failure_reason=reason)
    )
    db.commit()


def failure_reason(db: Session, product_id: UUID) -> str | None:
    return db.scalar(
        select(ProductModel.failure_reason).where(ProductModel.product_id == product_id)
    )


def _is_due() -> ColumnElement[bool]:
    """만들다가 멈췄거나 잠깐 막혀서 실패했고 쉴 만큼 쉰 상품, 또는 예전 방법으로 실패한 상품"""
    is_stopped = and_(
        or_(ProductModel.status == "processing", ProductModel.failure_reason.in_(PASSING)),
        ProductModel.created_at > func.now() - GIVE_UP,
    )
    return and_(or_(is_stopped, _is_old_failure()), _has_rested())


def _is_old_failure() -> ColumnElement[bool]:
    return and_(ProductModel.status == "failed", ProductModel.failure_reason == OLD_FAILURE)


def _has_rested() -> ColumnElement[bool]:
    return ProductModel.updated_at < func.now() - REST


def _size(size: ProductSize) -> dict[str, Any]:
    return {
        "sizeLabel": size.size_label,
        "neckMinCm": size.neck_min_cm,
        "neckCm": size.neck_cm,
        "chestMinCm": size.chest_min_cm,
        "chestCm": size.chest_cm,
        "backMinCm": size.back_min_cm,
        "backCm": size.back_cm,
        "sleeveCm": size.sleeve_cm,
    }
