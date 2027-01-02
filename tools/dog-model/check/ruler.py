"""사진과 3D를 같은 자로 잰다. 둘 다 '강아지가 찍힌 그림'으로 보고, 그림의 작은 칸마다 몸의 어느 부위인지 AI(DINOv2)로 찾은 뒤
부위마다의 색, 크기, 생김새를 낸다. 3D의 부위를 이미 안다고 해서 다른 방법으로 재면 두 값을 견줄 수 없다."""

import numpy as np
from dog_look import models, photo_ratio
from dog_maker import known_dogs
from dog_maker.dino import CELL, features
from dog_maker.like_photo import ZONES, lab  # noqa: F401  (lab은 report.py가 쓴다)
from dog_maker.shape import PARTS
from PIL import Image
from scipy import ndimage as nd

SIDE = 518  # DINOv2가 배운 그림 크기
SMALL = 3  # 칸이 이보다 적게 보이는 부위는 재지 않는다


# 길고 덥수룩한 털과 짧고 매끈한 털. 3D의 털만 늘였다 줄였다 하며 찍어 보니 이 점수 차이가 털 길이를 따라 움직였다
SLOPE, LEVEL = 0.35, 0.21  # 점수 차이 → 몇 배인지의 로그
FLUFFY = (
    "a dog with a thick fluffy double coat",
    "a dog with long fluffy fur",
    "a fluffy dog",
)
SLEEK = (
    "a dog with a short smooth coat",
    "a short haired dog with sleek fur",
    "a dog with very short fur",
)


def linear(image):
    c = np.asarray(image, np.float32) / 255
    return np.where(c <= 0.04045, c / 12.92, ((c + 0.055) / 1.055) ** 2.4)


def _zones_known():
    """미리 본 강아지들의 칸마다 부위(ZONES 번호). 부위는 PARTS보다 잘게, 몸통은 겉면의 방향으로 나눈다"""
    known = known_dogs._known()
    place = known["place"]
    at, normal, parts = place[:, :3], place[:, 3:6] / 0.02, place[:, 6:] / 0.05
    most = np.array(PARTS)[parts.argmax(1)]
    trunk = (most == "torso") & (at[:, 1] >= -0.09)
    cheek = (np.abs(at[:, 0]) > 0.028) & (at[:, 2] < 0.335)
    where = {
        "정수리": (most == "skull") & ~cheek,
        "주둥이": most == "muzzle",
        "볼": (most == "skull") & cheek,
        "귀": most == "ear",
        "목·가슴": (most == "neck") | ((most == "torso") & (at[:, 1] < -0.09)),
        "등": trunk & (normal[:, 2] > 0.55),
        "옆구리": trunk & (np.abs(normal[:, 2]) <= 0.55),
        "배": trunk & (normal[:, 2] < -0.55),
        "다리": most == "leg",
        "발": most == "paw",
        "꼬리": most == "tail",
    }
    zone = np.zeros(len(at), int)
    for i, name in enumerate(ZONES):
        zone[where[name]] = i
    return zone


_zone = None


def _around(mask):
    """강아지를 가운데 둔 정사각형(왼쪽, 위, 한 변)"""
    ys, xs = np.nonzero(mask)
    side = 1.08 * max(np.ptp(xs), np.ptp(ys))
    return (xs.min() + xs.max()) / 2 - side / 2, (ys.min() + ys.max()) / 2 - side / 2, side


def ears_wide(dog):
    """정면을 보는 얼굴에서 귀 높이(눈부터 코 조금 아래)의 너비가 이마 너비의 몇 배인지. 처진 귀가 머리털에 묻히면 작아진다.
    고개를 돌렸거나 몸이 얼굴 옆으로 보이면 None"""
    nose, left, right = np.asarray(dog.points)[:3, :2]
    eyes, apart = (left + right) / 2, np.hypot(*(left - right))
    down = nose[1] - eyes[1]
    if apart < 8 or down < 0.3 * apart or abs(nose[0] - eyes[0]) > 0.3 * apart:
        return None

    def width(top, bottom):
        """얼굴 가운데에서 이어진 너비의 가운데 값"""
        out = []
        for row in range(int(eyes[1] + top * apart), int(eyes[1] + bottom * apart) + 1):
            if 0 <= row < len(dog.mask):
                part, _ = nd.label(dog.mask[row])
                mine = part[min(max(int(eyes[0]), 0), dog.mask.shape[1] - 1)]
                out.append((part == mine).sum() if mine else 0)
        return float(np.median(out)) if out else 0.0

    brow, ear = width(-0.75, -0.45), width(0.2, 0.9)
    return ear / brow if brow > apart and ear < 6 * apart else None


def measure(dog, side_view):
    """강아지가 찍힌 그림 한 장(dog_look.models.Dog: 그림, 강아지 자리, 관절) → 부위마다의 색·크기·생김새와 몸의 비율"""
    global _zone
    if _zone is None:
        _zone = _zones_known()
    x, y, side = _around(dog.mask)
    box = (x, y, x + side, y + side)
    image = dog.image.convert("RGB").transform((SIDE, SIDE), Image.EXTENT, box, Image.BICUBIC)
    mask = Image.fromarray(dog.mask).transform((SIDE, SIDE), Image.EXTENT, box, Image.NEAREST)
    mask = np.asarray(mask) > 0
    n = SIDE // CELL
    seen = features(image, mask)
    share = mask.reshape(n, CELL, n, CELL).mean((1, 3))
    rows, cols = np.nonzero(share > 0.5)
    here = seen[rows, cols]
    like = known_dogs.short(here) @ known_dogs._known()["seen"].T
    # 가장 닮은 칸 여럿이 부위를 투표한다
    top = np.argpartition(-like, 24, 1)[:, :24]
    weight = np.exp((np.take_along_axis(like, top, 1) - like.max(1, keepdims=True)) / 0.03)
    vote = np.zeros((n, n, len(ZONES)), np.float32)
    for z in range(len(ZONES)):
        vote[rows, cols, z] = (weight * (_zone[top] == z)).sum(1) / weight.sum(1)
    smooth = nd.gaussian_filter(vote, (0.8, 0.8, 0))[rows, cols]  # 외딴 칸은 둘레를 따른다
    zone = smooth.argmax(1)
    light = linear(image)
    inner = nd.binary_erosion(mask, iterations=3)  # 가장자리에는 배경 색이 섞인다
    out = {"zones": {}, "ratios": {}}
    colors = []
    for r, c in zip(rows, cols):
        at = slice(r * CELL, (r + 1) * CELL), slice(c * CELL, (c + 1) * CELL)
        colors.append(np.median(light[at][(inner if inner[at].sum() > 20 else mask)[at]], 0))
    colors = np.array(colors)
    for z, name in enumerate(ZONES):
        w = zone == z
        if w.sum() < SMALL:
            continue
        out["zones"][name] = {
            "cells": int(w.sum()),
            "color": np.median(colors[w], 0),
            "colors": colors[w],
            "look": here[w].mean(0),
        }
    out["map"] = (rows, cols, zone)
    if side_view:
        try:
            ratios, _, _ = photo_ratio._measure(dog)
        except IndexError, ValueError:
            ratios = {}
        out["ratios"] = {k: float(v) for k, v in ratios.items()}
    return out


def fluff(look):
    """강아지만 잘라 낸 그림의 특징(SigLIP) → 털이 길어 보이는 점수"""
    score = models.match_texts(look, {text: (text,) for text in FLUFFY + SLEEK})
    return float(np.mean([score[t] for t in FLUFFY]) - np.mean([score[t] for t in SLEEK]))


def hair_times(photos, shots):
    """사진과 3D에서 온몸을 잘라 본 특징들 → 사진의 털이 3D의 몇 배로 보이는지의 로그(ln). 0이면 같고, 0.4면 1.5배, 0.7이면 2배다.
    강아지 399마리에서 얼굴을 같은 각도로 견준 값과의 상관은 0.72라, 한 마리의 값보다 여러 마리의 숫자를 본다"""
    gap = np.mean([fluff(v) for v in photos]) - np.mean([fluff(v) for v in shots])
    return float(SLOPE * gap + LEVEL)
