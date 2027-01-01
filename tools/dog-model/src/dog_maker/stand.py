"""화면이 강아지의 치수에 맞춰 세운 모습을 미리 계산하고, 옆모습에서 몸통의 굵기를 사진과 같은 방법으로 잰다.

frontend/src/components/dog-3d/animated/fit.js의 fitDog, fitPos와 같은 식이다. 하나를 고치면 다른 하나도 똑같이 고친다.
좌표는 블렌더(위=Z, 앞=-Y)이고, 전체 크기(scale)는 비율에 상관이 없어 곱하지 않는다."""

import numpy as np

from . import fast
from .shape import step
from .views import CENTER, SPAN, splat

NECK, CHEST, BACK = 29.362, 37.788, 26.471  # 모형의 기본 치수(cm)
STEEP = 0.60  # 몸통이 몸길이의 이 배보다 두꺼우면 비스듬히 찍힌 사진이다


def standing(b, p):
    """b(Bin)의 기본 자세에 있는 점 p가 화면에 서 있을 때의 자리"""
    breed = b.h["breed"]
    return stand(p, breed["cm"], breed["ratios"], breed["rise"])


def stand(p, cm, ratio, rise):
    """기본 자세에 있는 점 p가 화면에 서 있을 때의 자리. cm: 치수, ratio: 다리와 머리의 비율, rise: 머리가 옮겨 가는 거리"""
    back, chest = cm["backCm"] / BACK, cm["chestCm"] / CHEST
    size = np.sqrt(back * chest)
    girth = np.clip(chest / size, 0.72, 1.45)
    neck = np.clip(cm["neckCm"] / size / NECK - 0.175 * (girth - 1), 0.65, 1.5)
    stretch = np.clip(back / size - 1, -0.28, 0.5) * BACK / 100
    return _settle(p, girth - 1, neck - 1, stretch, ratio["legs"] - 1, ratio["head"] - 1, *rise)


@fast.instead(fast.settle)
def _settle(p, g, n, stretch, legs, big, back, up):
    """점 p를 옮긴다. g, n, legs, big: 가슴, 목, 다리, 머리가 기본보다 굵거나 긴 비율, stretch: 늘어난 몸길이(m), back, up: 머리가 옮겨 가는 거리(m)"""
    p = np.asarray(p, float)
    x, y, z = p[:, 0], p[:, 2], -p[:, 1]
    ax = np.abs(x)
    head = step(0.18, 0.21, z + (y - 0.25) * 0.5)
    leg = 1 - step(0.12, 0.17, y)
    trunk = (1 - step(0.295, 0.325, y)) * (1 - head)
    X = x + g * (x * (1 - leg) * trunk + np.sign(x) * 0.043 * step(0, 0.02, ax) * leg)
    yy = np.clip(y, 0.15, 0.285)
    Y = y + g * (yy + (0.285 - yy) * head - 0.15)
    Z = z + stretch * (step(-0.085, 0.07, z) - 0.5)
    dy, dz = y - 0.245, z - 0.115
    t = (dy * 0.7754 + dz * 0.6314) / 0.09027
    v = dz * 0.7754 - dy * 0.6314 - 0.004
    w = step(0.3, 0.72, t) * (1 - step(0.9, 1.25, t)) * (1 - step(0.046, 0.056, ax)) * n
    X, Y, Z = X + w * x, Y - w * v * 0.6314, Z + w * v * 0.7754
    Y = Y + legs * 0.125 * step(0.005, 0.16, y)
    ear = step(0.046, 0.056, ax) * step(0.262, 0.285, y) * step(0.142, 0.155, z)
    high = np.maximum(step(0.25, 1, t), ear)
    Y, Z = Y + high * back, Z + high * up
    h = np.maximum(step(0.85, 1.2, t), ear) * big
    return np.stack([X + h * x, -(Z + h * (z - 0.165)), Y + h * (y - 0.315)], 1)


def trunk_of(mask, shoulder, hip):
    """옆모습의 윤곽 mask에서 (등~배의 굵기, 배~바닥의 높이)를 가슴 앞~엉덩이 뒤의 길이로 나눈 값. 못 재면 None.
    shoulder, hip: 어깨와 엉덩이의 가로 자리"""
    if shoulder < hip:
        mask = mask[:, ::-1]
        shoulder, hip = (mask.shape[1] - 1 - v for v in (shoulder, hip))
    gap, wide = shoulder - hip, mask.shape[1]
    rows = [
        np.flatnonzero(mask[:, x])
        for x in range(max(int(hip + gap * 0.25), 0), min(int(hip + gap * 0.8), wide - 1))
    ]
    rows = [r for r in rows if len(r)]
    if len(rows) < 5:
        return None
    low, high = np.array([r[-1] for r in rows]), np.array([r[0] for r in rows])
    thin = low <= np.percentile(low, 30)
    belly, back = np.median(low[thin]), np.median(high[thin])
    line = mask[int(back + (belly - back) * 0.82)]
    rear = front = int((shoulder + hip) / 2)
    while rear > 0 and line[rear]:
        rear -= 1
    while front < wide - 1 and line[front]:
        front += 1
    if rear <= 2 or front >= wide - 3:  # 사진 밖으로 잘렸다
        return None
    floor = np.percentile(np.flatnonzero(mask.any(1)), 99.5)
    return (belly - back) / (front - rear), (floor - belly) / (front - rear)


def side_view(b, points, of, size):
    """화면에 서 있는 모습(standing을 거친 점들)의 옆모습 → 칸마다 어느 털인지(-1은 빈칸), 어깨와 엉덩이의 가로 자리"""
    _, who = splat(b, points, of, np.zeros_like(points), -90, 10, size)
    joint = {bone["name"]: bone["at"] for bone in b.h["bones"]}
    at = np.array([[x, -z, y] for x, y, z in (joint["upperL"], joint["thighL"])])
    return who, size / 2 - (standing(b, at)[:, 1] - CENTER[1]) * size / SPAN


def photo_trunk(dogs):
    """옆모습 사진들(dogs)에서 잰 몸통의 굵기. 비스듬히 찍히면 굵게 재져서 가장 가는 것을 쓴다. 못 재면 None"""
    seen = []
    for dog in dogs:
        at = trunk_of(dog.mask, dog.points[[5, 6], 0].mean(), dog.points[[11, 12], 0].mean())
        if at and at[0] < STEEP:
            seen.append(at[0])
    return min(seen) if seen else None
