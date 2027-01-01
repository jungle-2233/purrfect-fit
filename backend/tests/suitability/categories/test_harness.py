from dataclasses import replace
from uuid import uuid4

import pytest

from app.pet_changes.recheck import _judge as recheck_option
from app.pets.schemas import PetRead
from app.products.models import ProductOption
from app.products.schemas import Option, ProductDetail, Size
from app.recommendations.ports import ProductRecord, judge_size_via_service
from app.recommendations.suitability.categories import harness
from app.size_verdicts.service import judge_product


def _chart(*ranges, stock=4):
    sizes = [
        Size(
            size_id=uuid4(), size_label=f"size-{index}", chest_min_cm=minimum, chest_cm=maximum,
            neck_min_cm=None, neck_cm=None, back_min_cm=None, back_cm=None,
            width_cm=None, sleeve_cm=None,
        )
        for index, (minimum, maximum) in enumerate(ranges)
    ]
    return ProductDetail(
        product_id=uuid4(), name="조절형 하네스", brand="테스트", category="outdoor",
        price=20000, image_url="/test", is_sold_out=False, tags=["harness"],
        sizes=sizes, options=[
            Option(option_id=uuid4(), size_id=size.size_id, name=size.size_label,
                   stock=stock, extra_price=0)
            for size in sizes
        ],
        ingredients=[], raw_ingredients=None, raw_materials=None, description=None,
        is_stretchy=None, size_measure_type="body",
    )


@pytest.mark.parametrize(("chest", "expected"), [(36, "fit"), (45, "unfit"), (None, "unknown")])
def test_harness_body_range_shares_verdict_with_recommendations(chest, expected):
    product = _chart((36, 42))
    pet = PetRead(pet_id=uuid4(), name="콩이", chest_cm=chest)

    detail = judge_product(pet, product)
    shopping = judge_size_via_service(ProductRecord(product), pet, check_purchase_option=True)

    assert detail.verdict == shopping.status == expected
    if expected == "fit":
        assert detail.recommended_size_id == product.sizes[0].size_id
        assert shopping.recommended_size_id == detail.recommended_size_id
        assert shopping.availability == "available"
        assert "권장 몸 치수" in shopping.reason
        assert shopping.slack_cm is None


def test_body_range_distinguishes_missing_profile_measurement_from_missing_seller_range():
    pet = PetRead(pet_id=uuid4(), name="콩이")

    missing_profile = judge_size_via_service(ProductRecord(_chart((36, 42))), pet)
    missing_seller_range = judge_size_via_service(ProductRecord(_chart((None, 42))), pet)

    assert missing_profile.status == "unknown"
    assert missing_profile.missing_dog_parts == ["chest_cm"]
    assert not missing_profile.requires_manual_check
    assert missing_seller_range.missing_dog_parts == []
    assert missing_seller_range.requires_manual_check


def test_harness_overlapping_ranges_do_not_auto_select():
    product = _chart((30, 38), (36, 42))
    pet = PetRead(pet_id=uuid4(), name="콩이", chest_cm=36)

    detail = judge_product(pet, product)
    shopping = judge_size_via_service(ProductRecord(product), pet, check_purchase_option=True)

    assert detail.recommended_size_id is None
    assert shopping.status == "unknown"
    assert shopping.requires_manual_check


def test_harness_can_interpret_overlaps_independently_of_collars(monkeypatch):
    pet = PetRead(pet_id=uuid4(), name="콩이", chest_cm=36, neck_cm=25)
    product = _chart((30, 38), (36, 42))
    collar = product.model_copy(deep=True, update={"tags": ["collar"]})
    for size in collar.sizes:
        size.neck_min_cm, size.neck_cm = 23, 27
    original = harness.body_range_result
    before = judge_size_via_service(ProductRecord(collar), pet)
    assert before.requires_manual_check

    def explain_overlap(record, profile, required, verdict):
        assert sum(size.verdict == "fit" for size in verdict.sizes) == 2
        return replace(original(record, profile, required, verdict), reason="하네스 범위 중첩")

    monkeypatch.setattr(harness, "body_range_result", explain_overlap)
    assert judge_size_via_service(ProductRecord(product), pet).reason == "하네스 범위 중첩"
    assert judge_size_via_service(ProductRecord(collar), pet) == before


def test_harness_fit_keeps_exact_option_stock():
    product = _chart((36, 42), (43, 48), stock=0)
    product.options[1].stock = 3
    pet = PetRead(pet_id=uuid4(), name="콩이", chest_cm=38)

    shopping = judge_size_via_service(ProductRecord(product), pet, check_purchase_option=True)

    assert shopping.recommended_size_id == product.sizes[0].size_id
    assert shopping.availability == "sold_out"


def test_harness_recheck_uses_selected_option_range():
    product = _chart((36, 42), (43, 48))
    pet = PetRead(pet_id=uuid4(), name="콩이", chest_cm=38)
    option = ProductOption(product_id=product.product_id, size_id=product.sizes[1].size_id)

    verdict, reason = recheck_option(pet, product.product_id, ProductRecord(product), option)

    assert verdict == "unfit"
    assert "권장 몸 치수" in reason


@pytest.mark.parametrize(("neck", "expected"), [(26, "fit"), (31, "unfit"), (None, "unknown")])
def test_collar_requires_confirmed_wearable_neck_range(neck, expected):
    product = _chart((36, 42))
    product.name = "벨트형 산책 용품"
    product.tags = []
    product.sizes[0].neck_min_cm = 24
    product.sizes[0].neck_cm = 30
    product.sizes[0].chest_min_cm = None
    product.sizes[0].chest_cm = None
    pet = PetRead(pet_id=uuid4(), name="콩이", neck_cm=neck)

    detail = judge_product(pet, product, category_detail="목줄")
    shopping = judge_size_via_service(ProductRecord(product, category_detail="목줄"), pet)

    assert detail.verdict == shopping.status == expected


def test_collar_product_length_is_not_a_wearable_neck_range():
    product = _chart((36, 42))
    product.name = "벨트형 산책 용품"
    product.tags = []
    product.size_measure_type = "garment"
    pet = PetRead(pet_id=uuid4(), name="콩이", chest_cm=36)

    shopping = judge_size_via_service(ProductRecord(product, category_detail="목줄"), pet)

    assert shopping.status == "unknown"
    assert shopping.requires_manual_check


@pytest.mark.parametrize(("name", "tags", "status"), [
    ("파노라마 이동가방", ["carrier", "transport"], "unknown"),
    ("이동가방용 배변봉투", ["transport"], "not_applicable"),
])
def test_carrier_without_verified_weight_limit_does_not_claim_fit(name, tags, status):
    product = _chart()
    product.name = name
    product.tags = tags
    product.size_measure_type = None
    pet = PetRead(pet_id=uuid4(), name="콩이", weight_kg=5)

    shopping = judge_size_via_service(ProductRecord(product), pet)

    assert shopping.status == status
    assert shopping.requires_manual_check is (status == "unknown")
