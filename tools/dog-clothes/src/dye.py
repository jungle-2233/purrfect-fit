"""배 쪽 사진이 없는 색은, 첫 색의 배 쪽 사진을 그 색으로 물들여 쓴다.

어떤 색이 어떤 색으로 바뀌는지는 두 색의 등 쪽 사진을 겹쳐서 배운다. 체크나 그림처럼 색이 여러 가지여도 저마다 옮겨진다.
"""

import cv2
import numpy as np

from cutout import cut
from photo import to_lab

BLOCK = 200  # 두 사진을 겹쳐 보는 크기(px)
KINDS = 24  # 옷에서 나누어 볼 색의 수
WEIGHT = np.float32([0.5, 1, 1])  # 같은 천도 그늘에서는 밝기가 달라서 색조를 더 본다
NEAR, FAR = 14, 28  # 등 쪽 사진에 없던 색(안감, 버클)은 그대로 둔다. 배운 색과 떨어진 정도(Lab)


def dye(photo, first, other, move):
    """photo = 첫 색의 배 쪽 사진, first·other = 첫 색과 이 색의 등 쪽 사진, move = first의 자리를 other의 자리로 옮기는 표"""
    before, after = _pairs(first, other, move)
    lab = to_lab(photo)
    calm = cv2.GaussianBlur(lab, (0, 0), 1)
    total, bright, tone = 0, 0, 0
    closest = np.full(photo.shape[:2], 1e9, "f4")
    for old, new in zip(before, after):
        far = np.linalg.norm((calm - old) * WEIGHT, axis=2)
        closest = np.minimum(closest, far)
        near = np.exp(-(far**2) / (2 * 7.0**2)) + 1e-9
        total = total + near
        bright = bright + near * (new[0] + 8) / (old[0] + 8)
        tone = tone + near[..., None] * (new[1:] - old[1:])
    sure = np.clip((FAR - closest) / (FAR - NEAR), 0, 1)
    lab[..., 0] *= 1 + (np.clip(bright / total, 0.1, 6) - 1) * sure
    lab[..., 1:] += tone / total[..., None] * sure[..., None]
    return cv2.cvtColor(np.uint8(np.clip(lab, 0, 255)), cv2.COLOR_LAB2BGR)


def _pairs(first, other, move):
    """first에 있는 색들과, 같은 자리의 other의 색들(Lab)"""
    size = (BLOCK, BLOCK)
    back = np.linalg.inv(np.vstack([move * [1, 1, BLOCK], [0, 0, 1]]))[:2]
    small = [cv2.resize(photo, size, interpolation=cv2.INTER_AREA) for photo in (first, other)]
    masks = [cv2.resize(cut(photo), size, interpolation=cv2.INTER_NEAREST) for photo in (first, other)]
    small[1], masks[1] = [cv2.warpAffine(picture, back, size) for picture in (small[1], masks[1])]
    here = cv2.erode(masks[0] & masks[1], np.ones((7, 7), np.uint8)) > 0
    old, new = [cv2.GaussianBlur(to_lab(picture), (0, 0), 1.2) for picture in small]
    rough = sum(np.abs(cv2.Sobel(old[..., 0], cv2.CV_32F, *way)) for way in ((1, 0), (0, 1)))
    here &= rough <= np.percentile(rough[here], 75) if here.any() else here
    if here.sum() < KINDS:
        return np.zeros((1, 3)), np.zeros((1, 3))
    old, new = old[here], new[here]
    cv2.setRNGSeed(1)
    stop = (cv2.TERM_CRITERIA_EPS | cv2.TERM_CRITERIA_COUNT, 30, 0.5)
    _, kinds, _ = cv2.kmeans(np.float32(old * WEIGHT), KINDS, None, stop, 1, cv2.KMEANS_PP_CENTERS)
    groups = [kinds.ravel() == kind for kind in range(KINDS)]
    groups = [group for group in groups if group.sum() > 0.002 * len(old)]
    return [np.median(old[group], 0) for group in groups], [np.median(new[group], 0) for group in groups]
