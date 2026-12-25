"""펼친 판초 사진에서 목, 옆 꼭짓점, 밑단 모서리를 찾고, 옷만 남긴 무늬 그림을 만든다."""

import cv2
import numpy as np
from scipy.ndimage import distance_transform_edt
from scipy.ndimage import gaussian_filter1d as soften

from photo import biggest, column_ends, disk, edges, fill_holes, to_lab

SIZE = 1024


def drop_fringe(photo, mask):
    """가는 술과 술 사이로 보이는 배경을 뺀다."""
    lab = to_lab(photo)
    background = np.median(np.concatenate([lab[:20].reshape(-1, 3), lab[-20:].reshape(-1, 3)]), 0)
    mask = mask.copy()
    mask[np.linalg.norm((lab - background) * (0.6, 2, 2), axis=2) < 9] = 0
    thin = max(9, int(0.03 * photo.shape[1])) | 1
    return fill_holes(biggest(cv2.morphologyEx(fill_holes(mask), cv2.MORPH_OPEN, disk(thin))))


def find_points(mask):
    rows = np.where(mask.any(1))[0]
    top, bottom = int(rows[0]), int(rows[-1])
    left, right = edges(mask)
    wide = (right - left).astype(float)
    tip = int(np.argmax(soften(wide, 4)))  # 가장 넓은 줄 = 옆 꼭짓점
    around = slice(tip - 40, tip + 40)
    center = float(np.median((left[around] + right[around]) / 2))
    # 세운 목이 끝나고 어깨가 퍼지기 시작하는 줄
    spread = np.gradient(soften(wide, 5))
    neck = top + int(0.03 * (bottom - top))
    while neck < tip and not (spread[neck : neck + 12] > 0.9).all():
        neck += 1
    lower = column_ends(mask, missing=0)[1]
    hem = int(np.median(lower[int(center) - 20 : int(center) + 20]))
    # 밑단 모서리: 옆 꼭짓점과 밑단 가운데를 이은 선에서 가장 먼 윤곽 점
    half = wide / 2
    side = np.array([[half[y], y] for y in range(tip, hem + 1)])
    start = np.array([half[tip], tip])
    line = np.array([0, hem]) - start
    away = np.abs(line[0] * (side[:, 1] - start[1]) - line[1] * (side[:, 0] - start[0]))
    return {
        "center": center,
        "collarTop": top,
        "neck": neck,
        "neckHalf": float(half[neck]),
        "tipY": tip,
        "tipHalf": float(half[tip]),
        "hemY": hem,
        "hemHalf": float(side[away.argmax()][0]),
    }


def flatten(photo, mask, points):
    """돌려주는 값: 무늬 그림, 옷 틀이 쓰는 비율(shape)"""
    p = points
    left = max(0, int(p["center"] - p["tipHalf"] * 1.06))
    right = int(p["center"] + p["tipHalf"] * 1.06)
    top, bottom = int(p["collarTop"]), int(p["hemY"])
    # 옷 밖을 가장 가까운 옷 색으로 채워, 가장자리에 사진 배경이 묻어나지 않게 한다
    solid = cv2.erode(mask, np.ones((7, 7)))
    near = distance_transform_edt(1 - solid, return_distances=False, return_indices=True)
    filled = photo[near[0], near[1]]
    texture = cv2.resize(filled[top:bottom, left:right], (SIZE, SIZE), interpolation=cv2.INTER_AREA)

    down = lambda y: round((y - top) / (bottom - top), 4)
    collar = p["neck"] - p["collarTop"]
    shape = {
        "hemHalf": round(p["hemHalf"] / p["tipHalf"], 3),
        "tipY": round((p["tipY"] - p["neck"]) / (p["hemY"] - p["neck"]), 3),
        "photoTop": down(p["neck"] + 4),
        "photoBottom": down(p["hemY"] - 5),
        "photoHalf": round(0.978 * p["tipHalf"] / (right - left), 4),
        "collarTop": down(p["collarTop"] + 0.12 * collar),
        "collarBottom": down(p["neck"] - 0.16 * collar),
        "collarHalf": round(0.72 * p["neckHalf"] / (right - left), 4),
    }
    return texture, shape
