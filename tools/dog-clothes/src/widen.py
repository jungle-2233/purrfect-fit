"""무늬 그림을 가장 큰 사이즈까지 닿게 넓힌다. 가운데의 상품 사진은 그대로 두고 바깥에 옷감을 이어 붙인다(짐작).

무늬는 사이즈가 달라도 같은 cm로 보인다. 그래서 큰 옷일수록 사진 바깥의 옷감이 더 필요하다.
make_item.py가 마지막에 부른다. 이미 만든 자료를 넓힐 때는 이렇게 쓴다(두 번 넓히지는 않는다):
    python src/widen.py ../../frontend/public/dress-test/likalika-1428-cream
"""

import json
import sys
from pathlib import Path

import cv2
import numpy as np

from photo import to_lab, write_image
from quilt import quilt
from tube_texture import color_gap, main_colors

SPARE = 1.03  # 가장 큰 사이즈보다 조금 넉넉하게
SIDE = 0.27  # 그림 양 끝에서 이만큼은 글자와 큰 그림이 없는 옷감이다(tube_texture.py의 배 쪽)
FRAY = 0.055  # 판초 가장자리의 술에 배경이 비치는 폭. 이만큼 안쪽만 옷감으로 쓴다
EDGE = 0.05  # 밑단 띠가 없는 옷의 맨 아래 박음질. 이만큼은 옷감으로 쓰지 않는다


def widen(texture, item, photo_size="L"):
    """돌려주는 값: 넓힌 그림, 새 shape. shape["fabric"]에 그림이 실제로 몇 cm인지 적는다."""
    sizes = {size["sizeLabel"]: size for size in item["sizes"]}
    size = sizes.get(photo_size, item["sizes"][0])
    wide = widen_poncho if item["templateType"] == "poncho" else widen_tube
    return wide(texture, item, size)


def widen_tube(texture, item, size):
    shape, points = item["shape"], item["points"]
    height, width = texture.shape[:2]
    collar, band = shape["collar"], shape["hemBand"]
    top = round(height * collar)
    tall = height - top  # 등 길이만큼의 줄 수
    per_cm = tall / size["backCm"]
    end = height - round(tall * (band + 0.004 if band else EDGE))
    neck_band = points["neckBand"] / (points["bottomCenter"] - points["neckFront"]) if points["neckBand"] else 0
    first = top + round(tall * (neck_band + 0.03 if neck_band else 0.01))

    side = np.zeros((height, width), np.uint8)
    side[first:end, : int(SIDE * width)] = side[first:end, int((1 - SIDE) * width) :] = 1
    motif = lowest_mark(texture, side, slice(first, end))
    # 1. 아래로: 가장 긴 사이즈의 등 길이까지
    longest = max(s["backCm"] for s in item["sizes"]) * (1 - band) * SPARE
    more = max(0, round(longest * per_cm) - (end - top))
    body = np.vstack([texture[:end], np.zeros((more, width, 3), np.uint8)])
    usable = np.vstack([side[:end], np.zeros((more, width), np.uint8)])
    if more:
        turned = quilt(turn(body), end, (0, width), turn(body[:end]), turn(usable[:end]), 11, 10**6)
        body = turn(turned)
        usable[end:] = np.maximum(usable[end:], side[(first + end) // 2])
    # 2. 옆으로: 가장 큰 사이즈의 둘레까지
    grow = max(max(s[k] / size[k] for k in ("chestCm", "neckCm")) for s in item["sizes"]) * SPARE
    pad = max(0, round(width * (grow - 1) / 2))
    out = cv2.copyMakeBorder(body, 0, 0, pad, pad, cv2.BORDER_REFLECT)
    if pad:
        areas = [(first, len(body), 21)] + ([(0, top, 31)] if collar and not neck_band else [])
        for start, stop, seed in areas:
            for flip in (1, -1):
                target, fabric, fits = (v[:, ::flip].copy() for v in (out, body, usable))
                filled = quilt(target, pad + width, (start, stop), fabric, fits, seed + (flip < 0), 0)
                out = filled[:, ::flip].copy()
    if band:
        hem = cv2.copyMakeBorder(texture[end:], 0, 0, pad, pad, cv2.BORDER_REFLECT)
        out = np.vstack([out, hem])
    rows = len(out)
    fabric = {
        "neckCm": size["neckCm"],  # 사진 속 옷의 치수. 옷 틀이 사이즈마다 무늬의 배율을 정할 때 쓴다
        "chestCm": size["chestCm"],
        "backCm": size["backCm"],
        "aroundCm": round(size["chestCm"] * out.shape[1] / width, 2),  # 그림의 가로 전체
        "seam": round(top / rows, 4),  # 목솔기, 옷감의 끝(= 밑단 띠의 시작)이 있는 줄. 0 = 맨 위
        "end": round(len(body) / rows, 4),
        "bodyCm": round((len(body) - top) / per_cm, 2),
        "motifCm": round((motif - top) / per_cm + 0.8, 1),  # 목솔기에서 큰 그림이나 글자의 맨 아래까지
    }
    return out, shape | {"fabric": fabric}


def turn(picture):
    """가로와 세로를 바꾼다. quilt는 오른쪽으로만 채운다."""
    return np.ascontiguousarray(np.swapaxes(picture, 0, 1))


def lowest_mark(texture, side, rows):
    """옷감과 색이 다른 그림이나 글자의 맨 아래 줄"""
    cv2.setRNGSeed(1)  # 색을 묶는 시작점. 다시 만들어도 같은 결과가 나오게 한다
    lab = to_lab(cv2.GaussianBlur(texture, (0, 0), 2))
    palette = main_colors(lab[side > 0][::7], 8, 0.02)
    middle = slice(int(0.3 * texture.shape[1]), int(0.7 * texture.shape[1]))
    odd = (color_gap(lab[rows, middle], palette) > 31).astype(np.uint8)
    odd = cv2.morphologyEx(odd, cv2.MORPH_OPEN, np.ones((5, 5)))
    found = np.flatnonzero(odd.sum(1) > 6)
    return rows.start + (int(found[-1]) if len(found) else 0)


def widen_poncho(texture, item, size):
    """판초는 줄마다 무늬가 되풀이되는 니트라서, 되풀이되는 폭을 찾아 옆과 아래로 이어 간다."""
    shape = item["shape"]
    height, width = texture.shape[:2]
    top, bottom, half = shape["photoTop"] * height, shape["photoBottom"] * height, shape["photoHalf"] * width
    # 어깨는 가장자리까지 깨끗하고, 옆으로 가장 넓은 자리부터 아래로는 술이 달려 있다
    tip = top + shape["tipY"] * (bottom - top)
    fray = np.interp(np.arange(height), [0.92 * tip, tip], [0.008, FRAY])
    edge = edge_line(shape, height, width) - fray * width
    last = int(bottom) - 14
    pad = round(half * (max(s["widthCm"] for s in item["sizes"]) / size["widthCm"] * SPARE - 1)) + 12
    longest = top + (bottom - top) * max(s["backCm"] for s in item["sizes"]) / size["backCm"] * SPARE
    rows = np.arange(round(longest))
    # 아래로: 가운데 칸에서 세로로 되풀이되는 길이만큼 올라가서 읽는다
    lab = to_lab(texture)
    middle = lab[int(top) + 12 : last, int(width / 2 - 0.5 * edge[last]) : int(width / 2 + 0.5 * edge[last])]
    tall = repeat(np.swapaxes(middle, 0, 1), len(middle) // 3, int(len(middle) * 0.92))
    source = np.where(rows > last, last - (tall - (rows - last) % tall) % tall, rows)
    x = np.arange(-pad, width + pad) - width / 2
    columns = np.empty((len(rows), len(x)), "f4")
    periods = {}
    for i, y in enumerate(source):
        if y <= top + 12:  # 접힌 목은 옷 틀이 가운데만 읽는다
            columns[i] = x
            continue
        h = edge[y]
        if y // 8 not in periods:
            near = slice(max(int(top) + 12, y - 10), min(last, y + 11))
            strip = lab[near, int(width / 2 - h) : int(width / 2 + h)]
            periods[y // 8] = repeat(strip, 50, min(int(0.25 * width), int(1.2 * h)))
        step = periods[y // 8]
        columns[i] = np.sign(x) * (np.abs(x) - np.ceil(np.maximum(0, np.abs(x) - h) / step) * step)
    down = np.broadcast_to(source[:, None], columns.shape).astype("f4")
    out = cv2.remap(texture, columns + width / 2, down, cv2.INTER_CUBIC, borderMode=cv2.BORDER_REPLICATE)
    in_height, in_width = height / out.shape[0], width / out.shape[1]
    new = {k: round(shape[k] * in_height, 4) for k in ("photoTop", "photoBottom", "collarTop", "collarBottom")}
    new |= {k: round(shape[k] * in_width, 4) for k in ("photoHalf", "collarHalf")}
    new["fabric"] = {"widthCm": size["widthCm"], "backCm": size["backCm"]}
    return out, shape | new


def edge_line(shape, height, width):
    """줄마다 사진 속 판초의 반폭(px)"""
    top, bottom = shape["photoTop"] * height, shape["photoBottom"] * height
    tip = top + shape["tipY"] * (bottom - top)
    half = shape["photoHalf"] * width
    return np.interp(np.arange(height), [top, tip, bottom], [shape["collarHalf"] * width, half, half * shape["hemHalf"]])


def repeat(strip, least, most):
    """가로로 무늬가 되풀이되는 폭(px)"""
    gaps = [np.abs(strip[:, k:] - strip[:, :-k]).mean() for k in range(least, most)]
    return least + int(np.argmin(gaps))


def main(folder):
    folder = Path(folder)
    item = json.loads((folder / "item.json").read_text("utf-8"))
    if "fabric" in item["shape"]:
        sys.exit(f"{folder.name}: 이미 넓힌 그림이다. 다시 만들려면 make_item.py부터 실행한다")
    texture = cv2.imdecode(np.fromfile(folder / "texture.webp", np.uint8), cv2.IMREAD_COLOR)
    texture, item["shape"] = widen(texture, item)
    write_image(folder / "texture.webp", texture, 88)
    (folder / "item.json").write_text(json.dumps(item, ensure_ascii=False, indent=2) + "\n", "utf-8")
    print(folder.name, texture.shape[:2], item["shape"]["fabric"])


if __name__ == "__main__":
    if len(sys.argv) != 2:
        sys.exit(__doc__)
    main(sys.argv[1])
