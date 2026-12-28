"""AI에게 보여 줄 사진을 만들고, AI가 짚은 자리를 원래 사진의 자리로 되돌린다.

상세 페이지에서 오려 낸 사진은 작고 길쭉하다. 그대로 보여 주면 AI가 자리를 더 어긋나게 짚어서,
정사각형으로 넓히고 크게 늘려 보여 준다.
"""

import cv2
import numpy as np

SIZE = 1024  # AI에게 보여 줄 사진의 한 변(px)
ROOM = 1.08  # 옷이 사진 끝에 붙지 않게 긴 쪽보다 이만큼 넓게 잡는다


def square_view(photo):
    """둘레를 배경 색으로 채워 정사각형으로 만든 사진"""
    side, left, top = _frame(photo)
    height, width = photo.shape[:2]
    rim = [part.reshape(-1, 3) for part in (photo[:3], photo[-3:], photo[:, :3], photo[:, -3:])]
    view = np.full((side, side, 3), np.median(np.concatenate(rim), 0), np.uint8)
    view[top : top + height, left : left + width] = photo
    way = cv2.INTER_AREA if side > SIZE else cv2.INTER_CUBIC
    return cv2.resize(view, (SIZE, SIZE), interpolation=way)


def on_photo(spots, photo):
    """square_view에서 짚은 자리(0~1000)를 원래 사진의 자리(0~1)로 바꾼다."""
    side, left, top = _frame(photo)
    height, width = photo.shape[:2]
    return (np.array(spots, float) / 1000 * side - [left, top]) / [width, height]


def _frame(photo):
    """정사각형의 한 변과, 그 안에서 사진이 놓이는 자리(px)"""
    height, width = photo.shape[:2]
    side = round(max(height, width) * ROOM)
    return side, (side - width) // 2, (side - height) // 2
