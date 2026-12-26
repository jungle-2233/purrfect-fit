"""강아지 사진 몇 장 → 비슷한 3D 묶음과 특징 값(DogLook). 바깥에서는 read_look 하나만 부르면 된다.

파일 저장, 화면, DB는 모른다. DogLook의 형식은 frontend/src/entities/pet/dogLook.ts에 있다.
"""

import io
import threading
from collections.abc import Mapping
from typing import Any, Literal, TypedDict

from PIL import Image, ImageOps

from .color import read_colors
from .kind import read_curl, read_ears, see_bodies
from .models import Dog, find_dog
from .photo_ratio import read_ratios
from .pick import Coat, pick_kind

VIEWS = ("front", "right", "left", "back", "belly")
MAX_SIDE = 1200  # 사진을 이 크기로 줄여서 읽는다
UNREADABLE = "사진 파일을 열 수 없음"

# 요청이 겹쳐도 한 번에 하나씩 읽어 메모리가 몇 배로 늘지 않게 한다
_one_at_a_time = threading.Lock()


# bad_photo: 사진을 하나도 열지 못함, no_dog: 강아지가 없거나 다른 동물임, belly_only: 배 사진뿐임
Failure = Literal["bad_photo", "no_dog", "belly_only"]


class LookResult(TypedDict):
    failure: Failure | None
    """실패한 이유. 있으면 look, kind, coat가 None이다."""
    look: dict[str, Any] | None
    """DogLook. 못 읽은 값은 None이다."""
    kind: str | None
    """가장 비슷한 3D 묶음. maltipoo, maltese, pomeranian, shih-tzu, chihuahua, pug, shiba, shiba-black"""
    coat: Coat | None
    isSimilar: bool
    """정확한 견종의 3D가 없어 비슷한 묶음을 골랐으면 True"""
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


def _failed(failure: Failure, unused: dict[str, str]) -> LookResult:
    return {
        "failure": failure,
        "look": None,
        "kind": None,
        "coat": None,
        "isSimilar": False,
        "missing": {},
        "unused": unused,
    }


def read_look(photos: Mapping[str, bytes | Image.Image]) -> LookResult:
    """방향별 사진에서 비슷한 3D 묶음을 고르고 특징 값을 읽는다. 사진은 일부만 있어도 된다.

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
                unused[view] = UNREADABLE
                continue
            dog = find_dog(image)
            if dog is None:
                unused[view] = "강아지를 찾지 못함"
            else:
                dogs[view] = dog

        if not dogs:
            is_unreadable = all(why == UNREADABLE for why in unused.values())
            return _failed("bad_photo" if unused and is_unreadable else "no_dog", unused)
        # 배 사진은 누운 자세라서 배 색을 읽는 데만 쓴다
        standing = {view: dog for view, dog in dogs.items() if view != "belly"}
        if not standing:
            return _failed("belly_only", unused)
        bodies = see_bodies(standing)
        pick = pick_kind(bodies)
        if pick is None:
            return _failed("no_dog", unused)
        sides = {view: dog for view, dog in standing.items() if view in ("right", "left")}
        ears, no_ears = read_ears(standing)
        curl, no_curl = read_curl(bodies)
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
        "failure": None,
        "kind": pick.kind,
        "coat": pick.coat,
        "isSimilar": pick.is_similar,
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
