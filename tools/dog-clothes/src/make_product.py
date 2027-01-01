"""상품의 색상별 등·배 사진과 AI가 읽은 값으로 3D 옷 자료를 만든다. 상품을 등록할 때 server.py가 부른다.

첫 색에서 읽은 자리를 다른 색의 사진으로 옮긴 뒤, 그 사진의 가장자리에 다시 맞춘다.
자세가 다른 색은 빼고 돌려주므로, 백엔드가 AI로 따로 읽어 다시 부른다.
"""

import cv2
import numpy as np

import side_view
import two_sides
from cover import cloth_only, lines_of, spare_cloth, usual_color
from dye import dye
from outline import read_faces
from parts import button_colors, colored, read_parts
from photo import to_lab
from pieces import bare_hood, cut_pieces, ear_cm, hide_pieces, low_hood, place_pieces
from places import fill
from same_shape import find_same, moved_reading
from surface import along, fabric_of, fill_sizes, quilt_map

STAY = np.float64([[1, 0, 0], [0, 1, 0]])
BODY_ROOM = 3.0  # 권장 몸 치수로 적힌 표를 옷 치수로 볼 때 가슴에 더하는 여유(cm). 짐작한 값이다
# 넘긴 모자의 입구 둘레는 목둘레의, 목에서 입구까지의 길이는 모자 깊이의 몇 배인지. 3D 모자(hood.js)의 모양에 맞춘 값이다
HOOD_AROUND, HOOD_DEEP = 1.3, 1.45


def make_clothes(colors, reading, sizes):
    """colors = [{ name, photos: { back, belly } 또는 { side } }]. 첫 색의 사진을 읽은 값이 reading이다(places.py의 fill).

    돌려주는 값: [{ color, hex, item, texture }]. 자세가 다른 색은 여기에 없다.
    """
    cv2.setRNGSeed(0)  # 색을 무리 짓는 계산이 같은 사진에서는 늘 같은 답을 내게 한다
    first = colors[0]["photos"]
    main = "back" if "back" in first else "side"  # 펼친 등 쪽 사진이 없으면 옆모습 사진 한 장으로 만든다
    if "points" in reading[main]:  # 선까지 이미 그려 둔 값도 받는다
        reading = fill(reading, {side: photo for side, photo in first.items() if side in reading})
    reading = hide_pieces(reading)
    clothes, panels = [], []
    for color in colors:
        if color is colors[0]:
            told, photos = reading, {side: photo for side, photo in color["photos"].items() if side in first}
            linings = photos
        elif (moved := _same_pose(first, color["photos"], reading, main)) is not None:
            told, photos, linings = moved
        else:
            continue
        if main == "side":
            faces = {"side": side_view.read_side(photos["side"], told["side"])}
        else:
            faces = read_faces(photos, told)
        product, cuts, spots = read_parts(told, faces, photos)
        product["details"], cuts = told["details"], cuts | cut_pieces(told["details"], photos)
        make = make_side_item if main == "side" else make_item
        item, texture = make(colored(product, spots, photos, linings), faces, cuts, photos, sizes)
        item["color"] = color["name"]
        clothes.append({"color": color["name"], "item": item, "texture": texture})
        panels.append((photos[main], faces[main]))
    for made, ink in zip(clothes, button_colors(panels)):
        made["hex"] = ink
    return clothes


def _same_pose(first, own, reading, main):
    """첫 색에서 읽은 자리를 다른 색의 사진으로 옮긴다. 자세가 다르면 None.

    배 쪽 사진이 없거나 배 쪽만 자세가 다르면, 첫 색의 배 쪽 사진을 이 색으로 물들여 쓴다.
    돌려주는 값: 옮긴 reading, 쓸 사진들, 안감 색을 잴 사진들(안감은 물들이지 않는다)
    """
    if main not in own or (main == "side" and reading["side"]["worn"]):
        return None  # 강아지가 입은 모습은 사진마다 자세가 다르다
    photos = {side: photo for side, photo in own.items() if side in first}
    moves = {side: find_same(first[side], photo) for side, photo in photos.items()}
    if moves[main] is None:
        return None
    linings = photos.copy()
    if "belly" in first and moves.get("belly") is None:
        photos["belly"] = dye(first["belly"], first["back"], photos["back"], moves["back"])
        moves["belly"], linings["belly"] = STAY, first["belly"]
    return moved_reading(reading, moves), photos, linings


def garment_sizes(sizes, measure_type):
    """DB의 사이즈표를 옷 치수로 바꾼다. 범위로 적힌 옷 치수는 가운데, 권장 몸 치수는 큰 쪽에 여유를 더한다."""
    rows = []
    for size in sizes:
        if not size.get("chestCm"):
            continue
        row = {"sizeLabel": size["sizeLabel"]}
        for name in ("neck", "chest", "back"):
            value, least = size.get(f"{name}Cm"), size.get(f"{name}MinCm")
            if value:
                row[f"{name}Cm"] = round(
                    (value + least) / 2 if least and measure_type != "body" else value, 1
                )
        if measure_type == "body":
            row["chestCm"] += BODY_ROOM
        if size.get("sleeveCm"):
            row["sleeveCm"] = size["sleeveCm"]
        rows.append(row)
    return rows


def make_item(product, faces, cuts, photos, sizes):
    """한 가지 색의 item.json 내용과 무늬 그림"""
    bare = {side: [cut for cut in cuts.values() if cut["photo"] == side] for side in photos}
    spare = None
    if "belly" in photos:
        spare = spare_cloth(photos["back"], faces["back"], usual_color(photos["belly"], faces["belly"]))
    panels, pieces = {}, {}
    for side, photo in photos.items():
        panels[side], pieces[side] = cloth_only(
            photo, faces[side], bare[side], spare if side == "belly" else None
        )
    texture, shape, share, seam = two_sides.unwrap(panels, faces, photos, "leg" in cuts)
    if "light" in share:
        pieces["belly"] = two_sides.shine(pieces["belly"], share["light"])

    wrap = {"flat": True, "leg": two_sides.leg_row(faces, photos, cuts.get("sleeve")) or 0.25}
    if shape.pop("whole", None):
        wrap["whole"] = True  # 배판의 그림도 등 길이만큼의 옷감이다
    return _finish(product, faces, cuts, (pieces, photos), sizes, (texture, shape, share, seam, wrap))


def make_side_item(product, faces, cuts, photos, sizes):
    """옆모습 사진 한 장으로 만든 item.json 내용과 무늬 그림"""
    face = faces["side"]
    cloth = side_view.cloth_of(photos["side"], face, cuts.values())
    arm = side_view.arm_at(face, cloth)
    wrap = {"arm": arm} if arm else {}
    shown = {"side": cloth}, photos
    return _finish(product, faces, cuts, shown, sizes, (*side_view.unwrap(cloth, face), wrap))


def _finish(product, faces, cuts, shown, sizes, made):
    """옷 겉면에 감을 그림(made)에 조각과 치수, 부품을 더해 item.json의 내용을 만든다. shown = (옷감만 남긴 사진들, 원래 사진들)"""
    pieces, _ = shown
    texture, shape, share, seam, wrap = made
    sizes = fill_sizes([dict(size) for size in sizes], share)
    for size in sizes:
        if not shape["collar"]:
            size["collarCm"] = 0  # 사진에 세운 목이 없으면 종류의 보통 목 높이도 쓰지 않는다
        if shape.get("open") and "sleeve" not in cuts:
            size["sleeveCm"] = 0  # 어깨끈 옷은 소매가 없다
    size = sizes[len(sizes) // 2]
    _add_pieces(product, faces, cuts, shown, size)
    fabric = fabric_of(texture, seam, size, None) | {"wrap": wrap}
    fabric["plainCm"] = plain_rows(texture, fabric)
    if product["relief"]:
        product["relief"] |= quilt_map(texture, seam, size["chestCm"]) or {}
    if cuts:
        _repeat_folded_hood(product, faces, cuts, pieces, size)
        texture, fabric = add_cuts(texture, fabric, cuts, pieces)
        _measure_cuts(product, fabric, faces, cuts, pieces, sizes, size)
    if (parts := product["parts"]).get("hood"):
        parts["hood"] = low_hood(parts["hood"], parts.get("plush") or [], size["backCm"])
    item = {name: value for name, value in product.items() if name != "shape"}
    item |= {"sizes": sizes, "textureUrl": "texture.webp", "status": "ready"}
    item["points"] = {"center": texture.shape[1] / 2, "sleeve": "sleeve" in cuts}
    item["shape"] = shape | product["shape"] | {"fabric": fabric}
    return item, texture


def _add_pieces(product, faces, cuts, shown, size):
    """날개, 방울, 지퍼처럼 사진에서 튀어나온 것을 부품으로 적는다."""
    pieces, photos = shown
    parts, details = product["parts"], product.pop("details")

    def cm_of(side):
        return _cm_per_px(faces[side], photos[side], size)

    made, on_hood = place_pieces(details, faces, photos, cm_of)
    parts |= made
    if "hood" in cuts and cuts["hood"]["photo"] == "back":
        cuts["hood"]["picture"] = bare_hood(pieces["back"], details)
    main = "back" if "back" in photos else "side"
    if boxes := (details.get("hood") or {}).get("earBoxes"):
        parts["hood"]["ears"]["sizeCm"] = ear_cm(boxes[0], photos[main], cm_of(main))
    if on_hood and parts.get("hood"):
        parts["hood"] |= {"worn": True, "plush": on_hood}


def _repeat_folded_hood(product, faces, cuts, photos, size):
    """접힌 모자에서 떼어 낸 옷감은 모자의 한 부분이다. 무늬가 늘어나지 않게, 모자를 다 덮으려면 몇 번 되풀이할지 정한다."""
    cut = cuts.get("hood")
    if cut and cut.get("folded"):
        across, down = _cut_cm(cut, faces[cut["photo"]], photos[cut["photo"]], size)
        around = size.get("neckCm", size["chestCm"] * 0.67) * HOOD_AROUND
        deep = product["parts"]["hood"]["deep"] * size["backCm"] * HOOD_DEEP
        cut["repeat"] = max(1, around / across), max(1, deep / down)


def add_cuts(texture, fabric, cuts, photos):
    """소매나 바짓다리처럼 사진에 따로 찍힌 조각을 네모로 펴서 무늬 그림의 아래에 나란히 붙인다.

    꼭짓점 순서: 앞쪽 가장자리의 솔기 → 끝, 뒤쪽 가장자리의 끝 → 솔기.
    fabric["cuts"][이름] = 그림에서의 자리 [왼쪽, 오른쪽, 위, 아래](0~1)
    """
    height, width = texture.shape[:2]
    gap, tall = 10, 420
    wide = (width - gap) // max(3, len(cuts)) - gap
    strip = np.full((tall + 2 * gap, width, 3), 128, np.uint8)
    whole = height + len(strip)
    main = height / whole
    fabric = {
        name: round(value * main, 4) if name in ("seam", "end") else value for name, value in fabric.items()
    }
    fabric |= {"main": round(main, 4), "cuts": {}}
    for number, (name, cut) in enumerate(cuts.items()):
        beside, below = cut.get("repeat", (1, 1))
        across = _bounce(np.linspace(0.03, 0.97, wide), beside)[None, :, None]
        down = _bounce(np.linspace(0.01, 0.985, tall), below)[:, None, None]
        photo = cut.get("picture", photos[cut["photo"]])
        a, b, c, d = np.array(cut["quad"], float) * photo.shape[1::-1]
        where = (1 - down) * ((1 - across) * a + across * d) + down * ((1 - across) * b + across * c)
        where = where.astype("f4")
        piece = cv2.remap(
            photo, where[..., 0], where[..., 1], cv2.INTER_CUBIC, borderMode=cv2.BORDER_REPLICATE
        )
        x, side = gap + number * (wide + gap), gap // 2
        strip[:, x - side : x + wide + side] = cv2.copyMakeBorder(
            piece, gap, gap, side, side, cv2.BORDER_REPLICATE
        )
        box = x / width, (x + wide) / width, (height + gap) / whole, (height + gap + tall) / whole
        fabric["cuts"][name] = [round(value, 4) for value in box]
    return np.vstack([texture, strip]), fabric


def _bounce(at, times):
    """0~1을 가운데에서부터 거울처럼 되접으며 times번 오간다."""
    at = ((at - 0.5) * times + 0.5) % 2
    return np.clip(np.where(at > 1, 2 - at, at), 0.01, 0.985) if times > 1 else at


def plain_rows(texture, fabric):
    """그림의 양옆에서 한 가지 옷감이 가장 길게 이어지는 줄(cm). 소매처럼 따로 재단한 조각은 여기서 읽는다."""
    height, width = texture.shape[:2]
    first, last = round(fabric["seam"] * height), round(fabric["end"] * height)
    lab = to_lab(cv2.GaussianBlur(texture, (0, 0), 3))[first:last]
    rows = np.median(np.concatenate([lab[:, : width // 5], lab[:, -(width // 5) :]], 1), 1)
    usual = np.linalg.norm(rows - np.median(rows, 0), axis=1) < 26
    long, at, start = 0, 0, None
    for row, same in enumerate([*usual, False]):
        if same and start is None:
            start = row
        elif not same and start is not None:
            long, at = max((long, at), (row - start, start))
            start = None
    cm = fabric["bodyCm"] / (last - first)
    return [round((at + part * long) * cm, 2) for part in (0.04, 0.96)]


def _cm_per_px(face, photo, size):
    """옷판의 폭이 가슴둘레의 반이라고 보고 사진의 1px이 몇 cm인지 잰다."""
    at = np.linspace(0, 1, 12)
    left, right = [
        np.array(face[edge]) * photo.shape[1::-1]
        for edge in (("back", "belly") if "back" in face else ("left", "right"))
    ]
    wide = np.percentile(np.hypot(*(along(left, at) - along(right, at)).T)[2:10], 85)
    return size["chestCm"] / (2 * wide)


def _cut_cm(cut, face, photo, size):
    """조각의 가로와 세로(cm)"""
    a, b, c, d = np.array(cut["quad"], float) * photo.shape[1::-1]
    cm = _cm_per_px(face, photo, size)
    return [float(np.hypot(*way) * cm) for way in ((a + b - c - d) / 2, (a + d - b - c) / 2)]


def _measure_cuts(product, fabric, faces, cuts, photos, sizes, size):
    """조각이 실제로 몇 cm인지 옷판의 폭과 견줘 잰다. 표에 소매와 바지 길이가 없으면 이 값으로 채운다."""
    fabric["cutCm"] = {}
    for name, cut in cuts.items():
        photo, face = photos[cut["photo"]], faces[cut["photo"]]
        a, b, c, d = np.array(cut["quad"], float) * photo.shape[1::-1]
        cm = _cm_per_px(face, photo, size)
        across, down = _cut_cm(cut, face, photo, size)
        fabric["cutCm"][name] = [round(across, 1), round(down, 1)]
        if name in ("sleeve", "leg"):
            long = (np.hypot(*(a - b)) + np.hypot(*(d - c))) / 2 * cm / size["chestCm"]
            for one in sizes:
                one.setdefault(f"{name}Cm", round(float(long * one["chestCm"]), 1))
        if name == "hood" and "deep" not in product["parts"]["hood"]:
            line = lines_of(face, photo)  # 펼친 모자의 높이가 등 길이의 몇 배인지 잰다
            start, end = [
                along(line[edge], 0.5) for edge in ("neckSeam" if "neckSeam" in line else "neck", "hem")
            ]
            deep = np.hypot(*((a + d) / 2 - (b + c) / 2)) / np.hypot(*(end - start))
            product["parts"]["hood"]["deep"] = round(float(deep), 2)
