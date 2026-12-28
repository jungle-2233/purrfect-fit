"""옆모습 사진(옆으로 눕힌 옷이나 강아지가 입은 모습)을 몸통 옷의 겉면에 감는 무늬 그림으로 만든다.

옷의 네 가장자리(목, 등, 밑단, 배) 안을 목 → 밑단, 등 → 배의 두 비율로 나눠 읽는다.
화면 코드(tube.js)도 겉면을 같은 비율로 나누므로, 이은 자리와 무늬가 실제 상품과 같은 곳에 온다.
사진에 안 보이는 반대쪽 몸은 보이는 쪽을 뒤집어 쓴다.
"""

import cv2
import numpy as np
from scipy.ndimage import distance_transform_edt

from cover import PLAIN, cloth_like, fold_over
from cutout import cut
from outline import cut_below, nearest, to_unit
from snap import Picture, resample
from surface import EDGE, HEIGHT, WIDTH, along, inside, length, read

SLIP = 0.008  # 짚은 자리가 어긋날 수 있는 정도(사진 폭의 비율)
LONG = (
    0.52,
    0.72,
)  # 사이즈표에 등 길이가 없을 때 가슴둘레의 몇 배로 볼지. 모은 사이즈표 248줄의 가운데 값은 0.63이다
STEEP = 0.42  # 등과 배의 가운데에서 사진이 이보다 눌려 보이면 무늬를 읽지 않는다. 1 = 똑바로 본 자리
COUNTS = {"neck": 7, "back": 12, "belly": 12, "hem": 9}


def read_side(photo, read_by_ai):
    """AI가 짚은 점(0~1000)을 0~1로 바꾼다. 배경이 깨끗한 사진이면 옷의 가장자리에 맞춘다."""
    line = {name: to_unit(read_by_ai[name]) for name in COUNTS}
    seam, collar = line["neck"], read_by_ai.get("collar")
    if collar:  # 세운 목까지 한 윤곽으로 보고 맞춘 뒤 솔기에서 나눈다
        line["neck"] = to_unit(collar)
        line["back"] = np.vstack([line["neck"][:1], line["back"]])
        line["belly"] = np.vstack([line["neck"][-1:], line["belly"]])
    line["back"][0], line["belly"][0] = line["neck"][0], line["neck"][-1]
    line["back"][-1], line["belly"][-1] = line["hem"][0], line["hem"][-1]
    size = np.array(photo.shape[1::-1], float)
    if not read_by_ai["worn"]:
        face = {"neck": line["neck"], "left": line["back"], "right": line["belly"], "hem": line["hem"]}
        face = Picture(photo).fit_face(face)
        line = {"neck": face["neck"], "back": face["left"], "belly": face["right"], "hem": face["hem"]}
    face = {
        name: (resample(line[name] * size, count) / size).round(4).tolist() for name, count in COUNTS.items()
    }
    if collar:
        ends = [nearest(np.array(face[name]), seam[at], size) for name, at in (("back", 0), ("belly", -1))]
        face["back"], face["belly"] = [
            cut_below(np.array(face[name]), end) for name, end in zip(("back", "belly"), ends)
        ]
        face["neckSeam"] = np.vstack([ends[0], seam[1:-1], ends[1]]).round(4).tolist()
    for cover in read_by_ai.get("covers") or []:
        name = "marks" if cover["what"] == "label" else "holes"
        if cover["what"] != "button":  # 단추는 무늬로 그대로 둔다
            face.setdefault(name, []).append(to_unit(cover["outline"]).tolist())
    if read_by_ai.get("sleeve"):  # 앞다리 구멍은 소매가 시작되는 줄의 가운데
        face["arm"] = to_unit([read_by_ai["sleeve"][0], read_by_ai["sleeve"][3]]).mean(0).tolist()
    elif read_by_ai.get("arm"):
        face["arm"] = to_unit(read_by_ai["arm"]).tolist()
    return face | {"facing": read_by_ai["facing"], "worn": read_by_ai["worn"]}


def cloth_of(photo, face, cuts):
    """옷만 남기고 배경과 강아지는 가장 가까운 옷감으로 덮는다. 입은 사진에서는 짚은 가장자리 안쪽만 믿는다."""
    if face["worn"]:
        shapes = [[*face["neck"], *face["belly"], *face["hem"][::-1], *face["back"][::-1]]]
        shapes += [piece["quad"] for piece in cuts]
        if "neckSeam" in face:
            shapes.append([*face["neckSeam"], *face["neck"][::-1]])
        mask = cv2.erode(_paint(photo, shapes), _square(photo))
    else:
        rim = np.concatenate([photo[:4].reshape(-1, 3), photo[-4:].reshape(-1, 3)])
        empty = np.uint8(
            np.abs(photo.astype("i2") - np.median(rim, 0).astype("i2")).max(2) < 6
        )  # 다리 사이로 보이는 배경
        mask = (
            np.uint8(cut(photo) > 0) & ~cv2.morphologyEx(empty, cv2.MORPH_OPEN, np.ones((5, 5), np.uint8)) & 1
        )
        mask = cv2.erode(mask, np.ones((5, 5), np.uint8))
    if mask.mean() < 0.02:
        return photo
    return photo[tuple(distance_transform_edt(mask == 0, return_distances=False, return_indices=True))]


def unwrap(photo, face):
    """photo = cloth_of로 옷만 남긴 사진. 돌려주는 값: 무늬 그림, shape, 사이즈표에 없는 치수를 채울 비율, 목솔기의 줄"""
    scale = np.array(photo.shape[1::-1], float)
    line = {
        name: np.array(face[name], float) * scale
        for name in ("neck", "back", "hem", "belly", "neckSeam")
        if name in face
    }
    start = line.get("neckSeam", line["neck"])
    back_px = length(line["back"])
    collar_px = float(np.hypot(*(line["neck"][0] - start[0]))) if "neckSeam" in line else 0
    seam = round(HEIGHT * collar_px / (collar_px + back_px))
    turn = np.linspace(0, 1, WIDTH // 2)[None]  # 등 가운데 0 ~ 배 가운데 1
    across = EDGE + (1 - 2 * EDGE) * (1 - np.cos(np.pi * turn)) / 2  # 둥근 몸을 옆에서 본 높이
    down = np.linspace(EDGE, 1 - EDGE, HEIGHT - seam)[:, None]
    body = inside(start, line["back"], line["hem"], line["belly"], down, across)

    def half(picture):
        """몸의 한쪽. 왼쪽 끝이 등 가운데, 오른쪽 끝이 배 가운데다."""
        rows = [read(picture, body)]
        if seam:
            up, wide = np.broadcast_arrays(np.linspace(1 - 2 * EDGE, 0.02, seam)[:, None], across)
            rows.insert(
                0,
                read(
                    picture,
                    (1 - up[..., None]) * along(start, wide) + up[..., None] * along(line["neck"], wide),
                ),
            )
        return np.vstack(rows)

    def spots(names):
        shapes = [shape for name in names for shape in face.get(name) or []]
        spot = cv2.dilate(_paint(photo, shapes), _square(photo)) * 255
        return half(cv2.merge([spot] * 3))[..., 0] > 100

    near, hidden = half(photo), spots(["holes"])
    steep = np.broadcast_to(np.sin(np.pi * turn) < STEEP, hidden.shape)
    plain = cloth_like(near, ~hidden & ~steep) < PLAIN
    if (
        not plain
    ):  # 무늬 있는 옷감은 둥근 몸이 꺾이는 등과 배의 가운데에서 길게 늘어나 보인다. 그 자리도 되접어 채운다
        hidden = hidden | steep
    sheet = np.hstack([near[:, ::-1], near])
    halves = [hidden, hidden | spots(["marks"])]  # 글자나 라벨은 반대쪽 몸에 뒤집혀 나오지 않게 지운다
    if face["facing"] != "right":  # 머리가 오른쪽이면 강아지의 오른쪽 몸이 보인다
        halves.reverse()
    hidden = np.hstack([halves[1][:, ::-1], halves[0]])
    sheet = fold_over(sheet, hidden, ~hidden, plain or None)
    shape, share = _measure(line, start, back_px)
    shape["collar"] = round(seam / HEIGHT, 3)
    return sheet, shape, share, seam


def arm_at(face, photo):
    """앞다리 구멍의 가운데가 겉면의 어디인지 [등 → 배, 목 → 밑단]. 3D 옷의 구멍이 사진과 같은 자리에 오게 한다."""
    if "arm" not in face:
        return None
    scale = np.array(photo.shape[1::-1], float)
    line = {name: np.array(face[name], float) * scale for name in ("back", "hem", "belly")}
    start = np.array(face.get("neckSeam", face["neck"]), float) * scale
    at = np.linspace(0, 1, 101)
    spots = inside(
        start, line["back"], line["hem"], line["belly"], at[:, None], (1 - np.cos(np.pi * at[None])) / 2
    )
    row, column = np.unravel_index(
        np.hypot(*np.moveaxis(spots - np.array(face["arm"]) * scale, -1, 0)).argmin(), (101, 101)
    )
    return [round(float(at[column]), 2), round(float(at[row]), 2)]


def _measure(line, start, back_px):
    """밑단의 모양과 몸통의 폭을 등 가운데 줄에 직각으로 잰다. 배판이 비스듬히 늘어진 옷도 바로 재진다."""
    at = np.linspace(0, 1, 12)
    way = (line["back"][-1] - start[0]) / np.hypot(*(line["back"][-1] - start[0]))
    aside = np.array([-way[1], way[0]])
    across = np.abs((along(line["back"], at) - along(line["belly"], at)) @ aside)
    girth = 2.75 * np.percentile(
        across[2:10], 50
    )  # 옆에서 본 높이로 어림한 둘레(px). 가슴은 위아래로 긴 타원이다
    hem = (along(line["hem"], (1 - np.cos(np.pi * np.linspace(0, 1, 17))) / 2) - start[0]) @ way
    shape = {
        "hem": np.round(hem[:9] / hem[0], 3).tolist(),
        "width": np.clip(across / np.percentile(across[2:9], 80), 0, 1.05).round(3).tolist(),
        "hemBand": 0,
    }
    share = {
        "back": float(np.clip(back_px / girth, *LONG)),
        "neck": 2.05 * length(start) / girth,
        "belly": hem[-1] / hem[0],
    }
    return shape, share


def _paint(photo, shapes):
    spot = np.zeros(photo.shape[:2], np.uint8)
    for shape in shapes:
        cv2.fillPoly(spot, [np.int32(np.array(shape) * photo.shape[1::-1])], 1)
    return spot


def _square(photo):
    return np.ones((round(photo.shape[1] * SLIP) * 2 + 1,) * 2, np.uint8)
