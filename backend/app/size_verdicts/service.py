from math import inf
from uuid import UUID

from fastapi import HTTPException
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.pets import service as pets
from app.pets.schemas import PetRead
from app.products import service as products
from app.products.schemas import ProductDetail, Size
from app.reviews.models import Review
from app.reviews.summary import count_dogs, in_weight_bucket, similar_reviews, size_counts
from app.seller.models import SellerProductConfig
from app.size_verdicts.manual import is_collar, is_standalone_harness, manual_size_check
from app.size_verdicts.schemas import (
    PartVerdict,
    ProductSizeVerdict,
    SizeEstimate,
    SizeVerdict,
    Verdict,
)

# 여유(cm) 기준. docs/data-format/verdict.md의 표와 같다. 착용 후기를 보고 고칠 때 함께 바꾼다.
# 제조사와 옷본 자료를 참고한 임시 숫자다.
# (이보다 작으면 안 맞음, 이보다 작으면 애매, 이보다 크면 애매, 이보다 크면 안 맞음)
CHEST_LIMITS = (0, 2, 7.5, 10)
STRETCHY_CHEST_LIMITS = (-2, 0, 5, 7)
# 목과 등은 아무리 남아도 애매다. 너무 큰 옷은 가슴 기준이 거른다
NECK_LIMITS = (0, 0, 5, inf)
BACK_LIMITS = (-2, 0, 5, inf)

# 가슴둘레(cm) = 숫자 × 몸무게(kg)의 세제곱근. 가운데는 26이고 24~28은 같은 몸무게의 체형 차이다.
# shortcut: 하네스 판매표로 잡은 임시 숫자다. 실제로 잰 강아지가 모이면 다시 정한다 (verdict.md)
CHEST_PER_WEIGHT = (24, 26, 28)

UNKNOWN = PartVerdict(verdict="unknown", slack_cm=None)


def get_size_verdict(
    db: Session, user_id: UUID, pet_id: UUID, product_id: UUID
) -> ProductSizeVerdict:
    pet = pets.get_pet(db, user_id, pet_id)
    product = products.get_product(db, product_id)
    if product is None:
        raise HTTPException(404, "상품을 찾을 수 없습니다.")
    category_detail = None
    if product.category in ("clothes", "outdoor"):
        category_detail = db.scalar(
            select(SellerProductConfig.category_detail)
            .where(SellerProductConfig.product_id == product_id)
        )
    result = judge_product(pet, product, category_detail=category_detail)
    if (
        result.verdict == "unknown" and result.sizes
        and pet.chest_cm is None and pet.weight_kg is not None
        and body_range_required_part(product, category_detail=category_detail) is None
    ):
        result.estimate = _estimate_by_reviews(db, pet, product) or _estimate_by_weight(
            pet, product
        )
    return result


def _estimate_by_reviews(db: Session, pet: PetRead, product: ProductDetail) -> SizeEstimate | None:
    """비슷한 아이가 3마리 이상이고 절반 넘게 같은 사이즈를 골랐으면 그 사이즈다."""
    ids = {size.size_label: size.size_id for size in product.sizes}
    reviews = db.scalars(
        select(Review).where(
            Review.product_id == product.product_id,
            Review.size_label.in_(ids),
            in_weight_bucket(pet.weight_kg),
        )
    ).all()
    stage, similar = similar_reviews(reviews, pet, has_size=True)
    if stage is None:
        return None
    label, counts = size_counts(similar)
    dog_count = count_dogs(similar)
    misfits = counts["small_dog_count"] + counts["large_dog_count"]
    # 고른 아이의 절반 이상이 작거나 컸다고 했으면 권할 근거가 아니다
    if counts["size_dog_count"] * 2 <= dog_count or misfits * 2 >= counts["size_dog_count"]:
        return None
    return SizeEstimate(
        basis="reviews",
        size_ids=[ids[label]],
        stage=stage,
        dog_count=dog_count,
        size_dog_count=counts["size_dog_count"],
        small_dog_count=counts["small_dog_count"],
        large_dog_count=counts["large_dog_count"],
        has_example=any(review.source == "example" for review in similar),
    )


def _estimate_by_weight(pet: PetRead, product: ProductDetail) -> SizeEstimate | None:
    """몸무게로 어림한 가슴둘레에 맞는 사이즈. 세 개 이상에 걸치면 알려 줄 것이 없다."""
    found = set()
    for ratio in CHEST_PER_WEIGHT:
        guess = pet.model_copy(update={"chest_cm": ratio * pet.weight_kg ** (1 / 3)})
        sizes = [_judge_size(guess, product, size)[0] for size in product.sizes]
        # 아는 목이나 등이 안 맞는 사이즈는 뺀다
        fits = (s.size_id for s in sizes if s.chest.verdict == "fit" and s.verdict != "unfit")
        found.add(next(fits, None))
    size_ids = [size.size_id for size in product.sizes if size.size_id in found]
    return SizeEstimate(basis="weight", size_ids=size_ids) if 1 <= len(size_ids) <= 2 else None


def judge_product(
    pet: PetRead, product: ProductDetail, *, category_detail: str | None = None,
) -> ProductSizeVerdict:
    if required_part := body_range_required_part(product, category_detail=category_detail):
        return _judge_body_ranges(pet, product.sizes, required_part)
    if manual_size_check(
        category=product.category, tags=product.tags,
        category_detail=category_detail,
    ):
        return ProductSizeVerdict(
            verdict="unknown", recommended_size_id=None, closest_size_id=None, sizes=[],
        )

    judged = [_judge_size(pet, product, size) for size in product.sizes]
    sizes = [size for size, _ in judged]
    found = {size.verdict for size in sizes}
    # 모르는 사이즈가 맞을 수도 있으니 "안 맞음"이라고 하기 전에 "모름"을 먼저 본다
    order: tuple[Verdict, ...] = ("fit", "ambiguous", "unknown", "unfit")
    verdict = next((verdict for verdict in order if verdict in found), "unknown")
    closest = None
    if verdict in ("ambiguous", "unfit"):
        # "모름"인 사이즈는 벗어난 정도를 알 수 없어 뺀다.
        # 똑같이 벗어났으면 작은 사이즈다.
        candidates = [(size, off) for size, off in judged if size.verdict == verdict]
        closest = min(candidates, key=lambda item: item[1])[0].size_id
    return ProductSizeVerdict(
        verdict=verdict,
        # 상품의 사이즈는 작은 것부터 온다
        recommended_size_id=next((s.size_id for s in sizes if s.verdict == "fit"), None),
        closest_size_id=closest,
        sizes=sizes,
    )


def body_range_required_part(
    product: ProductDetail, *, category_detail: str | None,
) -> str | None:
    if product.size_measure_type != "body":
        return None
    if is_standalone_harness(
        category=product.category, tags=product.tags, category_detail=category_detail,
    ):
        return "chest"
    if is_collar(category=product.category, tags=product.tags, category_detail=category_detail):
        return "neck"
    return None


def body_range_parts(sizes: list[Size], required_part: str) -> tuple[str, ...]:
    return tuple(
        part for part in ("neck", "chest", "back")
        if part == required_part or any(
            getattr(size, f"{part}_min_cm") is not None or getattr(size, f"{part}_cm") is not None
            for size in sizes
        )
    )


def _judge_body_ranges(pet: PetRead, sizes: list[Size], required_part: str) -> ProductSizeVerdict:
    parts = ("neck", "chest", "back")
    required = body_range_parts(sizes, required_part)
    judged = []
    for size in sizes:
        measurements = {}
        for part in parts:
            actual = getattr(pet, f"{part}_cm")
            minimum = getattr(size, f"{part}_min_cm")
            maximum = getattr(size, f"{part}_cm")
            verdict: Verdict = "unknown"
            if (
                part in required and actual is not None
                and minimum is not None and maximum is not None
            ):
                verdict = "fit" if minimum <= actual <= maximum else "unfit"
            measurements[part] = PartVerdict(verdict=verdict, slack_cm=None)

        found = {measurements[part].verdict for part in required}
        order: tuple[Verdict, ...] = ("unfit", "unknown", "fit")
        judged.append(SizeVerdict(
            size_id=size.size_id, size_label=size.size_label,
            verdict=next(verdict for verdict in order if verdict in found),
            neck=measurements["neck"], chest=measurements["chest"], back=measurements["back"],
        ))

    fits = [size for size in judged if size.verdict == "fit"]
    verdict = "unknown"
    if len(fits) == 1 and all(size.verdict != "unknown" for size in judged):
        verdict = "fit"
    elif judged and all(size.verdict == "unfit" for size in judged):
        verdict = "unfit"
    return ProductSizeVerdict(
        verdict=verdict, recommended_size_id=fits[0].size_id if verdict == "fit" else None,
        closest_size_id=None, sizes=judged,
    )


def _judge_size(pet: PetRead, product: ProductDetail, size: Size) -> tuple[SizeVerdict, float]:
    """사이즈 판정과, 가장 많이 벗어난 부위가 "맞음" 기준에서 벗어난 정도(cm)"""
    if product.size_measure_type == "garment":
        chest_limits = STRETCHY_CHEST_LIMITS if product.is_stretchy else CHEST_LIMITS
        neck, neck_off = _judge_part(pet.neck_cm, size.neck_min_cm, size.neck_cm, NECK_LIMITS)
        chest, chest_off = _judge_part(pet.chest_cm, size.chest_min_cm, size.chest_cm, chest_limits)
        back, back_off = _judge_part(pet.back_cm, size.back_min_cm, size.back_cm, BACK_LIMITS)
    else:  # 권장 몸 치수이거나 어느 쪽인지 모르면 여유를 계산할 수 없다
        neck = chest = back = UNKNOWN
        neck_off = chest_off = back_off = 0

    found = {neck.verdict, chest.verdict, back.verdict}
    # 한 부위라도 안 맞으면 나머지를 몰라도 결과가 같다
    order: tuple[Verdict, ...] = ("unfit", "unknown", "ambiguous", "fit")
    judged = SizeVerdict(
        size_id=size.size_id,
        size_label=size.size_label,
        verdict=next(verdict for verdict in order if verdict in found),
        neck=neck,
        chest=chest,
        back=back,
    )
    return judged, max(neck_off, chest_off, back_off)


def _judge_part(
    body: float | None,
    min_cm: float | None,
    max_cm: float | None,
    limits: tuple[float, float, float, float],
) -> tuple[PartVerdict, float]:
    if body is None or max_cm is None:
        return UNKNOWN, 0
    unfit_below, ambiguous_below, ambiguous_above, unfit_above = limits
    if min_cm is None:
        slack = max_cm - body
    else:
        # 28~32cm처럼 조절되는 옷은 몸에서 가까운 쪽 치수와 비교한다. 몸이 범위 안이면 0이다.
        slack = min(max_cm - body, 0) or max(min_cm - body, 0)
        # 조여서 맞출 수 있으니 여유가 적다는 이유로 애매하다고 하지 않는다
        ambiguous_below = 0
    slack = round(slack, 2)  # 0.1 + 0.2 같은 소수 오차로 경계가 어긋나지 않게 한다

    if slack < unfit_below or slack > unfit_above:
        verdict = "unfit"
    elif slack < ambiguous_below or slack > ambiguous_above:
        verdict = "ambiguous"
    else:
        verdict = "fit"
    off = max(ambiguous_below - slack, slack - ambiguous_above, 0)
    return PartVerdict(verdict=verdict, slack_cm=slack), round(off, 2)
