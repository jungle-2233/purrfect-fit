"""옆모습 사진 → 입력받지 않는 부분의 비율(다리·꼬리·머리·주둥이). 결과는 DogLook의 ratios가 된다.

흐름: 오려낸 윤곽선에서 재기 → 기본 모형을 같은 방법으로 잰 값과 비교
결과 1 = 기본 모형과 같은 비율. 보여 주는 데만 쓰고 옷 사이즈 판정에는 쓰지 않는다.
"""

import numpy as np

from .models import Dog

# 기본 모형 그림(옆, 위로 약 15도)을 이 코드로 잰 값과, 배율을 1 바꿀 때 달라지는 양
BASE = {"legs": (0.437, 0.30), "tail": (0.338, 0.1425), "muzzle": (0.404, 0.52)}
BASE_HEAD = (0.342, 0.227, 0.364)
BASE_RATIOS = ("legs", "tail", "head", "muzzle")
LIMIT = {"legs": (0.55, 1.4), "tail": (0.4, 1.4), "head": (0.75, 1.35), "muzzle": (0.4, 1.6)}


def _measure(dog: Dog) -> tuple[dict[str, float], dict[str, str]]:
    """사진 한 장. 돌려주는 값: {비율}, {못 잰 항목: 이유}"""
    mask, points, scores = dog.mask, dog.points.copy(), dog.scores
    height, width = mask.shape
    shoulder, hip = points[[5, 6], 0].mean(), points[[11, 12], 0].mean()
    if shoulder < hip:  # 머리가 오른쪽을 보게 뒤집어서 잰다
        mask = mask[:, ::-1]
        points[:, 0] = width - 1 - points[:, 0]
        shoulder, hip = width - 1 - shoulder, width - 1 - hip
    ys, xs = np.nonzero(mask)
    cut = xs.min() < 3 or xs.max() > width - 4 or ys.min() < 3 or ys.max() > height - 4
    gap = shoulder - hip
    if gap < 0.2 * (xs.max() - xs.min()):
        return {}, dict.fromkeys(BASE_RATIOS, "몸이 옆으로 보이지 않음")

    def column(x: float) -> np.ndarray:
        return np.flatnonzero(mask[:, int(x)]) if 0 <= x < width else np.array([], int)

    def columns(start: float, end: float) -> list[np.ndarray]:
        return [c for x in range(int(start), int(end)) if len(c := column(x))]

    # 배(다리 사이)와 등 높이
    trunk = columns(hip + gap * 0.25, hip + gap * 0.80)
    bottom = np.array([c.max() for c in trunk])
    top = np.array([c.min() for c in trunk])
    thin = bottom <= np.percentile(bottom, 30)
    belly, back = np.median(bottom[thin]), np.median(top[thin])

    # 가슴 앞~엉덩이 뒤
    y = int(back + (belly - back) * 0.82)
    rear = front = int((shoulder + hip) / 2)
    while rear > 0 and mask[y, rear]:
        rear -= 1
    while front < width - 1 and mask[y, front]:
        front += 1
    body = front - rear
    if body < 0.2 * gap:
        return {}, dict.fromkeys(BASE_RATIOS, "몸통 윤곽이 또렷하지 않음")

    out: dict[str, float] = {}
    why: dict[str, str] = {}
    if cut:
        why |= dict.fromkeys(("legs", "tail", "head"), "몸이 사진 밖으로 잘림")
    else:

        def foot(start: float, end: float) -> float:
            return np.percentile([c.max() for c in columns(start, end)], 90)

        fore = foot(shoulder - gap * 0.12, shoulder + gap * 0.15)
        hind = foot(hip - gap * 0.25, hip + gap * 0.1)
        out["legs"] = ((fore + hind) / 2 - belly) / body
        tail = (xs < hip + gap * 0.12) & ((ys < back - 0.02 * body) | ((xs < rear) & (ys < belly)))
        if tail.sum() > 50:
            reach = np.hypot(xs[tail] - rear - 0.08 * body, ys[tail] - back - 0.06 * body)
            out["tail"] = np.percentile(reach, 97) / body
        else:
            why["tail"] = "꼬리가 보이지 않음"

    eye = 1 if points[1, 0] < points[2, 0] else 2
    eye_x, eye_y = points[eye]
    if min(scores[0], scores[eye]) < 0.7:
        blurry = "눈·코가 또렷하지 않음"
        why["head"] = f"{why['head']}, {blurry}" if "head" in why else blurry
        why["muzzle"] = blurry
    else:

        def thickness(start: float, end: float) -> float:
            return np.percentile([c.max() - c.min() for c in columns(start, end)], 50)

        face = xs[(ys < belly) & (xs > shoulder)]
        nose = face.max() if len(face) else eye_x
        near = thickness(eye_x - 0.03 * body, eye_x + 0.03 * body)
        out["muzzle"] = (nose - eye_x) / near
        if not cut:
            above = eye_y - min(c.min() for c in columns(eye_x - 0.22 * body, nose))
            wide = thickness(eye_x - 0.12 * body, eye_x + 0.10 * body)
            sizes = zip((near, above, wide), BASE_HEAD, strict=True)
            out["head"] = np.mean([size / body / base for size, base in sizes])

    for name, value in out.items():
        if name != "head":
            base, step = BASE[name]
            value = 1 + (value - base) / step
        out[name] = float(np.clip(value, *LIMIT[name]))
    return out, why


def read_ratios(sides: dict[str, Dog]) -> tuple[dict[str, float | None], dict[str, str]]:
    """옆모습 사진들에서 잰 비율의 평균. 돌려주는 값: {비율}, {못 잰 항목: 이유}"""
    measured = {name: _measure(dog) for name, dog in sides.items()}
    ratios: dict[str, float | None] = {}
    missing: dict[str, str] = {}
    for item in BASE_RATIOS:
        values = [out[item] for out, _ in measured.values() if item in out]
        ratios[item] = round(float(np.mean(values)), 2) if values else None
        if not values:
            reasons = [f"{side}: {why[item]}" for side, (_, why) in measured.items()]
            missing[item] = " / ".join(reasons) or "쓸 수 있는 옆모습 사진이 없음"
    return ratios, missing
