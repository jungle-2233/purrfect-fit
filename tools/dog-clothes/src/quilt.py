"""옷감 조각을 이어 붙여 사진에 없는 자리를 채운다(이미지 퀼팅)."""

import cv2
import numpy as np

SIZE = 92  # 조각 한 변(px)
OVERLAP = 30  # 이웃 조각과 겹치는 폭
ASIDE = 5  # 다른 높이의 옷감은 색이 이만큼 더 다른 것으로 친다
LOOSE = 6  # 가장 잘 맞는 조각과 색이 이만큼 달라도 후보로 둔다. 0이면 같은 조각만 되풀이된다


def quilt(target, x0, rows, fabric, usable, seed, shift):
    """target의 rows(시작 줄, 끝 줄)에서 x0부터 오른쪽 끝까지를 채운다. x0 왼쪽의 무늬와 줄이 맞는 조각을 고른다.

    fabric: target과 같은 배율의 옷감 사진, usable: 그 가운데 써도 되는 자리(1)
    shift: target의 줄 번호에 더하면 fabric에서 같은 높이인 줄이 되는 값
    돌려주는 값: 채운 그림. 쓸 만한 조각이 없으면 None
    """
    y0, y1 = rows
    height, width = target.shape[:2]
    # 조각 찾기는 절반 크기에서 한다
    half = cv2.resize(fabric, (fabric.shape[1] // 2, fabric.shape[0] // 2), interpolation=cv2.INTER_AREA)
    half = half.astype("f4")
    corner = {"anchor": (0, 0), "borderType": cv2.BORDER_CONSTANT, "borderValue": 0}
    fits = cv2.erode(usable, np.ones((SIZE, SIZE)), **corner)
    fits = fits[: fabric.shape[0] - SIZE + 1, : fabric.shape[1] - SIZE + 1][::2, ::2] > 0
    fits = fits[: half.shape[0] - SIZE // 2 + 1, : half.shape[1] - SIZE // 2 + 1]
    if fits.sum() < 100:
        return None

    pick = np.random.default_rng(seed)
    source = fabric.astype("f4")
    out = target.copy()
    done = np.zeros((height, width), bool)
    done[y0:y1, x0 - OVERLAP : x0] = True
    for y in range(y0, y1, SIZE - OVERLAP):
        for x in range(x0 - OVERLAP, width, SIZE - OVERLAP):
            place = np.s_[y : y + SIZE, x : x + SIZE]
            h, w = out[place].shape[:2]
            around = np.zeros((SIZE, SIZE, 3), "f4")
            known = np.zeros((SIZE, SIZE), "f4")
            around[:h, :w] = out[place]
            known[:h, :w] = done[place]
            level = np.abs(np.arange(len(fits))[:, None] * 2 - (y + shift))
            choices = np.argwhere(match(half, around, known, fits, level) if known.any() else fits)
            sy, sx = choices[pick.integers(len(choices))] * 2
            patch = source[sy : sy + SIZE, sx : sx + SIZE]
            blend = seam_blend(((patch - around) ** 2).sum(2), known, y > y0)[:h, :w, None]
            out[place] = (out[place] * (1 - blend) + patch[:h, :w] * blend).astype(np.uint8)
            done[place] = True
    result = target.copy()
    result[y0:y1, x0 - OVERLAP :] = out[y0:y1, x0 - OVERLAP :]
    return result


def match(half, around, known, fits, level):
    """이미 채운 이웃과 색이 거의 같은 조각의 자리. 줄무늬가 어긋나지 않게 같은 높이(level = 0)의 옷감을 먼저 쓴다."""
    small = around.reshape(SIZE // 2, 2, SIZE // 2, 2, 3).mean((1, 3))
    weight = known[::2, ::2]
    cost = cv2.matchTemplate(half, small, cv2.TM_SQDIFF, mask=np.repeat(weight[..., None], 3, 2))
    cost = np.maximum(cost[: fits.shape[0], : fits.shape[1]], 0)
    cost = np.where(fits, cost + weight.sum() * 3 * ASIDE**2 * np.clip(level / 10, 0, 1), np.inf)
    return cost <= cost.min() * 1.08 + weight.sum() * 3 * LOOSE**2


def seam_blend(gap, known, has_upper):
    """새 조각을 덮는 정도(0~1). 겹친 자리에서는 차이가 가장 작은 길을 따라 자른다."""
    blend = np.ones((SIZE, SIZE), "f4")
    along = np.arange(OVERLAP)
    if known[:, 0].any():
        for i, k in enumerate(best_path(gap[:, :OVERLAP])):
            blend[i, :OVERLAP] *= np.clip((along - k) / 5 + 0.5, 0, 1)
    if known[0, OVERLAP:].any() or (known[0].any() and has_upper):
        for i, k in enumerate(best_path(gap[:OVERLAP].T)):
            blend[:OVERLAP, i] *= np.clip((along - k) / 5 + 0.5, 0, 1)
    return np.where(known > 0, blend, 1)


def best_path(gap):
    """위에서 아래로 한 칸씩 내려가며 차이의 합이 가장 작은 길. 줄마다 지나는 칸을 돌려준다."""
    total = gap.copy()
    for i in range(1, len(total)):
        above = np.pad(total[i - 1], 1, constant_values=1e18)
        total[i] += np.minimum(np.minimum(above[:-2], above[1:-1]), above[2:])
    path = np.zeros(len(total), int)
    path[-1] = total[-1].argmin()
    for i in range(len(total) - 2, -1, -1):
        low = max(0, path[i + 1] - 1)
        path[i] = low + total[i, low : path[i + 1] + 2].argmin()
    return path
