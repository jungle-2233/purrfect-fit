"""GPU 서버를 켠 날 한 번에 재는 것: ① 사진 5장으로 걸리는 시간 ② CPU로 만든 3D와 모습이 같은지 ③ 여러 마리를 맡겼을 때의 메모리.

    python gpu/measure.py 사진.zip 결과폴더 [--device cuda]
    python gpu/measure.py 사진.zip 결과폴더 --crowd   여러 명이 동시에 저장할 때 몇 마리씩 함께 만드는 것이 빠른지만 잰다

사진.zip 안에는 강아지마다 폴더가 있고 그 안에 front.jpg, left.jpg, right.jpg, back.jpg, belly.jpg 가운데 있는 것이 있다.
첫 번째 폴더(이름순)로 시간을 잰다. 강아지 사진은 레포에 넣지 않는다. 끝나면 결과폴더.zip이 생긴다.
모습은 이렇게 견준다. 같은 CPU에서도 만들 때마다 조금씩 달라질 수 있어서, CPU끼리의 차이와 CPU-GPU의 차이를 나란히 적는다.
"""

import argparse
import base64
import contextlib
import gzip
import io
import json
import os
import shutil
import subprocess
import sys
import tempfile
import threading
import time
import urllib.error
import urllib.request
import uuid
import zipfile
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

os.environ.setdefault("OPENBLAS_NUM_THREADS", "1")
os.environ.setdefault("OMP_WAIT_POLICY", "PASSIVE")

import numpy as np
from PIL import Image, ImageDraw, ImageOps
from scipy.spatial import cKDTree

SIDES = ("front", "left", "right", "back", "belly")
PORT = 8300
PICK = (
    0,
    5.6,
    9.6,
    13.0,
    16.6,
)  # 배포 사이트에서 사진 5장을 고른 때(초). 전에 잰 값과 견주려고 같게 둔다
SAVE = 29.8  # 저장을 누른 때
KG = 7.5
SEEN = {
    "shape": 1.0,
    "color": 2.3,
    "fur": 10.0,
}  # 이보다 작으면 나란히 놓아도 알아보기 어렵다고 본다


def say(*words):
    print(time.strftime("%H:%M:%S"), *words, flush=True)


# ── ② 두 3D가 얼마나 다른지


def load(data: bytes) -> dict:
    from dog_maker.binio import Bin

    made = Bin(gzip.decompress(data))
    root, pos, color, _ = made.strands()
    return {
        "skin": made.skin()[0],
        "root": root,
        "pos": pos,
        "color": color,  # 빛의 세기에 비례하는 값
        "fur": np.linalg.norm(np.diff(pos, axis=1), axis=2).sum(1),
        "head": made.h["breed"],
    }


def lab(c):
    xyz = (
        np.clip(c, 0, 1)
        @ np.array([[0.4124, 0.2126, 0.0193], [0.3576, 0.7152, 0.1192], [0.1805, 0.0722, 0.9505]])
        / [0.9505, 1, 1.089]
    )
    f = np.where(xyz > 0.008856, np.cbrt(xyz), 7.787 * xyz + 16 / 116)
    return np.stack([116 * f[:, 1] - 16, 500 * (f[:, 0] - f[:, 1]), 200 * (f[:, 1] - f[:, 2])], 1)


def near(dog, at, count=24):
    """자리마다 둘레 털의 색과 길이의 평균. 털 하나하나의 자리는 조금만 달라도 섞이므로 둘레를 함께 본다"""
    i = cKDTree(dog["root"]).query(at, k=count)[1]
    return lab(dog["color"][i].mean(1)), dog["fur"][i].mean(1)


def differ(a: dict, b: dict) -> dict:
    """shape: 겉면 사이의 거리(몸길이의 %), color: 털색 차이(ΔE, 2.3쯤부터 눈에 보인다), fur: 털 길이 차이(%).
    숫자는 온몸의 95%가 이 안에 든다는 뜻이다"""
    size = np.ptp(a["skin"], 0).max()
    gap = np.r_[cKDTree(a["skin"]).query(b["skin"])[0], cKDTree(b["skin"]).query(a["skin"])[0]]
    at = a["root"][:: max(1, len(a["root"]) // 6000)]
    (ca, fa), (cb, fb) = near(a, at), near(b, at)
    worst = {
        "shape": 100 * gap / size,
        "color": np.linalg.norm(ca - cb, axis=1),
        "fur": 100 * abs(fa - fb) / fa.mean(),
    }
    return {k: round(float(np.percentile(v, 95)), 2) for k, v in worst.items()}


def draw(dog: dict, turn: float, side: int = 420) -> Image.Image:
    """털을 선으로 그린 그림. 사이트의 화면보다 거칠지만 모양과 색은 보인다. turn: 0이면 정면, 90이면 옆"""
    a = np.radians(turn)
    pos = dog["pos"]
    x = pos[..., 0] * np.cos(a) + pos[..., 1] * np.sin(a)
    deep = -pos[..., 0] * np.sin(a) + pos[..., 1] * np.cos(a)
    scale = side * 0.9 / np.ptp(dog["skin"], 0).max()
    px = side * 0.5 + (x - (x.min() + x.max()) / 2) * scale * 0.95
    z = pos[..., 2]
    py = side * 0.5 - (z - (z.min() + z.max()) / 2) * scale * 0.95
    page = Image.new("RGB", (side, side), (233, 229, 222))
    pen = ImageDraw.Draw(page)
    paint = (np.clip(dog["color"], 0, 1) ** 0.5 * 255).astype(int)
    for i in np.argsort(-deep.mean(1)):  # 먼 털부터
        pen.line(list(zip(px[i], py[i], strict=True)), fill=tuple(paint[i]), width=2)
    return page


def make_all(dogs: dict[str, dict], out: Path, label: str, times: int) -> None:
    """강아지마다 times번씩 만들어 둔다. 어디서 만드는지는 DOG_DEVICE가 정한다"""
    from dog_look import models
    from dog_maker import maker, read_photos

    read_photos.ready()
    for again in range(times):
        for name, photos in dogs.items():
            maker._jobs.clear()
            for function in (
                read_photos.see,
                read_photos.see_face,
                models.find_dog,
                models.see_image,
            ):
                forget(function)
            began = time.time()
            data = maker.make_dog(photos, weight_of=lambda: KG)
            (out / f"{name}.{label}{again}.bin").write_bytes(data)
            say(f"  {label} {name} {again + 1}번째 {time.time() - began:.0f}초")


def forget(function) -> None:
    """dog_look.models.once가 기억한 답을 지운다"""
    for cell in function.__closure__:
        if isinstance(cell.cell_contents, dict):
            cell.cell_contents.clear()


def compare_looks(dogs: dict[str, dict], out: Path) -> dict:
    result = {}
    for name, photos in dogs.items():
        made = {f.name.split(".")[1]: load(f.read_bytes()) for f in out.glob(f"{name}.*.bin")}
        cpu, there = made["cpu0"], made["gpu0"]
        same = differ(cpu, made["cpu1"])
        gap = min((differ(one, there) for one in (cpu, made["cpu1"])), key=lambda g: g["color"])
        if all(gap[k] <= SEEN[k] for k in SEEN):
            verdict = "거의 같음"
        elif all(gap[k] <= max(SEEN[k], same[k]) for k in SEEN):
            verdict = "CPU로 두 번 만들 때만큼만 다름"
        else:
            verdict = f"{name}.jpg에서 눈으로 확인"
        result[name] = {"CPU끼리": same, "CPU와 GPU": gap, "판정": verdict}
        front = ImageOps.exif_transpose(Image.open(io.BytesIO(photos["front"]))).convert("RGB")
        page = Image.new("RGB", (420 * 3, 840), "white")
        page.paste(ImageOps.pad(front, (420, 420), color="white"), (0, 0))
        for i, dog in enumerate((cpu, there)):
            for row, turn in enumerate((0, 90)):
                page.paste(draw(dog, turn), (420 * (i + 1), 420 * row))
        page.save(out / f"{name}.jpg", quality=90)
    return result


# ── ①과 ③ 진짜 서버를 켜고 화면처럼 부탁한다


class Site:
    def __init__(self, out: Path, device: str, makers: int = 1) -> None:
        self.folder = tempfile.mkdtemp()
        env = os.environ | {"DOG_DEVICE": device, "S3_BUCKET": "", "DOG_MAKER_DIR": self.folder}
        env["DOG_MAKERS"] = str(makers)
        self.log = (out / "server.log").open("w")
        command = [sys.executable, "-m", "uvicorn", "dog_maker.server:app", "--port", str(PORT)]
        self.process = subprocess.Popen(command, env=env, stdout=self.log, stderr=self.log)  # noqa: S603
        self.gpu_mb = 0
        threading.Thread(target=self._watch_gpu, daemon=True).start()
        began = time.time()
        while time.time() - began < 300:
            time.sleep(1)
            try:
                if self.call("GET", "/health")["makers"] == makers:
                    say(f"  서버 준비 {time.time() - began:.0f}초")
                    return
            except OSError:
                if self.process.poll() is not None:
                    break
        raise SystemExit("서버가 켜지지 않았습니다. 결과폴더의 server.log를 보세요")

    def _watch_gpu(self) -> None:
        ask = ["nvidia-smi", "--query-gpu=memory.used", "--format=csv,noheader,nounits"]
        while shutil.which("nvidia-smi") and self.process.poll() is None:
            done = subprocess.run(ask, capture_output=True, text=True)  # noqa: S603
            self.gpu_mb = max(self.gpu_mb, *map(int, done.stdout.split() or [0]))
            time.sleep(0.5)

    @property
    def peak_gb(self) -> float:
        """서버와 옆에서 함께 만드는 프로세스들이 가장 많이 쓴 메모리의 합"""
        me = str(self.process.pid)
        kb = 0
        for file in Path("/proc").glob("[0-9]*/status"):
            with contextlib.suppress(OSError):  # 보는 사이에 끝난 프로세스
                about = dict(line.split(":", 1) for line in file.read_text().splitlines())
                if me in (file.parent.name, about["PPid"].strip()) and "VmHWM" in about:
                    kb += int(about["VmHWM"].split()[0])
        return round(kb / 1e6, 1)

    def call(self, method: str, path: str, body: dict | None = None) -> dict:
        data = None if body is None else json.dumps(body).encode()
        ask = urllib.request.Request(f"http://127.0.0.1:{PORT}{path}", data, method=method)
        ask.add_header("Content-Type", "application/json")
        with urllib.request.urlopen(ask, timeout=120) as answer:  # noqa: S310
            got = answer.read()
        return json.loads(got) if got[:1] == b"{" else {}

    def close(self) -> None:
        self.process.terminate()
        self.process.wait()
        shutil.rmtree(self.folder)


def as_site_sends(photo: bytes) -> str:
    """사이트처럼 1280px로 줄인다. 한 점의 색을 바꿔, 기억해 둔 답을 쓰지 않게 한다"""
    image = ImageOps.exif_transpose(Image.open(io.BytesIO(photo))).convert("RGB")
    image.thumbnail((1280, 1280))
    image.putpixel((0, 0), tuple(uuid.uuid4().bytes[:3]))
    file = io.BytesIO()
    image.save(file, "PNG" if max(image.size) < 400 else "JPEG", quality=80)
    kind = "png" if max(image.size) < 400 else "jpeg"
    return f"data:image/{kind};base64," + base64.b64encode(file.getvalue()).decode()


def order(site: Site, photos: dict, pick, save: float) -> dict:
    """사진을 pick(초)마다 고르고 save에 저장한다. 고르고 1.5초 동안 더 안 고르면 화면은 미리 만들게 한다"""
    images, screen, posts = [], uuid.uuid4().hex, []
    sends = [as_site_sends(photo) for photo in photos.values()]
    began = time.time()

    def at(when):
        time.sleep(max(0, began + when - time.time()))

    def early():
        body = {"images": images[:], "draftId": screen, "isEarly": True}
        site.call("POST", "/dogs", body)

    for angle, sent, when in zip(photos, sends, pick, strict=False):
        at(when)
        images.append({"angle": angle, "imageUrl": sent})
        site.call("POST", "/photos", images[-1])
        for post in posts:
            post.cancel()
        posts = [threading.Timer(1.5, early)]
        posts[0].start()
    at(save)
    posts[0].cancel()
    dog_id = site.call("POST", "/dogs", {"images": images, "weightKg": KG})["id"]
    steps = []
    while True:
        now = site.call("GET", f"/dogs/{dog_id}")
        step = now.get("step") or now["status"]
        if not steps or steps[-1][0] != step:
            steps.append((step, round(time.time() - began, 1)))
        if now["status"] in ("done", "failed"):
            break
        time.sleep(0.2)
    took = time.time() - began
    last = pick[min(len(photos), len(pick)) - 1]
    return {
        "status": now["status"],
        "마지막 사진부터": round(took - last, 1),
        "저장부터": round(took - save, 1),
        "steps": steps,
    }


def three_at_once(site: Site, dogs: list[dict]) -> list[dict]:
    answers = [None] * len(dogs)

    def one(i):
        time.sleep(2 * i)
        photos = dogs[i]
        answers[i] = order(site, photos, [0.5 * k for k in range(len(photos))], 3)

    people = [threading.Thread(target=one, args=(i,)) for i in range(len(dogs))]
    for person in people:
        person.start()
    for person in people:
        person.join()
    return answers


def save_now(site: Site, photos: dict) -> float | str:
    try:
        answer = order(site, photos, [0] * 5, 0.5)
    except urllib.error.HTTPError as error:
        if error.code != 503:
            raise
        return "줄이 길어 안 받음"  # 사이트에서는 지금 서버가 대신 만든다
    return answer["저장부터"] if answer["status"] == "done" else "실패"


def crowd(out: Path, device: str, dogs: list[dict]) -> dict:
    """여러 명이 같은 때에 사진을 고르고 바로 저장한다 → 저장부터 다 될 때까지의 시간(초), 빠른 사람부터"""
    result = {}
    for makers in (1, 2, 3, 4):
        try:
            site = Site(out, device, makers)
        except SystemExit:
            result[f"{makers}마리씩"] = "켜지지 않음"  # 메모리가 모자라다
            break
        times = {}
        try:
            for people in (1, 3, 5, 10):
                with ThreadPoolExecutor(people) as pool:
                    photos = [dogs[i % len(dogs)] for i in range(people)]
                    answers = list(pool.map(lambda one: save_now(site, one), photos))
                took = times[f"{people}명"] = sorted(one for one in answers if type(one) is float)
                took += sorted(one for one in answers if type(one) is str)
                say(f"  {makers}마리씩, {people}명:", times[f"{people}명"])
            times["메모리(GB)"], times["GPU 메모리(MB)"] = site.peak_gb, site.gpu_mb
        finally:
            site.close()
        result[f"{makers}마리씩"] = times
    return result


def finish(out: Path, result: dict) -> None:
    (out / "result.json").write_text(json.dumps(result, ensure_ascii=False, indent=1))
    shutil.make_archive(str(out), "zip", out)
    print("\n===== 결과 =====")
    print(json.dumps(result, ensure_ascii=False, indent=1))


def main() -> None:
    ask = argparse.ArgumentParser(description=__doc__)
    ask.add_argument("photos", type=Path)
    ask.add_argument("out", type=Path)
    ask.add_argument("--device", default="cuda")
    ask.add_argument("--crowd", action="store_true")
    ask.add_argument("--make", nargs=2, help="안에서 쓴다: 이름표와 횟수만큼 만들고 끝낸다")
    args = ask.parse_args()
    args.out.mkdir(parents=True, exist_ok=True)
    dogs: dict[str, dict] = {}
    with zipfile.ZipFile(args.photos) as file:
        for path in sorted(file.namelist()):
            name, _, side = path.partition("/")
            if side.removesuffix(".jpg") in SIDES:
                dogs.setdefault(name, {})[side.removesuffix(".jpg")] = file.read(path)
    dogs = {n: {s: p[s] for s in SIDES if s in p} for n, p in dogs.items()}
    if args.make:
        return make_all(dogs, args.out, args.make[0], int(args.make[1]))

    import torch

    result = {"torch": torch.__version__, "cores": os.cpu_count(), "device": args.device}
    if args.device == "cuda":
        if not torch.cuda.is_available():
            raise SystemExit("GPU가 안 잡힙니다. nvidia-smi가 되는지 먼저 보세요")
        result["gpu"] = torch.cuda.get_device_name()
    say("재는 기계:", result)

    if args.crowd:
        say("여러 명이 동시에 저장할 때 (약 10분)")
        result["동시에 저장"] = crowd(args.out, args.device, list(dogs.values()))
        return finish(args.out, result)

    say("1/3 사진 5장으로 걸리는 시간")
    site = Site(args.out, args.device)
    five = next(iter(dogs.values()))
    try:
        result["전에 잰 것과 같은 간격"] = [order(site, five, PICK, SAVE) for _ in range(2)]
        result["한꺼번에 고르고 바로 저장"] = [order(site, five, [0] * 5, 0.5) for _ in range(2)]
        result["한 명일 때"] = {"메모리(GB)": site.peak_gb, "GPU 메모리(MB)": site.gpu_mb}
        say("2/3 세 명이 2초 간격으로 함께")
        result["세 명"] = three_at_once(site, list(dogs.values())[:3])
        result["세 명일 때"] = {"메모리(GB)": site.peak_gb, "GPU 메모리(MB)": site.gpu_mb}
    finally:
        site.close()

    say("3/3 CPU로 만든 것과 GPU로 만든 것 견주기 (가장 오래 걸립니다)")
    me = [sys.executable, __file__, str(args.photos), str(args.out)]
    makers = [
        subprocess.Popen([*me, "--make", *how], env=os.environ | {"DOG_DEVICE": device})  # noqa: S603
        for device, how in (("cpu", ("cpu", "2")), (args.device, ("gpu", "1")))
    ]
    if any(one.wait() for one in makers):
        raise SystemExit("3D를 만들다 멈췄습니다")
    result["모습"] = compare_looks(dogs, args.out)

    finish(args.out, result)
    for name, one in result["모습"].items():
        print(f"{name}: {one['판정']}", one["CPU와 GPU"])


if __name__ == "__main__":
    main()
