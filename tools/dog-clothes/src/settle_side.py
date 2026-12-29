"""펼친 옷을 옆에서 찍은 사진의 점을 바로잡는다.

AI는 목이 긴 옷에서 목의 끝을, 바짓다리가 달린 옷에서 다리의 끝을 짚는다. 몸판은 앞다리 바로 앞에서 시작해
꼬리와 뒷다리 앞을 잇는 선에서 끝난다. 강아지가 입은 사진은 윤곽이 강아지의 것이라 고치지 않는다.
"""

import numpy as np

from landmarks import hanging_quad

LONG_NECK = 0.1  # 짚은 목이 앞다리보다 옷 길이의 이만큼 앞이면 긴 목의 끝을 짚은 것이다


def settle_side(spots, told, shape):
    points = spots.points
    if told["worn"]:
        return
    ahead = points["neck_middle"][0] > points["hem_middle"][0]

    def turn(spot):
        """머리가 오른쪽에 오게 뒤집는다. 한 번 더 부르면 되돌아온다."""
        return np.array(spot, float) if ahead else np.array(spot, float) * [-1, 1] + [1, 0]

    def end(x, low=True):
        return np.array([x, shape.end(x if ahead else 1 - x, low)])

    front = _front_leg(spots, turn) if told["sleeves"] else None
    if front is not None:
        neck = [points[f"neck_{name}"] for name in ("top", "middle", "bottom")]
        ahead_of_leg = np.mean([turn(spot)[0] for spot in neck]) - front > LONG_NECK * shape.wide
        if ahead_of_leg or shape.off(neck[2]) > 0.05 * shape.wide:  # 목의 아래 끝은 윤곽 위에 있어야 한다
            spots.collar = neck
            _neck(spots, shape, turn, end, front)
    elif told["collar"] == "stand" and told["hood"] == "none":
        ends = points["neck_top"], points["neck_bottom"]
        ring = hanging_quad(spots.picture, *ends, (1 if ahead else -1, 0))
        if ring is not None:  # 짚은 목솔기보다 머리 쪽으로 더 뻗은 자리가 세운 목이다
            spots.collar = [ring[1], (ring[1] + ring[2]) / 2, ring[2]]
    if told["legs"]:
        _hem(spots, shape, turn, end, front)


def _front_leg(spots, turn):
    """앞다리의 앞쪽 끝"""
    for name in ("sleeve_left", "sleeve_right"):
        if name in spots.boxes:
            box = spots.boxes[name]
            return max(turn(box[:2])[0], turn(box[2:])[0])
    return turn(spots.points["sleeve_front"])[0] if "sleeve_front" in spots.points else None


def _neck(spots, shape, turn, end, front):
    points = spots.points
    low, up = end(front + 0.01), end(front, low=False)
    thick = low[1] - up[1]
    pixels = shape.size[1] / shape.size[0]
    up = end(front - 0.25 * thick * pixels, low=False)  # 목은 앞으로 숙어 있어서 등 쪽이 조금 뒤다
    points["neck_top"], points["neck_bottom"] = turn(up), turn(low)
    points["neck_middle"] = (points["neck_top"] + points["neck_bottom"]) / 2
    if not {"sleeve_left", "sleeve_right"} & spots.boxes.keys():  # 목 바로 뒤에서 아래로 뻗은 자리
        rear = front - 0.42 * thick * pixels
        lowest = max(end(x)[1] for x in np.linspace(rear, front, 12))
        corners = np.array([turn([rear, up[1] + 0.5 * thick]), turn([front, lowest])])
        spots.boxes["sleeve_left"] = np.r_[corners.min(0), corners.max(0)]
        points.pop("sleeve_front", None)
        points.pop("sleeve_rear", None)


def _hem(spots, shape, turn, end, front):
    """꼬리에서 뒷다리 앞까지. 뒷다리 앞은 아래 윤곽이 가장 깊이 들어온 곳이다."""
    points, rim = spots.points, turn(shape.rim)
    across, down = ((rim - [rim[:, 0].min(), shape.top]) / [shape.wide, shape.tall]).T
    tail, foot = rim[(across + down).argmin()], rim[(down - across).argmax()]
    stop = rim[:, 0].mean() if front is None else front - 0.15 * shape.wide
    under = np.array([end(x) for x in np.arange(foot[0], max(stop, foot[0] + 0.05), 1 / shape.size[0])])
    straight = np.interp(under[:, 0], [foot[0], under[-1, 0]], [foot[1], under[-1, 1]])
    crotch = int((straight - under[:, 1]).argmax())
    points["hem_top"], points["hem_bottom"] = turn(tail), turn(under[crotch])
    across, down = (under[crotch] - tail) * shape.size
    points["hem_middle"] = turn((tail + under[crotch]) / 2 + 0.08 * np.array([-down, across]) / shape.size)
    points.pop("belly_middle", None)
    if front is not None:  # 배는 앞다리 뒤에서 가장 처진 곳부터 윤곽을 따라간다
        bulge = crotch + int(under[crotch:, 1].argmax())
        belly = turn(under[crotch : bulge + 1][::-1])
        spots.belly = np.vstack([points["neck_bottom"], belly])
