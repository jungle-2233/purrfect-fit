"""등이 보이게 펼친 조끼·민소매·티셔츠 사진에서 목, 소매, 밑단의 자리를 찾는다. 단위는 사진의 점(px)."""

import numpy as np
from scipy.ndimage import gaussian_filter1d as soften

from photo import column_ends, edges, to_lab


def difference(rows, base_color, base_grain):
    """줄마다 몸통 옷감과 색이나 결이 얼마나 다른지"""
    color, grain = rows
    return np.linalg.norm(color - base_color, axis=1) + 6 * abs(np.log((grain + 0.3) / (base_grain + 0.3)))


def grain_of(part):
    """줄마다 옆 점과의 밝기 차이. 골지나 뜨개 결이 굵으면 크다."""
    return np.abs(np.diff(part[..., 0], axis=1)).mean(1)


def find_points(photo, mask):
    rows = np.where(mask.any(1))[0]
    top, bottom = int(rows[0]), int(rows[-1])
    tall = bottom - top
    part = lambda a, b: slice(top + int(a * tall), top + int(b * tall))  # 옷 높이의 a~b 부분
    left, right = edges(mask)
    wide = soften((right - left).astype(float), 3)
    center = float(np.median((left[part(0.35, 0.9)] + right[part(0.35, 0.9)]) / 2))
    points = {"center": center, "top": top, "bottom": bottom}

    # 소매: 몸통보다 옆으로 튀어나온 자리
    body_wide = np.median(wide[part(0.62, 0.85)])
    out = np.where(wide[part(0.15, 0.75)] > body_wide * 1.14)[0]
    points["sleeve"] = bool(len(out) > 0.06 * tall)
    if points["sleeve"]:
        points["sleeveRows"] = [int(top + 0.15 * tall + out[0]), int(top + 0.15 * tall + out[-1])]

    # 목 폭: 맨 위 윤곽의 양쪽 꼭짓점
    upper, lower = column_ends(mask, missing=bottom)
    columns = np.where(upper < top + 0.06 * tall)[0]
    on_left, on_right = columns[columns < center], columns[columns >= center]
    found = len(on_left) and len(on_right)
    points["neckHalf"] = float((on_right[-1] - on_left[0]) / 2) if found else 50.0

    # 세운 목: 맨 위에서 옆선이 곧게 내려오는 만큼
    side = wide[part(0.035, 0.30)]
    spreads = np.where(side > side[: max(3, int(0.03 * tall))].mean() * 1.05)[0]
    straight = (spreads[0] if len(spreads) else 0) + int(0.035 * tall)
    points["collar"] = int(straight) if straight > 0.085 * tall and not points["sleeve"] else 0

    # 앞쪽 목선: 가운데에서 목 안쪽이 끝나고 등판이 시작되는 줄. 윤곽이 이미 깊게 파였으면 그 윤곽이 목선이다
    lab = to_lab(photo)
    near = int(max(8, 0.10 * points["neckHalf"]))
    middle = slice(int(center) - near, int(center) + near)
    dip = int(np.median(upper[middle])) - top
    jump = np.linalg.norm(soften(lab[part(0, 0.24), middle].mean(1), 2, 0, order=1), axis=1)
    jump[: dip + 5] = 0
    line = int(jump[: int((0.05 if points["collar"] else 0.14) * tall)].argmax())
    clear = jump[line] > 3 * np.median(jump[dip + 5 :]) and jump[line] > 1.2
    deep = dip > 0.045 * tall
    points["neckFront"] = int(top + (dip if deep or not clear else line) + 3)
    points["neckFrontBy"] = "윤곽" if deep else "경계선" if clear else "못 찾음(윤곽으로 대신)"
    points["bottomCenter"] = int(np.median(lower[int(center) - 2 * near : int(center) + 2 * near]))

    # 밑단 띠(시보리): 아래에서부터 올라가며 몸통과 색이나 결이 다른 줄
    usual = slice(int(0.25 * tall), int(0.7 * tall))
    body = lab[top:bottom, int(center - body_wide / 4) : int(center + body_wide / 4)]
    color, grain = np.median(body, 1), grain_of(body)
    base = np.median(color[usual], 0), np.median(grain[usual])
    other = difference((color, grain), *base)
    noise = np.percentile(other[usual], 90)
    row = tall - 1 - int(0.02 * tall)
    while row > 0.75 * tall and other[row] > max(2.2, noise * 1.05):
        row -= 1
    band = tall - 1 - row
    points["hemBand"] = int(band) if 0.035 * tall < band < 0.2 * tall else 0

    # 목 띠: 휘어 있어서 가운데만 본다
    narrow = 0.28 * points["neckHalf"]
    neck = lab[top:bottom, int(center - narrow) : int(center + narrow)]
    other = difference((soften(np.median(neck, 1), 2, 0), soften(grain_of(neck), 2)), *base)
    first = row = points["neckFront"] - top + 3
    while row < first + 0.16 * tall and other[row] > max(2.2, noise * 0.8):
        row += 1
    is_band = not points["collar"] and 0.012 * tall < row - first < 0.15 * tall
    points["neckBand"] = int(row - first) if is_band else 0
    return points
