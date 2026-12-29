"""같은 상품의 다른 색 사진에서 같은 자리를 찾는다.

색마다 같은 자세로 찍은 상품이 많아, 첫 색에서 짚은 자리를 옮겨 쓰면 AI를 한 번만 부르면 된다.
옷의 윤곽과 솔기 같은 가장자리만 견주므로 색이 달라도, 흰 바탕의 흰 옷이어도 된다.
"""

import cv2
import numpy as np

from cutout import cut
from photo import to_lab

SIZE = 192  # 이 크기로 줄여서 견준다(긴 쪽 px)
PAD = 48
SAME_OUTLINE = 0.88  # 옮긴 옷의 윤곽이 이만큼 겹치면(겹친 넓이 ÷ 둘을 합친 넓이) 같은 자세로 본다
SAME_EDGES = 0.45  # 흰 바탕의 흰 옷처럼 윤곽을 못 믿을 때는 솔기와 무늬의 가장자리가 이만큼 닮으면 된다
BLOCK = 200  # 윤곽을 견줄 때의 크기(px)
PIECES = ("edges", "plush", "strips", "snaps", "zipper", "frill")  # 사진마다 따로 읽은 부품(pieces.py)
SPOTS = ("at", "outline", "box", "boxes", "line", "pull")  # 부품에 적힌 값 가운데 사진 속 자리인 것


def find_same(photo, other):
    """photo의 자리(0~1)를 other의 자리(0~1)로 옮기는 2×3 표. 자세가 다르면 None"""
    (first, by_first), (second, by_second) = _edges(photo), _edges(other)
    field = cv2.copyMakeBorder(second, PAD, PAD, PAD, PAD, cv2.BORDER_CONSTANT, value=0)
    (left, top, right, low), (left2, top2, right2, low2) = _box(photo), _box(other)
    grow = ((right2 - left2) * (low2 - top2) / ((right - left) * (low - top))) ** 0.5 * by_second / by_first

    best = (-9.0, 1.0, 1.0, 0, 0)

    def score(wide, tall):
        nonlocal best
        size = round(first.shape[1] * wide), round(first.shape[0] * tall)
        if min(size) < 40 or size[0] >= field.shape[1] or size[1] >= field.shape[0]:
            return
        match = cv2.matchTemplate(
            field, cv2.resize(first, size, interpolation=cv2.INTER_AREA), cv2.TM_CCOEFF_NORMED
        )
        y, x = np.unravel_index(match.argmax(), match.shape)
        value = match[y, x] - 0.25 * abs(np.log(wide / tall))
        if value > best[0]:
            best = (value, wide, tall, x - PAD, y - PAD)

    for size in np.linspace(0.8, 1.25, 16):
        for tilt in np.linspace(-0.12, 0.12, 7):
            score(grow * size * np.exp(tilt), grow * size * np.exp(-tilt))
    for step in (0.02, 0.008):
        _, wide, tall, *_ = best
        for p in range(-2, 3):
            for q in range(-2, 3):
                score(wide * (1 + p * step), tall * (1 + q * step))

    alike, wide, tall, x, y = best
    alike, move = _refine(first, second, np.float64([[wide, 0, x], [0, tall, y]]), alike)
    to_first = np.diag([photo.shape[1] * by_first, photo.shape[0] * by_first, 1.0])
    from_second = np.diag([1 / (other.shape[1] * by_second), 1 / (other.shape[0] * by_second), 1.0])
    move = (from_second @ np.vstack([move, [0, 0, 1]]) @ to_first)[:2]
    outline = _fit_outline(cut(photo), cut(other), move)
    return move if outline is None and alike > SAME_EDGES else outline


def moved(spots, move):
    """자리(점, 점의 목록, 이름마다의 목록)를 표대로 옮긴다."""
    if isinstance(spots, dict):
        return {name: moved(value, move) for name, value in spots.items()}
    if not isinstance(spots, (list, tuple)) or not spots:
        return spots
    if isinstance(spots[0], (int, float)):
        return [round(float(row[0] * spots[0] + row[1] * spots[1] + row[2]), 4) for row in move]
    return [moved(value, move) for value in spots]


def moved_reading(reading, moves):
    """AI가 읽은 값(0~1000)에 든 자리를 모두 다른 색 사진의 자리로 옮긴다. moves = 사진마다의 표"""
    ways = {side: move * [1, 1, 1000] for side, move in moves.items()}
    main = ways.get("back", ways.get("side"))
    details = {
        name: moved(value, main)
        for name, value in reading["details"].items()
        if name not in ("inside", *PIECES)
    }
    if inside := reading["details"].get("inside"):
        details["inside"] = moved(inside, ways["belly"]) if "belly" in ways else inside
    for name in PIECES:
        told = reading["details"].get(name)
        if isinstance(told, dict):
            details[name] = _moved_piece(told, ways)
        else:
            details[name] = [piece for one in told or [] if (piece := _moved_piece(one, ways))]
    return {side: moved(reading[side], way) for side, way in ways.items()} | {"details": details}


def _moved_piece(one, ways):
    """사진 한 장에서 읽은 부품. 그 사진의 자리만 옮기고 두께, 길이 같은 값은 그대로 둔다. 그 사진이 없는 색이면 None"""
    if "photo" not in one:
        return one
    if one["photo"] not in ways:
        return None
    way = ways[one["photo"]]
    return {
        name: [{**top, "outline": moved(top["outline"], way)} for top in value]
        if name == "details"
        else moved(value, way)
        if name in SPOTS
        else value
        for name, value in one.items()
    }


def _refine(first, second, move, alike):
    """조금 돌아가거나 기운 것까지 맞춘다. 처음 찾은 자리에서 많이 벗어나면 쓰지 않는다."""
    close, fine = _ecc(first, second, move, 3)
    if fine is None:
        return alike, move
    turned = abs(fine[0, 1]) + abs(fine[1, 0])
    grown = abs(np.log(fine[0, 0] / move[0, 0])) + abs(np.log(fine[1, 1] / move[1, 1]))
    return (close, fine) if turned < 0.12 and grown < 0.12 else (alike, move)


def _fit_outline(first, second, move):
    """옷의 윤곽끼리 한 번 더 맞춘다. 다 맞춰도 윤곽이 많이 다르면 None"""
    first, second = [
        cv2.resize(mask, (BLOCK, BLOCK), interpolation=cv2.INTER_AREA).astype("f4")
        for mask in (first, second)
    ]
    start = move * [1, 1, BLOCK]
    best, found = 0, None
    for way in (start, _ecc(*[cv2.GaussianBlur(mask, (0, 0), 3) for mask in (first, second)], start, 1)[1]):
        if way is None:
            continue
        laid = cv2.warpAffine(first, way, (BLOCK, BLOCK))
        alike = np.minimum(laid, second).sum() / np.maximum(laid, second).sum()
        if alike > best:
            best, found = alike, way
    return found / [1, 1, BLOCK] if best > SAME_OUTLINE else None


def _ecc(first, second, move, blur):
    """first를 second에 겹치는 표를 move에서 시작해 다듬는다. 돌려주는 값: 닮은 정도, 표(못 찾으면 None)"""
    back = np.float32(np.linalg.inv(np.vstack([move, [0, 0, 1]]))[:2])
    stop = (cv2.TERM_CRITERIA_EPS | cv2.TERM_CRITERIA_COUNT, 80, 1e-5)
    try:
        close, fine = cv2.findTransformECC(second, first, back, cv2.MOTION_AFFINE, stop, None, blur)
    except cv2.error:  # 겹치는 곳이 없다
        return 0, None
    return close, np.linalg.inv(np.vstack([fine, [0, 0, 1]]))[:2]


def _edges(photo):
    """색과 밝기에 상관없이 가장자리만 고르게 남긴 그림과 줄인 비율"""
    height, width = photo.shape[:2]
    scale = SIZE / max(height, width)
    small = cv2.resize(
        photo, (max(8, round(width * scale)), max(8, round(height * scale))), interpolation=cv2.INTER_AREA
    )
    lab = to_lab(small)
    slope = (
        sum(cv2.Sobel(lab[..., k], cv2.CV_32F, *way) ** 2 for k in range(3) for way in ((1, 0), (0, 1)))
        ** 0.5
    )
    even = slope / (cv2.GaussianBlur(slope, (0, 0), 14) + 2.5)  # 옅은 윤곽도 진한 무늬만큼 세게
    return cv2.GaussianBlur(np.minimum(even, 3), (0, 0), 2), scale


def _box(photo):
    """옷이 놓인 네모(px). 가는 털이나 글자에 끌려가지 않게 줄과 칸의 폭으로 잰다."""
    mask = cut(photo)
    height, width = mask.shape
    columns = np.flatnonzero(mask.sum(0) > 0.04 * height)
    rows = np.flatnonzero(mask.sum(1) > 0.04 * width)
    if not len(columns) or not len(rows):
        return 0, 0, width, height
    return columns[0], rows[0], columns[-1] + 1, rows[-1] + 1
