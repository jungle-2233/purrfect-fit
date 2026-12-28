"""AI가 짚은 점을 네모와 사진의 윤곽에 맞춰 바로잡는다.

AI는 부품을 둘러싼 네모는 거의 정확하게 답하지만, 점은 자주 엉뚱한 곳을 짚는다(소매 솔기 대신 소매 끝,
배 쪽 밑단 대신 옷의 맨 아래). 그래서 네모와 윤곽으로 알 수 있는 것은 그것을 쓰고, 점은 나머지에만 쓴다.
"""

import numpy as np

from cover import see_through
from landmarks import Rim
from settle_belly import settle_belly
from settle_side import settle_side
from silhouette import Silhouette, drop_labels

NEAR_RIM = 0.025  # 밑단의 점이 옷의 아래 끝보다 이만큼(등 길이의 비율) 넘게 위면 시보리 솔기를 짚은 것이다
LONGEST = 0.55  # 펼친 모자는 옷 전체 길이의 이만큼보다 짧다
HANDS = ("left", -1), ("right", 1)


def settle(spots, told, side):
    """spots(places.py의 Spots)의 점과 네모를 고친다. 돌려주는 값은 사진과 맞춘 부품 정보다."""
    told = dict(told)
    drop_labels(spots.picture, spots.every, told)
    shape = Silhouette(spots.picture)
    if side == "side":
        settle_side(spots, told, shape)
        return told
    if not told["sleeves"] and (_has_straps(spots) or _has_gaps(spots, shape)):
        told["strappy"] = True
    if told["skirt"] != "none" and "skirt" not in spots.boxes and side == "back" and not shape.flares():
        told["skirt"] = "none"  # 치마의 네모도 없고 윤곽도 퍼지지 않는다
    if "skirt" in spots.boxes and told["skirt"] == "none" and shape.legs_from() is not None:
        told["legs"] = True  # 옆으로 뻗은 바짓다리를 치마로 둘러쌌다
    _neck(spots.points, spots.boxes, told, shape, side)
    if side == "belly":
        settle_belly(spots, told, shape)
    else:
        _hem(spots.points, spots.boxes, told, shape)
    if told["sleeves"]:
        if not {"sleeve_left", "sleeve_right"} & spots.boxes.keys():
            spots.boxes |= _find_sleeves(spots.points, shape)
        for hand, way in HANDS:
            if f"sleeve_{hand}" in spots.boxes:
                _armpit(spots.points, spots.boxes[f"sleeve_{hand}"], shape, hand, way, side)
    return told


def _has_straps(spots):
    """어깨끈의 네모가 위쪽 양옆에 있는지"""
    if "body" not in spots.boxes:
        return False
    left, top, right, low = spots.boxes["body"]
    straps = [
        (box[0] + box[2] - left - right) / 2 / (right - left)
        for name, box in spots.every
        if name == "strap" and box[1] < top + 0.35 * (low - top) and box[3] - box[1] > 0.12 * (low - top)
    ]
    return min(straps, default=0) < -0.1 and max(straps, default=0) > 0.1


def _has_gaps(spots, shape):
    """어깨끈과 몸판 사이로 배경이 보이는 구멍이 위쪽 양옆에 같은 크기로 있는지"""
    size = [shape.wide, shape.tall]
    holes = [hole / shape.size for hole in Rim(spots.picture, see_through(spots.photo)).holes]
    holes = [
        ((hole.mean(0) - [shape.left, shape.top]) / size, np.ptp(hole[:, 1]) / shape.tall) for hole in holes
    ]
    holes = [(spot, long) for spot, long in holes if spot[1] < 0.3 and 0.08 < long < 0.3]
    return any(
        first[0] < 0.42 < 0.58 < last[0]
        and abs(first[0] + last[0] - 1) < 0.12
        and abs(first[1] - last[1]) < 0.04
        and abs(long - other) < 0.04
        for first, long in holes
        for last, other in holes
    )


def _find_sleeves(points, shape):
    """AI가 소매의 네모를 빠뜨렸을 때: 윤곽이 위쪽에서 옆으로 나왔다가 다시 들어가는 곳이 소매다."""
    found = {}
    for hand, way in HANDS:
        rows = np.arange(points[f"neck_{hand}"][1], points[f"hem_{hand}"][1], 1 / shape.size[1])
        out = np.array([way * shape.edge(y, hand) for y in rows])
        upper = rows < shape.top + 0.62 * shape.tall
        if not upper.any():
            return {}
        tip = int(out[upper].argmax())
        pit = tip + int(out[tip : tip + round(0.3 * len(rows))].argmin())  # 소매는 짧은 사이에 들어간다
        if out[tip] - out[pit] < 0.06 * shape.wide:
            return {}
        arm = rows[: pit + 1][out[: pit + 1] > out[pit]]
        ends = sorted([way * out[tip], way * out[pit]])
        found[f"sleeve_{hand}"] = np.array([ends[0], arm[0], ends[1], arm[-1]])
    return found


def _neck(points, boxes, told, shape, side):
    if "hood" in boxes and "body" in boxes:
        top, low = boxes["hood"][[1, 3]]
        if told["hood"] == "down" and boxes["body"][1] > (top + low) / 2:
            told["hood"] = "up"  # 모자의 네모가 몸판의 네모 위에 있으면 접힌 것이 아니다
    hooded = told["hood"] != "none"
    name = "hood" if hooded and "hood" in boxes else "collar"
    if name in boxes and (hooded or told["collarFluffy"]):
        ends = shape.pinch(boxes[name])
        sleeves = [boxes[f"sleeve_{hand}"][1] for hand, _ in HANDS if f"sleeve_{hand}" in boxes]
        if ends is not None and sleeves and max(end[1] for end in ends) > max(sleeves):
            ends = None  # 소매 아래에서 잘록해진 것은 목이 아니다
        if ends is None and told["hood"] == "up" and boxes[name][3] < shape.top + LONGEST * shape.tall:
            ends = [shape.beside(boxes[name][3], hand) for hand, _ in HANDS]
        if ends is not None:
            _under_cover(points, boxes[name], told, shape, side, ends)
        elif name == "hood" and side == "back":  # 등 위로 접힌 모자가 목을 가렸다
            told["hood"] = "down"
            ends = [points[f"neck_{hand}"] for hand, _ in HANDS]
            level = (np.mean([end[1] for end in ends]) - shape.top) / shape.tall
            if max(map(shape.off, ends)) > 0.05 * shape.wide:
                level = 0.1
            level = shape.top + float(np.clip(level, 0.1, 0.2)) * shape.tall
            for hand, _ in HANDS:
                points[f"neck_{hand}"] = shape.beside(level, hand)
            points["neck_middle"] = shape.middle(level - 0.03 * shape.tall)
    elif not hooded and told["collar"] in ("none", "stand") and not told["strappy"]:
        for hand, _ in HANDS:  # 목을 덮은 것이 없으면 옷의 위쪽 두 구석이 목의 끝이다
            points[f"neck_{hand}"] = shape.corner(hand, steep=-3)
    if side == "back" and told["hood"] == told["collar"] == "none":
        _scoop(points, shape)


def _under_cover(points, box, told, shape, side, ends):
    """위로 펼친 모자나 털 카라 아래의 목선. 윤곽이 잘록해지는 두 점(ends)을 지난다."""
    if told["hood"] != "none":
        told["hood"] = "up"
    else:
        told["collar"] = "flat"
        box[3] = min(box[3], max(end[1] for end in ends) + 0.01)  # 카라의 천은 솔기 위쪽에서 뗀다
    points["neck_left"], points["neck_right"] = ends
    across, level = (ends[0] + ends[1]) / 2
    told_level = points["neck_middle"][1]
    if side == "back":  # 모자의 아래 끝은 솔기보다 처져 있다. 모자에 달린 귀까지 두른 네모는 너무 깊다
        deepest = level + 0.2 * (ends[1][0] - ends[0][0]) * shape.size[0] / shape.size[1]
        level = max((y for y in (box[3], told_level) if level - 0.02 < y < deepest), default=level)
    elif abs(told_level - level) < 0.1 * shape.tall:
        level = min(told_level, level)
    points["neck_middle"] = np.array([across, level])


def _scoop(points, shape):
    """목 앞이 파여 안쪽 면이 보이면 목선을 파인 자리로 내린다."""
    left, right = points["neck_left"], points["neck_right"]
    half, (across, level) = (right[0] - left[0]) / 2, (left + right) / 2
    if half <= 0:
        return
    along = np.linspace(-1, 1, 60)
    ends = np.where(along < 0, left[1], right[1])
    best = None
    for depth in np.arange(0, 0.9 * half * shape.size[0] / shape.size[1], 0.01 * shape.tall):
        for power in (1.4, 2, 3):
            dip = 1 - np.abs(along) ** power
            line = np.stack([across + half * along, ends + (level + depth - ends) * dip], 1)
            away = abs(level + depth - points["neck_middle"][1]) / shape.tall
            score = shape.change(line)[3:-3].mean() - 0.8 * away
            if best is None or score > best[0]:
                best = score, depth
    points["neck_middle"] = np.array([across, level + best[1]])


def _hem(points, boxes, told, shape):
    """등 쪽 사진의 밑단. 치마나 다리가 없으면 옷의 아래 끝이다."""
    middle = points["hem_middle"]
    if told["skirt"] != "none":
        level = middle[1]
        body = boxes["body"][3] if "body" in boxes else shape.low
        sure = abs(body - level) < 0.06 * shape.tall and body < shape.top + 0.9 * shape.tall
        if sure:  # 망사 치마는 허리보다 위로 부풀어 있어서 치마의 네모가 너무 위에서 시작한다
            pass
        elif "skirt" in boxes:
            level = boxes["skirt"][1]
        elif level > shape.top + 0.92 * shape.tall:  # 치마의 끝을 짚었다. 허리는 보통 이쯤이다
            level = shape.top + 0.8 * shape.tall
        if abs(level - middle[1]) > 0.05 * shape.tall:
            middle[1] = level
        for hand, way in HANDS:
            waist = shape.waist(level, hand, boxes)
            if sure and waist[1] < level - 0.05 * shape.tall:  # 부푼 치마에 옆선이 가렸다. 곧장 내린다
                waist = np.array([waist[0], level])
            if (
                abs(points[f"hem_{hand}"][1] - level) > 0.05 * shape.tall
                or way * (points[f"hem_{hand}"][0] - waist[0]) > 0.03 * shape.wide
            ):
                points[f"hem_{hand}"] = waist
    elif told["legs"]:
        _between_legs(points, boxes, shape)
    else:
        lifted = shape.end(middle[0]) - middle[1] > NEAR_RIM * shape.tall
        if lifted:
            middle[1] = shape.end(middle[0])
        for hand, _ in HANDS:
            end = points[f"hem_{hand}"]
            if lifted or end[1] < shape.low - 0.35 * shape.tall or shape.off(end) > 0.05 * shape.wide:
                points[f"hem_{hand}"] = shape.corner(hand)


def _between_legs(points, boxes, shape):
    """다리가 옆으로 뻗은 옷. 옆선은 다리가 시작되는 곳(leg_left, leg_right)부터 밑단까지 곧장 내려간다."""
    start = shape.legs_from()
    if start is None:  # 다리가 아래로 뻗어 윤곽으로는 어디부터 다리인지 모른다
        for hand, _ in HANDS:
            if f"leg_{hand}" in boxes and shape.off(points[f"hem_{hand}"]) > 0.05 * shape.wide:
                points[f"hem_{hand}"] = shape.beside(boxes[f"leg_{hand}"][1], hand)
        return
    start -= 0.012 * shape.tall
    middle = points["hem_middle"]
    if middle[1] < start:  # 밑단은 다리 사이에 있다. 윗옷과 바지의 솔기를 짚었다
        middle[1] = shape.end(middle[0]) - 0.02 * shape.tall
    middle[1] = max(middle[1], min(shape.end(middle[0]), middle[1] + 0.05 * shape.tall))
    for hand, way in HANDS:
        x = shape.edge(start, hand)
        points[f"leg_{hand}"] = np.array([x, start])
        leg = shape.rim[(shape.rim[:, 1] > start) & (way * (shape.rim[:, 0] - x) > 0)]
        if f"leg_{hand}" not in boxes and len(leg):
            boxes[f"leg_{hand}"] = np.r_[np.minimum(leg.min(0), [x, 1]), np.maximum(leg.max(0), [x, 0])]
        end = points[f"hem_{hand}"]
        if abs(end[0] - x) > 0.08 * shape.wide:
            end[0] = x
        end[1] = min(shape.end(end[0]), max(end[1], middle[1]))


def _armpit(points, box, shape, hand, way, side):
    """소매 솔기의 두 끝. 아래 끝은 소매 끝에서 밑단까지 윤곽이 가장 안으로 들어온 곳이다."""
    rim, hem = shape.rim, points[f"hem_{hand}"]
    near = (rim[:, 1] > box[1]) & (rim[:, 1] < box[3] + 0.01)
    near &= way * (rim[:, 0] - (box[0] + box[2]) / 2) > -0.02
    if not near.any():
        return
    tip = rim[near][(way * rim[near][:, 0] + 0.3 * rim[near][:, 1]).argmax()]
    rows = np.arange(tip[1], hem[1], 1 / shape.size[1])
    if len(rows) < 5:
        return
    edge = np.array([shape.edge(y, hand) for y in rows])
    inward = way * (np.interp(rows, [tip[1], hem[1]], [tip[0], hem[0]]) - edge)
    at = int((inward - 0.15 * (rows - rows[0])).argmax())
    if inward[at] < 0.02 * shape.wide:
        return
    points[f"sleeve_{hand}_bottom"] = np.array([edge[at], rows[at]])
    if side == "belly":  # 배 쪽 사진에서는 점을 묻지 않는다. 겨드랑이보다 옆으로 나온 곳이 소매다
        above = np.arange(points[f"neck_{hand}"][1], rows[at], 1 / shape.size[1])
        out = [y for y in above if way * (shape.edge(y, hand) - edge[at]) > 0]
        points[f"sleeve_{hand}_top"] = np.array([edge[at], min(out, default=rows[at])])
        return
    top = points.get(f"sleeve_{hand}_top")
    if top is None or abs(top[1] - box[1]) > 0.06 * shape.tall or top[1] > rows[at] - 0.04 * shape.tall:
        points[f"sleeve_{hand}_top"] = shape.beside(box[1] + 0.01, hand)
