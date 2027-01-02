from decimal import Decimal
from typing import Any
from uuid import UUID, uuid4

from sqlalchemy import CheckConstraint, ForeignKey, Numeric, UniqueConstraint
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import Mapped, mapped_column

from app.core.db import Base, Timestamps


class Product(Timestamps, Base):
    """상품 하나. 강아지마다 달라지는 판정과 추천 결과는 저장하지 않고 계산한다."""

    __tablename__ = "products"
    __table_args__ = (
        CheckConstraint("size_measure_type IN ('garment', 'body')", name="size_measure_type"),
        CheckConstraint("price >= 0", name="price"),
    )

    id: Mapped[UUID] = mapped_column(primary_key=True, default=uuid4)
    name: Mapped[str]
    brand: Mapped[str]
    category: Mapped[str] = mapped_column(index=True)  # 공통코드 CATEGORY
    price: Mapped[int]  # 원
    s3_key: Mapped[str]
    raw_ingredients: Mapped[str | None]  # 상품에 적힌 글자 그대로
    raw_materials: Mapped[str | None]  # 상품에 적힌 글자 그대로
    tags: Mapped[list[str]] = mapped_column(JSONB(none_as_null=True), default=list)
    # 글·사진 블록 배열. 사진 블록에는 s3_key를 넣는다
    description: Mapped[list[dict[str, Any]] | None] = mapped_column(JSONB(none_as_null=True))
    is_stretchy: Mapped[bool | None]
    size_measure_type: Mapped[str | None]  # 옷 치수(garment) / 권장 몸 치수(body)
    is_active: Mapped[bool] = mapped_column(default=True)  # 판매를 멈추면 지우지 않고 false


class ProductSize(Timestamps, Base):
    """상품의 사이즈 하나."""

    __tablename__ = "product_sizes"
    __table_args__ = (
        UniqueConstraint("product_id", "size_label"),
        CheckConstraint("neck_cm > 0", name="neck_cm"),
        CheckConstraint("chest_cm > 0", name="chest_cm"),
        CheckConstraint("back_cm > 0", name="back_cm"),
        CheckConstraint("neck_min_cm > 0 AND neck_min_cm <= neck_cm", name="neck_min_cm"),
        CheckConstraint("chest_min_cm > 0 AND chest_min_cm <= chest_cm", name="chest_min_cm"),
        CheckConstraint("back_min_cm > 0 AND back_min_cm <= back_cm", name="back_min_cm"),
        CheckConstraint("sleeve_cm > 0", name="sleeve_cm"),
        CheckConstraint("width_cm > 0", name="width_cm"),
    )

    id: Mapped[UUID] = mapped_column(primary_key=True, default=uuid4)
    product_id: Mapped[UUID] = mapped_column(ForeignKey("products.id"))
    size_label: Mapped[str]
    # 28~32cm처럼 범위로 적힌 치수는 작은 값을 _min_cm에, 큰 값을 _cm에 넣는다.
    # 숫자가 하나면 _min_cm은 null
    neck_min_cm: Mapped[float | None]
    neck_cm: Mapped[float | None]
    chest_min_cm: Mapped[float | None]
    chest_cm: Mapped[float | None]
    back_min_cm: Mapped[float | None]
    back_cm: Mapped[float | None]
    # 옷 입혀 보기에만 쓴다. 해당 없는 옷은 null
    sleeve_cm: Mapped[float | None]  # 소매 길이
    width_cm: Mapped[float | None]  # 판초 가로 폭
    sort_order: Mapped[int]  # 보여 줄 순서. 예: S, M, L


class ProductSizeFitCondition(Timestamps, Base):
    """판매자가 확인한 상품 규격별 수치 조건. 체중은 kg, 신발의 발 치수는 cm다."""

    __tablename__ = "product_size_fit_conditions"
    __table_args__ = (
        UniqueConstraint("size_id", "condition_code"),
        CheckConstraint(
            "condition_code IN ('recommended_dog_weight_kg', 'max_load_kg',"
            " 'foot_length_cm', 'foot_width_cm')",
            name="condition_code",
        ),
        CheckConstraint(
            "min_value IS NOT NULL OR max_value IS NOT NULL", name="has_bound",
        ),
        CheckConstraint(
            "(min_value IS NULL AND min_inclusive IS NULL) OR "
            "(min_value > 0 AND min_value < 'Infinity' AND min_inclusive IS NOT NULL "
            "AND min_value IS NOT NULL)",
            name="min_bound",
        ),
        CheckConstraint(
            "(max_value IS NULL AND max_inclusive IS NULL) OR "
            "(max_value > 0 AND max_value < 'Infinity' AND max_inclusive IS NOT NULL "
            "AND max_value IS NOT NULL)",
            name="max_bound",
        ),
        CheckConstraint(
            "min_value IS NULL OR max_value IS NULL OR min_value < max_value OR "
            "(min_value = max_value AND min_inclusive AND max_inclusive)",
            name="bound_order",
        ),
        CheckConstraint(
            "condition_code <> 'max_load_kg' OR (min_value IS NULL AND max_value IS NOT NULL)",
            name="load_upper_bound",
        ),
    )

    id: Mapped[UUID] = mapped_column(primary_key=True, default=uuid4)
    size_id: Mapped[UUID] = mapped_column(ForeignKey("product_sizes.id", ondelete="CASCADE"))
    condition_code: Mapped[str]
    min_value: Mapped[Decimal | None] = mapped_column(Numeric())
    max_value: Mapped[Decimal | None] = mapped_column(Numeric())
    min_inclusive: Mapped[bool | None]
    max_inclusive: Mapped[bool | None]


class ProductOption(Timestamps, Base):
    """살 때 고르는 옵션 하나. 옵션이 없는 상품도 "단일 상품" 한 줄을 넣는다."""

    __tablename__ = "product_options"
    __table_args__ = (
        CheckConstraint("extra_price >= 0", name="extra_price"),
        CheckConstraint("stock >= 0", name="stock"),
    )

    id: Mapped[UUID] = mapped_column(primary_key=True, default=uuid4)
    product_id: Mapped[UUID] = mapped_column(ForeignKey("products.id"), index=True)
    size_id: Mapped[UUID | None] = mapped_column(ForeignKey("product_sizes.id"))
    name: Mapped[str]
    extra_price: Mapped[int] = mapped_column(default=0)
    stock: Mapped[int]  # 0이면 품절
    is_active: Mapped[bool] = mapped_column(default=True)  # 판매를 끝내면 지우지 않고 false
    sort_order: Mapped[int]  # 보여 줄 순서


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
