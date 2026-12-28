"""사진의 다리 길이와 머리 크기를, 3D의 옆모습과 같은 방법으로 재서 dog.bin 머리말의 비율을 고친다."""

import numpy as np
from dog_look import models, photo_ratio
from PIL import Image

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
    image, _ = splat(b, points, ids, np.sqrt(np.clip(color[ids] * light, 0, 1)), -90, 0, 520)
    return Image.fromarray(image)


def fix_ratios(job, look, b):
    seen = {}
    for photo in job.read["photos"].values():
        for name, value in photo["ratio"].items():
            seen.setdefault(name, []).append(value)
    seen = {name: float(np.median(values)) for name, values in seen.items()}
    if not any(name in seen for name in LIMITS):
        return b
    dog = models.find_dog(_side(b))
    try:
        made = photo_ratio._measure(dog)[0] if dog else {}
    except IndexError:
        made = {}
    ratios = b.h["breed"]["ratios"]
    for name, (low, high, power, (down, up), least) in LIMITS.items():
        if name in seen and name in made and seen[name] > least:
            change = np.clip((seen[name] / made[name]) ** power, down, up)
            ratios[name] = float(np.clip(look["body"][name] * change, low, high))
    b.head()
    return b
