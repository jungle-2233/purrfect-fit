"""AI가 짚은 점(0~1000)을 사진에 맞춰 옷판의 네 가장자리(0~1)로 바꾼다."""

import cv2
import numpy as np

from snap import EDGES, Picture, resample

COUNTS = {"neck": 9, "left": 12, "right": 12, "hem": 13}  # 가장자리마다 남길 점의 수
SHORT = 0.12  # 등판의 밑단이 옷의 맨 아래에서 이보다 많이 떨어졌으면(등 길이의 비율) 잘못 짚은 것으로 본다


def read_faces(photos, reading):
    """photos = { back, belly }, reading = AI가 읽은 값. 돌려주는 값: 사진마다 { neck, left, right, hem, neckSeam, holes, marks, … }"""
    details, faces, pictures = reading["details"], {}, {}
    for side, photo in photos.items():
        picture = pictures[side] = Picture(photo)
        faces[side] = _read_face(picture, reading[side], details, side)
    if details.get("collarSeam"):
        _split_collar(faces, pictures, to_unit(details["collarSeam"]))
    return faces


def _read_face(picture, read, details, side):
    lines = {name: to_unit(read[name]) for name in EDGES}
    if side == "belly" and read.get("inside"):
        lines["hem"] = _above_inside(lines["hem"], to_unit(read["inside"]))
    lines["left"][0], lines["right"][0] = lines["neck"][0], lines["neck"][-1]
    lines["left"][-1], lines["right"][-1] = lines["hem"][0], lines["hem"][-1]
    if side == "back" and not details.get("legs") and not details.get("skirt"):
        lines = _reach_hem(picture, lines)
    snapped = picture.fit_face(lines)
    face = {
        name: (resample(snapped[name] * picture.size, COUNTS[name]) / picture.size).round(4).tolist()
        for name in EDGES
    }
    if side == "belly":
        face["flat"] = True
        if details.get("plainBelly"):
            face["plain"] = True
    if details.get("strappy"):
        face["bare"] = True
    for cover in read.get("covers") or []:
        spot = to_unit(cover["outline"])
        if not 2e-4 < cv2.contourArea(np.float32(spot)) < 0.45:
            continue
        name = "marks" if cover["what"] in ("button", "label") else "holes"
        spot = picture.fit_spot(spot) if cover["what"] in ("sleeve", "armhole") else spot
        face.setdefault(name, []).append(spot.round(4).tolist())
    return face


def _above_inside(hem, inside):
    """배 쪽 사진에서 옷 전체의 맨 아래를 밑단으로 짚었으면, 안쪽 면이 보이는 자리의 위쪽 가장자리로 바꾼다."""
    if hem[:, 1].mean() < inside[:, 1].mean():
        return hem
    first, last = sorted((int(inside[:, 0].argmin()), int(inside[:, 0].argmax())))
    ways = [inside[first : last + 1], np.vstack([inside[last:], inside[: first + 1]])]
    upper = min(ways, key=lambda way: way[:, 1].mean())
    return upper[np.argsort(upper[:, 0])]


def _reach_hem(picture, lines):
    """등 쪽 사진에서 밑단을 옷의 맨 아래보다 훨씬 위나 밑에 짚었으면, 옷판을 위아래로 늘이거나 줄여 맞춘다."""
    neck, hem = resample(lines["neck"], 101)[50], resample(lines["hem"], 101)[50]
    scale = picture.size * picture.scale
    middle = (neck + hem) / 2 * scale
    half = 0.15 * np.ptp(np.vstack([lines["left"], lines["right"]])[:, 0]) * scale[0]
    band = picture.deep[:, int(max(0, middle[0] - half)) : int(middle[0] + half) + 1] > 0
    rows = np.flatnonzero(band.mean(1) > 0.5)
    tall = hem[1] - neck[1]
    if not len(rows) or tall <= 0:
        return lines
    low = rows[-1] / scale[1]
    if not SHORT * tall < abs(low - hem[1]) < 0.4 * tall:
        return lines
    grow = (low - neck[1]) / tall
    return {
        name: np.stack([line[:, 0], neck[1] + (line[:, 1] - neck[1]) * grow], 1)
        for name, line in lines.items()
    }


def _split_collar(faces, pictures, seam):
    """세운 목을 몸판에서 나눈다. 배 쪽은 등 쪽에서 잰 목의 높이를 옷 폭에 견줘 옮긴다."""
    back, size = faces["back"], pictures["back"].size
    left, right = np.array(back["left"]), np.array(back["right"])
    ends = [nearest(line, spot, size) for line, spot in ((left, seam[0]), (right, seam[2]))]
    wide = np.hypot(*((left[5] - right[5]) * size))
    deep = sum(np.hypot(*((end - line[0]) * size)) for end, line in zip(ends, (left, right))) / 2 / wide
    if not 0.02 < deep < 0.45 or seam[1][1] <= back["neck"][4][1]:
        return
    sag = lambda end: (end + seam[1]) / 2 + [0, 0.15 * (seam[1][1] - end[1])]
    back["neckSeam"] = np.round([ends[0], sag(ends[0]), seam[1], sag(ends[1]), ends[1]], 4).tolist()
    back["left"], back["right"] = cut_below(left, ends[0]), cut_below(right, ends[1])
    if "belly" in faces:
        belly, size = faces["belly"], pictures["belly"].size
        left, right, neck = [np.array(belly[name]) for name in ("left", "right", "neck")]
        far = deep * np.hypot(*((left[5] - right[5]) * size))
        ends = [_down(line, far, size) for line in (left, right)]
        fall = (ends[0] + ends[1]) / 2 - (neck[0] + neck[-1]) / 2
        belly["neckSeam"] = np.round([ends[0], *(neck[[2, 4, 6]] + fall), ends[1]], 4).tolist()
        belly["left"], belly["right"] = cut_below(left, ends[0]), cut_below(right, ends[1])


def to_unit(points):
    return np.array(points, float) / 1000


def nearest(line, spot, size):
    fine = resample(line * size, 80) / size
    return fine[np.hypot(*((fine - spot) * size).T).argmin()]


def _down(line, far, size):
    """옆선을 따라 내려가 목 끝에서 far(px) 떨어진 자리"""
    fine = resample(line * size, 200)
    return fine[np.argmax(np.hypot(*(fine - fine[0]).T) >= far)] / size


def cut_below(line, spot):
    """옆선에서 spot보다 아래만 남긴다."""
    at = int(np.hypot(*(line - spot).T).argmin())
    return np.round([spot, *(line[at + 1 :] if at + 1 < len(line) else line[-1:])], 4).tolist()
