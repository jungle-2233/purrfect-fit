"""강아지 사진 폴더를 통째로 3D로 만들어 사이트와 같은 화면으로 찍고, 사진과 얼마나 다른지 한 번에 본다.

    python check/report.py 사진폴더 결과폴더 [--before 전에_만든_결과폴더] [--only 이름 ...]

사진폴더 안에는 강아지마다 폴더가 있고, 그 안에 front.jpg, left.jpg, right.jpg, back.jpg, belly.jpg 가운데 있는 것만 있으면 된다.
강아지 사진은 레포 밖에 둔다. 결과폴더에는 강아지마다 dog.bin과 그림, 모두를 모은 report.md와 report.jpg가 남는다.
이미 만든 강아지는 건너뛰니, 코드를 고친 뒤에는 새 결과폴더를 쓰고 --before에 앞의 결과폴더를 준다."""

import argparse
import json
import os
import sys
from pathlib import Path

os.environ.setdefault(
    "OMP_WAIT_POLICY", "PASSIVE"
)  # 크롬과 같이 돌 때 서로 기다리며 멈추지 않게 한다
HERE = Path(__file__).parent
sys.path[:0] = [str(HERE.parent / "src"), str(HERE)]

import numpy as np  # noqa: E402
import ruler  # noqa: E402
from browser import Browser, around  # noqa: E402
from dog_look import kind, models  # noqa: E402
from dog_maker.maker import NoDog, make_dog  # noqa: E402
from dog_maker.read_photos import G  # noqa: E402
from PIL import Image, ImageDraw  # noqa: E402

VIEWS = {
    "front": (0, 8),
    "left": (90, 10),
    "right": (-90, 10),
    "site": (50, 16),
}  # 마지막은 사이트에서 처음 보이는 구도
SIDES = ("front", "right", "left", "back", "belly")
PAPER = (233, 229, 222)
WORSE = {
    "color": 2.0,
    "light": 4.0,
    "breed": 1.0,
    "ears": 0.15,
    "hair": 0.4,
}  # 이만큼 넘게 커지면 나빠졌다고 적는다


def flat(picture):
    page = Image.new("RGB", picture.size, PAPER)
    page.paste(picture, (0, 0), picture)
    return page


def breeds(looks):
    """그림마다 견종 이름과 닮은 점수의 평균"""
    seen = [models.match_texts(look, G) for look in looks]
    return {name: float(np.mean([s[name] for s in seen])) for name in G}


def compare(photos, shots):
    """photos, shots: {방향: Dog} → 색기 차이, 밝기 차이(+면 3D가 밝다), 사진에서 1등인 견종과 그 견종에 모자란 점수,
    이마에 견준 귀 높이의 너비 차이(-면 3D의 귀가 묻혔다), 털 길이 차이(+면 3D의 털이 짧다)"""
    off = {}
    for side in photos.keys() & shots.keys():
        real, made = (ruler.measure(d[side], side != "front")["zones"] for d in (photos, shots))
        for name in real.keys() & made.keys():
            gap = ruler.lab(made[name]["color"]) - ruler.lab(real[name]["color"])
            off.setdefault(name, []).append(
                (gap, min(real[name]["cells"], made[name]["cells"]) ** 0.5)
            )
    if not off:
        return {}  # 사진과 3D에서 같이 보이는 부위가 없다
    zones = {n: sum(g * w for g, w in v) / sum(w for _, w in v) for n, v in off.items()}
    ears = [ruler.ears_wide(d["front"]) if "front" in d else None for d in (photos, shots)]
    looks = [
        [models.see_image(kind._crop(dog, False)) for dog in dogs.values()]
        for dogs in (photos, shots)
    ]
    real, made = map(breeds, looks)
    top = max(real, key=real.get)
    return {
        "color": float(np.mean([np.hypot(*g[1:]) for g in zones.values()])),
        "light": float(np.median([g[0] for g in zones.values()])),
        "breed": max(made.values()) - made[top],
        "ears": ears[1] - ears[0] if None not in ears else 0.0,
        "hair": ruler.hair_times(*looks),
        "name": top,
        "looks": max(made, key=made.get),
        "zones": {n: [round(float(x), 1) for x in g] for n, g in zones.items()},
    }


def hair(result):
    """3D의 털이 사진의 몇 배로 보이는지. 전에 만든 결과에는 없을 수 있다"""
    return f"사진의 {np.exp(-result['hair']):.1f}배" if "hair" in result else "안 잼"


def one(folder, out, browser):
    out.mkdir(parents=True, exist_ok=True)
    files = {s: folder / f"{s}.jpg" for s in SIDES if (folder / f"{s}.jpg").exists()}
    size = (
        json.loads((folder / "size.json").read_text()) if (folder / "size.json").exists() else None
    )
    if not (out / "dog.bin").exists():
        photos = {side: browser.shrink(file.read_bytes()) for side, file in files.items()}
        (out / "dog.bin").write_bytes(
            make_dog(photos, weight_of=lambda: (size or {}).get("weightKg"))
        )
    shots, _ = browser.shoot(
        (out / "dog.bin").read_bytes(),
        [around(*v, 560, zoom=1.02) for v in VIEWS.values()],
        size=size,
    )
    seen = {}
    for view, shot in zip(VIEWS, shots, strict=True):
        shot.save(out / f"{view}.png")
        mask = np.asarray(shot)[..., 3] > 128
        ys, xs = np.nonzero(mask)
        box = (xs.min(), ys.min(), xs.max() + 1, ys.max() + 1)
        seen[view] = models.find_joints(flat(shot), mask, box)
    real = {
        s: d
        for s, f in files.items()
        if s != "belly" and (d := models.find_dog(Image.open(f).convert("RGB")))
    }
    result = compare(real, {k: v for k, v in seen.items() if k != "site"}) if real else {}
    (out / "result.json").write_text(json.dumps(result, ensure_ascii=False))
    return result


def sheet(names, photos, out, size=220):
    """한 줄에 강아지 하나: 사진 셋, 3D 넷"""
    page = Image.new("RGB", (size * 7 + 8, size * len(names)), "white")
    for row, name in enumerate(names):
        files = [photos / name / f"{s}.jpg" for s in ("front", "left", "right")]
        for i, file in enumerate(files + [out / name / f"{v}.png" for v in VIEWS]):
            if not file.exists():
                continue
            picture = Image.open(file)
            picture = flat(picture) if picture.mode == "RGBA" else picture.convert("RGB")
            picture.thumbnail((size, size))
            page.paste(picture, (i * size + (8 if i > 2 else 0), row * size))
        ImageDraw.Draw(page).text((4, row * size + 4), str(row + 1), fill="red")
    page.save(out / "report.jpg", quality=88)


def main():
    ask = argparse.ArgumentParser(
        description=__doc__, formatter_class=argparse.RawTextHelpFormatter
    )
    ask.add_argument("photos", type=Path)
    ask.add_argument("out", type=Path)
    ask.add_argument("--before", type=Path)
    ask.add_argument("--only", nargs="*")
    asked = ask.parse_args()
    names = asked.only or sorted(
        p.name for p in asked.photos.iterdir() if (p.is_dir() and any(p.glob("*.jpg")))
    )
    lines, worse, made = [], [], []
    with Browser() as browser:
        for name in names:
            try:
                now = one(asked.photos / name, asked.out / name, browser)
            except NoDog:
                lines.append(f"- {name}: 사진에서 강아지를 찾지 못함")
                continue
            made.append(name)
            if not now:
                lines.append(f"- {len(made)}. {name}: 견줄 부위가 없음. 그림을 눈으로 본다")
                continue
            line = f"- {len(made)}. {name}: 색 차이 {now['color']:.1f}, 밝기 차이 {now['light']:+.1f}, 귀 너비 차이 {now['ears']:+.2f}, 털은 {hair(now)}, 사진은 {now['name']}, 3D는 {now['looks']}"
            old = asked.before and asked.before / name / "result.json"
            if old and old.exists() and (old := json.loads(old.read_text())):
                line += f" (전에는 {old['color']:.1f}, {old['light']:+.1f}, {old['ears']:+.2f}, {hair(old)}, {old['looks']})"
                if any(abs(now[k]) > abs(old.get(k, np.inf)) + much for k, much in WORSE.items()):
                    worse.append(name)
            lines.append(line)
            print(line, flush=True)
    head = [
        f"# 강아지 {len(made)}마리",
        "",
        "나빠진 강아지: " + (", ".join(worse) or "없음") if asked.before else "",
        "",
    ]
    asked.out.mkdir(parents=True, exist_ok=True)
    (asked.out / "report.md").write_text("\n".join(head + lines) + "\n", encoding="utf-8")
    sheet(made, asked.photos, asked.out)
    print(asked.out / "report.md")


if __name__ == "__main__":
    main()
