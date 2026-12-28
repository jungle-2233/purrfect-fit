"""등판에 한 번만 나오는 그림과 주머니를 찾는다. 배 쪽 사진이 없어 등판 옷감으로 배를 채울 때 되풀이하지 않으려고 쓴다."""

import cv2
import numpy as np

from photo import disk, to_lab

SIZE = 240  # 이 크기로 줄여서 찾는다(긴 쪽 px)
UNLIKE = 24  # 바탕 옷감과 색이 이만큼 다르면 그림으로 본다(Lab)


def lone_motifs(photo, cloth):
    """cloth = 옷감이 있는 자리(참·거짓). 그림이 있는 자리를 참으로 돌려준다. 줄무늬나 잔무늬처럼 되풀이되는 무늬는 고르지 않는다."""
    nothing = np.zeros(cloth.shape, bool)
    scale = SIZE / max(photo.shape[:2])
    lab = to_lab(
        cv2.GaussianBlur(cv2.resize(photo, None, fx=scale, fy=scale, interpolation=cv2.INTER_AREA), (0, 0), 1)
    )
    on = cv2.resize(cloth.astype(np.uint8), lab.shape[1::-1], interpolation=cv2.INTER_NEAREST) > 0
    if on.sum() < 500:
        return nothing
    cv2.setRNGSeed(1)
    stop = (cv2.TERM_CRITERIA_EPS | cv2.TERM_CRITERIA_COUNT, 30, 0.5)
    _, kinds, colors = cv2.kmeans(lab[on] * np.float32([0.5, 1, 1]), 5, None, stop, 2, cv2.KMEANS_PP_CENTERS)
    ground = colors[np.bincount(kinds.ravel(), minlength=5).argmax()] / [0.5, 1, 1]
    unlike = on & (np.linalg.norm((lab - ground) * (0.5, 1.2, 1.2), axis=2) > UNLIKE)
    unlike = cv2.morphologyEx(unlike.astype(np.uint8), cv2.MORPH_OPEN, disk(3))
    if unlike.sum() > 0.4 * on.sum():
        return nothing
    count, spots, stats, _ = cv2.connectedComponentsWithStats(
        cv2.morphologyEx(unlike, cv2.MORPH_CLOSE, disk(7))
    )
    wide = np.ptp(np.flatnonzero(on.any(0)))
    found = [n for n in range(1, count) if stats[n, 4] > 0.003 * on.sum() and stats[n, 2] < 0.8 * wide]
    if not 0 < len(found) <= 10:
        return nothing
    spot = cv2.dilate(np.isin(spots, found).astype(np.uint8), disk(7))
    return (cv2.resize(spot, cloth.shape[::-1], interpolation=cv2.INTER_NEAREST) > 0) & cloth
