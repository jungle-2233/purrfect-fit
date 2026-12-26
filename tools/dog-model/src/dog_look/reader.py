"""강아지 사진 몇 장 → 3D 강아지의 특징 값(DogLook). 바깥에서는 read_look 하나만 부르면 된다.

파일 저장, 화면, DB는 모른다. DogLook의 형식은 frontend/src/components/dog-3d/dogLook.ts에 있다.
"""

import io
import threading
from collections.abc import Mapping
from typing import Any, TypedDict

from PIL import Image, ImageOps

from .color import read_colors
from .kind import read_curl, read_ears
from .models import Dog, find_dog
from .photo_ratio import read_ratios

VIEWS = ("front", "right", "left", "back", "belly")
MAX_SIDE = 1200  # 사진을 이 크기로 줄여서 읽는다

# 요청이 겹쳐도 한 번에 하나씩 읽어 메모리가 몇 배로 늘지 않게 한다
_one_at_a_time = threading.Lock()


class LookResult(TypedDict):
    look: dict[str, Any]
    """DogLook. 못 읽은 값은 None이다."""
    missing: dict[str, str]
    """못 읽은 항목("colors.belly")과 그 이유"""
    unused: dict[str, str]
    """아예 쓰지 못한 사진("back")과 그 이유"""


def _open(photo: bytes | Image.Image) -> Image.Image:
    image = Image.open(io.BytesIO(photo)) if isinstance(photo, bytes) else photo
    image = ImageOps.exif_transpose(image)
    if image.has_transparency_data:
        image = image.convert("RGBA")
        image = Image.alpha_composite(Image.new("RGBA", image.size, "white"), image)
    image = image.convert("RGB")
    image.thumbnail((MAX_SIDE, MAX_SIDE))
    return image


def read_look(photos: Mapping[str, bytes | Image.Image]) -> LookResult:
    """방향별 사진에서 특징 값을 읽는다. 사진은 일부만 있어도 된다.

    photos의 키는 front, right, left, back, belly이고 값은 사진 파일의 내용이나 PIL 이미지다.
    right는 강아지의 오른쪽 옆모습이다. CPU로 몇 초 걸리고, 여러 스레드에서 불러도 된다.
    """
    if unknown := set(photos) - set(VIEWS):
        raise ValueError(f"모르는 사진 방향: {', '.join(sorted(unknown))}")

    dogs: dict[str, Dog] = {}
    unused: dict[str, str] = {}
    with _one_at_a_time:
        for view in VIEWS:
            if view not in photos:
                continue
            try:
                image = _open(photos[view])
            except OSError, ValueError, SyntaxError, Image.DecompressionBombError:
                unused[view] = "사진 파일을 열 수 없음"
                continue
            dog = find_dog(image)
            if dog is None:
                unused[view] = "강아지를 찾지 못함"
            else:
                dogs[view] = dog

        # 배 사진은 누운 자세라서 배 색을 읽는 데만 쓴다
        standing = {view: dog for view, dog in dogs.items() if view != "belly"}
        sides = {view: dog for view, dog in standing.items() if view in ("right", "left")}
        ears, no_ears = read_ears(standing)
        curl, no_curl = read_curl(standing)
        colors, white_share, no_colors = read_colors(dogs)
        ratios, no_ratios = read_ratios(sides)

    missing = {
        "ears.shape": no_ears,
        "ears.length": "사진만으로 길이를 잴 기준이 없음",
        **{f"colors.{part}": why for part, why in no_colors.items()},
        "curl": no_curl,
        "furLength": "사진에서 털과 몸의 경계가 보이지 않아 잴 수 없음",
        **{f"ratios.{name}": why for name, why in no_ratios.items()},
    }
    return {
        "look": {
            "version": 2,
            "ears": {"shape": ears, "length": None},
            "colors": colors,
            "whiteShare": white_share,
            "curl": curl,
            "furLength": None,
            "ratios": ratios,
        },
        "missing": {item: why for item, why in missing.items() if why},
        "unused": unused,
    }
