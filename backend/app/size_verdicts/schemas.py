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


class ProductSizeVerdict(ApiModel):
    verdict: Verdict
    recommended_size_id: UUID | None  # 맞는 사이즈 중 가장 작은 것. 재고는 보지 않는다. 없으면 null
    # 추천이 아니다. "애매"나 "안 맞음"일 때만 이유와 함께 보여 줄, 기준에서 가장 적게 벗어난 사이즈
    closest_size_id: UUID | None
    sizes: list[SizeVerdict]
