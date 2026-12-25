from typing import Any
from uuid import UUID, uuid4

from sqlalchemy import CheckConstraint, ForeignKey
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import Mapped, mapped_column

from app.core.db import Base


class Product(Base):
    """상품 하나. 강아지마다 달라지는 판정과 추천 결과는 저장하지 않고 계산한다."""

    __tablename__ = "products"
    __table_args__ = (
        CheckConstraint("size_measure_type IN ('garment', 'body')", name="size_measure_type"),
    )

    id: Mapped[UUID] = mapped_column(primary_key=True, default=uuid4)
    name: Mapped[str]
    brand: Mapped[str]
    category: Mapped[str] = mapped_column(index=True)  # 공통코드 CATEGORY
    price: Mapped[int | None]  # 원
    s3_key: Mapped[str]
    raw_ingredients: Mapped[str | None]  # 상품에 적힌 글자 그대로
    raw_materials: Mapped[str | None]  # 상품에 적힌 글자 그대로
    tags: Mapped[list[str]] = mapped_column(JSONB, default=list)
    # 글·사진 블록 배열. 사진 블록에는 s3_key를 넣는다
    description: Mapped[list[dict[str, Any]] | None] = mapped_column(JSONB(none_as_null=True))
    is_stretchy: Mapped[bool | None]
    size_measure_type: Mapped[str | None]  # 옷 치수(garment) / 권장 몸 치수(body)


class ProductSize(Base):
    """상품의 사이즈 하나."""

    __tablename__ = "product_sizes"

    id: Mapped[UUID] = mapped_column(primary_key=True, default=uuid4)
    product_id: Mapped[UUID] = mapped_column(ForeignKey("products.id"), index=True)
    size_label: Mapped[str]
    neck_cm: Mapped[float | None]
    chest_cm: Mapped[float | None]
    back_cm: Mapped[float | None]


class ProductOption(Base):
    """살 때 고르는 옵션 하나. 옵션이 없는 상품도 "단일 상품" 한 줄을 넣는다."""

    __tablename__ = "product_options"

    id: Mapped[UUID] = mapped_column(primary_key=True, default=uuid4)
    product_id: Mapped[UUID] = mapped_column(ForeignKey("products.id"), index=True)
    size_id: Mapped[UUID | None] = mapped_column(ForeignKey("product_sizes.id"))
    name: Mapped[str]
    extra_price: Mapped[int] = mapped_column(default=0)
    stock: Mapped[int]  # 0이면 품절
    is_active: Mapped[bool] = mapped_column(default=True)  # 판매를 끝내면 지우지 않고 false


class ProductIngredient(Base):
    """상품에 든 원료 하나."""

    __tablename__ = "product_ingredients"

    id: Mapped[UUID] = mapped_column(primary_key=True, default=uuid4)
    product_id: Mapped[UUID] = mapped_column(ForeignKey("products.id"), index=True)
    ingredient_code: Mapped[str | None]  # 공통코드 INGREDIENT. 모르면 null
    raw_name: Mapped[str]


class IngredientAlias(Base):
    """원료의 이름 하나. 예: 치킨 -> chicken"""

    __tablename__ = "ingredient_aliases"

    alias: Mapped[str] = mapped_column(primary_key=True)
    ingredient_code: Mapped[str]  # 공통코드 INGREDIENT
