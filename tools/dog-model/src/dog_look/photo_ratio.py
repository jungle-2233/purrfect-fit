"""옆모습 사진 → 입력받지 않는 부분의 비율(다리·꼬리·머리·주둥이). 결과는 DogLook의 ratios가 된다.

몸통 길이로 나눈 값을 그대로 돌려준다. 3D 강아지의 몇 배인지는 화면이 그 강아지 파일을 같은 방법으로 재서 정한다
(frontend/src/components/dog-3d/animated/proportions.js). 재는 방법을 고치면 그 파일도 똑같이 고친다.
보여 주는 데만 쓰고 옷 사이즈 판정에는 쓰지 않는다.
"""

import numpy as np

from .models import Dog

RATIOS = ("legs", "tail", "head", "muzzle")
EDGE = 3  # 사진 가장자리에서 이만큼(px) 안에 닿으면 잘린 것으로 본다
# 두 눈 사이 ÷ 눈에서 코까지. 옆얼굴은 한쪽 눈이 가려져 작고, 얼굴이 카메라를 보면 커진다
TURNED = 1.0
NOD = 0.9  # 눈에서 코까지의 기울기. 3D는 고개를 바로 들고 있어서 크게 기울면 견줄 수 없다
# 몸통이 가장자리에 닿은 길이 ÷ 몸통 두께. 둥근 엉덩이가 이만큼 닿으면 잘려 나간 길이는 몸통의 3%쯤이다
GRAZE = 0.5
# 왼쪽과 오른쪽에서 잰 꼬리가 이보다 다르면(배) 믿지 않는다
TAIL_AGREE = 1.2


def _measure(dog: Dog) -> tuple[dict[str, float], dict[str, str], bool]:
    """사진 한 장. 돌려주는 값: {비율}, {못 잰 항목: 이유}, 꼬리가 등 위로 말렸는지"""
    mask, points, scores = dog.mask, dog.points.copy(), dog.scores
    height, width = mask.shape
    shoulder, hip = points[[5, 6], 0].mean(), points[[11, 12], 0].mean()
    if shoulder < hip:  # 머리가 오른쪽을 보게 뒤집어서 잰다
        mask = mask[:, ::-1]
        points[:, 0] = width - 1 - points[:, 0]
        shoulder, hip = width - 1 - shoulder, width - 1 - hip
    ys, xs = np.nonzero(mask)
    gap = shoulder - hip
    if gap < 0.2 * (xs.max() - xs.min()):
        return {}, dict.fromkeys(RATIOS, "몸이 옆으로 보이지 않음"), False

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
        return {}, dict.fromkeys(RATIOS, "몸통 윤곽이 또렷하지 않음"), False
    trunk_rows = mask[int(back) : int(belly)]
    touching = max(trunk_rows[:, :EDGE].any(1).mean(), trunk_rows[:, -EDGE:].any(1).mean())
    whole = touching <= GRAZE

    out: dict[str, float] = {}
    why: dict[str, str] = {}
    curled = False
    if not whole:
        why |= dict.fromkeys(("legs", "tail", "head"), "몸통이 사진 밖으로 잘림")
    else:

        def foot(start: float, end: float) -> float:
            return np.percentile([c.max() for c in columns(start, end)], 90)

        fore = foot(shoulder - gap * 0.12, shoulder + gap * 0.15)
        hind = foot(hip - gap * 0.25, hip + gap * 0.1)
        if max(fore, hind) >= height - 1 - EDGE:
            why["legs"] = "발이 사진 밖으로 잘림"
        else:
            out["legs"] = ((fore + hind) / 2 - belly) / body
        tail = (xs < hip + gap * 0.12) & ((ys < back - 0.02 * body) | ((xs < rear) & (ys < belly)))
        if tail.sum() <= 50:
            why["tail"] = "꼬리가 보이지 않음"
        elif xs[tail].min() <= EDGE or ys[tail].min() <= EDGE:
            why["tail"] = "꼬리가 사진 밖으로 잘림"
        else:
            reach = np.hypot(xs[tail] - rear - 0.08 * body, ys[tail] - back - 0.06 * body)
            out["tail"] = np.percentile(reach, 97) / body
            # 등 위로 말린 꼬리는 꼬리 털의 가운데가 엉덩이 끝보다 앞에 있다
            curled = bool(np.median(xs[tail & (ys < back)]) > rear) if (ys[tail] < back).any() else False

    left, right = points[1], points[2]
    eye_x, eye_y = left if left[0] < right[0] else right
    eyes = np.linalg.norm(left - right)
    if min(scores[0], scores[1 if left[0] < right[0] else 2]) < 0.7:
        blurry = "눈·코가 또렷하지 않음"
        why["head"] = f"{why['head']}, {blurry}" if "head" in why else blurry
        why["muzzle"] = blurry
    elif eyes > TURNED * np.linalg.norm((left + right) / 2 - points[0]):
        why |= dict.fromkeys(("head", "muzzle"), "얼굴이 카메라 쪽을 봐서 옆얼굴을 잴 수 없음")
    else:

        def thickness(start: float, end: float) -> float:
            return np.percentile([c.max() - c.min() for c in columns(start, end)], 50)

        face = xs[(ys < belly) & (xs > shoulder)]
        nose = face.max() if len(face) else eye_x
        near = thickness(eye_x - 0.03 * body, eye_x + 0.03 * body)
        high = min(c.min() for c in columns(eye_x - 0.22 * body, nose))
        above = eye_y - high
        if nose >= width - 1 - EDGE or high <= EDGE:
            why |= dict.fromkeys(("head", "muzzle"), "머리가 사진 밖으로 잘림")
        elif abs(points[0, 1] - eye_y) > NOD * abs(points[0, 0] - eye_x):
            why |= dict.fromkeys(("head", "muzzle"), "고개를 숙이거나 들어서 옆얼굴을 잴 수 없음")
        else:
            out["muzzle"] = (nose - eye_x) / near
            if whole:
                wide = thickness(eye_x - 0.12 * body, eye_x + 0.10 * body)
                out["head"] = (near + above + wide) / 3 / body
    return out, why, curled


def read_ratios(sides: dict[str, Dog]) -> tuple[dict[str, float | None], dict[str, str]]:
    """옆모습 사진들에서 잰 비율의 평균. 돌려주는 값: {비율}, {못 잰 항목: 이유}"""
    measured = {name: _measure(dog) for name, dog in sides.items()}
    ratios: dict[str, float | None] = {}
    missing: dict[str, str] = {}
    for item in RATIOS:
        values = [out[item] for out, _, _ in measured.values() if item in out]
        if item == "tail" and values and any(curled for _, _, curled in measured.values()):
            # 말린 꼬리는 보는 각도에 따라 길이가 크게 달라진다. 양쪽에서 비슷하게 나왔을 때만 쓴다
            if len(values) < 2 or max(values) > TAIL_AGREE * min(values):
                ratios[item] = None
                missing[item] = "꼬리가 말려 있어 길이를 믿을 수 없음"
                continue
        ratios[item] = round(float(np.mean(values)), 3) if values else None
        if not values:
            reasons = [f"{side}: {why[item]}" for side, (_, why, _) in measured.items()]
            missing[item] = " / ".join(reasons) or "쓸 수 있는 옆모습 사진이 없음"
    return ratios, missing
