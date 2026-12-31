"""사진의 다리 길이와 머리 크기를, 3D의 옆모습과 같은 방법으로 재서 dog.bin 머리말의 비율을 고친다."""

import numpy as np
from dog_look import models, photo_ratio
from PIL import Image
from scipy import ndimage as nd

from .views import splat

# 비율: (가장 작게, 가장 크게, 사진 쪽으로 옮기는 정도, 한 번에 바꾸는 폭, 사진 값을 믿는 가장 작은 값)
# 위에서 내려다본 사진은 다리가 짧게 재져서, 품종 값을 바탕으로 두고 조금만 옮긴다
LIMITS = {
    "legs": (0.55, 1.40, 0.35, (0.85, 1.15), 0.12),
    "head": (0.90, 1.35, 0.40, (0.92, 1.08), 0.08),
}


def _side(b):
    root, pos, color, ao = b.strands()
    points = pos[:, 1:].reshape(-1, 3)
    ids = np.repeat(np.arange(len(root)), pos.shape[1] - 1)
    light = ao[:, 1:].ravel()[:, None] / 0.62 * 0.75 + 0.25
    image, who = splat(b, points, ids, np.sqrt(np.clip(color[ids] * light, 0, 1)), -90, 0, 520)
    pieces, _ = nd.label(who >= 0)
    mask = pieces == np.bincount(pieces.ravel())[1:].argmax() + 1  # 떨어져 나온 털은 뺀다
    ys, xs = np.nonzero(mask)
    box = (xs.min(), ys.min(), xs.max() + 1, ys.max() + 1)
    return Image.fromarray(image), mask, box


def measured(photos):
    """사진마다 잰 비율의 가운데 값. 눕거나, 앉거나, 위에서 찍은 사진은 다리가 0에 가깝게 재진다. 서 있는 사진이 있으면 그것만 본다"""
    seen = {}
    for photo in [p for p in photos if p["standing"] and p["ratio"]] or photos:
        for name, value in photo["ratio"].items():
            seen.setdefault(name, []).append(value)
    return {name: float(np.median(values)) for name, values in seen.items()}


def fix_ratios(job, look, b):
    seen = measured(job.read["photos"].values())
    if not any(name in seen for name in LIMITS):
        return b
    try:
        # 직접 그린 그림이라 강아지 자리를 이미 안다. 관절만 AI로 찾는다
        made = photo_ratio._measure(models.find_joints(*_side(b)))[0]
    except IndexError:
        made = {}
    ratios = b.h["breed"]["ratios"]
    for name, (low, high, power, (down, up), least) in LIMITS.items():
        if name in seen and name in made and seen[name] > least:
            change = np.clip((seen[name] / made[name]) ** power, down, up)
            ratios[name] = float(np.clip(look["body"][name] * change, low, high))
    b.head()
    return b
