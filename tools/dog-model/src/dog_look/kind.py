"""귀 모양과 곱슬 여부. 사진이 어느 설명과 더 맞는지 견주고, 차이가 뚜렷할 때만 답한다.

정답을 아는 그림들로 시험해 보니 "반 접힌 귀"라는 답은 자주 틀렸다.
그래서 그 답은 쓰지 않고 비워 둔다.
"""

from collections.abc import Sequence

import numpy as np
from PIL import Image

from .models import Dog, each, match_texts, see_image

EARS = {
    "drop": [
        "a dog with floppy ears hanging down",
        "a poodle with drooping ears",
        "a maltese with long hanging ears",
    ],
    "prick": [
        "a dog with upright pointed ears",
        "a pomeranian with small erect ears",
        "a corgi with big standing ears",
    ],
    "semi": [
        "a dog with folded ears",
        "a jack russell terrier with button ears",
        "a dog whose ear tips fold forward",
    ],
}
FUR = {
    "curly": ["a dog with tightly curled fur", "a poodle with curly hair", "a curly coated dog"],
    "straight": [
        "a dog with straight fur",
        "a dog with smooth short fur",
        "a dog with silky straight hair",
    ],
}
# 이만큼 앞서야 답으로 쓴다. 시험한 그림에서 귀는 틀린 답이 없었고,
# 곱슬은 3D 그림의 옆모습에서만 틀렸다.
EAR_LEAD = 1.0
CURL_LEAD = 1.4
FACE_SCORE = 0.3


def _crop(dog: Dog, head: bool) -> Image.Image:
    """배경을 회색으로 지우고 머리나 몸만 잘라 낸다"""
    height, width = dog.mask.shape
    if head:
        face = dog.points[:5]
        x, y = face.mean(0)
        size = max(np.ptp(face[:, 0]), np.ptp(face[:, 1]), 0.05 * width) * 1.1
        left, right, top, bottom = x - size, x + size, y - size * 1.1, y + size * 0.9
    else:
        ys, xs = (np.flatnonzero(dog.mask.any(way)) for way in (1, 0))
        left, right, top, bottom = xs[0], xs[-1] + 1, ys[0], ys[-1] + 1
    box = (max(0, left), max(0, top), min(width, right), min(height, bottom))
    left, top, right, bottom = (int(v) for v in box)
    picture = np.array(dog.image.crop((left, top, right, bottom)))
    picture[~dog.mask[top:bottom, left:right]] = 200
    return Image.fromarray(picture)


def read_ears(dogs: dict[str, Dog]) -> tuple[str | None, str | None]:
    """돌려주는 값: 귀 모양(모르면 None), 모르는 이유"""
    faces = [dog for dog in dogs.values() if dog.scores[:5].min() >= FACE_SCORE]
    if not faces:
        return None, "얼굴이 보이는 사진이 없음"
    heads = each(see_image, [_crop(dog, head=True) for dog in faces])
    results = [match_texts(head, EARS) for head in heads]
    score = {name: float(np.mean([result[name] for result in results])) for name in EARS}
    best, second = sorted(score, key=score.get, reverse=True)[:2]
    if best == "semi":
        return None, "접힌 귀로 보이지만 이 판정은 자주 틀려서 쓰지 않음"
    if score[best] - score[second] < EAR_LEAD:
        return None, "귀 모양이 뚜렷하게 구분되지 않음"
    return best, None


def see_bodies(dogs: dict[str, Dog]) -> list[np.ndarray]:
    """배경을 지운 몸 사진들. 곱슬 여부와 견종을 고를 때 함께 쓴다."""
    return each(see_image, [_crop(dog, head=False) for dog in dogs.values()])


def read_curl(bodies: Sequence[np.ndarray]) -> tuple[float | None, str | None]:
    """뚜렷하게 곱슬이면 1(기본 강아지만큼). 얼마나 곱슬인지는 사진으로 알 수 없다."""
    results = [match_texts(body, FUR) for body in bodies]
    if np.mean([result["curly"] - result["straight"] for result in results]) >= CURL_LEAD:
        return 1.0, None
    return None, "곱슬인지 뚜렷하지 않음 (곧은 털과 물결 털은 구분하지 못함)"
