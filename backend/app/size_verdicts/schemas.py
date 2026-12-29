from typing import Literal
from uuid import UUID

from app.core.schemas import ApiModel

Verdict = Literal["fit", "ambiguous", "unfit", "unknown"]


class PartVerdict(ApiModel):
    verdict: Verdict
    # 옷이 몸보다 몇 cm 큰지. 음수면 옷이 작다. 몸이 치수 범위 안이면 0, 비교할 수 없으면 null
    slack_cm: float | None


class SizeVerdict(ApiModel):
    size_id: UUID
    size_label: str
    verdict: Verdict
    neck: PartVerdict
    chest: PartVerdict
    back: PartVerdict


class SizeEstimate(ApiModel):
    """가슴둘레를 모르는 아이의 예상 사이즈. 판정이 아니므로 근거와 함께만 보여 준다."""

    basis: Literal["reviews", "weight"]  # 비슷한 아이가 고른 사이즈인지, 몸무게로 어림한 것인지
    size_ids: list[UUID]  # 작은 것부터 한두 개
    # 아래는 basis가 reviews일 때만 있다
    stage: Literal["breed_weight", "weight"] | None = None  # 무엇이 비슷한 아이인지
    dog_count: int = 0  # 사이즈를 아는 비슷한 아이
    size_dog_count: int = 0  # 그중 이 사이즈를 고른 아이
    small_dog_count: int = 0  # 고른 아이 중 작았다고 답한 아이
    large_dog_count: int = 0
    has_example: bool = False  # 예시 후기가 섞였는지


class ProductSizeVerdict(ApiModel):
    verdict: Verdict
    recommended_size_id: UUID | None  # 맞는 사이즈 중 가장 작은 것. 재고는 보지 않는다. 없으면 null
    # 추천이 아니다. "애매"나 "안 맞음"일 때만 이유와 함께 보여 줄, 기준에서 가장 적게 벗어난 사이즈
    closest_size_id: UUID | None
    sizes: list[SizeVerdict]
    estimate: SizeEstimate | None = None  # 상품별 판정 API에서만 채운다
