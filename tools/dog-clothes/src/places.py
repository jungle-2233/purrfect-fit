"""AI가 짚은 점과 네모로 옷감을 오릴 자리를 모두 정한다.

AI에게는 이름 있는 점 몇 개와 부품을 둘러싼 네모, 부품이 있는지 없는지만 묻는다.
가장자리의 선, 소매와 모자와 치마의 꼭짓점, 테두리 색을 잴 자리는 여기서 사진의 윤곽을 따라 계산한다.
"""

import cv2
import numpy as np

from cover import see_through
from doubt import check_faces
from landmarks import hanging_quad, trace_face, trace_side
from raised import raised_details
from settle import settle
from silhouette import GARMENT
from snap import Picture
from views import on_photo

# 배 쪽 사진에서 앞으로 접혀 내려온 소매. 사진 왼쪽 소매의 네모 안에서 꼭짓점이 오는 자리(가로, 세로)
FOLDED = ((0.15, 0.06), (0.06, 0.86), (0.82, 0.95), (0.95, 0.45))
FOLDED_EDGE = ((0.0, 0.2), (0.35, 0.0), (0.75, 0.1), (1.0, 0.45), (0.88, 1.0), (0.0, 0.9))
TRIM = 0.018  # 테두리 천의 색을 옷 끝에서 등 길이의 이만큼 안쪽에서 잰다
ON_BODY = 0.5  # 네모가 몸판에 이만큼 들어가야 몸판을 가린 것으로 본다


def fill(reading, photos):
    """점과 네모로 적힌 reading을 선과 꼭짓점으로 적힌 것(0~1000)으로 바꾼다.

    reading = { back, belly 또는 side: { points: { 이름: [x, y] }, boxes: [{ label, box }], raised: [{ what, on, box, fluffy }] }, details }
    자리는 square_view로 넓힌 사진에서 짚은 값이고, 네모는 [왼쪽, 위, 오른쪽, 아래]다. 이름은 백엔드의 prompts.py에 있다.
    """
    told = reading["details"]
    main = "back" if "back" in photos else "side"
    made, spots = {}, {}
    for side, photo in photos.items():
        spots[side] = Spots(photo, reading[side])
        told = settle(spots[side], told, side)
        made[side] = _side(spots[side], told) if side == "side" else _face(spots[side], told, side)
    check_faces(spots, made, told)
    return made | {"details": _details(told, spots, made, main)}


class Spots:
    """사진 한 장의 점과 네모(0~1)"""

    def __init__(self, photo, read):
        self.photo, self.picture = photo, Picture(photo)
        self.points = {name: on_photo(spot, photo) for name, spot in read["points"].items()}
        self.hem_said = float(self.points["hem_middle"][1])  # settle.py가 고치기 전의 밑단. doubt.py가 견준다
        self.every = [
            (part["label"], on_photo(box, photo).ravel())
            for part, box in zip(read["boxes"], _upright(read["boxes"], self.picture, photo))
        ]
        self.boxes = dict(reversed(self.every))  # 같은 이름이 여럿이면 먼저 적은 것
        self.raised = read.get("raised") or []  # 입체 부품. raised.py가 읽는다
        self.collar = self.belly = None  # 옆모습 사진에서 settle_side.py가 찾은 긴 목의 끝과 배의 선

    def within(self, name, spots):
        """네모 안의 자리들(0~1)을 사진의 자리로 바꾼다."""
        return _within(self.boxes[name], spots)


def _upright(parts, picture, photo):
    """AI가 가끔 네모의 가로와 세로를 뒤집어 답한다. 옷의 윤곽과 더 잘 맞는 쪽을 쓴다."""
    boxes = np.array([part["box"] for part in parts], float).reshape(-1, 2, 2)
    mine = [part["label"] in GARMENT for part in parts]
    if not any(mine):
        return boxes
    down, across = np.where(picture.deep > 0)
    size = picture.deep.shape[::-1]
    cloth = np.array([[across.min(), down.min()], [across.max(), down.max()]]) / size

    def miss(some):
        spots = np.array([on_photo(box, photo) for box in some[mine]])
        return np.abs(np.array([spots[:, 0].min(0), spots[:, 1].max(0)]) - cloth).sum()

    turned = boxes[:, :, ::-1]
    return turned if miss(boxes) > 0.3 and miss(turned) < 0.5 * miss(boxes) else boxes


def _face(spots, told, side):
    seamed = side == "back" and (told["skirt"] != "none" or told["legs"])
    gaps = see_through(spots.photo) if told["strappy"] else None
    lines = trace_face(spots.picture, spots.points, seamed, gaps)
    body = np.vstack([lines["neck"], lines["right"], lines["hem"][::-1], lines["left"][::-1]])
    sleeve = None
    if told["sleeves"]:
        ends = [spots.points.get(f"sleeve_left_{end}") for end in ("top", "bottom")]
        if side == "belly" and _covers(body, spots.boxes.get("sleeve_left")):
            sleeve = spots.within("sleeve_left", FOLDED)
        elif ends[0] is not None and ends[1] is not None:
            sleeve = hanging_quad(spots.picture, *ends, (-1, 0))
    read = {name: _thousand(line) for name, line in lines.items()}
    return read | {
        "sleeve": None if sleeve is None else _thousand(sleeve),
        "covers": _covered(spots, body, told, side),
    }


def _within(box, spots):
    left, top, right, low = box
    return [[left + x * (right - left), top + y * (low - top)] for x, y in spots]


def _covered(spots, body, told, side):
    """몸판을 가린 것들의 테두리"""
    around = np.linspace(0, 2 * np.pi, 16, endpoint=False)
    oval = 0.5 + 0.55 * np.stack([np.cos(around), np.sin(around)], 1)  # 네모가 조금 어긋나도 구멍이 남지 않게
    square = np.array([[0, 0], [1, 0], [1, 1], [0, 1]], float)
    shapes = {
        "armhole_left": ("armhole", oval),
        "armhole_right": ("armhole", oval),
        "strap": ("strap", square),
        "patch": ("label", square),
        "button": ("button", square),
        "drawn": ("other", square),
        "ear": ("hood", oval),
    }
    if side == "belly" and told["sleeves"]:
        edge = np.array(FOLDED_EDGE)
        shapes["sleeve_left"] = "sleeve", edge
        shapes["sleeve_right"] = "sleeve", edge * [-1, 1] + [1, 0]
    if side == "back" and told["hood"] == "down":
        shapes["hood"] = "hood", np.vstack([square[:2], np.clip(oval[:9], 0, 1)])
    return [
        {"what": shapes[name][0], "outline": _thousand(_within(box, shapes[name][1]))}
        for name, box in spots.every
        if name in shapes and _covers(body, box)
    ]


def _side(spots, told):
    """옆모습 사진. 목 쪽이 어느 쪽인지는 점의 자리로 안다."""
    worn = told["worn"]
    lines = trace_side(spots.picture, spots.points, worn)
    if spots.belly is not None:
        lines["belly"] = spots.belly
    ahead = 1 if lines["neck"][:, 0].mean() > lines["hem"][:, 0].mean() else -1  # 머리가 있는 쪽
    sleeve, covers = None, []
    box = next((spots.boxes[name] for name in ("sleeve_left", "sleeve_right") if name in spots.boxes), None)
    front, rear = spots.points.get("sleeve_front"), spots.points.get("sleeve_rear")
    if told["sleeves"] and box is not None:
        near, far = (box[2], box[0]) if ahead > 0 else (box[0], box[2])
        top = box[1] + 0.12 * (box[3] - box[1])
        front = np.array([near, top]) if front is None else front
        rear = np.array([far, top]) if rear is None else rear
        sleeve = [front, [near, box[3]], [far, box[3]], rear]
        covers.append({"what": "sleeve", "outline": _thousand(sleeve)})
    covers += [
        {"what": "label", "outline": _thousand(_within(box, ((0, 0), (1, 0), (1, 1), (0, 1))))}
        for name, box in spots.every
        if name == "patch"
    ]
    hole = next(
        (spots.boxes[name] for name in ("armhole_left", "armhole_right") if name in spots.boxes), None
    )
    arm = (
        None if hole is None or sleeve else _thousand([[(hole[0] + hole[2]) / 2, (hole[1] + hole[3]) / 2]])[0]
    )
    return {name: _thousand(line) for name, line in lines.items()} | {
        "facing": "right" if ahead > 0 else "left",
        "worn": worn,
        "collar": None if spots.collar is None else _thousand(spots.collar),
        "arm": arm,
        "sleeve": None if sleeve is None else _thousand(sleeve),
        "covers": covers,
    }


def _details(told, spots, made, main):
    names = ("kind", "sleeves", "legs", "strappy", "quilt", "fluffy", "thickMm")
    front = spots[main]
    box, point = front.boxes.get, front.points.get
    details = {name: told[name] for name in names}
    details |= dict.fromkeys(("collarSeam", "hood", "lapel", "skirt", "leg", "ring", "inside"))
    if told["collar"] == "stand" and main == "back" and box("collar") is not None:
        details["collarSeam"] = _thousand(front.within("collar", ((0, 0.75), (0.5, 0.97), (1, 0.75))))
    if told["collar"] in ("flat", "pointed") and box("collar") is not None:
        details["lapel"] = {
            "at": _thousand(front.within("collar", [(0.5, 0.85)]))[0],
            "fluffy": told["collarFluffy"],
            "pointed": told["collar"] == "pointed",
            "quad": _thousand(front.within("collar", ((0.2, 0.92), (0.2, 0.6), (0.8, 0.6), (0.8, 0.92)))),
        }
    if told["hood"] != "none":
        details["hood"] = _hood(told, front, main)
    if told["skirt"] != "none" and (quad := _skirt(front, main)):
        details["skirt"] = {"quad": quad, "tulle": told["skirt"] == "tulle"}
    if told["legs"]:
        details["leg"] = _leg(front, main)
    if point("ring") is not None:
        details["ring"] = _thousand([point("ring")])[0]
    if (at := _lining(spots, main)) is not None:
        details["inside"] = {"at": at, "fluffy": told["insideFluffy"]}
    details["edges"] = [
        edge for trim in told["trims"] if (edge := _trim(trim, spots, made, main, bool(told["legs"])))
    ]
    raised = raised_details(spots, told)
    if details["hood"] and "earBox" in raised:
        details["hood"]["earBox"] = raised.pop("earBox")
    return details | raised


def _hood(told, front, main):
    box, quad = front.boxes.get("hood"), None
    if told["hood"] == "up" and main == "back":
        ends = front.points["neck_left"], front.points["neck_right"]
        quad = hanging_quad(front.picture, *ends, (0, -1))
        if quad is None and box is not None:
            quad = [ends[0], box[[0, 1]], box[[2, 1]], ends[1]]
    elif told["hood"] == "up" and box is not None:
        quad = [box[[0, 3]], box[[0, 1]], box[[2, 1]], box[[2, 3]]]
    rim = told["hoodFurRim"] and box is not None
    return {
        "laid": told["hood"],
        "quad": None if quad is None else _thousand(quad),
        "furRim": _thousand(front.within("hood", [(0.5, 0.04 if told["hood"] == "up" else 0.95)]))[0]
        if rim
        else None,
        "fluffy": told["hoodFluffy"],
        "ears": told["hoodEars"],
    }


def _skirt(front, main):
    names = ("hem_left", "hem_right") if main == "back" else ("hem_top", "hem_bottom")
    ends = [front.points[name] for name in names]
    way = (0, 1) if main == "back" else _tailward(front)
    quad = hanging_quad(front.picture, *ends, way)
    if quad is None and "skirt" in front.boxes:
        left, _, right, low = front.boxes["skirt"]
        quad = [ends[0], [left, low], [right, low], ends[1]] if main == "back" else None
    return None if quad is None else _thousand(quad)


def _leg(front, main):
    if main == "side":
        quad = hanging_quad(
            front.picture, front.points["hem_bottom"], front.points["hem_top"], _tailward(front)
        )
        return None if quad is None else _thousand(quad)
    if "leg_left" not in front.boxes:
        return None
    return _thousand(front.within("leg_left", ((0.96, 0.08), (0.06, 0.08), (0.06, 0.92), (0.96, 0.92))))


def _tailward(front):
    """옆모습 사진에서 꼬리 쪽 방향"""
    way = front.points["hem_middle"] - front.points["neck_middle"]
    return way / max(1e-6, float(np.hypot(*way)))


def _lining(spots, main):
    """안쪽 면이 보이는 자리의 한 점. 배 쪽 밑단과 옷의 맨 아래 사이다."""
    if "belly" not in spots:
        return None
    belly = spots["belly"]
    if "inside" in belly.boxes:
        return _thousand(belly.within("inside", [(0.5, 0.55)]))[0]
    top = belly.points.get("hem_middle")
    low = belly.boxes["body"][3] if "body" in belly.boxes else None
    return (
        None
        if top is None or low is None or low - top[1] < 0.08
        else _thousand([[top[0], (top[1] + low) / 2]])[0]
    )


def _trim(trim, spots, made, main, has_legs):
    """다른 천으로 두른 테두리의 색을 잴 자리"""
    where, side = trim["where"], main
    front = spots[main]
    if where == "arm":
        side = "belly" if "belly" in spots and "armhole_left" in spots["belly"].boxes else main
        if "armhole_left" not in spots[side].boxes:
            return None
        at = spots[side].within("armhole_left", [(0.04, 0.5)])[0]
    elif where == "cuff":
        side = next((side for side in ("belly", main) if side in made and made[side].get("sleeve")), None)
        if side is None:
            return None
        seam, cuff, rear, armpit = np.array(made[side]["sleeve"]) / 1000
        at = 0.92 * (cuff + rear) / 2 + 0.08 * (seam + armpit) / 2
    elif main == "side":
        return None
    else:
        if where == "hem" and has_legs and "belly" in spots:  # 올인원의 밑단은 배 쪽에서 보인다
            side, front = "belly", spots["belly"]
        neck, hem = front.points["neck_middle"], front.points["hem_middle"]
        start, way = (neck, hem - neck) if where == "neck" else (hem, neck - hem)
        at = start + TRIM * way
    return {"where": where, "photo": side, "at": _thousand([at])[0], "knit": trim["knit"]}


def _covers(body, box):
    """네모의 넓이 가운데 몸판에 든 몫이 ON_BODY를 넘는지"""
    if box is None:
        return False
    left, top, right, low = box
    corners = np.float32([[left, top], [right, top], [right, low], [left, low]])
    size = 400
    masks = [
        cv2.fillPoly(np.zeros((size, size), np.uint8), [np.int32(shape * size)], 1)
        for shape in (body, corners)
    ]
    return bool((masks[0] & masks[1]).sum() > ON_BODY * max(1, masks[1].sum()))


def _thousand(points):
    return (np.array(points, float) * 1000).round(1).tolist()
