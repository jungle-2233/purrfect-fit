"""AI가 읽은 종류와 부품을 3D 옷의 값으로 바꾼다. 색은 AI에게 묻지 않고 사진에서 잰다."""

import cv2
import numpy as np

from folded_hood import folded_quad

PUFFY = ("padding-vest", "padding-hood", "harness-padding")
SPOT = 0.008  # 색을 재는 네모의 반폭(사진 폭의 비율)


def read_parts(reading, faces, photos):
    """돌려주는 값: 상품 값(kind, parts, shape, …), 따로 뗄 조각(소매, 다리, 모자…), 색을 잴 자리"""
    details, main = (
        reading["details"],
        "back" if "back" in photos else "side",
    )  # 등 쪽 사진이 없으면 옆모습 사진으로 읽었다
    puffy = details["kind"] in PUFFY
    parts = dict.fromkeys(("zipper", "ring", "hood", "pockets", "buttons", "cords", "lapel", "skirt"))
    shape, cuts, spots = {"cuff": 0, "hemBand": 0}, {}, {}

    if details["sleeves"]:
        side = next(
            (side for side in ("belly", "back", "side") if side in photos and reading[side].get("sleeve")),
            None,
        )
        if side:
            cuts["sleeve"] = {"photo": side, "quad": _unit(reading[side]["sleeve"])}
    if details["legs"]:
        shape["legs"] = {"aroundShare": 0.44}
        if details.get("leg"):  # 다리가 접히거나 잘려 안 보이는 사진이면 몸판의 옷감으로 만든다
            cuts["leg"] = {"photo": main, "quad": _unit(details["leg"])}
    if details.get("hood"):
        parts["hood"] = _hood(details["hood"], reading[main], photos[main], puffy, cuts, spots, main)
    if details.get("lapel"):
        parts["lapel"] = _lapel(details["lapel"], cuts, spots, main)
    if details.get("skirt"):
        parts["skirt"] = _skirt(details["skirt"], faces[main], photos[main])
        cuts["skirt"] = {"photo": main, "quad": _unit(details["skirt"]["quad"])}
    if details.get("ring"):
        at = _down_share(faces[main], _unit(details["ring"]), photos[main])
        parts["ring"] = {"atShare": [0, at], "widthCm": 2.6, "metalColor": "#cdb98c"}
    if details.get("inside"):
        spots["lining"] = ("belly" if "belly" in photos else main, _unit(details["inside"]["at"]))
        if details["inside"]["fluffy"]:
            parts["lining"] = {"mm": 5, "curl": 0.75, "neckCm": 0, "armCm": 0, "hemCm": 0}
    for edge in details.get("edges") or []:
        side = edge["photo"] if edge["photo"] in photos else main
        if edge["where"] != "cuff" or "sleeve" in cuts:
            shape.setdefault("bind", {})[edge["where"]] = {"knit": True} if edge["knit"] else {}
            spots["bind." + edge["where"]] = (side, _unit(edge["at"]))

    material = {"thicknessMm": round(min(8, max(1, details["thickMm"])), 1)}
    if details["fluffy"]:
        material |= {"weave": "fleece", "trim": "fleece"}
    product = {
        "kind": details["kind"],
        "templateType": "coverall" if details["legs"] else "tshirt" if details["sleeves"] else "vest",
        "parts": parts,
        "shape": shape,
        "relief": _quilt(details["quilt"], puffy),
        "material": material,
    }
    return product, cuts, spots


def colored(product, spots, photos, linings):
    """안감과 테두리, 털의 색을 이 색의 사진에서 잰다. linings = 안감을 볼 사진(물들인 사진의 안감은 믿을 수 없다)"""
    product["lining"] = "#8d8d8d"
    parts, shape = product["parts"], product["shape"]
    for name, (side, spot) in spots.items():
        color = color_at((linings if name == "lining" else photos)[side], spot)
        if name == "lining":
            product["lining"] = color
            if parts.get("lining"):
                parts["lining"]["color"] = color
        elif name == "hoodRim":
            parts["hood"]["rimFur"]["color"] = color
        elif name == "earInside":
            parts["hood"]["ears"]["inColor"] = color
        elif name == "ears":
            parts["hood"]["ears"]["color"] = color
        elif name.startswith("bind."):
            shape["bind"][name[5:]]["color"] = color
        else:
            parts[name]["color"] = color
    return product


def color_at(photo, spot):
    height, width = photo.shape[:2]
    x, y, half = int(spot[0] * width), int(spot[1] * height), max(2, int(SPOT * width))
    near = photo[max(0, y - half) : y + half + 1, max(0, x - half) : x + half + 1].reshape(-1, 3)
    return to_hex(np.median(near, 0) if len(near) else (128, 128, 128))


def button_colors(panels):
    """색상 버튼에 칠할 색들. panels = 색상마다 (사진, 옷판). 다른 색상에는 적고 이 색상에는 많은 색을 고른다."""
    shares, inks = [], []
    for photo, face in panels:
        spot = np.zeros(photo.shape[:2], np.uint8)
        right, left = (face["belly"], face["back"]) if "back" in face else (face["right"], face["left"])
        line = [*face["neck"], *right, *face["hem"][::-1], *left[::-1]]
        cv2.fillPoly(spot, [np.int32(np.array(line) * photo.shape[1::-1])], 1)
        ink = photo[spot > 0]
        cells = (ink // 32).astype(int) @ (64, 8, 1)
        shares.append(np.bincount(cells, minlength=512) / max(1, len(cells)))
        inks.append((ink, cells))
    found = []
    for number, (ink, cells) in enumerate(inks):
        others = [share for k, share in enumerate(shares) if k != number]
        own = shares[number] - np.max(others, 0) if others else shares[number]
        cell = own.argmax() if own.max() > 0.03 else shares[number].argmax()
        found.append(to_hex(np.median(ink[cells == cell], 0) if len(ink) else (128, 128, 128)))
    return found


def to_hex(bgr):
    blue, green, red = (int(value) for value in bgr)
    return f"#{red:02x}{green:02x}{blue:02x}"


def _unit(points):
    return (np.array(points, float) / 1000).tolist()


def _hood(hood, outline, photo, puffy, cuts, spots, main):
    part = {"thickMm": 6 if puffy else 3, "full": 1}
    quad = _unit(hood["quad"]) if hood.get("quad") else None
    cloth = quad or [[0.5, 0.2]]  # 모자의 옷감이 보이는 자리
    if quad and main == "side":  # 옆에서 본 모자는 네모로 펼 수 없어 색만 쓴다
        spots["hood"] = (main, np.mean(quad, 0).tolist())
    elif quad and hood["laid"] == "up":
        cuts["hood"] = {"photo": "back", "quad": quad}
    else:
        part["deep"] = 0.45
        folded = [cover["outline"] for cover in outline.get("covers") or [] if cover["what"] == "hood"]
        flat = None
        if folded and main == "back" and not hood.get("earBoxes"):  # 귀가 찍힌 옷감을 되풀이하면 물방울무늬가 된다
            flat = folded_quad(photo, _unit(folded[0]))
        if folded:
            cloth = flat or _unit(folded[0])
        if flat:
            cuts["hood"] = {"photo": "back", "quad": flat, "folded": True}
        elif folded:
            spots["hood"] = (main, np.mean(cloth, 0).tolist())
    if hood["fluffy"]:
        part["fur"] = {"mm": 7, "curl": 0.6}
    if hood.get("furRim"):
        part["rimFur"] = {"wideCm": 2.2, "mm": 22, "perCm": 8, "curl": 0.05}
        spots["hoodRim"] = (main, _unit(hood["furRim"]))
    if hood["ears"] != "none":
        # 귀가 달린 모자는 쓴 모습
        part |= {"worn": True, "ears": {"shape": hood["ears"], "sizeCm": hood.get("earCm", 4.2)}}
        if hood.get("earInside"):
            spots["earInside"] = (main, _unit(hood["earInside"]))
        spots["ears"] = (main, np.mean(cloth, 0).tolist())
    return part


def _lapel(lapel, cuts, spots, main):
    part = {"leafCm": 4.6, "open": "front", "pointCm": 1.2 if lapel["pointed"] else 0}
    if lapel["fluffy"]:
        part |= {"fluffy": True, "fur": {"mm": 6, "curl": 0.6}}
    if lapel.get("quad") and main == "back":
        cuts["lapel"] = {"photo": "back", "quad": _unit(lapel["quad"])}
    else:
        spots["lapel"] = (main, _unit(lapel["at"]))
    return part


def _skirt(skirt, face, photo):
    size = photo.shape[1::-1]
    top_left, low_left, low_right, top_right = np.array(_unit(skirt["quad"])) * size
    neck, hem = _middle(face, photo)
    tall = (np.linalg.norm(low_left - top_left) + np.linalg.norm(low_right - top_right)) / 2
    share = tall / (tall + np.linalg.norm(hem - neck))
    spread = np.linalg.norm(low_right - low_left) / np.linalg.norm(top_right - top_left)
    part = {
        "share": round(float(np.clip(share, 0.1, 0.6)), 2),
        "full": round(float(np.clip(1.3 * spread, 1.4, 2.6)), 2),
        "stiff": 0.5,
    }
    return part | ({"layers": 3, "flare": 1.3, "stiff": 0.9} if skirt["tulle"] else {})


def _quilt(quilt, puffy):
    if quilt == "none":
        return None
    if quilt == "rows":
        return {"kind": "map", "everyCm": 5, "highMm": 4.5 if puffy else 2.5}
    return {"kind": "map", "everyCm": 3, "highMm": 1.8}


def _middle(face, photo):
    """등 가운데 줄의 처음(목솔기)과 끝(밑단)"""
    if "back" in face:  # 옆모습 사진의 등 줄
        return [np.array(face["back"][at]) * photo.shape[1::-1] for at in (0, -1)]
    neck, hem = np.array(face.get("neckSeam", face["neck"])), np.array(face["hem"])
    return neck[len(neck) // 2] * photo.shape[1::-1], hem[len(hem) // 2] * photo.shape[1::-1]


def _down_share(face, spot, photo):
    """등판의 한 점이 목솔기에서 등 길이의 몇 배 아래에 있는지"""
    neck, hem = _middle(face, photo)
    way = hem - neck
    return round(float((np.array(spot) * photo.shape[1::-1] - neck) @ way / (way @ way)), 3)
