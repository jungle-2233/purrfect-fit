from typing import Any, Literal

from app.core.schemas import ApiModel


class ProductCloth(ApiModel):
    """한 가지 색상의 3D 옷"""

    color: str
    hex: str  # 색상 버튼에 칠할 색
    item: dict[str, Any]  # 프론트의 ClothItem. tools/dog-clothes가 정한 모양 그대로 보낸다
    texture_url: str


class ProductClothes(ApiModel):
    # none은 아직 만들기 시작하지 않은 상품이다
    status: Literal["none", "processing", "ready", "failed"]
    clothes: list[ProductCloth]
