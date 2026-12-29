"""사진에서 강아지만 오려 흰 테두리를 두른 그림을 만든다. 3D를 만드는 동안 화면이 이 그림을 보여 준다.

강아지 자리는 3D를 만들 때 찾는 것(find_dog)을 그대로 쓴다. 미리 읽어 둔 사진이면 AI를 다시 돌리지 않는다.
"""

import io
from collections.abc import Mapping

import numpy as np
from dog_look import models, reader
from PIL import Image
from scipy import ndimage as nd

ANGLES = ("front", "left", "right")  # 이 차례로 본다. 뒷모습과 누운 배 사진은 쓰지 않는다
SIDE = 720  # 그림의 긴 변(px)
EDGE = 0.014  # 흰 테두리의 두께. 강아지의 긴 변에 대한 비율
CUT_SHARE = 0.25  # 사진 아래쪽 끝에 걸린 폭이 강아지 폭의 이만큼을 넘으면 발이 잘린 사진으로 본다


def _is_cut_off(mask: np.ndarray) -> bool:
    """얼굴만 크게 찍는 등 몸이 사진 아래로 잘렸는지"""
    width = np.ptp(np.nonzero(mask.any(0))[0]) + 1
    return mask[-2:].any(0).sum() > CUT_SHARE * width


def _mask_of(dog: models.Dog) -> np.ndarray:
    return np.asarray(Image.fromarray(dog.mask).resize(dog.image.size, Image.NEAREST)) > 0


def _draw(image: Image.Image, mask: np.ndarray) -> bytes:
    y, x = np.nonzero(mask)
    long = max(np.ptp(x), np.ptp(y)) + 1
    scale = SIDE * (1 - 4 * EDGE) / long
    box = (int(x.min()), int(y.min()), int(x.max()) + 1, int(y.max()) + 1)
    size = [max(1, round((b - a) * scale)) for a, b in (box[::2], box[1::2])]
    edge = round(SIDE * EDGE)

    dog = np.asarray(image.crop(box).resize(size, Image.LANCZOS), np.float32)
    inside = Image.fromarray((mask * 255).astype(np.uint8)).crop(box).resize(size, Image.BILINEAR)
    pad = ((2 * edge, 2 * edge),) * 2
    dog = np.pad(dog, (*pad, (0, 0)))
    # 가장자리에 남은 배경색이 보이지 않게 한 겹 안쪽부터 부드럽게 흰 테두리로 넘어간다
    soft = nd.gaussian_filter(np.pad(np.asarray(inside, np.float32) / 255, pad), 1.2)
    paint = np.clip(soft * 2 - 1, 0, 1)[..., None]
    paper = np.clip(edge + 0.5 - nd.distance_transform_edt(soft < 0.5), 0, 1)

    rgb = dog * paint + 255 * (1 - paint)
    out = io.BytesIO()
    pixels = np.dstack([rgb, paper * 255]).round().astype(np.uint8)
    Image.fromarray(pixels, "RGBA").save(out, "WEBP", quality=85)
    return out.getvalue()


def make_sticker(photos: Mapping[str, Image.Image]) -> bytes | None:
    """방향별 사진 → WebP. 정면부터 보고, 몸이 잘렸으면 다 나온 옆모습을 쓴다. 강아지가 없으면 None"""
    spare = None
    for angle in ANGLES:
        if angle not in photos:
            continue
        dog = models.find_dog(reader.open_image(photos[angle]))
        if dog is None:
            continue
        mask = _mask_of(dog)
        if not _is_cut_off(mask):
            return _draw(dog.image, mask)
        spare = spare or (dog.image, mask)
    return spare and _draw(*spare)
