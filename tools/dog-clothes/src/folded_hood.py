"""몸판 위로 접혀 놓인 모자에서 무늬 있는 옷감을 네모로 떼어 낸다."""

import cv2
import numpy as np

from cover import PLAIN, cloth_like

CELLS = 60  # 모자를 이만큼의 줄과 칸으로 나눠 네모를 찾는다


def folded_quad(photo, outline):
    """outline = 접힌 모자의 테두리(0~1). 돌려주는 값: 네모의 꼭짓점(0~1). 무늬 없는 모자면 None(색만 쓴다)

    보이는 면은 모자의 뒷모습이고, 위쪽이 얼굴이 나오는 입구다.
    """
    spot = np.zeros(photo.shape[:2], np.uint8)
    cv2.fillPoly(spot, [np.int32(np.array(outline) * photo.shape[1::-1])], 1)
    near = max(3, round(0.07 * photo.shape[1]))  # 입구에 두른 테두리는 뺀다
    spot = cv2.erode(
        cv2.copyMakeBorder(spot, 1, 1, 1, 1, cv2.BORDER_CONSTANT), np.ones((near, near), np.uint8)
    )[1:-1, 1:-1]
    if not spot.any() or cloth_like(photo, spot > 0) < PLAIN:
        return None
    x, y, wide, tall = cv2.boundingRect(spot)
    cells = cv2.resize(spot[y : y + tall, x : x + wide], (CELLS, CELLS), interpolation=cv2.INTER_AREA)
    ends = [np.flatnonzero(row)[[0, -1]] if row.any() else (CELLS, 0) for row in cells]
    left, right = np.array(ends).T
    most, best = 0, None
    for top in range(CELLS):
        for low in range(top + CELLS // 6, CELLS):
            a, b = left[top : low + 1].max(), right[top : low + 1].min()
            if (area := (b - a) * (low - top)) > most and b > a:
                most, best = area, (a, b, top, low)
    if best is None:
        return None
    size = np.array(photo.shape[1::-1])
    a, b, top, low = np.array(best) / CELLS
    corners = [(a, low), (a, top), (b, top), (b, low)]
    return [((np.array([x, y]) + np.array(corner) * [wide, tall]) / size).tolist() for corner in corners]
