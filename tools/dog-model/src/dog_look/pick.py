"""사진 속 강아지와 가장 비슷한 3D 묶음과 털 길이를 고른다.

3D 이름은 모른다. 묶음과 털 길이를 3D 파일로 바꾸는 표는
frontend/src/entities/pet/coatModels.ts에만 있다.
"""

from collections.abc import Sequence
from dataclasses import dataclass
from typing import Literal

import numpy as np

from .models import match_texts

Coat = Literal["short", "medium", "long"]


@dataclass(frozen=True)
class Breed:
    texts: tuple[str, ...]
    kind: str | None  # 3D 묶음. None이면 강아지가 아니다
    is_similar: bool = False  # 이 견종의 3D가 없어 생김새가 비슷한 묶음으로 보낸다


@dataclass(frozen=True)
class Pick:
    kind: str
    coat: Coat
    is_similar: bool


BREEDS = {
    "maltipoo": Breed(("a maltipoo", "a maltipoo dog with wavy fur"), "maltipoo"),
    "maltese": Breed(("a maltese", "a white maltese dog"), "maltese"),
    "pomeranian": Breed(("a pomeranian", "a pomeranian dog"), "pomeranian"),
    "shih_tzu": Breed(("a shih tzu", "a shih tzu dog"), "shih-tzu"),
    "chihuahua": Breed(("a chihuahua", "a chihuahua dog"), "chihuahua"),
    "pug": Breed(("a pug", "a pug dog"), "pug"),
    "shiba": Breed(("a shiba inu", "a shiba inu dog"), "shiba"),
    "poodle": Breed(("a poodle", "a toy poodle dog"), "maltipoo", True),
    "bichon": Breed(("a bichon frise", "a bichon frise dog"), "maltipoo", True),
    "yorkshire_terrier": Breed(("a yorkshire terrier", "a yorkie dog"), "maltese", True),
    "welsh_corgi": Breed(("a welsh corgi", "a pembroke welsh corgi dog"), "shiba", True),
    "dachshund": Breed(("a dachshund", "a dachshund dog"), "chihuahua", True),
    "french_bulldog": Breed(("a french bulldog", "a french bulldog dog"), "pug", True),
    "golden_retriever": Breed(("a golden retriever", "a golden retriever dog"), "shiba", True),
    "jindo": Breed(("a korean jindo dog", "a jindo dog"), "shiba", True),
    "cat": Breed(("a cat", "a house cat"), None),
    "other": Breed(("a sheep", "a teddy bear"), None),
}
SHIBA_COLORS = {
    "shiba": ("a red shiba inu", "an orange tan dog"),
    "shiba-black": ("a black and tan shiba inu", "a black dog"),
}
LENGTHS = {
    "short": (
        "a dog with short trimmed fur",
        "a dog with a short haircut",
        "a short haired dog",
    ),
    "long": (
        "a dog with very long fur",
        "a dog with long flowing hair",
        "a long haired dog",
    ),
}
# (긴 털 점수 - 짧은 털 점수)가 이보다 크면 긴 털이다. 견종마다 점수가 달라 기준을 따로 둔다.
# 견종마다 시험 사진 1~4마리로 정한 값이라, 새 사진에서는 시험 결과보다 더 틀릴 수 있다.
LONG_FROM = {
    "maltipoo": 0.5,
    "maltese": 2.2,
    "pomeranian": 0.0,
    "shih-tzu": 0.65,
    "chihuahua": -1.5,
}
UNSURE = 0.3  # 기준에서 이 안이면 중간 길이
TEXTS = (*(breed.texts for breed in BREEDS.values()), *SHIBA_COLORS.values(), *LENGTHS.values())


def _average(views: Sequence[np.ndarray], groups: dict[str, tuple[str, ...]]) -> dict[str, float]:
    results = [match_texts(view, groups) for view in views]
    return {name: float(np.mean([result[name] for result in results])) for name in groups}


def pick_kind(views: Sequence[np.ndarray]) -> Pick | None:
    """몸 사진들(see_image의 결과)에서 묶음과 털 길이를 고른다. 강아지가 아니면 None"""
    scores = _average(views, {name: breed.texts for name, breed in BREEDS.items()})
    breed = BREEDS[max(scores, key=scores.get)]
    kind = breed.kind
    if kind is None:
        return None
    if kind == "shiba":
        colors = _average(views, SHIBA_COLORS)
        kind = max(colors, key=colors.get)
    # 털 길이를 나눠 만든 3D가 없는 퍼그와 시바견은 늘 짧은 털로 답한다
    if kind not in LONG_FROM:
        return Pick(kind, "short", breed.is_similar)
    lengths = _average(views, LENGTHS)
    over = lengths["long"] - lengths["short"] - LONG_FROM[kind]
    coat: Coat = "medium" if abs(over) < UNSURE else "long" if over > 0 else "short"
    return Pick(kind, coat, breed.is_similar)
