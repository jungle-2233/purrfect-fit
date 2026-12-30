"""개발용 상품을 최초 한 번만 등록한다. uv run python -m app.products.seed"""

from pathlib import Path, PurePosixPath
from typing import Annotated, Literal, Self
from uuid import UUID

from pydantic import ConfigDict, Field, StrictBool, TypeAdapter, field_validator, model_validator
from sqlalchemy import select
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.orm import Session

from app.codes.models import CommonCode
from app.core.db import engine
from app.core.schemas import ApiModel
from app.products.models import Product, ProductOption, ProductSize
from app.products.tags import validate_tags

DATA = Path(__file__).with_name("data") / "products.json"
MAX_IMAGE_BYTES = 10_000_000  # 상품 사진 한 장당 10 MB (잠정)
IMAGE_SUFFIXES = {".jpg", ".jpeg", ".png", ".webp"}
Number = Annotated[int, Field(ge=0, strict=True)]
Text = Annotated[str, Field(min_length=1)]
Cm = Annotated[float, Field(gt=0, strict=True, allow_inf_nan=False)]


class SeedRow(ApiModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)


class Size(SeedRow):
    size_label: Text
    # 시드 검증용. 신축성만으로 늘어나는 범위는 포함하지 않는다.
    adjustable_parts: list[Literal["neck", "chest", "back"]] = Field(default_factory=list)
    neck_cm: Cm | None = None
    neck_min_cm: Cm | None = None
    chest_cm: Cm | None = None
    chest_min_cm: Cm | None = None
    back_cm: Cm | None = None
    back_min_cm: Cm | None = None
    sleeve_cm: Cm | None = None
    width_cm: Cm | None = None
    sort_order: Number

    @model_validator(mode="after")
    def check_ranges(self) -> Self:
        for part, low, high in (
            ("neck", self.neck_min_cm, self.neck_cm),
            ("chest", self.chest_min_cm, self.chest_cm),
            ("back", self.back_min_cm, self.back_cm),
        ):
            if low is not None and (high is None or low > high):
                raise ValueError(f"{self.size_label} {part}: 최댓값이 없거나 최솟값보다 작습니다.")
            if low is not None and part not in self.adjustable_parts:
                raise ValueError(
                    f"{self.size_label} {part}: 물리적으로 조절되는 부위만 범위 입력 가능"
                )
        return self


class Option(SeedRow):
    name: Text
    size_label: Text | None
    sort_order: Number
    stock: Number
    extra_price: Number


class TextBlock(SeedRow):
    type: Literal["text"]
    text: Text


class ImageBlock(SeedRow):
    type: Literal["image"]
    s3_key: Text

    @field_validator("s3_key")
    @classmethod
    def validate_key(cls, key: str) -> str:
        path = PurePosixPath(key)
        if (
            path.is_absolute()
            or str(path) != key
            or ".." in path.parts
            or any(c in key for c in ":\\?#")
            or path.suffix.lower() not in IMAGE_SUFFIXES
        ):
            raise ValueError("상세 이미지에는 JPEG, PNG, WebP 객체 키를 입력하세요.")
        return key


Description = Annotated[TextBlock | ImageBlock, Field(discriminator="type")]


class SeedProduct(SeedRow):
    product_id: UUID
    source_product_id: Text
    source_image_path: Text
    name: Text
    brand: Text
    category: Text
    price: Number
    tags: list[str]
    _validate_tags = field_validator("tags")(validate_tags)
    raw_ingredients: Text | None = None
    raw_materials: str | None
    is_stretchy: StrictBool | None = None
    size_measure_type: Literal["garment", "body"] | None = None
    is_poncho: StrictBool = Field(default=False, exclude=True)
    description: list[Description] = Field(min_length=1, max_length=30)
    sizes: list[Size]
    options: list[Option] = Field(min_length=1)

    @property
    def main_image_key(self) -> str:
        suffix = PurePosixPath(self.source_image_path).suffix.lower()
        return f"products/{self.product_id}/main{suffix}"

    @model_validator(mode="after")
    def validate_image_owner(self) -> Self:
        folder = PurePosixPath("products", str(self.product_id), "detail")
        for block in self.description:
            if isinstance(block, ImageBlock) and PurePosixPath(block.s3_key).parent != folder:
                raise ValueError(f"상세 이미지 경로는 {folder}/ 아래여야 합니다.")
        return self

    @field_validator("description")
    @classmethod
    def validate_blocks(cls, blocks: list[Description]) -> list[Description]:
        images = sum(block.type == "image" for block in blocks)
        if images > 10 or len(blocks) - images > 20:
            raise ValueError("상품 설명은 이미지 10장, 텍스트 20개까지 가능합니다.")
        return blocks

    @model_validator(mode="after")
    def validate_garment(self) -> Self:
        labels = {size.size_label for size in self.sizes}
        for option in self.options:
            if option.size_label is None and not labels:
                continue
            if option.size_label not in labels:
                raise ValueError(
                    f"{self.source_product_id} / {option.name}: "
                    f"상품 치수표와 맞지 않는 sizeLabel={option.size_label!r}"
                )
        if not self.sizes:
            return self
        is_harness = self.category == "outdoor" and "harness" in self.tags
        for size in self.sizes:
            if size.back_cm is None and not is_harness:
                raise ValueError(f"{size.size_label}: 등길이가 필요합니다.")
            if size.chest_cm is None and not self.is_poncho:
                raise ValueError(f"{size.size_label}: 일반 의류는 가슴둘레가 필요합니다.")
        measure_type = "body" if is_harness else "garment"
        if self.size_measure_type not in (None, measure_type):
            raise ValueError(f"이 상품의 sizeMeasureType은 {measure_type}이어야 합니다.")
        # 하네스 표는 몸을 잰 것인지 끈의 조절 범위인지 모를 수 있어, 자료에 적었을 때만 body다
        if not is_harness:
            self.size_measure_type = measure_type
        return self

    @field_validator("source_image_path")
    @classmethod
    def validate_path(cls, value: str) -> str:
        path = PurePosixPath(value)
        if (
            path.anchor != "/"
            or path.suffix.lower() not in IMAGE_SUFFIXES
            or not path.name
            or ".." in path.parts
            or str(path) != value
            or any(c in value for c in "\\?#")
        ):
            raise ValueError(f"잘못된 이미지 경로: {value}")
        return value


def parse_products(data: bytes) -> list[SeedProduct]:
    rows = TypeAdapter(list[SeedProduct]).validate_json(data)
    if len({p.product_id for p in rows}) != len(rows) or len(
        {p.source_product_id for p in rows}
    ) != len(rows):
        raise ValueError("중복된 상품 ID가 있습니다.")
    for p in rows:
        if len({o.name for o in p.options}) != len(p.options) or len(
            {s.size_label for s in p.sizes}
        ) != len(p.sizes):
            raise ValueError(f"{p.source_product_id}: 사이즈 또는 옵션 중복")
    return rows


def load_products() -> list[SeedProduct]:
    rows = parse_products(DATA.read_bytes())
    public = DATA.parents[4] / "frontend" / "public"
    for p in rows:
        source = public / p.source_image_path.removeprefix("/")
        if source.is_file() and source.stat().st_size > MAX_IMAGE_BYTES:
            raise ValueError(f"{p.source_product_id}: 대표 이미지 용량 초과")
    return rows


def seed_products(db: Session, rows: list[SeedProduct]) -> int:
    """기존 상품의 가격, 옵션, 재고를 그대로 둔다. 호출자가 트랜잭션을 관리한다."""
    return len(insert_products(db, rows))


def insert_products(db: Session, rows: list[SeedProduct]) -> list[SeedProduct]:
    """INSERT에 성공한 상품만 반환한다. UUID 충돌로 건너뛴 상품은 제외한다."""
    categories = db.scalars(select(CommonCode.code).where(CommonCode.group_code == "CATEGORY"))
    missing = {p.category for p in rows}.difference(categories)
    if missing:
        raise ValueError(f"미등록 CATEGORY: {sorted(missing)}. app.codes.seed 실행 여부 확인")

    added = []
    for p in rows:
        values = p.model_dump(
            exclude={"product_id", "source_product_id", "source_image_path", "sizes", "options"}
        )
        statement = (
            insert(Product)
            .values(id=p.product_id, s3_key=p.main_image_key, **values)
            .on_conflict_do_nothing(index_elements=[Product.id])
            .returning(Product.id)
        )
        if db.scalar(statement) is None:
            continue
        sizes = {
            s.size_label: ProductSize(
                product_id=p.product_id, **s.model_dump(exclude={"adjustable_parts"})
            )
            for s in p.sizes
        }
        db.add_all(sizes.values())
        db.flush()
        for option in p.options:
            size = sizes[option.size_label] if option.size_label is not None else None
            db.add(
                ProductOption(
                    product_id=p.product_id,
                    size_id=size.id if size else None,
                    **option.model_dump(exclude={"size_label"}),
                )
            )
        added.append(p)
    db.flush()
    return added


if __name__ == "__main__":
    products = load_products()
    with Session(engine) as session, session.begin():
        count = seed_products(session, products)
    print(f"상품 {count}개 추가, 기존 상품 {len(products) - count}개 유지")
