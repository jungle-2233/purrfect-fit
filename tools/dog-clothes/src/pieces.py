"""사진에 납작하게 찍힌 입체 장식(날개, 방울, 동물 얼굴 가방)과 지퍼를 3D 부품의 값으로 바꾼다.

읽은 값(reading["details"])에 있을 때만 쓴다. 자리는 모두 그 사진의 0~1000이다.
- plush: 솜이 든 조각마다 { photo, outline 테두리, at 옷에 붙은 자리, thickMm(또는 thickShare 짧은 쪽의 몇 배), standDeg 옷에서 일어선 각도(0 = 얹힘),
  fur 겉의 털, details 위에 한 번 더 얹은 것(코, 와펜)들 } 또는 방울 { photo, box [왼쪽 위, 오른쪽 아래], stalkCm, leanDeg }.
  mirror면 사진에서 가려진 짝(뿔의 반대쪽)이라 좌우를 뒤집어 만든다. on "hood"면 모자에 달린다.
  모자에서의 자리는 등 쪽 사진에서 재고, 다른 사진에서 읽은 것은 atHood [옆 -1~1, 목솔기 0 ~ 얼굴 둘레 1]로 적는다
- zipper: { photo, line 지퍼를 따라 위에서 아래로 찍은 점들, pull 손잡이의 네모 [왼쪽 위, 오른쪽 아래],
  pullAt "neck" | "hem" 손잡이가 있는 끝, neck 세운 목의 끝까지 가는지, coil 이가 실처럼 가는지 }
- strips: 옷 위에 놓인 끈마다 { photo, line, wideCm, thickMm, wave [물결의 높이, 한 물결의 길이] cm }
- snaps: 동그란 단추 { photo, boxes 단추마다의 네모 } 또는 사람이 적은 자리 { on, atShare, widthCm, color }
- frill: 가장자리에 박은 짧은 주름 천 { photo, at 색을 볼 자리, edges ["neck", "hem"], lengthCm }
화면에서는 frontend/src/components/dog-3d/clothes의 plush.js와 hardware.js가 그린다.
"""

import cv2
import numpy as np

from two_sides import seat

KEEP = ("thickMm", "standDeg", "fur", "hard", "stalkCm", "leanDeg")  # 읽은 값을 그대로 옮기는 것
# 등 쪽 사진에서 모자의 맨 위가 목솔기 0 ~ 얼굴 둘레 1 가운데 오는 자리(그 앞은 접혀서 안 보인다)와,
# 모자의 옆 끝이 정수리 0 ~ 턱 밑 1 가운데 오는 자리
HOOD_TOP = 0.78
HOOD_WIDE = 0.4
ZIPPER_WIDE = 14  # 사진에서 지퍼의 띠를 지울 폭의 절반(사진의 폭 = 1000)
GROWN = 1.2
FALL_BACK = "#8d8d8d"


def hide_pieces(reading):
    """조각과 단추, 지퍼를 가린 것으로 적는다. 밑의 무늬에 같은 그림이 남으면 두 번 보인다."""
    details = reading["details"]
    outlines = [
        (one["photo"], _grown(one) if "outline" in one else _corners(one["box"]))
        for one in details.get("plush") or []
    ]
    if zipper := details.get("zipper"):
        # 3D 지퍼는 등과 배의 한가운데를 지나서, 사진의 지퍼와 조금 어긋나면 옆에 그림이 남는다
        beside = np.array([ZIPPER_WIDE, 0])
        line = np.array(zipper["line"], float)
        outlines.append((zipper["photo"], np.vstack([line - beside, (line + beside)[::-1]]).tolist()))
        if zipper.get("pull"):
            outlines.append((zipper["photo"], _corners(zipper["pull"])))
    snaps = details.get("snaps") or {}
    outlines += [(snaps["photo"], _corners(_wider(box))) for box in snaps.get("boxes") or []]
    if not outlines and not (details.get("hood") or {}).get("earBoxes"):
        return reading
    reading = dict(reading)
    for side, outline in outlines:
        if side in reading:
            covers = [*(reading[side].get("covers") or []), {"what": "other", "outline": outline}]
            reading[side] = reading[side] | {"covers": covers}
    folded = [
        spot
        for one in reading.get("back", {}).get("covers") or []
        if one["what"] == "hood"
        for spot in one["outline"]
    ]
    hood = (details.get("hood") or {}).get("quad") or folded or [[0, 0], [1000, 400]]
    reading["details"] = details | {
        "hood_box": [[f(spot[k] for spot in hood) for k in (0, 1)] for f in (min, max)]
    }
    return reading


def cut_pieces(details, photos):
    """조각마다 앞면에 쓸 그림을 사진에서 떼는 자리. 테두리를 감싼 네모이다"""
    cuts = {}
    for number, one in enumerate(details.get("plush") or []):
        if "outline" in one and one["photo"] in photos:
            quad = _corners(_box(one["outline"]), 1000)
            cuts[f"plush{number}"] = {
                "photo": one["photo"],
                "quad": quad[::-1] if one.get("mirror") else quad,
            }
    return cuts


def bare_hood(photo, details):
    """모자의 옷감에 찍힌 장식을 바로 옆의 옷감으로 덮은 사진"""
    size = np.array(photo.shape[1::-1]) / 1000
    outlines = [
        np.array(one.get("outline") or _corners(one["box"])) * size
        for one in details.get("plush") or []
        if one.get("on") == "hood" and one["photo"] == "back"
    ]
    outlines += [_oval((np.array(box) * size).ravel()) for box in (details.get("hood") or {}).get("earBoxes") or []]
    spots = []
    for outline in outlines:
        spot = np.zeros(photo.shape[:2], np.uint8)
        cv2.fillPoly(spot, [np.int32(outline)], 1)
        spots.append(cv2.dilate(spot, np.ones((2 * round(size[0] * 6) + 1,) * 2, np.uint8)))
    if not spots:
        return photo
    every = np.max(spots, 0)
    left, right = (f(x for x, _ in details["hood_box"]) * size[0] for f in (min, max))
    done = photo.astype("f4")
    for spot in spots:
        rows, columns = np.nonzero(spot)
        wide = int(columns.max() - columns.min()) + 1

        def fit(way, columns=columns, rows=rows):
            """옆으로 옮겨 읽은 자리가 모자 안이고 다른 장식에 안 겹치는 몫"""
            beside = columns + way
            inside = (beside > left) & (beside < right - 1)
            return (inside & (every[rows, np.clip(beside, 0, photo.shape[1] - 1)] == 0)).mean()

        way = max((side * round(wide * far) for far in (1.1, 1.6, 2.2, 3) for side in (1, -1)), key=fit)
        moved = np.roll(photo, -way, 1).astype("f4")
        soft = cv2.GaussianBlur(spot.astype("f4"), (0, 0), max(1, size[0] * 2))[..., None]
        share = np.where(spot[..., None] > 0, np.maximum(soft, 0.85), soft)
        done = done * (1 - share) + moved * share
    return done.astype(np.uint8)


def place_pieces(details, faces, photos, cm_of):
    """부품에 적을 값 { plush, zipper }와 모자에 다는 조각들. cm_of(사진 이름) = 사진의 1px이 몇 cm인지"""
    body, hood = [], []
    for number, one in enumerate(details.get("plush") or []):
        side = one["photo"]
        on_hood = one.get("on") == "hood"
        # 옆모습 사진 한 장으로 만든 옷의 몸판에는 아직 못 단다
        if side not in photos or (side == "side" and not on_hood):
            continue
        photo, cm = photos[side], cm_of(side)
        size = np.array(photo.shape[1::-1]) / 1000
        part = {name: one[name] for name in KEEP if one.get(name) is not None}
        if "box" in one:
            left, top, right, low = (np.array(one["box"], float) * size).ravel()
            part |= {
                "ballCm": round(float(min(right - left, low - top) * cm), 1),
                "color": _color(photo, _oval((left, top, right, low))),
            }
            spot = [(left + right) / 2, (top + low) / 2]
        else:
            outline, spot = np.array(one["outline"]) * size, np.array(one["at"]) * size
            part |= {
                "outline": _in_cm(outline, spot, cm * np.array([-1 if one.get("mirror") else 1, 1])),
                "cut": f"plush{number}",
                "color": _color(photo, outline),
            }
            if "thickShare" in one:
                short = np.ptp(np.array(part["outline"]), 0).min()  # cm
                part["thickMm"] = round(float(np.clip(10 * one["thickShare"] * short, 2, 35)), 1)
            if one.get("details"):
                part["details"] = [_upon(top, photo, size, spot, cm) for top in one["details"]]
        if on_hood:
            hood.append({"at": one.get("atHood") or _on_hood(spot / size, details["hood_box"])} | part)
        else:
            body.append({"at": _on_cloth(faces[side], photo, spot, side)} | part)
    made = {
        "plush": body,
        "zipper": _zipper(details.get("zipper"), faces, photos, cm_of),
        "raised": [
            _strip(one, faces, photos, cm_of) for one in details.get("strips") or [] if one["photo"] in faces
        ],
        "buttons": _buttons(details.get("snaps"), faces, photos, cm_of),
        "frill": _frill(details.get("frill"), photos),
    }
    return {name: part for name, part in made.items() if part}, hood


def _upon(one, photo, size, middle, cm):
    outline = np.array(one["outline"]) * size
    part = {name: one[name] for name in (*KEEP, "color") if one.get(name) is not None}
    return part | {"outline": _in_cm(outline, middle, cm)}


def _zipper(zipper, faces, photos, cm_of):
    if not zipper or zipper["photo"] not in photos or zipper["photo"] == "side":
        return None
    side = zipper["photo"]
    photo, size = photos[side], np.array(photos[side].shape[1::-1]) / 1000
    line = np.array(zipper["line"], float) * size
    ends = [_on_cloth(faces[side], photo, spot, side)[1] for spot in (line[0], line[-1])]
    beside = round(max(2, photo.shape[1] * 0.006))
    strip = np.vstack([line - [beside, 0], (line + [beside, 0])[::-1]])
    part = {
        "on": "belly" if side == "belly" else "back",
        "fromShare": round(max(0.0, ends[0]), 3),
        "toShare": round(min(1.0, ends[1]), 3),
        "tapeColor": _color(photo, strip),
        "pullAt": zipper.get("pullAt", "neck"),
    }
    if zipper.get("neck"):
        part["neck"] = True
    if zipper.get("pull"):
        low, high = np.array(zipper["pull"]) * size * cm_of(side)
        part["pullCm"] = np.clip(high - low, 0.3, 4).round(1).tolist()
    if zipper.get("coil"):  # 이가 실처럼 가는 지퍼. 이의 색이 띠의 색과 같다
        part |= {"metalColor": part["tapeColor"], "pullColor": "#d3d1cc", "toothMm": 1.5}
    return part


def _strip(one, faces, photos, cm_of):
    """옷 위에 놓인 끈. wave = 물결 끈이면 [물결의 높이, 한 물결의 길이](cm)"""
    side = one["photo"]
    photo, cm = photos[side], cm_of(side)
    line = np.array(one["line"], float) * np.array(photo.shape[1::-1]) / 1000
    wide = one.get("wideCm", 0.6)
    color = _color(photo, np.vstack([line, line[::-1] + [wide / cm, 0]]))
    if one.get("wave"):
        high, long = one["wave"]
        far = np.r_[0, np.cumsum(np.hypot(*np.diff(line, axis=0).T))]
        steps = np.linspace(0, far[-1], max(5, round(far[-1] * cm / long * 6)))
        way = np.gradient(np.stack([np.interp(steps, far, line[:, k]) for k in (0, 1)], 1), axis=0)
        aside = way[:, ::-1] * [-1, 1] / np.linalg.norm(way, axis=1, keepdims=True)
        line = np.stack([np.interp(steps, far, line[:, k]) for k in (0, 1)], 1)
        line = line + aside * (np.sin(steps * cm / long * 2 * np.pi) * high / 2 / cm)[:, None]
    path = [_on_cloth(faces[side], photo, spot, side) for spot in line]
    return {
        "path": path,
        "shape": "cord",
        "wideCm": wide,
        "thickMm": one.get("thickMm", 3),
        "color": one.get("color", color),
    }


def _buttons(snaps, faces, photos, cm_of):
    """동그란 단추. 사진에서 짚은 네모들(boxes)이거나, 단추가 안 찍힌 사진이면 사람이 적은 자리(atShare)이다"""
    if not snaps:
        return None
    if "atShare" in snaps:
        return snaps
    side = snaps["photo"]
    if side not in ("back", "belly") or side not in photos:
        return None
    photo, cm = photos[side], cm_of(side)
    boxes = np.array(snaps["boxes"], float) * np.array(photo.shape[1::-1]) / 1000
    middle = np.array(faces[side]["left"][0]) + np.array(faces[side]["right"][0])
    spots = [box.mean(0) for box in boxes]
    across = [round(float(spot[0] - middle[0] / 2 * photo.shape[1]) * cm, 1) for spot in spots]
    down = [_on_cloth(faces[side], photo, spot, side)[1] for spot in spots]
    part = {
        "widthCm": round(float(np.clip(np.mean(boxes[:, 1] - boxes[:, 0]) * cm, 0.6, 3)), 1),
        "color": _color(photo, _oval(boxes[0].ravel())),
    }
    return part | {"on": side, "atShare": [[x, y] for x, y in zip(across, down)]}


def _frill(frill, photos):
    if not frill or frill["photo"] not in photos:
        return None
    photo = photos[frill["photo"]]
    size, half = np.array(photo.shape[1::-1]), photo.shape[1] * 0.01
    spot = np.array(frill["at"]) / 1000 * size
    color = _color(photo, _oval((*(spot - half), *(spot + half))))
    return {"edges": frill["edges"], "lengthCm": frill.get("lengthCm", 1.6), "color": color}


def ear_cm(box, photo, cm):
    """사진에서 귀를 감싼 네모로 잰 귀의 크기"""
    size = np.diff(np.array(box, float), axis=0)[0] * photo.shape[1::-1] / 1000
    return round(float(np.clip(size.mean() * cm, 2, 9)), 1)


def _on_cloth(face, photo, spot, side):
    """사진의 점이 옷 겉면에서 오는 자리 [왼쪽 배 가운데 -1 ~ 등 가운데 0 ~ 오른쪽 배 가운데 1, 목솔기 0 ~ 밑단 1]"""
    across, down = seat(face, photo, [np.array(spot, float)])[0]
    turn = across - 0.5 if side == "back" else across - 1.5 if across > 0.5 else across + 0.5
    return [round(float(turn), 3), round(float(down), 3)]


def _on_hood(spot, box):
    """등 쪽 사진의 점이 쓴 모자에서 오는 자리 [정수리 0 ~ 턱 밑 ±1, 목솔기 0 ~ 얼굴 둘레 1]"""
    (left, top), (right, low) = box
    across = (2 * spot[0] - left - right) / max(1, right - left)
    up = (low - spot[1]) / max(1, low - top)
    return [
        round(float(np.clip(across, -1, 1)) * HOOD_WIDE, 3),
        round(float(np.clip(up, 0.05, 1)) * HOOD_TOP, 3),
    ]


def low_hood(hood, pieces, back_cm):
    """등에 단 장식을 가리지 않게, 넘긴 모자의 깊이를 가장 위에 있는 장식의 위 끝에 맞춘다"""
    tops = [
        one["at"][1] + min(y for _, y in one["outline"]) / back_cm
        for one in pieces
        if "outline" in one and abs(one["at"][0]) < 0.5
    ]
    if hood.get("worn") or not tops:
        return hood
    room = max(0.22, (min(tops) - 0.1) / 0.7)  # 모자는 깊이의 0.7배만큼 등에 놓인다(hood.js)
    return hood | {"deep": round(min(hood.get("deep", 0.36), room), 3)}


def _grown(one):
    """저절로 오려 낸 테두리(thickShare가 있는 것)는 조금 안쪽을 지나기도 해서 넓혀 지운다"""
    if "thickShare" not in one:
        return one["outline"]
    outline = np.array(one["outline"], float)
    middle = (outline.min(0) + outline.max(0)) / 2
    return (middle + (outline - middle) * GROWN).tolist()


def _wider(box):
    (left, top), (right, low) = box
    x, y = (right - left) * 0.2, (low - top) * 0.2
    return [left - x, top - y], [right + x, low + y]


def _in_cm(outline, middle, cm):
    return ((outline - middle) * cm).round(2).tolist()


def _box(outline):
    outline = np.array(outline, float)
    return outline.min(0), outline.max(0)


def _corners(box, whole=1):
    """네모의 왼쪽 위, 왼쪽 아래, 오른쪽 아래, 오른쪽 위"""
    (left, top), (right, low) = (np.array(box, float) / whole).tolist()
    return [[left, top], [left, low], [right, low], [right, top]]


def _oval(box):
    left, top, right, low = box
    around = np.linspace(0, 2 * np.pi, 16, endpoint=False)
    middle, half = np.array([left + right, top + low]) / 2, np.array([right - left, low - top]) / 2
    return middle + half * np.stack([np.cos(around), np.sin(around)], 1)


def _color(photo, outline):
    """테두리의 가운데 쪽 색"""
    middle = outline.mean(0)
    spot = np.zeros(photo.shape[:2], np.uint8)
    cv2.fillPoly(spot, [np.int32(middle + (outline - middle) * 0.8)], 1)
    ink = photo[spot > 0]
    if not len(ink):
        return FALL_BACK
    blue, green, red = (int(value) for value in np.median(ink, 0))
    return f"#{red:02x}{green:02x}{blue:02x}"
