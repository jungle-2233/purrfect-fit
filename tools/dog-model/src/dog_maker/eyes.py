"""사진 속 눈의 크기와 눈동자 색.
색: 눈만 오려 그림과 글을 견주는 모델(SigLIP)에게 어떤 눈인지 묻고, 그 색인 점들만 골라 읽는다.
점의 색만 보면 눈에 비친 하늘, 눈을 덮은 털, 번쩍인 플래시가 눈동자 색으로 읽힌다.
크기: 어두운 자리의 폭만 재면 눈 둘레의 그늘과 까만 무늬까지 눈으로 재어 크게 나온다. 그 폭과 품종의 보통 눈,
SigLIP이 본 눈의 특징을 함께 넣는 식을, 사람이 눈으로 잰 눈 257개에 맞춰 두고 쓴다(data/eye_size.npz)"""

from pathlib import Path

import numpy as np
from dog_look import models
from PIL import Image
from scipy import ndimage as nd

from .shape import step
from .table import BLUE_EYED
from .white import LIN

LUM = np.array([0.2126, 0.7152, 0.0722])
SIDE = 56  # 눈 둘레를 옮겨 보는 칸 수
HALF = 0.25  # 보는 넓이의 절반(두 눈 사이 거리로 나눈 값)
SMALL = 18  # 두 눈 사이가 이보다 좁게 찍히면(px) 눈동자가 몇 점뿐이라 색을 알 수 없다
FROM = np.hypot(*np.meshgrid(*[np.linspace(-HALF, HALF, SIDE)] * 2))  # 눈 가운데부터의 거리
KINDS = {
    "blue": (
        "a dog's eye with a pale blue iris",
        "a close-up of an ice blue dog eye",
        "a husky's light blue eye with a small black pupil",
    ),
    "amber": ("a dog's eye with a yellow amber iris", "a close-up of a golden amber dog eye"),
    "brown": ("a dog's eye with a brown iris", "a close-up of a warm brown dog eye"),
    "dark": ("a dog's eye with a black iris", "a close-up of a dark, almost black dog eye"),
    "hidden": ("fur without any eye", "a closed eye hidden by fur"),
}
KIND = list(KINDS)
DARK = np.array(
    [0.021, 0.0102, 0.0063]
)  # 사진에서 까맣게만 보이는 눈의 눈동자. 실제로는 짙은 갈색이다
BLUE = np.array([0.20, 0.285, 0.40])
AMBER = np.array([0.30, 0.165, 0.055])
# 눈 색이 옅은 품종. 털 색을 갈색으로 만드는 유전자가 눈동자도 옅게 만든다
LIGHT_EYED = {
    "weimaraner": 0.35,
    "vizsla": 0.18,
    "chesapeake bay retriever": 0.25,
    "dogue de bordeaux": 0.20,
    "cane corso": 0.15,
    "neapolitan mastiff": 0.15,
    "german shorthaired pointer": 0.10,
    "australian shepherd": 0.10,
    "siberian husky": 0.10,
}


with np.load(Path(__file__).parent / "data" / "eye_size.npz") as _file:
    FIT = {k: _file[k].astype(float) for k in _file.files}


def look(image, eyes):
    """두 눈이 KINDS 가운데 무엇으로 보이는지(kinds, 더하면 1)와 특징만으로 짐작한 크기(size, 너비와 높이의 로그).
    눈이 안 보이거나 너무 작으면 None"""
    if len(eyes or []) != 2:
        return None
    at = np.array([e[:2] for e in eyes], float)
    gap = np.hypot(*(at[1] - at[0]))
    if gap < SMALL:
        return None
    views = [_view(image, a, gap) for a in at]
    return dict(kinds=[share(v) for v in views], size=[guess(v) for v in views])


def _view(image, at, gap):
    h = 0.27 * gap
    box = [int(round(v)) for v in (at[0] - h, at[1] - h, at[0] + h, at[1] + h)]
    cut = image.crop(box).convert("RGB").resize((224, 224), Image.BICUBIC)
    return models.see_image.__wrapped__(cut)


def guess(view):
    return (view / np.linalg.norm(view) @ FIT["view"] + FIT["at"]).tolist()


def _dark(gray, at, gap):
    """at 자리의 어두운 덩어리의 (너비, 높이) 셋: 어디까지를 어둡다고 볼지 세 가지로 잰다. 못 믿을 것은 nan. gap으로 나눈 값"""
    S, H = 72, 0.36
    line = np.linspace(-1, 1, S)
    X, Y = np.meshgrid(at[0] + line * H * gap, at[1] + line * H * gap)
    L = nd.gaussian_filter(nd.map_coordinates(gray, [Y, X], order=1, mode="nearest"), 1.0)
    R = np.hypot(*np.meshgrid(line, line))
    low = np.percentile(L[R < 0.35], 12)
    high = np.median(L[(R > 0.55) & (R < 1)])
    out = np.full((3, 2), np.nan)
    for j, t in enumerate((0.2, 0.3, 0.4) if high - low > 45 else ()):
        part, _ = nd.label(nd.binary_opening(nd.binary_fill_holes(L < low + t * (high - low))))
        near = part[(R < 0.40) & (part > 0)]
        if not len(near):
            continue
        it = part == np.bincount(near).argmax()
        if (it & (R > 0.9)).sum() < 0.05 * it.sum():
            out[j] = [np.ptp(np.percentile(v, [5, 95])) * 2 * H / S for v in np.nonzero(it)[::-1]]
    return out


def size(job, usual):
    """눈의 (너비, 높이 / 너비). 너비는 두 눈 사이 거리로 나눈 값. usual: 품종의 보통 너비"""
    usual = float(np.log(usual))
    sizes, sure = [], []
    for k, photo in job.read["photos"].items():
        if not photo.get("eye"):
            continue
        gray = np.asarray(job.images[k].convert("L"), float)
        at = np.array([e[:2] for e in photo["pt"]["eyes"]], float)
        gap = np.hypot(*(at[1] - at[0]))
        for a, q, s in zip(at, photo["eye"]["kinds"], photo["eye"]["size"]):
            dark = np.log(np.clip(_dark(gray, a, gap), 0.08, 0.5)) - FIT["mid"].T
            seen = np.isfinite(dark)
            x = np.stack([np.nan_to_num(dark), seen], 1)  # (셋, 잰 값과 쟀는지, 너비와 높이)
            sizes.append(
                [np.r_[x[:, :, i].ravel(), usual, s[i], 1] @ FIT["mix"][i] for i in (0, 1)]
            )
            sure.append((1.02 - q[KIND.index("hidden")]) * min(gap / 60, 1))
    if not sizes:
        return float(np.exp(0.76 * usual - 0.50)), 0.865
    w, h = np.average(sizes, axis=0, weights=sure)
    return float(np.exp(w)), float(np.exp(h - w))


def share(view):
    s = np.array(list(models.match_texts(view, KINDS).values()))
    s = np.exp(s - s.max())
    return (s / s.sum()).tolist()


def _patch(image, at, gap):
    """at 둘레를 SIDE칸으로 옮긴 빛의 세기"""
    half = HALF * gap
    x0, y0 = (int(np.floor(v - half - 3)) for v in at[:2])
    box = (x0, y0, x0 + int(2 * half) + 7, y0 + int(2 * half) + 7)
    part = LIN[np.asarray(image.crop(box).convert("RGB"))]
    g = np.linspace(-half, half, SIDE)
    y, x = np.meshgrid(at[1] - y0 + g, at[0] - x0 + g, indexing="ij")
    one = lambda c: nd.map_coordinates(
        nd.gaussian_filter(c, half / SIDE), [y, x], order=1, mode="nearest"
    )
    return np.stack([one(part[..., i]) for i in range(3)], -1)


def _color(P, blue, clear=0.0):
    """눈동자인 점들의 색. blue: 파란 눈인지. 파란 점이 없으면 None. clear: 옅은 눈인 정도(붉은 점만 고르지 않는다)"""
    l = P @ LUM
    bright = l ** (1 / 2.2)
    spark = nd.binary_dilation(bright - nd.grey_opening(bright, size=7) > 0.12)
    on = (FROM < 0.13) & ~spark
    if on.sum() < 30:
        on = FROM < 0.13
    q, l = P[on], l[on]
    if blue:
        s = q[:, 2] / q.sum(1) * l**0.35
        t = np.median(q[s >= np.percentile(s, 70)], 0)
        return t if t[2] > 0.85 * t[0] else None
    keep = l >= np.percentile(l, 40)
    q, l = q[keep], l[keep]
    s = q[:, 0] / q.sum(1)
    return np.median(q[s >= np.percentile(s, 50 * (1 - clear))], 0)


def blue_prior(breeds):
    """이 강아지가 파란 눈일 만한 정도. 그런 품종이 아니면 푸르게 읽힌 눈은 비친 하늘이거나 어린 강아지의 흐린 눈이다"""
    of = lambda names: sum(breeds.get(n, 0) for n in names)
    may = of(BLUE_EYED) + 0.6 * of(("alaskan malamute", "wolfdog", "greenland dog"))
    return -4.5 + 4.0 * min(may, 1) + 1.2 * of(("siberian husky",))


def irises(job, breeds, side_of, light, pale):
    """두 눈의 눈동자 색 → {-1: (파란 눈인지, 색), 1: ...}, 고른 까닭.
    breeds: {품종: 비율}. side_of(사진, 자리): 3D의 어느 쪽 눈인지. light(사진): 사진 색에 곱할 값.
    pale(사진, 자리): 작게 찍혀 AI는 몰라도, 푸르스름하고 밝은 띠가 있는 눈인지"""
    seen = {-1: [], 1: []}
    bright, pairs = [], []
    for k, photo in job.read["photos"].items():
        if not photo.get("eye"):
            continue
        n = {s: len(S) for s, S in seen.items()}
        at = np.array([e[:2] for e in photo["pt"]["eyes"]], float)
        gap = np.hypot(*(at[1] - at[0]))
        for a, q in zip(at, np.array(photo["eye"]["kinds"])):
            if (s := side_of(k, a)) is None:
                continue
            blue = np.log((q[0] + 0.01) / (1.01 - q[0]))
            bright.append((s, len(seen[s]), pale(k, a), q[1] + q[2] < 0.25))
            P = _patch(job.images[k], a, gap) * light(k)
            # 눈동자가 둘레의 털에 견줘 얼마나 밝은지. 어두운 갈색 눈은 어떤 사진에서도 털보다 훨씬 어둡다
            l = P @ LUM
            glow = np.log((np.median(l[FROM < 0.09]) + 0.002) / (np.median(l[FROM > 0.20]) + 0.002))
            warm = np.log((q[1] + q[2] + 0.01) / (q[3] + q[4] + 0.01))
            warm = 0.60 + 0.11 * np.clip(glow, -3, 0.5) + 0.13 * warm
            w = (1.02 - q[4]) * min(gap / 60, 1)
            # 밝은 털만큼 밝게 찍힌 눈동자는 옅은 눈이다. 감겼거나 흐린 눈으로 읽혀도 이 밝기는 남는다
            clear = float(step(-0.75, -0.45, glow) * step(0.07, 0.13, np.median(l[FROM < 0.09])))
            seen[s].append((w, blue, warm, _color(P, True), _color(P, False, clear), clear))
        if all(len(S) > n[s] for s, S in seen.items()):
            pairs.append((n[-1], n[1]))
    # 절반이 넘는 사진에서 밝은 띠가 보이면, 흐리게 찍혀 띠가 안 보인 눈도 같은 눈으로 친다
    n = sum(b for _, _, b, _ in bright)
    most = n >= 2 and n >= 0.5 * len(bright)
    for s, i, b, dim in bright:
        if b or (most and dim):
            w, blue, *rest = seen[s][i]
            seen[s][i] = w, blue + 3.5, *rest
    both = seen[-1] + seen[1]
    if not both:
        return {}, None
    odd = [seen[1][b][1] - seen[-1][a][1] for a, b in pairs]  # 같은 사진에서 한쪽이 더 파란 정도
    mean = lambda S, i: float(np.average([v[i] for v in S], weights=[v[0] for v in S]))
    prior = blue_prior(breeds)
    fair = sum(v * breeds.get(n, 0) for n, v in LIGHT_EYED.items())
    score = {s: mean(S, 1) + prior if S else None for s, S in seen.items()}
    every = mean(both, 1) + prior
    # 옅은 눈은 그런 품종에서만 믿는다. 다른 품종에서는 눈을 덮은 밝은 털이다
    clear = mean(both, 5) * min(fair / 0.15, 1)
    split = None not in score.values() and min(score.values()) < -0.8 and max(score.values()) > 0.8
    # 작게 찍힌 짝눈은 점수가 어중간하지만, 두 사진 이상에서 늘 같은 쪽만 파랗다
    if not split and len(odd) > 1 and min(score.values()) < 0.5 < max(score.values()):
        if min(odd) > 0.8 or max(odd) < -0.8:
            split = True
            score[min(score, key=score.get)] -= 1.0
    out = {}
    for s, S in seen.items():
        S = S if split else both
        if (score[s] if split else every) > 0:
            t = [v[3] for v in S if v[3] is not None and v[1] > -2]
            a = np.exp(np.mean([np.log(BLUE)] + [np.log(v / (v @ LUM) * 0.27) for v in t], 0))
            l = np.median([v @ LUM for v in t] or [0.4])
            a = 0.55 * a + 0.45 * BLUE
            out[s] = True, a / (a @ LUM) * np.clip(0.75 * l, 0.17, 0.30)
        else:
            a = np.exp(np.average([np.log(v[4] + 1e-3) for v in S], 0, [v[0] for v in S]))
            # 옅은 눈은 노란 회색이나 풀빛이라 분홍빛으로 찍혔으면 되돌린다. 주황빛이 뚜렷하면 호박색 눈이라 그대로 둔다
            low = 0.40 + 0.42 * clear * float(step(0.38, 0.55, np.float32(a[1] / a[0])))
            a = np.array([a[0], np.clip(a[1], low * a[0], (0.66 + 0.26 * clear) * a[0]), a[2]])
            a[2] = np.clip(a[2], 0.14 * a[0], (0.60 + 0.12 * clear) * a[1])
            # 색은 사진에서, 옅은 갈색 쪽으로 반. 옅은 눈은 거의 사진대로
            own = 0.5 + 0.4 * clear
            a = (a / (a @ LUM)) ** own * (AMBER / (AMBER @ LUM)) ** (1 - own)
            w = min(mean(S, 2) + fair, 0.85) + 0.4 * clear
            l = (DARK @ LUM, 0.042, 0.09, 0.125, 0.20)
            l = np.exp(np.interp(w, (0.15, 0.45, 0.65, 0.85, 1.15), np.log(l)))
            t = float(step(0.15, 0.45, np.float32(w)))
            a = np.exp((1 - t) * np.log(DARK / (DARK @ LUM)) + t * np.log(a))
            out[s] = False, a / (a @ LUM) * l
    score = {s: v and round(float(v), 1) for s, v in score.items()}
    return out, dict(score=score, warm=round(mean(both, 2) + fair, 2), clear=round(clear, 2))
