"""AI가 네모로 짚은 입체 부품(날개, 뿔, 방울, 가방, 지퍼, 단추)을 pieces.py가 읽는 값으로 바꾼다.

AI에게는 무엇이 어디에 있는지만 묻는다. 부품의 테두리는 네모 안의 사진에서 오려 내고,
두께와 일어선 각도는 부품의 이름마다 정해 둔 값을 쓴다. 이상한 답은 버린다. 버린 부품은 사진의 무늬로 남는다.
"""

import cv2
import numpy as np

from views import on_photo

# 이름마다 (두께가 짧은 쪽의 몇 배인지, 옷에서 일어선 각도). 사람이 읽어 만든 옷 22벌에서 고른 값이다
SHAPES = {
    "wing": (0.12, 38),
    "ear": (0.4, 0),
    "horn": (0.25, 75),
    "spike": (0.4, 84),
    "tail": (0.6, 45),
    "toy": (0.28, 0),
    "bow": (0.3, 0),
    "pocket": (0.07, 0),
    "patch": (0.07, 0),
}
PAIRS = ("wing", "horn", "ear")  # 좌우로 한 쌍인 것
APART = 0.3  # 가운데 줄이 네모의 양쪽 끝에서 네모 폭의 이만큼보다 안쪽을 지나면 한 쌍을 함께 짚은 것이다
FLUFF = {"mm": 5, "curl": 0.6}
MOST = 16  # 옷 한 벌에 다는 조각의 수
LARGEST = 0.4  # 몸판(모자)의 네모보다 이만큼 넘게 크면 부품이 아니라 옷을 짚은 것이다
SMALLEST = 0.012  # 사진 폭의 이만큼보다 작으면 버린다
SAME = 0.5  # 두 네모가 이만큼 겹치면 같은 것을 두 번 짚은 것이다
VIEW = 170  # 테두리를 오려 낼 때 네모의 긴 쪽(px)
AROUND = 0.3  # 그때 네모 둘레를 함께 보는 폭(네모의 비율)
FILLED = 0.4  # 오려 낸 조각이 네모를 이만큼 채우고
SPANNED = 0.75  # 가로와 세로를 이만큼 채워야 믿는다. 아니면 모서리가 둥근 네모로 둔다
LONG = 2  # 긴 쪽이 짧은 쪽의 이만큼이 넘는 것(노리개, 끈)은 둥근 네모로 두면 막대가 된다. 사진의 무늬로 남긴다
MIDDLE = 0.12  # 꼬리는 등 가운데에 달린다. 가운데 줄에서 몸판 폭의 이만큼 넘게 벗어나면 매달린 장식이다
POINTS = 28  # 테두리의 점
BALL_EARS = 0.4  # 모자 네모의 위에서 이만큼 안에 있는 방울은 귀 자리에 달린 것이다
OTHER_INK = 24  # 귀의 가운데와 모자의 색이 Lab에서 이만큼 멀면 귀 안쪽의 색이 다르다


def raised_details(spots, told):
    """spots = { back, belly: places.py의 Spots }.

    돌려주는 값: details에 더할 { plush, zipper, snaps, frill }과, 모자에 더할 값 hood { ears, earBoxes, earInside }
    """
    found = {side: _sound(spots[side]) for side in ("back", "belly") if side in spots}
    names = {part["what"] for parts in found.values() for part in parts if part["on"] == "hood"}
    # 모자가 없는데 귀가 있다면 접힌 카라를 잘못 본 것이다. 상표나 단추만 달린 모자는 머리에 씌우지 않는다
    has_toys = told["hood"] != "none" and bool(names - {"patch", "button", "pocket"})
    are_balls = any(_has_ball_ears(parts, spots[side]) for side, parts in found.items())
    ears = told["hoodEars"] != "none" and not are_balls
    plush, details, ear_boxes, hood_seen = [], {}, [], False  # 등 쪽 사진에서 모자의 장식을 이미 보았는지
    for side, parts in found.items():
        for part in parts:
            on_hood = part["on"] == "hood"
            if on_hood and not has_toys:
                continue
            if on_hood and part["what"] == "ear" and ears:  # 모자의 귀는 모자를 만들 때 함께 만든다
                if side == "back":
                    ear_boxes.append(part["box"])
                continue
            if on_hood and side == "belly" and hood_seen:
                continue
            if on_hood and part["what"] == "ear" and are_balls:
                part = part | {"what": "ball"}
            plush += _plush(part, spots[side], side, on_hood)
        hood_seen = bool(ear_boxes) or any(one.get("on") == "hood" for one in plush)
    if has_toys and are_balls:
        details["hood"] = {"ears": "none"}
    elif ear_boxes:
        details["hood"] = {
            "earBoxes": [_corners(box) for box in ear_boxes],
            "earInside": _ear_inside(ear_boxes[0], spots["back"]),
        }
    if plush:
        details["plush"] = plush[:MOST]
    zippers = {side: _zipper(parts, spots[side], told) for side, parts in found.items()}
    zippers = [one | {"photo": side} for side, one in zippers.items() if one]
    if zippers:
        details["zipper"] = max(zippers, key=lambda one: one["line"][1][1] - one["line"][0][1])
    snaps = {side: _buttons(parts, spots[side]) for side, parts in found.items()}
    side = max(snaps, key=lambda side: len(snaps[side]), default=None)
    if side and snaps[side]:
        details["snaps"] = {"photo": side, "boxes": snaps[side]}
    if "back" in found and (lace := [part for part in found["back"] if part["what"] == "lace"]):
        details["frill"] = _frill(lace, spots["back"])
    return details


def _has_ball_ears(parts, spots):
    """모자 위쪽에 방울 두 개가 귀처럼 달렸는지. 끈 끝에 달린 방울은 모자 아래쪽에 있다."""
    hood = spots.boxes.get("hood")
    if hood is None:
        return False
    top = hood[1] + BALL_EARS * (hood[3] - hood[1])
    balls = [part for part in parts if part["on"] == "hood" and part["what"] == "ball"]
    return sum(part["box"].mean(0)[1] < top for part in balls) >= 2


def _ear_inside(box, spots):
    """귀 안쪽의 색을 잴 자리. 귀의 가운데가 모자와 같은 색이면 None"""
    photo, hood = spots.photo, spots.boxes.get("hood")
    if hood is None:
        return None
    size = np.array(photo.shape[1::-1])
    left, top, right, low = np.int32(np.clip(hood, 0, 1) * [*size, *size])
    if right <= left or low <= top:
        return None
    ear = np.zeros(photo.shape[:2], np.uint8)
    cv2.fillPoly(ear, [np.int32(outline_in(photo, box) * size)], 1)
    deep = cv2.distanceTransform(np.pad(ear, 1), cv2.DIST_L2, 5)[1:-1, 1:-1]
    y, x = np.unravel_index(deep.argmax(), deep.shape)
    tone = cv2.cvtColor(photo, cv2.COLOR_BGR2LAB) * np.array([0.6, 1, 1])  # 그늘진 곳을 다른 색으로 보지 않게
    cloth = np.median(tone[top:low, left:right].reshape(-1, 3), 0)
    inside = np.median(tone[deep > 0.5 * deep.max()], 0)
    return None if np.linalg.norm(inside - cloth) < OTHER_INK else _thousand([x, y] / size)


def _sound(spots):
    """믿을 수 있는 부품만 남긴다. box는 사진의 0~1"""
    parts = spots.raised
    if not parts:
        return []
    boxes = np.array([part["box"] for part in parts], float).reshape(-1, 2, 2)
    # 네모의 가로와 세로를 뒤집어 답할 때가 있다. 가운데가 옷 위에 더 많이 오는 쪽을 쓴다
    ways = [np.array([on_photo(box, spots.photo) for box in way]) for way in (boxes, boxes[:, :, ::-1])]
    boxes = max(ways, key=lambda way: sum(_on_cloth(spots, box) for box in way))
    kept = []
    for part, box in zip(parts, boxes):
        wide, tall = box[1] - box[0]
        whole = spots.boxes.get("hood" if part["on"] == "hood" else "body", np.array([0, 0, 1, 1]))
        room = (whole[2] - whole[0]) * (whole[3] - whole[1])
        if min(wide, tall) < SMALLEST or wide * tall > LARGEST * room or not _on_cloth(spots, box):
            continue
        if any(one["what"] == part["what"] and _overlap(one["box"], box) > SAME for one in kept):
            continue
        kept.append({"what": part["what"], "on": part["on"], "fluffy": part["fluffy"], "box": box})
    return kept


def _on_cloth(spots, box):
    deep = spots.picture.deep
    x, y = np.int32(box.mean(0) * deep.shape[::-1])
    return 0 <= x < deep.shape[1] and 0 <= y < deep.shape[0] and deep[y, x] > 0


def _overlap(one, other):
    low, high = np.maximum(one[0], other[0]), np.minimum(one[1], other[1])
    both = np.prod(np.maximum(0, high - low))
    return both / (np.prod(one[1] - one[0]) + np.prod(other[1] - other[0]) - both)


def _plush(part, spots, side, on_hood):
    """부품 하나를 솜 조각으로. 날개 두 장을 네모 하나로 짚었으면 둘로 나눈다."""
    what, box = part["what"], part["box"]
    if what not in SHAPES and what != "ball":
        return []
    one = {"photo": side}
    if part["fluffy"]:
        one["fur"] = FLUFF
    hood = spots.boxes.get("hood")
    if on_hood:
        if hood is None:
            return []
        one["on"] = "hood"
        middle = np.array([hood[0] + hood[2], hood[1] + hood[3]]) / 2
        if side == "belly":  # 앞에서 본 모자는 얼굴 둘레가 보인다
            across = 2 * (box.mean(0)[0] - middle[0]) / max(1e-3, hood[2] - hood[0])
            one["atHood"] = [round(float(np.clip(across, -1, 1)) * 0.4, 3), 0.82]
    else:
        neck, hem = spots.points["neck_middle"], spots.points["hem_middle"]
        down = np.clip((box.mean(0)[1] - neck[1]) / max(1e-3, hem[1] - neck[1]), 0, 1)
        middle = neck + (hem - neck) * (0.5 if what == "tail" else down)
    if what == "ball":
        lean = 15 * np.sign(box.mean(0)[0] - middle[0]) if on_hood else 0
        return [one | {"box": _corners(box), "stalkCm": 0.4 if on_hood else 0, "leanDeg": float(lean)}]
    outline = _cut_out(spots.photo, box)
    if outline is None:
        wide, tall = (box[1] - box[0]) * spots.photo.shape[1::-1]
        if max(wide, tall) > LONG * min(wide, tall):
            return []
        outline = _rounded(box)
    outlines = [outline]
    if what == "tail" and not on_hood:
        body = spots.boxes.get("body", np.array([0, 0, 1, 1]))
        if abs(box.mean(0)[0] - middle[0]) > MIDDLE * (body[2] - body[0]):
            what = "toy"
    share, stand = SHAPES[what]
    if on_hood and what in ("ear", "bow"):
        stand = 70
    aside = APART * (box[1][0] - box[0][0])
    if what in PAIRS and box[0][0] + aside < middle[0] < box[1][0] - aside:
        across, down = outlines[0].T
        outlines = [np.stack([half(across, middle[0]), down], 1) for half in (np.minimum, np.maximum)]
    made = []
    for outline in outlines:
        if what == "spike":  # 옆으로 누운 뿔은 넓은 쪽이 뿌리다
            at = _wide_side(outline)
        elif stand:
            at = outline[np.hypot(*(outline - middle).T).argmin()]
        else:
            at = box.mean(0)
        shape = {"outline": _thousand(outline), "at": _thousand(at)}
        made.append(one | shape | {"thickShare": share, "standDeg": stand})
    return made


def outline_in(photo, box):
    """네모 안에 든 부품의 테두리(사진의 0~1)"""
    outline = _cut_out(photo, box)
    return _rounded(box) if outline is None else outline


def _cut_out(photo, box):
    """사진에서 오려 낸 테두리. 부품과 옷감을 나누지 못하면 None"""
    size = np.array(photo.shape[1::-1], float)
    low, high = box * size
    wide = high - low
    start = np.int32(np.maximum(0, low - AROUND * wide))
    end = np.int32(np.minimum(size, high + AROUND * wide + 1))
    scale = VIEW / wide.max()
    way = cv2.INTER_AREA if scale < 1 else cv2.INTER_CUBIC
    near = photo[start[1] : end[1], start[0] : end[0]]
    near = cv2.resize(near, None, fx=scale, fy=scale, interpolation=way)
    near = cv2.bilateralFilter(near, 7, 30, 5)
    corners = [tuple(int(v) for v in (spot - start) * scale) for spot in (low, high)]
    mask = np.full(near.shape[:2], cv2.GC_BGD, np.uint8)
    cv2.rectangle(mask, *corners, int(cv2.GC_PR_FGD), -1)
    try:
        cv2.grabCut(near, mask, None, np.zeros((1, 65)), np.zeros((1, 65)), 4, cv2.GC_INIT_WITH_MASK)
    except cv2.error:  # 네모 안과 밖의 색이 같아 나눌 수 없다
        return None
    inside = np.uint8((mask == cv2.GC_FGD) | (mask == cv2.GC_PR_FGD))
    inside = cv2.morphologyEx(inside, cv2.MORPH_OPEN, np.ones((5, 5), np.uint8))
    inside = cv2.morphologyEx(inside, cv2.MORPH_CLOSE, np.ones((9, 9), np.uint8))
    loops = cv2.findContours(inside, cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_NONE)[0]
    if not loops:
        return None
    loop = max(loops, key=cv2.contourArea)
    filled = cv2.contourArea(loop) / np.prod(wide * scale)
    if filled < FILLED or (np.ptp(loop[:, 0], 0) / (wide * scale)).min() < SPANNED:
        return None
    return (_smooth(loop[:, 0].astype(float)) / scale + start) / size


def _smooth(loop):
    """닫힌 선을 같은 간격의 점으로 줄이며 잔떨림을 없앤다."""
    far = np.r_[0, np.cumsum(np.hypot(*np.diff(np.vstack([loop, loop[:1]]), axis=0).T))]
    at = np.linspace(0, far[-1], POINTS * 4, endpoint=False)
    line = np.stack([np.interp(at, far, np.r_[loop[:, k], loop[0, k]]) for k in (0, 1)], 1)
    line = sum(np.roll(line, step, 0) for step in range(-2, 3)) / 5
    return line[::4]


def _rounded(box):
    """모서리가 둥근 네모"""
    around = np.linspace(0, 2 * np.pi, POINTS, endpoint=False)
    way = np.stack([np.cos(around), np.sin(around)], 1)
    way /= (np.abs(way) ** 3).sum(1, keepdims=True) ** (1 / 3)
    return box.mean(0) + way * (box[1] - box[0]) / 2


def _wide_side(outline):
    """뿔처럼 한쪽으로 갈수록 좁아지는 조각에서, 넓은 쪽 끝의 가운데"""
    left, right = outline[:, 0].min(), outline[:, 0].max()
    ends = []
    for at, way in ((left, 1), (right, -1)):
        near = outline[(outline[:, 0] - at) * way < 0.35 * (right - left)]
        ends.append((np.ptp(near[:, 1]), [at, (near[:, 1].min() + near[:, 1].max()) / 2]))
    return np.array(max(ends)[1])


def _zipper(parts, spots, told):
    """몸판 가운데를 위아래로 지나는 지퍼. 비스듬하거나 주머니에 달린 것은 사진의 무늬로 둔다."""
    boxes = [part["box"] for part in parts if part["what"] == "zipper"]
    if not boxes:
        return None
    (left, top), (right, low) = max(boxes, key=lambda box: box[1][1] - box[0][1])
    neck, hem = spots.points["neck_middle"], spots.points["hem_middle"]
    body = spots.boxes.get("body", np.array([0, 0, 1, 1]))
    x = (left + right) / 2
    height, width = spots.photo.shape[:2]
    if (
        (low - top) * height < 3 * (right - left) * width
        or low - top < 0.25 * (hem[1] - neck[1])
        or abs(x - (neck[0] + hem[0]) / 2) > 0.12 * (body[2] - body[0])
    ):
        return None
    collar = spots.boxes.get("collar")
    zipper = {"line": _thousand([[x, top], [x, low]]), "coil": True}
    if told["collar"] == "stand" and collar is not None and top < collar[1] + 0.6 * (collar[3] - collar[1]):
        zipper["neck"] = True
    pulls = [part["box"] for part in parts if part["what"] == "zipper_pull"]
    pulls = [box for box in pulls if abs(box.mean(0)[0] - x) < 0.06]
    if pulls:
        middle = pulls[0].mean(0)[1]
        zipper |= {"pull": _corners(pulls[0]), "pullAt": "neck" if middle < (top + low) / 2 else "hem"}
    return zipper


def _buttons(parts, spots):
    """몸판의 동그란 단추들. 인형의 눈을 단추로 짚은 것과, 크기가 혼자 다른 것은 뺀다."""
    toys = [part["box"] for part in parts if part["what"] in ("toy", "patch", "ball")]
    shape = np.array(spots.photo.shape[1::-1], float)
    boxes = []
    for part in parts:
        box = part["box"]
        wide, tall = (box[1] - box[0]) * shape
        within = any((box.mean(0) > toy[0]).all() and (box.mean(0) < toy[1]).all() for toy in toys)
        if part["what"] == "button" and part["on"] == "body" and not within and 0.5 < wide / tall < 2:
            boxes.append(box)
    usual = np.median([np.prod(box[1] - box[0]) for box in boxes]) if boxes else 0
    return [_corners(box) for box in boxes if 0.35 < np.prod(box[1] - box[0]) / usual < 2.8]


def _frill(lace, spots):
    """목이나 밑단의 가장자리에 박은 짧은 주름"""
    neck, hem = spots.points["neck_middle"], spots.points["hem_middle"]
    edges = {"neck" if part["box"].mean(0)[1] < (neck[1] + hem[1]) / 2 else "hem" for part in lace}
    return {"photo": "back", "at": _thousand(lace[0]["box"].mean(0)), "edges": sorted(edges, reverse=True)}


def _corners(box):
    """[왼쪽 위, 오른쪽 아래]"""
    return _thousand(box)


def _thousand(points):
    return (np.array(points, float) * 1000).round(1).tolist()
