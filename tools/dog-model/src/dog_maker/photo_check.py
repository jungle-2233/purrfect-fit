"""보호자가 고른 사진이 3D를 만들기에 좋은지 본다. 화면에 보일 말과 막을지는 화면이 정한다(frontend의 photoCheck.ts).

기준은 강아지 5마리의 사진을 단계마다 나쁘게 바꿔 3D를 만들어 보고, 모습이나 색이 달라지기 시작하는 곳에 두었다.
잘 나온 사진 120장이 걸리지 않는지도 봤다. 견종을 틀리게 읽는 것은 여기서 알 수 없다.
"""

import numpy as np
from PIL import Image
from scipy.ndimage import gaussian_filter

from dog_look import models

from . import read_photos

TOO_DARK = 0.23  # 사진에서 밝은 편인 자리(95%)의 밝기 0~1. 이보다 어두우면 흰 강아지도 검게 나온다 (잘 나온 사진은 0.5 이상)
DARK = 0.40  # 털색이 한 단계 어둡게 나오기 시작한다
BRIGHT = 0.30  # 강아지에서 빛에 날아간 자리의 비율. 갈색 털이 하얗게 나온다 (잘 나온 사진은 0.17까지)
BLURRY = 0.10  # 잔무늬의 세기 ÷ 굵은 무늬의 세기 (잘 나온 사진은 0.18 이상)
SMALL = 80  # 강아지의 긴 쪽 픽셀. 귀와 털 모양이 뭉개진다
MANY = 0.5  # 같이 나온 동물의 크기 ÷ 이 강아지의 크기


def problem_of(photo: Image.Image, angle: str) -> str | None:
    """가장 큰 문제 하나: no_dog, too_dark, no_face, dark, bright, small, blurry, many. 없으면 None.
    얼굴은 정면 사진에서만 본다. 옆이나 뒤에서 찍으면 안 보이는 것이 맞다"""
    dog = models.find_dog(photo)
    if dog is None:
        return "no_dog"
    colors = np.asarray(photo.convert("RGB"), np.float32) / 255
    light = np.percentile(colors[::2, ::2] @ np.array([0.3, 0.59, 0.11], np.float32), 95)
    if light < TOO_DARK:
        return "too_dark"
    if angle == "front":
        eyes, nose, _ = read_photos.see_face(photo)
        if not eyes and nose is None:
            return "no_face"
    if light < DARK:
        return "dark"
    if (colors[dog.mask].max(1) > 0.985).mean() > BRIGHT:
        return "bright"
    y, x = np.nonzero(dog.mask)
    box = (int(x.min()), int(y.min()), int(x.max()) + 1, int(y.max()) + 1)
    if max(box[2] - box[0], box[3] - box[1]) < SMALL:
        return "small"
    if sharpness(photo.crop(box)) < BLURRY:
        return "blurry"
    return "many" if dog.other > MANY else None


def sharpness(dog: Image.Image) -> float:
    """강아지 크기가 달라도 견줄 수 있게 긴 쪽을 256픽셀로 맞추고 잰다"""
    scale = 256 / max(dog.size)
    size = tuple(max(8, round(side * scale)) for side in dog.size)
    gray = np.asarray(dog.convert("L").resize(size, Image.LANCZOS), np.float32)
    fine = gray - gaussian_filter(gray, 1)
    coarse = gaussian_filter(gray, 2) - gaussian_filter(gray, 8)
    return float(fine.std() / (coarse.std() + 2))
