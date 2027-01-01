from uuid import uuid4

import pytest

from app.products.schemas import ProductDetail, Size
from app.recommendations.suitability.contracts import ProductRecord


@pytest.fixture
def make_record():
    def make(category, tags=()):
        return ProductRecord(ProductDetail(
            product_id=uuid4(), name="비교 상품", brand="테스트", category=category,
            price=10000, image_url="/test", is_sold_out=False, tags=list(tags),
            sizes=[], options=[], ingredients=[], raw_ingredients=None, raw_materials=None,
            description=None, is_stretchy=None, size_measure_type=None,
        ))

    return make


@pytest.fixture
def size():
    return Size(
        size_id=uuid4(), size_label="M", neck_min_cm=None, neck_cm=26,
        chest_min_cm=None, chest_cm=40, back_min_cm=None, back_cm=30,
        sleeve_cm=None, width_cm=None,
    )
