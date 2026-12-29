"""AI가 고른 번호를 한 장씩 다시 보고, 3D 옷을 만들 사진을 정한다. DB는 모른다.

사진을 모은 한 장에서 고르면 등 쪽, 배 쪽, 옆모습을 서로 바꿔 답할 때가 많다.
한 장만 크게 보여 주고 어느 쪽인지 다시 물어, 그 답대로 자리를 바꾸고 못 쓸 사진은 버린다.
"""

import asyncio
import logging
from collections.abc import Iterable
from dataclasses import dataclass, field

from app.core.images import Image
from app.product_models.read_clothes import Look, PickedColor, look_at, pick_photos

MORE = 2  # 부품을 알아볼 때 함께 보여 줄 사진의 수

logger = logging.getLogger(__name__)


@dataclass(frozen=True)
class Chosen:
    """한 색상의 옷을 만들 사진의 번호"""

    color: PickedColor
    is_worn: bool = False  # 옆모습이 강아지가 입은 사진인지
    more: list[int] = field(default_factory=list)  # 자리를 짚기에는 모자란 같은 옷의 사진


class Chooser:
    """상품 하나의 사진. 같은 사진은 한 번만 본다."""

    def __init__(self, name: str, sheet: Image, panels: list[Image]) -> None:
        self.name, self.sheet, self.panels = name, sheet, panels
        self._looks: dict[int, Look] = {}
        self._picked: dict[bool, list[PickedColor]] = {}

    async def pick(self, *, again: bool = False) -> list[PickedColor]:
        """색상마다 고른 사진. again이면 다른 글로 한 번 더 고른다."""
        if again not in self._picked:
            self._picked[again] = await pick_photos(
                self.name, self.sheet, len(self.panels), again=again
            )
        return self._picked[again]

    async def choose(self, color: PickedColor) -> Chosen | None:
        """쓸 사진이 없으면 None. 등 쪽이나 배 쪽 사진이 없으면 한 번 더 골라 채운다."""
        numbers = _numbers(color)
        chosen = await self._sort(color, numbers)
        if chosen is None or chosen.color.back is None or chosen.color.belly is None:
            other = self._same(color, await self.pick(again=True))
            if other is not None:
                chosen = await self._sort(color, [*numbers, *_numbers(other)])
        if chosen is not None:
            logger.info("사진을 정했습니다: %s, %s", self.name, chosen)
        return chosen

    async def _sort(self, color: PickedColor, numbers: Iterable[int]) -> Chosen | None:
        numbers = list(dict.fromkeys(numbers))
        new = [number for number in numbers if number not in self._looks]
        looks = await asyncio.gather(*(look_at(self.panels[number]) for number in new))
        self._looks |= zip(new, looks, strict=True)
        spots: dict[str, int] = {}
        worn, more = [], []
        for number in numbers:
            look = self._looks[number]
            if look.count > 1 or look.wearer == "hand":
                continue
            if look.wearer == "dog":
                if look.view == "side":
                    worn.append(number)
            elif look.view == "other" or look.view in spots or _is_cut(look):
                more.append(number)
            else:
                spots[look.view] = number
        is_worn = "side" not in spots and bool(worn)
        side = worn[0] if is_worn else spots.get("side")
        back, belly = spots.get("back"), spots.get("belly")
        if back is None and side is None:
            return None
        sorted_color = PickedColor(name=color.name, back=back, belly=belly, side=side)
        return Chosen(sorted_color, is_worn, more[:MORE])

    def _same(self, color: PickedColor, others: list[PickedColor]) -> PickedColor | None:
        """다시 고른 답에서 같은 색. 색 이름이 달라도 둘 다 한 색뿐이면 같은 색이다."""
        named = [other for other in others if other.name == color.name]
        if not named and len(others) == len(self._picked[False]) == 1:
            named = others
        return named[0] if named else None


def _numbers(color: PickedColor) -> list[int]:
    return [n for n in (color.back, color.belly, color.side) if n is not None]


def _is_cut(look: Look) -> bool:
    """배 쪽을 일부만 크게 찍은 사진. 등 쪽은 다 나왔는데도 잘렸다고 답할 때가 있어 보지 않는다."""
    return look.view == "belly" and not look.whole
