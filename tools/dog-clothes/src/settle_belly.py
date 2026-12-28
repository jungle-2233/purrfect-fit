"""배 쪽 사진의 점을 바로잡는다. 옆선은 옷의 윤곽이고, 밑단은 안쪽 면과 만나는 활 모양의 선이다."""

import numpy as np

from cover import see_through
from landmarks import Rim

LOWEST = 0.88  # 밑단의 가운데가 이보다 아래면 배판이 아니라 옷의 맨 아래를 짚은 것이다
POWERS = 1, 1.5, 2.2, 3.5  # 활이 얼마나 둥근지
ALONG = np.linspace(0, 1, 40)


def settle_belly(spots, told, shape):
    points, boxes = spots.points, spots.boxes
    limit = shape.low - 0.06 * shape.tall
    legs = shape.legs_from() if told["legs"] else None
    ends = None if legs is None else legs - 0.005  # 올인원의 밑단은 다리가 시작되는 곳에서 끝난다
    if legs is not None:
        limit = min(limit, legs)
    tops = [boxes[name][1] for name in ("leg_left", "leg_right") if name in boxes]
    if told["legs"] and tops:
        limit = min(limit, min(tops) + 0.03 * shape.tall)
    level = points["hem_middle"][1]
    if "inside" in boxes and 0.25 < (boxes["inside"][1] - shape.top) / shape.tall < 0.9:
        level = min(level, boxes["inside"][1])  # 안쪽 면이 보이기 시작하는 곳이 밑단이다
    if told["skirt"] != "none" and "skirt" in boxes:  # 배판은 치마가 퍼지기 전에 끝난다
        level = min(level, boxes["skirt"][1])
        limit = max(level, *(shape.waist(boxes["skirt"][1], hand, boxes)[1] for hand in ("left", "right")))
    elif level > min(limit, shape.top + LOWEST * shape.tall):
        level = _search(shape, limit, ends)
    quarters = [points[name] for name in ("hem_left_quarter", "hem_right_quarter") if name in points]
    hints = [spot for spot in quarters if spot[1] > level - 0.02]
    middle = shape.middle(level)
    sides, _ = _arch(shape, middle, limit, ends, hints)
    points["hem_middle"] = middle
    for hand, line in zip(("left", "right"), sides):
        points[f"hem_{hand}"] = line[-1]
        points[f"hem_{hand}_quarter"] = np.array([np.interp(0.5, ALONG, part) for part in line.T])
        points.pop(f"side_{hand}", None)
        points[f"neck_{hand}"] = shape.onto(points[f"neck_{hand}"], hand)
    if told["strappy"]:
        _bib(spots, shape)


def _search(shape, limit, ends):
    """밑단의 높이를 모를 때: 옷의 가운데쯤에서 색이 가장 뚜렷하게 바뀌는 활을 찾는다."""
    first, last = shape.top + 0.42 * shape.tall, min(limit, shape.top + 0.75 * shape.tall)
    usual = shape.top + 0.58 * shape.tall
    levels = np.arange(first, max(last, first + 0.01), 0.02 * shape.tall)
    scores = [_arch(shape, shape.middle(y), limit, ends)[1] - abs(y - usual) / shape.tall for y in levels]
    return levels[int(np.argmax(scores))]


def _arch(shape, middle, limit, ends=None, hints=()):
    """middle에서 양옆 윤곽까지 가는 선 가운데 색이 가장 크게 바뀌는 것. 양 끝의 높이는 비슷하게 고른다.

    ends = 양 끝의 높이를 알 때, hints = AI가 밑단 위에 있다고 짚은 점들
    """
    levels = [ends]
    if ends is None:
        lowest = max(min(middle[1] + 0.42 * shape.tall, limit), middle[1])
        levels = np.arange(middle[1] - 0.03 * shape.tall, lowest, 0.012 * shape.tall)
    sides = []
    for hand in ("left", "right"):
        mine = [spot for spot in hints if (spot[0] < middle[0]) == (hand == "left")]
        lines = [_curve(middle, shape.beside(y, hand), power) for y in levels for power in POWERS]
        sides.append([(shape.change(line)[1:-2].mean() - _away(line, mine), line) for line in lines])
    scores, lows = [
        [np.array([pick(line) for line in side]) for side in sides]
        for pick in (lambda one: one[0], lambda one: one[1][-1, 1])
    ]
    total = scores[0][:, None] + scores[1] - 0.8 * np.abs(lows[0][:, None] - lows[1]) / shape.tall
    left, right = np.unravel_index(total.argmax(), total.shape)
    return (sides[0][left][1], sides[1][right][1]), float(total.max())


def _curve(middle, end, power):
    return middle + (end - middle) * np.stack([ALONG, ALONG**power], 1)


def _away(line, hints):
    """AI가 짚은 점에서 벗어난 만큼의 벌점. 크게 벗어나면 점이 틀린 것이라 더 세지 않는다."""
    across = np.abs(line[:, 0] - line[0, 0])
    gaps = [abs(np.interp(abs(x - line[0, 0]), across, line[:, 1]) - y) for x, y in hints]
    return 0.6 * sum(min(0.12, gap) for gap in gaps)


def _bib(spots, shape):
    """어깨끈으로 이어진 옷의 가슴판. 끈과 가슴판 사이로 배경이 보이는 구멍의 안쪽이 가슴판의 옆선이다."""
    points = spots.points
    holes = [hole / shape.size for hole in Rim(spots.picture, see_through(spots.photo)).holes]
    center = (shape.left + shape.right) / 2
    for hand, way in (("left", -1), ("right", 1)):
        mine = [
            hole
            for hole in holes
            if way * (hole[:, 0].mean() - center) > 0 and hole[:, 1].mean() < shape.top + 0.5 * shape.tall
        ]
        if not mine:
            continue
        hole = min(mine, key=lambda one: way * one[:, 0].mean())
        first, last = hole[:, 1].min(), hole[:, 1].max()
        upper = hole[hole[:, 1] < first + 0.35 * (last - first), 0]
        x = upper.max() if way < 0 else upper.min()
        points[f"neck_{hand}"] = np.array([x, shape.end(x, low=False)])
        rows = np.arange(last, last + 0.25 * shape.tall, 0.005)
        widest = max(rows, key=lambda y: way * shape.edge(y, hand))
        points[f"side_{hand}"] = shape.beside(widest, hand)
    points["neck_middle"] = (points["neck_left"] + points["neck_right"]) / 2
