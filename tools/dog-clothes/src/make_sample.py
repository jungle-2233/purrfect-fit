"""상품 사진 없이, 색과 무늬만 적어 옷 종류마다 견본 한 벌을 만든다. 견본의 사이즈표와 무늬는 모두 가상이다.

사용: python src/make_sample.py samples/kinds.json ../../frontend/public/dress-test
옷의 모양은 frontend/src/components/dog-3d/clothes/kinds.js에 종류마다 적혀 있다. 여기서는 무늬 그림과 item.json만 만든다.
"""

import json
import sys
from pathlib import Path

import cv2
import numpy as np

from photo import write_image

PX = 18  # 1cm를 몇 px로 그리는지
SPARE = 1.04  # 가장 큰 사이즈보다 조금 넉넉하게
SEAM = 4  # 목 옷감을 그리는 높이(cm)
BAND = 3  # 밑단 띠와 소매 끝 띠를 그리는 높이(cm)
NOTE = "파는 상품이 아니라 옷 종류마다 하나씩 만든 견본이다. 무늬, 색, 사이즈표는 모두 가상이다.\n"
KEEP = ("productId", "kind", "name", "color", "sizes", "lining", "material", "relief", "parts")


def main(sample_file, result_folder):
    samples = json.loads(Path(sample_file).read_text("utf-8"))
    result = Path(result_folder)
    index = result / "index.json"
    ids = json.loads(index.read_text("utf-8"))
    for sample in samples["items"]:
        sample.setdefault("sizes", samples["sizes"])
        texture, fabric = draw(sample)
        sample.setdefault("material", {})  # 두께와 결은 종류의 기본값을 쓴다
        item = {key: sample[key] for key in KEEP if key in sample}
        item |= {"textureUrl": "texture.webp", "shape": {"fabric": fabric} | sample.get("shape", {})}
        item |= {"points": {}, "status": "ready"}
        folder = result / sample["productId"]
        folder.mkdir(parents=True, exist_ok=True)
        (folder / "item.json").write_text(json.dumps(item, ensure_ascii=False, indent=2) + "\n", "utf-8")
        (folder / "source.txt").write_text(NOTE, "utf-8")
        write_image(folder / "texture.webp", texture, 86)
        if sample["productId"] not in ids:
            ids.append(sample["productId"])
        print(sample["productId"], texture.shape[:2])
    index.write_text(json.dumps(ids, indent=2) + "\n", "utf-8")


def draw(sample):
    """돌려주는 값: 무늬 그림(위에서부터 목, 몸판, 띠), 그림이 실제로 몇 cm인지"""
    sizes = sample["sizes"]
    around = max(max(s.get("chestCm") or 0, s.get("neckCm") or 0) for s in sizes) * SPARE
    tall = max(s["backCm"] for s in sizes) * SPARE
    height, width = round(tall * PX), round(around * PX)
    y, x = np.mgrid[0:height, 0:width].astype("f4") / PX
    x -= around / 2  # 등 가운데가 0
    look = sample["look"]
    base = np.full((height, width, 3), color(look["base"]), "f4")
    body = PATTERNS[look.get("pattern", "plain")](base, x, y, look)
    body = stitch(body, x, y, sample.get("stitch"))
    trim = color(look.get("trim", look["base"]))
    collar = np.full((SEAM * PX, width, 3), trim, "f4")
    band = np.full((BAND * PX, width, 3), trim, "f4")
    picture = np.vstack([collar, body, band])
    # 물감으로 칠한 듯 고르지 않게, 넓은 얼룩과 고운 알갱이를 옅게 섞는다
    random = np.random.default_rng(3)
    rows, columns = picture.shape[:2]
    for size, strength in ((90, 0.03), (3, 0.018)):
        noise = random.standard_normal((rows // size + 2, columns // size + 2)).astype("f4")
        picture *= 1 + strength * cv2.resize(noise, (columns, rows), interpolation=cv2.INTER_CUBIC)[..., None]
    photo = next((s for s in sizes if s["sizeLabel"] == "L"), sizes[0])
    fabric = {
        "neckCm": photo["neckCm"],
        "chestCm": photo["chestCm"],
        "backCm": photo["backCm"],
        "aroundCm": round(width / PX, 2),
        "seam": round(SEAM * PX / rows, 4),
        "end": round((SEAM * PX + height) / rows, 4),
        "bodyCm": round(height / PX, 2),
        "motifCm": 0,
    }
    return np.clip(picture, 0, 255).astype(np.uint8), fabric


def color(code):
    """#rrggbb → 파랑, 초록, 빨강"""
    return [int(code[i : i + 2], 16) for i in (5, 3, 1)]


def paint(picture, amount, code):
    return picture + (np.array(color(code), "f4") - picture) * np.clip(amount, 0, 1)[..., None]


def stripe(picture, x, y, look):
    every, wide = look["everyCm"], look["wideCm"]
    return paint(picture, edge(wide / 2 - np.abs(y % every - every / 2)), look["ink"])


def check(picture, x, y, look):
    """가로줄과 세로줄이 반투명하게 겹치는 체크"""
    every = look["everyCm"]
    down = edge(every / 4 - np.abs((x + every / 2) % every - every / 2))
    across = edge(every / 4 - np.abs(y % every - every / 2))
    out = paint(picture, (down + across) * 0.42, look["ink"])
    if "line" in look:
        for v in (x, y):
            out = paint(out, edge(0.09 - np.abs(v % every - every / 2 * 1.0)) * 0.8, look["line"])
    return out


def dots(picture, x, y, look):
    every, wide = look["everyCm"], look["wideCm"]
    row = np.floor(y / every)
    dx = (x + (row % 2) * every / 2) % every - every / 2
    dy = y % every - every / 2
    return paint(picture, edge(wide / 2 - np.hypot(dx, dy)), look["ink"])


def flowers(picture, x, y, look):
    """작은 꽃을 고르게 흩뿌린다"""
    random = np.random.default_rng(5)
    height, width = picture.shape[:2]
    out = picture.copy()
    every = look["everyCm"] * PX
    for row in range(int(height / every) + 2):
        for column in range(int(width / every) + 2):
            cx = (column + (row % 2) / 2 + random.uniform(-0.18, 0.18)) * every
            cy = (row + random.uniform(-0.18, 0.18)) * every
            turn, petal = random.uniform(0, 6.28), look["wideCm"] * PX * random.uniform(0.8, 1.1)
            ink = color(look["inks"][random.integers(len(look["inks"]))])
            for k in range(5):
                a = turn + k * 1.2566
                spot = (round((cx + np.cos(a) * petal * 0.3) * 16), round((cy + np.sin(a) * petal * 0.3) * 16))
                cv2.circle(out, spot, round(petal * 0.24 * 16), ink, -1, cv2.LINE_AA, 4)
            cv2.circle(out, (round(cx * 16), round(cy * 16)), round(petal * 0.15 * 16), color(look["heart"]), -1, cv2.LINE_AA, 4)
            leaf = (round(cx + np.cos(turn + 0.6) * petal * 0.75), round(cy + np.sin(turn + 0.6) * petal * 0.75))
            axes = (max(1, round(petal * 0.2)), max(1, round(petal * 0.08)))
            cv2.ellipse(out, leaf, axes, np.degrees(turn + 0.6), 0, 360, color(look["leaf"]), -1, cv2.LINE_AA)
    return out


def flecks(picture, x, y, look):
    """트위드: 실마다 색이 조금씩 다르고 다른 색 실이 드문드문 섞인다"""
    random = np.random.default_rng(9)
    height, width = picture.shape[:2]
    thread = PX * 3.2 / 18  # weave.js의 tweed와 같은 굵기
    rows, columns = int(height / thread) + 1, int(width / thread) + 1
    grid = random.random((rows, columns)).astype("f4")
    out = picture
    for low, high, ink in zip((0.0, 0.3, 0.55), (0.3, 0.55, 0.63), look["inks"]):
        mask = ((grid >= low) & (grid < high)).astype("f4")
        # 실은 가로로 조금 길다
        mask = np.maximum(mask, np.roll(mask, 1, 1) * 0.6)
        out = paint(out, cv2.resize(mask, (width, height), interpolation=cv2.INTER_LINEAR) * 0.8, ink)
    return out


def edge(distance):
    """가장자리에서 안쪽으로 잰 거리(cm) → 칠하는 정도. 한 px에 걸쳐 부드럽게"""
    return np.clip(distance * PX + 0.5, 0, 1)


def stitch(picture, x, y, how):
    """누빔의 박음질. kinds.js의 relief와 같은 간격이다."""
    if not how:
        return picture
    every = how["everyCm"]
    if how["kind"] == "rows":
        far = np.minimum(y % every, every - y % every)
        along = x
        far = np.where(y < every / 2, 9, far)
    else:
        a, b = (x + y) % every, (x - y) % every
        far = np.minimum(np.minimum(a, every - a), np.minimum(b, every - b)) / 1.414
        along = y
    dark = np.exp(-((far / 0.12) ** 2)) * 0.16
    dash = (np.abs(along * 3.2 % 1 - 0.5) < 0.34) * np.exp(-((far / 0.045) ** 2)) * 0.3
    return picture * (1 - np.maximum(dark, dash))[..., None].astype("f4")


PATTERNS = {
    "plain": lambda picture, x, y, look: picture,
    "stripe": stripe,
    "check": check,
    "dots": dots,
    "flowers": flowers,
    "flecks": flecks,
}

if __name__ == "__main__":
    if len(sys.argv) != 3:
        sys.exit(__doc__)
    main(*sys.argv[1:])
