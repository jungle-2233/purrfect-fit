"""사진을 읽고 쓰고, 배경에서 옷만 떼어 낸다."""

from pathlib import Path

import cv2
import numpy as np


def read_photo(path):
    """사진을 읽는다. 작은 사진은 키워서, 점을 찾는 기준 크기를 비슷하게 맞춘다."""
    # cv2.imread는 윈도우에서 한글이 든 경로를 못 읽는다
    photo = cv2.imdecode(np.fromfile(path, np.uint8), cv2.IMREAD_COLOR)
    if photo is None:
        raise ValueError(f"사진을 읽지 못했어요: {path}")
    grow = 1300 / photo.shape[0] if photo.shape[0] < 1000 else 1
    if grow == 1:
        return photo
    return cv2.resize(photo, None, fx=grow, fy=grow, interpolation=cv2.INTER_CUBIC)


def write_image(path, image, quality):
    path = Path(path)
    option = cv2.IMWRITE_WEBP_QUALITY if path.suffix == ".webp" else cv2.IMWRITE_JPEG_QUALITY
    path.write_bytes(cv2.imencode(path.suffix, image, [option, quality])[1].tobytes())


def to_lab(photo):
    return cv2.cvtColor(photo, cv2.COLOR_BGR2LAB).astype("f4")


def biggest(mask):
    """가장 큰 덩어리만 남긴다."""
    _, labels, stats, _ = cv2.connectedComponentsWithStats(mask)
    return (labels == 1 + stats[1:, 4].argmax()).astype(np.uint8)


def fill_holes(mask):
    outline, _ = cv2.findContours(mask, cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_NONE)
    filled = np.zeros_like(mask)
    cv2.drawContours(filled, outline, -1, 1, -1)
    return filled


def disk(size):
    return cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (size, size))


def cut_out(photo, close=15):
    """옷이면 1, 배경이면 0. 배경은 사진 테두리의 색으로 보고, 부드러운 그림자는 옷으로 치지 않는다.

    close: 이보다 좁은 틈은 옷으로 메운다(px).
    """
    lab = to_lab(photo)
    height, width = lab.shape[:2]
    rim = max(6, width // 50)
    border = [lab[:rim], lab[-rim:], lab[:, :rim], lab[:, -rim:]]
    background = np.median(np.concatenate([part.reshape(-1, 3) for part in border]), 0)
    light, a, b = np.moveaxis(lab - background, 2, 0)
    far = np.sqrt((light * 0.55) ** 2 + (a * 2) ** 2 + (b * 2) ** 2)
    smooth = cv2.GaussianBlur(lab[..., 0], (0, 0), 3)
    texture = cv2.GaussianBlur(np.abs(lab[..., 0] - smooth), (0, 0), 3)
    # 배경과 색은 같고 어둡기만 하면 그림자
    shadow = (np.hypot(a, b) < 3.2) & (light < 1) & (light > -34) & (texture < 1.6)
    sure = ((far > 14) | (texture > 2.2)) & ~shadow

    guess = np.full((height, width), cv2.GC_PR_BGD, np.uint8)
    guess[(far > 7) & ~shadow] = cv2.GC_PR_FGD
    guess[sure] = cv2.GC_PR_FGD
    solid = biggest(cv2.morphologyEx(sure.astype(np.uint8), cv2.MORPH_CLOSE, disk(15)))
    guess[cv2.dilate(solid, np.ones((61, 61))) == 0] = cv2.GC_BGD
    inner_shadow = cv2.erode(shadow.astype(np.uint8), np.ones((5, 5))) > 0
    guess[inner_shadow & (cv2.erode(solid, np.ones((9, 9))) == 0)] = cv2.GC_BGD
    guess[cv2.erode(solid, np.ones((25, 25))) > 0] = cv2.GC_FGD
    guess[:rim] = guess[-rim:] = cv2.GC_BGD
    guess[:, :rim] = guess[:, -rim:] = cv2.GC_BGD
    cv2.grabCut(photo, guess, None, np.zeros((1, 65)), np.zeros((1, 65)), 4, cv2.GC_INIT_WITH_MASK)

    mask = cv2.morphologyEx((guess & 1).astype(np.uint8), cv2.MORPH_OPEN, np.ones((5, 5)))
    mask = cv2.morphologyEx(mask, cv2.MORPH_CLOSE, disk(close))
    return fill_holes(biggest(mask))


def edges(mask):
    """줄마다 옷의 왼쪽 끝과 오른쪽 끝. 옷이 없는 줄은 0"""
    ends = [np.where(row)[0][[0, -1]] if row.any() else (0, 0) for row in mask]
    return np.array(ends).T


def column_ends(mask, missing):
    """칸마다 옷의 위쪽 끝과 아래쪽 끝. 옷이 없는 칸은 (missing, 0)"""
    ends = [np.where(row)[0][[0, -1]] if row.any() else (missing, 0) for row in mask.T]
    return np.array(ends).T
