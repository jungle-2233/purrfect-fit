"""펼친 옷 사진 1장과 상품 정보로 3D 옷 자료를 만든다.

사용: python src/make_item.py products/<상품>.json <사진> <결과 폴더>
예: python src/make_item.py products/likalika-1650-cream.json 등사진.jpg ../../frontend/public/dress-test

결과 폴더에 <productId>/ 폴더가 생기고, 확인용 그림은 이 도구의 check/에 저장된다.
"""

import json
import sys
from pathlib import Path

import cv2
import numpy as np

import poncho
import tube_points
import tube_texture
from photo import cut_out, read_photo, write_image
from widen import widen

CHECK = Path(__file__).parent.parent / "check"
KEEP = (
    "productId",
    "kind",
    "name",
    "color",
    "templateType",
    "sizes",
    "material",
    "relief",
    "parts",
    "lining",
    "fringeColor",
)


def main(product_file, photo_file, result_folder):
    product = json.loads(Path(product_file).read_text("utf-8"))
    photo = read_photo(photo_file)
    fix = product.get("fix", {})  # 저절로 찾은 점이 틀렸을 때만 사람이 적는다

    if product["templateType"] == "poncho":
        mask = cut_out(photo, close=3)
        body = poncho.drop_fringe(photo, mask)
        points = poncho.find_points(body) | fix
        texture, shape = poncho.flatten(photo, body, points)
    else:
        mask = cut_out(photo)
        points = tube_points.find_points(photo, mask) | fix
        labels = {size["sizeLabel"]: size for size in product["sizes"]}
        size = labels.get(product.get("photoSize", "L"), product["sizes"][0])
        texture, shape = tube_texture.unwrap(photo, mask, points, size)

    item = {key: product[key] for key in KEEP if key in product}
    item |= {"textureUrl": "texture.webp", "shape": shape | product.get("shape", {}), "points": points}
    texture, item["shape"] = widen(texture, item, product.get("photoSize", "L"))
    item["status"] = "ready"
    folder = Path(result_folder) / product["productId"]
    folder.mkdir(parents=True, exist_ok=True)
    (folder / "item.json").write_text(json.dumps(item, ensure_ascii=False, indent=2) + "\n", "utf-8")
    (folder / "source.txt").write_text(source_note(product), "utf-8")
    write_image(folder / "texture.webp", texture, 88)
    write_image(folder / "thumb.webp", thumbnail(photo, mask), 85)
    add_to_index(Path(result_folder) / "index.json", product["productId"])
    CHECK.mkdir(exist_ok=True)
    write_image(CHECK / f"{product['productId']}.jpg", check_view(photo, mask, points), 85)
    print(
        f"{product['productId']}: 사람이 고친 점 {len(fix)}개, 확인용 그림 check/{product['productId']}.jpg"
    )


def source_note(product):
    return (
        f"상품: {product['name']} ({product['color']})\n"
        f"판매 페이지: {product['sourceUrl']}\n"
        "사진과 사이즈표를 이 페이지에서 가져왔다. 사용 허락은 받지 않았다. 시험이 끝나면 이 폴더를 지운다.\n"
    )


def add_to_index(path, product_id):
    ids = json.loads(path.read_text("utf-8")) if path.exists() else []
    if product_id not in ids:
        path.write_text(json.dumps([*ids, product_id], indent=2) + "\n", "utf-8")


def thumbnail(photo, mask, size=160):
    rows, columns = np.where(mask > 0)
    box = np.s_[rows.min() : rows.max() + 1, columns.min() : columns.max() + 1]
    cut = np.dstack([photo, cv2.GaussianBlur(mask * 255, (0, 0), 1.2)])[box]
    small = cv2.resize(
        cut, None, fx=size / max(cut.shape), fy=size / max(cut.shape), interpolation=cv2.INTER_AREA
    )
    height, width = small.shape[:2]
    square = np.zeros((size, size, 4), np.uint8)
    square[(size - height) // 2 :, (size - width) // 2 :][:height, :width] = small
    return square


def check_view(photo, mask, points):
    """찾은 자리를 그린 사진. 옷이 아니라고 본 곳은 어둡다."""
    view = photo.copy()
    view[mask == 0] //= 2
    center = points["center"]
    if "tipY" in points:
        for half, y in (("neckHalf", "neck"), ("tipHalf", "tipY"), ("hemHalf", "hemY")):
            for side in (-1, 1):
                cv2.circle(view, (int(center + side * points[half]), int(points[y])), 9, (0, 0, 255), -1)
        return view
    lines = {
        points["top"]: (0, 0, 255),  # 빨강: 맨 위와 맨 아래
        points["bottom"]: (0, 0, 255),
        points["neckFront"]: (0, 200, 0),  # 초록: 목선
        points["top"] + points["collar"]: (255, 0, 255),  # 분홍: 세운 목의 끝
        points["bottom"] - points["hemBand"]: (255, 128, 0),  # 파랑: 밑단 띠의 시작
    }
    for y, color in lines.items():
        cv2.line(view, (0, int(y)), (view.shape[1], int(y)), color, 2)
    return view


if __name__ == "__main__":
    if len(sys.argv) != 4:
        sys.exit(__doc__)
    main(*sys.argv[1:])
