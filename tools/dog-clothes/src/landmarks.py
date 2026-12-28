"""AI가 짚은 이름 있는 점 몇 개로 옷판의 가장자리와 소매 자리를 그린다.

AI는 "목의 왼쪽 끝" 같은 점은 잘 짚지만, 긴 선을 그리게 하면 자주 어긋난다.
그래서 점만 묻고, 점과 점 사이는 사진 속 옷의 실제 윤곽을 따라간다. 윤곽이 없는 솔기는 매끈하게 잇는다.
"""

import cv2
import numpy as np
from scipy.interpolate import PchipInterpolator

from snap import SIZE, resample

NEAR = 0.07  # 점이 윤곽에서 이 안에 있으면(옷 크기의 비율) 윤곽 위의 점으로 본다
SEAM = 0.04  # 소매 솔기가 이보다 짧으면 소매로 보지 않는다
HOLE = 0.05  # 옷 안에서 배경이 보이는 구멍이 이보다 작으면 어깨끈 사이의 틈이 아니다


def trace_face(picture, points, seamed=False, gaps=None):
    """펼친 옷의 네 가장자리. points = { 이름: (x, y) } 0~1, seamed = 밑단이 치마나 바짓다리에 이어진 솔기인지

    gaps = 어깨끈으로 이어진 옷에서 끈 사이로 배경이 보이는 자리(cover.py의 see_through)
    """
    rim = Rim(picture, gaps)
    at = {name: np.array(spot, float) * rim.scale for name, spot in points.items()}
    neck = _curve(_pick(at, "neck_left", "neck_middle", "neck_right"))
    hem = None
    if (
        not seamed and "hem_left_quarter" not in at
    ):  # 배 쪽의 밑단은 옷의 윤곽이 아니라 안쪽 면과 만나는 곳이다
        hem = rim.follow(at["hem_left"], at["hem_middle"], at["hem_right"], bend=2.2, off=0.6)
    if hem is None:
        names = "hem_left", "hem_left_quarter", "hem_middle", "hem_right_quarter", "hem_right"
        hem = _curve(_pick(at, *names))
    lines = {"neck": neck, "hem": hem}
    for side in ("left", "right"):
        lines[side] = _side_line(rim, at, side)
        lines[side][0] = neck[0 if side == "left" else -1]
        lines[side][-1] = hem[0 if side == "left" else -1]
    return {name: line / rim.scale for name, line in lines.items()}


def trace_side(picture, points, worn):
    """옆에서 본 옷의 네 가장자리(목, 등, 밑단, 배). 강아지가 입은 사진의 윤곽은 강아지의 것이라 따라가지 않는다."""
    rim = Rim(picture)
    at = {name: np.array(spot, float) * rim.scale for name, spot in points.items()}
    lines = {
        "neck": _curve(_pick(at, "neck_top", "neck_middle", "neck_bottom")),
        "hem": _curve(_pick(at, "hem_top", "hem_middle", "hem_bottom")),
    }
    for name, first, middle, last in (
        ("back", "neck_top", "back_middle", "hem_top"),
        ("belly", "neck_bottom", "belly_middle", "hem_bottom"),
    ):  # 배 쪽 윤곽에는 소매가 매달려 있을 때가 많다. 많이 돌아가는 길은 소매를 따라간 것이다
        line = None if worn else rim.follow(at[first], at.get(middle), at[last], bend=1.2, off=0.16)
        lines[name] = _curve(_pick(at, first, middle, last)) if line is None else line
    return {name: line / rim.scale for name, line in lines.items()}


def hanging_quad(picture, first, last, way):
    """몸판의 first와 last(0~1) 사이에 매달린 조각(소매, 모자, 치마, 다리)의 네 꼭짓점: first, 끝, 끝, last

    way = 조각이 뻗은 방향 (x, y). 그쪽으로 뻗은 윤곽이 없으면 None
    """
    rim = Rim(picture)
    path = rim.around(np.array(first) * rim.scale, np.array(last) * rim.scale, way)
    if path is None:
        return None
    path = resample(path, 60)
    corners = max(
        (np.stack([path[0], path[i], path[j], path[-1]]) for i in range(2, 57) for j in range(i + 2, 59)),
        key=_area,
    )
    if _area(corners) < max(0.6 * _area(path), (SEAM * SIZE) ** 2):
        return None
    return corners / rim.scale


class Rim:
    """사진 속 옷의 바깥 윤곽. 길이는 Picture의 px다."""

    def __init__(self, picture, gaps=None):
        self.scale = picture.size * picture.scale
        found = cv2.findContours(np.uint8(picture.deep > 0), cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_NONE)[0]
        self.line = _closed(max(found, key=cv2.contourArea))
        self.holes = []
        if gaps is not None:
            gaps = cv2.resize(np.uint8(gaps), picture.deep.shape[::-1], interpolation=cv2.INTER_NEAREST)
            found = cv2.findContours(gaps & (picture.deep > 0), cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_NONE)[0]
            self.holes = [_closed(loop) for loop in found if cv2.contourArea(loop) > (HOLE * SIZE) ** 2]
        self.step = float(np.hypot(*(self.line[1] - self.line[0])))

    def ways(self, first, last):
        """윤곽을 따라 first에서 last로 가는 두 길. 점이 윤곽에서 멀면 없다."""
        ends = []
        for spot in (first, last):
            far = np.hypot(*(self.line - spot).T)
            if far.min() > NEAR * SIZE:
                return []
            ends.append(int(far.argmin()))
        return _both_ways(self.line, *ends) if ends[0] != ends[1] else []

    def path(self, first, last, bend=1.6, off=0.3):
        """짧은 쪽 길. 곧은 길보다 bend배 넘게 돌거나 off배 넘게 벗어나면 다른 것을 따라간 것이라 None"""
        ways = self.ways(first, last)
        if not ways:
            return None
        way = min(ways, key=len)
        straight = way[-1] - way[0]
        far = max(1e-6, float(np.hypot(*straight)))
        away = np.abs((way - way[0]) @ [straight[1], -straight[0]]).max() / far
        if len(way) * self.step > bend * far + 0.03 * SIZE or away > off * far + 0.02 * SIZE:
            return None
        return way

    def follow(self, first, middle, last, bend, off):
        """한 번에 못 가면 가운데 점을 거쳐 간다. 가운데 점이 길에서 멀면 이 윤곽이 아니다."""
        way = self.path(first, last, bend, off)
        if middle is None:
            return way
        if way is not None and np.hypot(*(way - middle).T).min() < NEAR * SIZE:
            return way
        halves = self.path(first, middle, bend, off), self.path(middle, last, bend, off)
        return None if None in [half if half is None else 0 for half in halves] else np.vstack(halves)

    def past_strap(self, first, middle, last, outward):
        """어깨끈과 몸판 사이로 배경이 보이면, 끈을 따라 나가지 않고 그 틈의 몸판 쪽을 지나 옆구리로 가는 길"""
        for hole in self.holes:
            across, down = hole.mean(0)
            if outward * (across - first[0]) < 0 or not first[1] < down < middle[1]:
                continue
            start = int(np.hypot(*(hole - first).T).argmin())
            end = int((hole[:, 1] - 0.2 * outward * hole[:, 0]).argmax())
            ways = _both_ways(hole, start, end)
            inner = min(ways, key=lambda way: outward * way[:, 0].mean())
            below = self.path(middle, last)
            return np.vstack([first[None], inner, np.stack([middle, last]) if below is None else below])
        return None

    def around(self, first, last, way):
        """first에서 last로, way 쪽으로 뻗은 조각을 돌아가는 길"""
        for path in sorted(self.ways(first, last), key=len):
            out = (path - (first + last) / 2) @ np.array(way, float)
            if out.max() > SEAM * SIZE and out.max() > -2 * out.min():
                return path
        return None


def _closed(loop):
    """cv2가 찾은 윤곽을 고른 간격의 점으로 바꾼다."""
    loop = loop[:, 0].astype(float)
    return resample(np.vstack([loop, loop[:1]]), 1201)[:-1]


def _both_ways(loop, start, end):
    """닫힌 선의 start번째에서 end번째 점까지 가는 두 길"""
    count = len(loop)
    far = (end - start) % count
    return [loop[(start + np.arange(far + 1)) % count], loop[(start - np.arange(count - far + 1)) % count]]


def _side_line(rim, at, side):
    """옆선. 소매가 뻗은 곳에서는 소매를 따라 나가지 않고 솔기를 곧장 지난다."""
    first, last, middle = at[f"neck_{side}"], at[f"hem_{side}"], at.get(f"side_{side}")
    if middle is not None and rim.holes:
        line = rim.past_strap(first, middle, last, -1 if side == "left" else 1)
        if line is not None:
            return line
    leg = at.get(f"leg_{side}")
    if leg is not None:  # 다리가 뻗은 곳부터는 솔기를 곧장 내려간다
        return np.vstack([_side_line(rim, {**at, f"hem_{side}": leg, f"leg_{side}": None}, side), last[None]])
    top, low = at.get(f"sleeve_{side}_top"), at.get(f"sleeve_{side}_bottom")
    if top is not None and low is not None and low[1] - top[1] > SEAM * SIZE:
        parts = [rim.path(first, top), np.stack([top, low]), rim.path(low, last)]
        ends = (first, top), None, (low, last)
        return np.vstack([np.stack(end) if part is None else part for part, end in zip(parts, ends)])
    way = rim.path(first, last)
    if way is not None or middle is None:
        return np.stack([first, last]) if way is None else way.copy()
    halves = rim.path(first, middle), rim.path(middle, last)
    if halves[0] is None and halves[1] is None:
        return _curve([first, middle, last])
    ends = (first, middle), (middle, last)
    return np.vstack([np.stack(end) if half is None else half for half, end in zip(halves, ends)])


def _pick(points, *names):
    return [points[name] for name in names if name in points]


def _area(loop):
    return cv2.contourArea(np.float32(loop))


def _curve(points, count=40):
    """점들을 지나는 매끈한 선"""
    points = np.array(points, float)
    if len(points) == 2:
        return resample(points, count)
    at = np.r_[0, np.cumsum(np.hypot(*np.diff(points, axis=0).T))]
    at /= max(at[-1], 1e-9)
    fine = np.linspace(0, 1, count)
    if len(points) > 3:
        return PchipInterpolator(at, points)(fine)
    at[1] = np.clip(at[1], 0.3, 0.7)
    bend = np.linalg.solve(np.stack([np.ones(3), at, at**2], 1), points)
    return np.stack([np.ones(count), fine, fine**2], 1) @ bend
