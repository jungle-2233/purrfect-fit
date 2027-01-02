"""사진에서 읽은 눈, 코, 윤곽에 얼굴과 귀 모양을 맞추고, 사진을 찍은 각도(카메라)를 찾는다."""

import copy
import functools
import logging
import time
from dataclasses import dataclass, field

import numpy as np
from scipy.optimize import least_squares
from scipy.spatial import cKDTree
from skimage import measure

from . import anydog, beside, hair, shape
from . import ndimage as nd
from .cam import face_camera, face_errors, height, proj, start, turn
from .shape import V, fold, length, shift, smin, step, together
from .stopping import check
from .table import T

log = logging.getLogger(__name__)
# 처진 귀는 사진을 찍은 순간 들려 있을 때가 많아, 윤곽에 맞춘 값을 서 있을 때의 귀로 되돌린다
PERK = 4  # 이 각도에서 3도까지만 더 벌어진다. 고개를 숙인 사진의 들린 귀를 그대로 쓰면 양옆으로 튀어나온다
SIDE = 6  # 눈이 하나만 보이는 사진은 거의 옆에서(64도 넘게) 찍은 것이다. 덜 돌아간 각도에 주는 벌점
CAMS = 4  # 사진들의 카메라를 바꿔 보는 시간이 머리의 값 몇 개를 바꿔 보는 시간과 같은지
WIDE = 0.42  # 반폭은 길이의 이만큼까지
# 둥글게 깎은 머리는 얼굴을 통째로 공으로 만든다. 안 깎은 강아지에 쓰면 다른 견종으로 보여서, 점수가 이만큼 더 높아야 믿는다.
# 깎은 두 마리는 깎지 않은 이름보다 2.3 넘게 높았고, 안 깎은 두 마리는 2.3 넘게 낮았다
TRIMMED = {"pomeranian with a short round haircut": 1.2}
BALL = 0.55  # 머리를 한 공으로 깎은 강아지로 볼 값(read_photos.BALL). 250마리로 쟀을 때 공 모양은 0.9부터, 아닌 강아지는 0.2까지였다
CURLS = 1.35  # 본래 곱슬인 품종에는 더 받는 값. 귀가 늘어진 골든두들이 1.8, 공 모양으로 깎은 푸들이 2.4였다

NEAR = 0.2  # 부위 값이 품종끼리 다른 정도(표준편차)의 이만큼까지는 달라도 눈에 안 보인다


def trust(breeds, kg, k=5):
    """믿을 품종 k개와 점수. 손님이 넣은 몸무게(kg)가 품종의 보통 몸무게와 많이 다르면 그 품종을 덜 믿는다(강아지·성견 차이를 봐서 1.6배까지는 봐준다)"""
    far = lambda n: (
        min(4.0, 1.2 * (max(abs(np.log(kg / T[n]["cm"]["weightKg"])) - 0.47, 0) / 0.40) ** 2)
        if kg
        else 0
    )
    return sorted(
        [(n, s - far(n) - TRIMMED.get(n, 0)) for n, s in breeds if not n.startswith("mixed")],
        key=lambda a: -a[1],
    )[:k]


def mix(breeds, kg, beta=1.1):
    """→ 믿을 품종 이름과 섞는 비율(합이 1)"""
    br = trust(breeds, kg)
    s = np.array([v for _, v in br])
    w = np.exp((s - s[0]) * beta)
    return [n for n, _ in br], w / w.sum()


def say(*a):
    log.debug(" ".join(str(x) for x in a))


def _tail_in(job, n):
    """사진 n의 윤곽에서 등 위로 나온 넓이, 뒤로 처진 넓이, 등 쪽으로 넘어온 정도. 옆모습이 아니면 None"""
    g = job.found[n]
    m = nd.binary_opening(g.mask, iterations=1)
    P = g.points.copy()
    sc = g.scores
    if min(sc[[5, 6, 11, 12]].max(), 1) < 0.3:
        return None
    sx, hx = P[[5, 6], 0].mean(), P[[11, 12], 0].mean()
    y, x = np.nonzero(m)
    if abs(sx - hx) < 0.28 * np.ptp(x):
        return None
    if sx < hx:
        m = m[:, ::-1]
        w = m.shape[1] - 1
        sx, hx = w - sx, w - hx
    if hx < 0 or sx >= m.shape[1]:
        return None  # 얼굴만 크게 찍은 사진: 어깨나 엉덩이가 사진 밖이다
    g = sx - hx
    T0 = [np.flatnonzero(m[:, int(v)]) for v in np.linspace(hx + 0.3 * g, hx + 0.7 * g, 12)]
    T0 = [t for t in T0 if len(t) > 4]
    if len(T0) < 6:
        return None
    back = np.median([t.min() for t in T0])
    belly = np.percentile([t.max() for t in T0], 25)
    H = max(belly - back, 4)
    y, x = np.nonzero(m)
    up = (x < hx + 0.15 * g) & (y < back - 0.22 * H)
    mid = m[int(back + 0.45 * H)]
    rear = int(hx)
    while rear > 0 and mid[rear]:
        rear -= 1
    # 등 높이로 뻗은 꼬리는 처진 것이 아니다. 북슬한 꼬리는 윤곽이 끊겨 밑동만 남기도 한다
    hang = (x < rear - 0.10 * g) & (y > back + 0.25 * H) & (y < back + H)
    a, b = up.sum() / H**2, hang.sum() / H**2
    over = float((x[up] > rear + 0.05 * g).mean()) if up.sum() > 5 else 0
    say(
        n,
        "꼬리 윤곽 위",
        round(float(a), 2),
        "뒤",
        round(float(b), 2),
        "등 위로",
        round(over, 2),
    )
    return a, b, over


def _tail_seen(job):
    """옆모습 사진의 윤곽에서 꼬리가 등 위로 섰는지(up), 아래로 처졌는지(hang)"""
    r = [v for v in shape.each(functools.partial(_tail_in, job), job.read["photos"]) if v]
    if not r:
        return None, 0
    a, b, o = np.median(np.array(r), 0)
    return ("up" if a > 0.10 and a > b * 0.8 else "hang" if b > 0.07 else "none"), o


def recut(ball, usual, coats, share):
    """사진에서 읽은 머리 모양이 품종의 보통 미용과 다르면 대신 쓸 털. 말티즈나 시추를 비숑처럼 둥글게 깎았으면 비숑의 털,
    비숑인데 귀를 따로 늘어뜨렸으면 말티푸의 털이다. 얼굴과 몸은 품종대로 둔다.
    ball: 머리와 귀를 한 공으로 깎은 정도(read_photos.BALL, 못 봤으면 None), usual: 품종으로 고른 털,
    coats, share: 섞는 품종마다의 털과 비율"""
    clipped = [bool(c.get("round")) or c["type"] in ("long", "wavy", "curly") for c in coats]
    if ball is None or np.dot(share, clipped) <= 0.5:
        return None
    cut = usual.get("round", 0)
    if cut == 2:
        return None if ball > BALL else T["maltipoo"]["coat"]
    # 온몸이 곱슬이면 귀가 따로 늘어진 강아지(골든두들)도 조금은 공처럼 읽힌다
    return T["bichon frise"]["coat"] if ball > BALL + CURLS * (usual["type"] == "curly") else None


def lying(c, roll):
    """카메라 c에서 본 머리가, 사진 속 두 눈의 기울기(roll, 도)로는 설명되지 않게 옆으로 누운 정도(sin).
    눈 둘과 코만으로는 정면을 보는 얼굴이 "고개를 크게 돌리고 옆으로 누운 얼굴"로도 똑같이 맞는다"""
    up, eyes = float(turn(c[:3])[0, 2]), float(np.sin(np.radians(roll)))
    return max(up - max(eyes, 0), 0) + min(up - min(eyes, 0), 0)


def upside_down(c, roll):
    """카메라 c에서 본 머리가, 사진 속 얼굴의 기울기(roll, 도)와 반대로 거꾸로 선 정도(sin). 코가 눈 사이로 올라온, 위를 보는 얼굴은
    턱을 위로 하고 누운 얼굴로도 똑같이 맞는다"""
    up, r = turn(c[:3])[:, 2], np.radians(roll)
    return max(float(up[1] * np.cos(r) - up[0] * np.sin(r)), 0)


def screen_order(eyes, nose):
    """두 눈을 바로 선 얼굴에서 보이는 차례로: [화면의 왼쪽, 오른쪽]. 코가 눈 아래에 있는 쪽이 바로 선 얼굴이다.
    위를 보는 얼굴은 코가 눈 사이까지 올라와서, 코가 눈보다 뚜렷이 위에 있을 때만 거꾸로 누운 얼굴로 본다"""
    a, b = eyes[1] - eyes[0], nose - eyes.mean(0)
    below = (a[0] * b[1] - a[1] * b[0]) / max(float(a @ a), 1e-6)
    return eyes[::-1] if below < -0.25 or (below < 0.25 and a[0] < 0) else eyes


def roll_of(o, s=0):
    """사진 속 얼굴이 옆으로 기운 각도(시계 방향 +)"""
    e = dict(o["ev"])
    if len(o["ev"]) == 2:
        return np.degrees(np.arctan2(*(e[1] - e[-1])[::-1]))
    v = o["nose"] - o["ev"][0][1]
    return (np.degrees(np.arctan2(v[1], v[0])) - (152 if s > 0 else 28) + 180) % 360 - 180


def lean(c, o):
    """두 눈이 보이는 사진에서 머리가 눈의 기울기보다 더 옆으로 누운 정도"""
    return lying(c, roll_of(o)) if len(o["ev"]) == 2 else 0.0


def prior(job, kg):
    """몸무게가 kg일 때의 부위 값: 품종 점수로 섞는다. 숫자는 가중 평균, 종류(귀·꼬리·털)는 가장 센 쪽"""
    RD = job.read
    names, w = mix(RD["breeds"], kg)
    say("품종", [(n, round(float(x), 2)) for n, x in zip(names, w)])
    vs = [T[n] for n in names]
    A = RD["ask"]["ear"]
    dp = A["drop"] - A["prick"]
    ew = []
    for v, x in zip(vs, w):
        ty = v["ear"]["type"]
        up = ty in ("prick", "semi")
        ew.append(
            x * (np.exp(np.clip(-dp, -6, 6) * (1 if up else -1) * 0.55) if abs(dp) > 0.8 else 1)
        )
    # 사진에서 바로 읽은 값(품종 이름과 따로): 털 길이 9, 귀 종류 5, 털 종류 6, 꼬리 5 ...
    AT = (
        np.average(
            [p["attr"] for p in RD["photos"].values()],
            axis=0,
            weights=[p["trust"] for p in RD["photos"].values()],
        )
        if all("attr" in p for p in RD["photos"].values())
        else None
    )
    ET = ["drop", "prick", "semi", "button", "rose"]
    CT = ["smooth", "dense", "long", "wavy", "curly", "wire"]
    cw = w.copy()
    if AT is not None:
        # 사진에서 귀가 뚜렷하게 보이면 품종 이름보다 사진을 더 믿는다(귀가 선 랫 테리어)
        low, much = (0.04, 1.0) if AT[9:14].max() > 0.8 else (0.08, 0.8)
        ew = [
            x * np.clip(AT[9 + ET.index(v["ear"]["type"])], low, 1) ** much for v, x in zip(vs, ew)
        ]
        cw = np.array(
            [
                x * np.clip(AT[14 + CT.index(v["coat"]["type"])], 0.08, 1) ** 0.8
                for v, x in zip(vs, w)
            ]
        )
        cw /= cw.sum()
        say(
            "사진에서 읽은 털 길이(mm) 몸",
            round(float(np.exp(AT[0])) * 1e3, 1),
            "다리",
            round(float(np.exp(AT[2])) * 1e3, 1),
            "이마",
            round(float(np.exp(AT[4])) * 1e3, 1),
            "귀",
            round(float(np.exp(AT[7])) * 1e3, 1),
            "털",
            dict(zip(CT, AT[14:20].round(2).tolist())),
            "귀",
            dict(zip(ET, AT[9:14].round(2).tolist())),
        )
    ew = np.array(ew) / sum(ew)

    def cat(f, ww):
        c = {}
        [c.__setitem__(f(v), c.get(f(v), 0) + x) for v, x in zip(vs, ww)]
        return max(c, key=c.get)

    def avg(ds, ww):
        K = set().union(*[d.keys() for d in ds])
        o = {}
        for q in K:
            z = [(d[q], x) for d, x in zip(ds, ww) if q in d]
            if isinstance(z[0][0], (int, float)):
                o[q] = float(sum(a * b for a, b in z) / sum(b for _, b in z))
            elif isinstance(z[0][0], (tuple, list)):
                o[q] = (
                    np.array([np.array(a, float) * b for a, b in z]).sum(0) / sum(b for _, b in z)
                ).tolist()
            else:
                o[q] = max(z, key=lambda a: a[1])[0]
        return o

    et = cat(lambda v: v["ear"]["type"], ew)
    tt = cat(lambda v: v["tail"]["type"], w)
    seen, over = _tail_seen(job)
    ct = cat(lambda v: v["coat"]["type"], cw)
    sel = lambda key, ty, ww: (
        [v[key] for v in vs if v[key]["type"] == ty],
        [x for v, x in zip(vs, ww) if v[key]["type"] == ty],
    )
    V = dict(
        face=avg([v["face"] for v in vs], w),
        ear=avg(*sel("ear", et, ew)),
        tail=avg(*sel("tail", tt, w)),
        body=avg([v["body"] for v in vs], w),
        cm=avg([v["cm"] for v in vs], w),
    )
    # 품종 표의 긴 주둥이는 옆모습 사진들에서 잰 것보다 3~4mm 길다
    V["face"]["ny"] += min(0.35 * max(-0.285 - V["face"]["ny"], 0), 0.005)
    co, cw = sel("coat", ct, w)
    usual = co[int(np.argmax(cw))]
    if et == "drop" and (other := recut(RD.get("ball"), usual, [v["coat"] for v in vs], w)):
        co, cw = [other], [1.0]
        ct = other["type"]
    ro = max(zip(cw, [c.get("round", 0) for c in co]))[1]
    cw = np.array(cw) / sum(cw)
    L = [
        np.array([np.array(c["L"][i], float) * x for c, x in zip(co, cw)]).sum(0) for i in range(9)
    ]
    cp = lambda i: (
        -0.10 if ro == 2 and i in (4, 6) else -1.05,
        0.12 if ct == "smooth" else 0.35,
    )
    L = [
        l * (np.exp(np.clip(0.5 * (AT[i] - np.log(np.mean(l))), *cp(i))) if AT is not None else 1)
        for i, l in enumerate(L)
    ]
    V["coat"] = {**co[int(np.argmax(cw))], "L": [l.tolist() for l in L]}
    if RD.get("hair") is not None:
        V["coat"] = hair.grown(V["coat"], RD["hair"])
        ct = V["coat"]["type"]
    L = V["coat"]["L"]
    if et in ("prick", "semi") and np.mean(L[7]) < 0.022:
        L[7] = np.minimum(L[7], 0.0085).tolist()
    V["label"] = names[0]
    G = {
        "curl": "up",
        "plume": "up",
        "up": "up",
        "hang": "hang",
        "level": "hang",
        "dock": "none",
    }
    if (
        seen
        and seen != "none"
        and G[tt] != seen
        and not (tt == "dock" and seen == "up" and V["tail"]["len"] < 0.75)
    ):
        V["tail"] = dict(
            type="hang" if seen == "hang" else ("curl" if over > 0.5 else "up"),
            len=1.0,
            thick=V["tail"]["thick"],
        )
    say("귀", et, round(dp, 1), "꼬리", tt, "→", V["tail"]["type"], "털", ct)
    return V


def _flat(values, at=()):
    """겹겹이 든 표를 {자리: 값} 하나로 편다"""
    if isinstance(values, dict):
        inside = values.items()
    elif isinstance(values, (tuple, list)):
        inside = enumerate(values)
    else:
        return {at: values}
    return {spot: x for key, v in inside for spot, x in _flat(v, (*at, key)).items()}


@functools.cache
def _spread():
    """자리마다 품종끼리 값이 다른 정도(표준편차)"""
    seen = {}
    for breed in T.values():
        for spot, x in _flat(breed).items():
            if isinstance(x, (int, float)):
                seen.setdefault(spot, []).append(x)
    return {spot: float(np.std(xs)) for spot, xs in seen.items()}


def same_look(job, a, b):
    """몸무게가 a일 때와 b일 때의 3D가 눈으로 구별되지 않을지. 다시 만들지를 여기서 정한다.
    품종을 섞는 비율이 6%보다 적게 바뀌었거나, 비율은 더 바뀌었어도 닮은 품종끼리라 부위 값이 거의 그대로면 같다"""
    x, y = (dict(zip(*mix(job.read["breeds"], kg), strict=True)) for kg in (a, b))
    if all(abs(x.get(name, 0) - y.get(name, 0)) < 0.06 for name in x | y):
        return True
    x, y = (_flat({**prior(job, kg), "label": None}) for kg in (a, b))
    if x.keys() != y.keys():
        return False
    is_near = lambda spot, u, v: (
        u == v
        or isinstance(u, float)
        and isinstance(v, float)
        and abs(u - v) < NEAR * _spread().get(spot, 0)
    )
    return all(is_near(spot, x[spot], y[spot]) for spot in x)


def R_(c):
    return turn(c[:3])


def rays(c, q, o, n=30, near=0.10, at=None):
    """사진의 점마다 카메라에서 나가는 광선 위의 자리 n개와 깊이. at: 점마다 볼 자리의 번호들"""
    R = R_(c)
    d = np.c_[(q[:, 0] - o["w"] / 2) / o["f"], (q[:, 1] - o["h"] / 2) / o["f"], np.ones(len(q))]
    z0 = (R @ np.array([0, -0.20, 0.33]) + c[3:])[2]
    z = np.linspace(max(z0 - near, 0.02), z0 + near, n)
    z_ = z[None] if at is None else z[at]
    return ((d[:, None] * z_[..., None] - c[3:]) @ R).astype(np.float32), z


# 얼굴 살의 모양과 귀의 모양에 듣지 않는 값
NOT_FACE = {"el", "ew", "eo", "eb", "eh", "et", "ey", "ez", "er"}
NOT_EAR = {"fw", "st", "fz", "fy", "cw", "ny", "nz", "ns", "mw", "ex", "ez", "er", "cf"}


class Head:
    """값을 바꿔 가며(put) 사진에 맞춰 보는 3D 머리. fur: 자리마다 머리털이 살보다 얼마나 바깥에 있는지"""

    def __init__(self, B, fur):
        self.B, self.fur = B, fur
        self.thick = 1.0  # 머리털 두께가 짐작의 몇 배인지. 윤곽에 맞추며 같이 찾는다

    def put(self, values):
        self.thick = values["cf"]
        self.B.set(**values)

    def skin(self, q, fur, wide=0):
        """귀를 뺀 머리털 겉면까지의 거리. q: fold한 점"""
        B, HF = self.B, self.fur
        with together(q):
            s, m = B.bones(q)
            j = B.jaw(q, wide)
            r = length(shift(np.subtract, shift(np.subtract, q, B.NOSE), V(0, 0.010, 0.004)))
            near = step(0.012, 0.034, r)
            low = step(0.002, 0.012, B.NOSE[2] - q[..., 2]) * step(-0.215, -0.232, q[..., 1])
            off = (HF[1] + (HF[0] * self.thick - HF[1]) * near) * (1 - low) + HF[2] * low
            return smin(s, smin(m, j, 0.004), B.STOP) - off * fur

    def distance(self, p, fur=1.0, seen=None, wide=0):
        """머리털 겉면까지의 거리. seen: 같은 점 p에서 전에 잰 값들. 그 뒤로 관계없는 값만 바뀌었으면 다시 쓴다.
        wide: 입을 벌린 정도(0이면 다문 입). 점마다 달라도 된다"""
        B, HF = self.B, self.fur
        if seen is None:
            q = fold(p)
            return smin(self.skin(q, fur, wide), B.ear_field(q) - HF[3], 0.004)
        if "q" not in seen:
            seen["q"] = fold(p)
        a = (fur, self.thick, *(v for k, v in B.P.items() if k not in NOT_FACE))
        b = tuple(v for k, v in B.P.items() if k not in NOT_EAR)
        if a not in seen:
            seen[a] = self.skin(seen["q"], fur, wide)
        if b not in seen:
            seen[b] = B.ear_field(seen["q"]) - HF[3]
        return smin(seen[a], seen[b], 0.004)

    def marks(self, o):
        """사진 한 장에서 눈과 코의 자리를 견줄 때 쓰는 값들(face_errors가 받는 차례)"""
        B = self.B
        eye = lambda s: B.EYE * np.array([s, 1, 1]) + B.GAZE * np.array([s, 1, 1]) * B.EYE_R * 0.9
        nose = B.NOSE + np.array([0, -0.004, -0.001])
        P = np.array([eye(s) for s, _ in o["ev"]] + [nose])
        p = np.array([v for _, v in o["ev"]] + [o["nose"]])
        two = len(o["ev"]) == 2
        wide = o["nw"]["w"] if o["nw"] and two else 0
        if wide and not 0.36 * o["sp"] < wide < 0.85 * o["sp"]:
            wide = 0
        near = 2 * 0.0138 * B.NOSE_S[0] * o["f"]
        side = 0 if two else o["ev"][0][0]
        return P, p, o["f"], o["w"], o["h"], 0.035 * o["sz"], wide, near, side, SIDE


@dataclass
class _Tries:
    """머리의 값과 카메라를 바꿔 보며 사진과 틀린 정도를 잰다. x: 머리의 값(keys)들, 그다음 사진마다 카메라의 여섯 값. 모두 보통 값에서
    벗어난 정도다. 옆 프로세스에도 보내서(slopes) 여기에는 값만 둔다"""

    head: Head
    photos: list[dict]
    points: list[np.ndarray]  # 사진마다 견줄 점. 윤곽 다음에 귀와 볼 사이
    edge: list[int]  # 그 가운데 윤곽의 수
    cams: list[np.ndarray]
    steps: list[np.ndarray]  # 카메라 값 1이 얼마인지
    base: dict
    keys: list[str]
    usual: np.ndarray
    spread: np.ndarray
    sunk: float  # 머리가 윤곽보다 작은 것을 얼마나 틀린 것으로 볼지
    mouths: list[int] = field(default_factory=list)  # 사진마다 입을 벌린 정도(mouth_of)

    def put(self, x):
        v = self.usual + np.clip(x[: len(self.keys)], -2.6, 2.6) * self.spread
        self.head.put({**self.base, **dict(zip(self.keys, v))})

    def camera(self, x, i):
        at = len(self.keys) + 6 * i
        return self.cams[i] + x[at : at + 6] * self.steps[i]

    def one(self, c, i, far):
        """사진 하나의 틀린 정도. far: 점마다 3D 머리에서 떨어진 거리(px)"""
        o = self.photos[i]
        far = far / (0.035 * o["sz"]) / 1.3
        v, g_ = np.split(far, [self.edge[i]])
        v = np.where(v > 0, v * self.sunk, v)
        g_ = np.maximum(g_, 0)
        return np.concatenate(
            [
                face_errors(c[None], *self.head.marks(o))[0] * 2.5,
                0.5 * (height(c[None]) - 8) / 20 * (len(o["ev"]) == 2),
                [3.0 * lean(c, o)],
                np.sign(v) * np.sqrt(np.log1p(v * v)) * 6 / np.sqrt(max(len(v), 40)),
                np.sqrt(np.log1p(g_ * g_)) * 5 / np.sqrt(max(len(g_), 40)),
            ]
        )

    def mouth_of(self, i):
        """사진 i에서 입을 벌린 정도: 다문 입, 만드는 모양만큼 벌린 입, 그 두 배 가운데 윤곽에 가장 잘 맞는 것.
        모두 벌린 입으로 맞추면 다문 입의 낮은 턱까지 벌린 턱으로 채우느라 주둥이가 얇아진다"""
        c, o = self.cams[i], self.photos[i]
        p, z = rays(c, self.points[i], o)
        bad = []
        for wide in (0, 1, 2):
            d = self.head.distance(p, wide=wide)
            j = d.argmin(1)
            v = self.one(c, i, d[np.arange(len(j)), j] * o["f"] / z[j])
            bad.append(float((v**2).sum()) * (1 if wide else 0.93))  # 비슷하면 다문 입
        return int(np.argmin(bad))

    def all(self, x):
        """→ (사진마다 틀린 정도, 사진마다 광선에서 머리에 가까운 여덟 곳)"""
        self.put(x)
        r, spot = [], []
        for i, (q, o) in enumerate(zip(self.points, self.photos)):
            p, z = rays(self.camera(x, i), q, o)
            d = self.head.distance(p, wide=self.mouths[i])
            j = d.argmin(1)
            r.append(self.one(self.camera(x, i), i, d[np.arange(len(j)), j] * o["f"] / z[j]))
            spot.append(np.argpartition(d, 8, 1)[:, :8])
        return r, spot

    def near(self, todo, spot):
        """todo의 (카메라, 사진 번호)마다 머리에 가까웠던 자리(spot)들만 한데 모은다 → (점, 점마다 입을 벌린 정도, 거리에서 틀린 정도를 내는 함수)"""
        ps, zs = zip(*(rays(c, self.points[i], self.photos[i], at=spot[i]) for c, i in todo))
        many = [p[..., 0].size for p in ps]
        cut = np.cumsum(many)[:-1]
        wide = np.repeat([self.mouths[i] for _, i in todo], many)

        def errors(d):
            for (c, i), z, d in zip(todo, zs, np.split(d, cut)):
                d = d.reshape(spot[i].shape)
                a, j = np.arange(len(d)), d.argmin(1)
                yield self.one(c, i, d[a, j] * self.photos[i]["f"] / z[spot[i][a, j]])

        return np.concatenate([p.reshape(-1, 3) for p in ps]), np.float32(wide), errors

    def slopes(self, x, r, spot):
        """값을 하나씩 조금 바꿔 볼 때 틀린 정도가 변하는 빠르기(줄: 틀린 정도, 열: 값)"""
        every, hands = range(len(self.keys)), beside.how_many() - 1
        many = max((len(every) + CAMS) // (hands + 1) - CAMS, 0) if hands else len(every)
        mine, rest = every[:many], every[many:]
        pieces = [(mine, True), *((rest[k::hands], False) for k in range(hands))]
        answers = beside.share(_slopes, [(self, x, r, spot, *piece) for piece in pieces])
        J = np.zeros((sum(map(len, r)), len(x)))
        for (some, _), (columns, cams) in zip(pieces, answers):
            J[:, list(some)] = columns
            if cams is not None:
                J[:, len(every) :] = cams
        return J


def _slopes(tries, x, r, spot, some, with_cams, h=0.03):
    """slopes에서 머리의 값 가운데 some번째들의 열과 카메라 값들의 열. 조금만 바꾸면 머리에 가까운 자리도 거의 그대로라, 가까웠던 여덟 곳만 다시 잰다"""
    nk, count = len(tries.keys), len(tries.photos)
    at_ = np.cumsum([0] + [len(v) for v in r])
    moved = lambda j: x + h * (np.arange(len(x)) == j)
    cams = np.zeros((at_[-1], 6 * count)) if with_cams else None
    if with_cams:  # 카메라 값은 그 사진에만 듣는다
        todo = [(tries.camera(moved(nk + 6 * i + j), i), i) for i in range(count) for j in range(6)]
        p, wide, errors = tries.near(todo, spot)
        for j, ((_, i), v) in enumerate(zip(todo, errors(tries.head.distance(p, wide=wide)))):
            cams[at_[i] : at_[i + 1], j] = (v - r[i]) / h
    columns = np.zeros((at_[-1], len(some)))
    if some:
        p, wide, errors = tries.near([(tries.camera(x, i), i) for i in range(count)], spot)
    seen = {}
    for at, j in enumerate(some):
        tries.put(moved(j))
        for i, v in enumerate(errors(tries.head.distance(p, seen=seen, wide=wide))):
            columns[at_[i] : at_[i + 1], at] = (v - r[i]) / h
    return columns, cams


@dataclass
class _Ears:
    """귀의 값을 바꿔 보며 사진과 다른 정도를 잰다. e: 귀 값들(품종의 보통 값에서 벗어난 정도, 마지막은 귀 끝의 뾰족함).
    옆 프로세스에도 보내서 여기에는 값만 둔다"""

    B: object
    face: dict  # 귀 말고 다른 부위까지의 값
    keys: list[str]
    usual: np.ndarray
    spread: np.ndarray
    tip: float  # 귀 끝의 보통 뾰족함
    fur: float  # 귀털의 두께

    def put(self, e, B):
        """귀 값들을 B에 넣는다"""
        most = np.full(len(self.keys), 2.6)
        if B.kind in ("prick", "semi"):
            most[:2] = 4.5  # 품종 표의 귀는 실제보다 작을 때가 많아 크기는 넓게 찾는다
        v = self.usual + np.clip(e[:-1], -most, most) * self.spread
        v = dict(zip(self.keys, v.tolist()))
        if B.kind == "prick":
            B.V["ear"]["blunt"] = float(np.clip(self.tip + 0.16 * e[-1], 0.36, 1.05))
        B.set(**{**self.face, **v})
        return v

    def off(self, e, spots):
        """귀 자리의 점마다 3D와 사진이 다른 정도. 윤곽의 점만 재면, 얇은 귀가 사진 밖으로 나가도 틀린 줄 모른다"""
        B = copy.copy(self.B)  # 여러 값을 옆 스레드에서 함께 넣어 본다
        B.V = {**B.V, "ear": {**B.V["ear"]}}
        self.put(e, B)
        q, far, unit, dog, bare = spots
        d = B.ear_field(q) - self.fur
        d = d.min(1) / far[d.argmin(1)] * unit
        return (_full(np.minimum(d, bare)) - dog) * 9 / np.sqrt(len(dog))

    def gap(self, e, spots):
        return float((self.off(e, spots) ** 2).sum() / 2)


def _full(d):
    """윤곽에서 d만큼 바깥인 점이 강아지인 정도"""
    return 1 / (1 + np.exp(np.clip(d / 0.35, -30, 30)))


def _fit_ears(ears, use, sure, start):
    """start에서 시작해 use의 사진들에 맞는 귀 값들을 찾는다 → (값들, 틀린 정도). 뒤에는 둘째 사진부터의 벌어진 각도가 얼마나 다른지가 붙는다"""
    n, turn = len(ears.keys) + 1, ears.keys.index("eo")
    at = lambda x, i: np.r_[x[:turn], x[turn] + (x[n + i - 1] if i else 0), x[turn + 1 : n]]
    miss = lambda x: np.concatenate(
        [x[:n] * sure, x[n:] * 0.5]
        + [ears.off(at(x, i), s) * (0.7 if i else 1) for i, s in enumerate(use)]
    )
    one = np.eye(n + len(use) - 1) * 0.06

    def slope(x):
        now, *moved = shape.each(miss, [x, *(x + h for h in one)])
        return (np.stack(moved, 1) - now[:, None]) / 0.06

    s = least_squares(miss, np.r_[start, np.zeros(len(use) - 1)], slope, max_nfev=12)
    return s.x, s.cost


def fit(job):
    """→ (부위 값 look, 사진마다의 카메라)"""
    RD = job.read
    t0 = time.time()

    # 1. 품종 점수로 부위 값을 섞는다
    V = prior(job, job.weight_kg)

    def bright(n):
        im = np.asarray(job.images[n])
        m = job.found[n].mask
        m = (
            nd.zoom(
                m.astype(np.uint8),
                (im.shape[0] / m.shape[0], im.shape[1] / m.shape[1]),
                order=0,
            )
            > 0
        )
        L = im.astype(float) @ np.array([0.3, 0.59, 0.11])
        return np.percentile(L[m], 65) / max(np.percentile(L, 96), 90)

    V["bright"] = round(float(np.median(shape.each(bright, RD["photos"]))), 2)
    say("밝기", V["bright"])
    B = anydog.Any().load(V)
    shape.B = B

    def headfur():
        """머리 윤곽이 살보다 얼마나 바깥에 있는지(털 두께)"""
        c = V["coat"]
        k = {
            "smooth": 0.20,
            "dense": 0.42,
            "long": 0.16,
            "wavy": 0.30,
            "curly": 0.50,
            "wire": 0.42,
        }[c["type"]] * (1.2 if c.get("round") else 1)
        cr, br, be = [float(np.mean(c["L"][i])) for i in (4, 5, 6)]
        return (
            cr * k + 0.0006,
            br * 0.35 + 0.0006,
            be * k + 0.0006,
            float(np.mean(c["L"][7])) * k * 0.6 + 0.0006,
        )

    MN = (
        0.30
        if V["coat"]["type"] == "dense"
        and V["ear"]["type"] == "drop"
        and np.mean(V["coat"]["L"][1]) > 0.050
        else 1.0
    )  # 사자 갈기가 있는 큰 개: 윤곽은 머리가 아니라 갈기라서, 머리가 윤곽보다 작은 것은 조금만 틀린 것으로 본다
    head = Head(B, headfur())
    HF, headsdf, marks = head.fur, head.distance, head.marks
    # 2. 쓸 사진: 코와 눈이 보이는 것
    PH = {}
    for n, r in RD["photos"].items():
        p = r["pt"]
        w, h = r["size"]
        if not p["nose"] or not p["eyes"]:
            continue
        e = np.array([v[:2] for v in p["eyes"]])
        no = np.array(p["nose"][:2])
        f = 1.0 * max(w, h)
        m = e.mean(0)
        d = np.hypot(*(no - m))
        if len(e) == 2:
            e = screen_order(e, no)
            ev = [(1, e[1]), (-1, e[0])]
            sp = np.hypot(*(e[1] - e[0]))
        else:
            sp = 0
            ev = [(1 if no[0] < e[0][0] else -1, e[0])]
        PH[n] = dict(
            f=f,
            w=w,
            h=h,
            ev=ev,
            nose=no,
            nw=p["nw"],
            d=d,
            sp=sp,
            sz=max(d, sp),
            sc=min(v[2] for v in p["eyes"] + [p["nose"]]),
        )
    if not PH:
        say("얼굴이 보이는 사진이 없음. 품종 값 그대로 씀")
        return V, {}

    def flip(o):
        v = o["nose"] - np.mean([v for _, v in o["ev"]], 0)
        return v[1] < -0.35 * np.hypot(*v)  # 코가 눈보다 위: 뒤집힌 얼굴

    ok = [n for n in PH if not flip(PH[n])]
    names = sorted(ok or list(PH), key=lambda n: -PH[n]["sz"] * PH[n]["sc"])[:3]

    def bound(k):
        o = PH[k]
        z = job.found[k].mask
        z = nd.binary_opening(nd.binary_fill_holes(z), iterations=2)
        e = z & ~nd.binary_erosion(z)
        y, x = np.nonzero(e)
        ok = (x > 3) & (y > 3) & (x < z.shape[1] - 4) & (y < z.shape[0] - 4)
        q = np.stack([x[ok], y[ok]], 1).astype(float)
        q *= o["w"] / z.shape[1]
        c = np.mean([v for _, v in o["ev"]] + [o["nose"]], 0)
        q = q[np.hypot(*(q - c).T) < 2.6 * o["sz"]]
        return q[np.random.default_rng(0).permutation(len(q))]

    def ears_only(k, q):
        """처진 귀: 윤곽을 정수리에서 아래로 따라가다 처음 안으로 꺾이는 곳(귀 끝이 몸과 만나는 곳)부터는 귀가 아니라 등이나 가슴이라 뺀다"""
        o = PH[k]
        if len(o["ev"]) < 2 or V["ear"]["type"] != "drop" or len(q) < 20:
            return q
        z = job.found[k].mask
        z = np.pad(nd.binary_opening(nd.binary_fill_holes(z), iterations=2), 1)
        c = max(measure.find_contours(z.astype(float), 0.5), key=len)[:, ::-1] - 1
        c = c * o["w"] / (z.shape[1] - 2)
        c = np.stack([nd.gaussian_filter1d(c[:, t], 2, mode="wrap") for t in (0, 1)], 1)
        a = np.r_[0, np.cumsum(np.hypot(*np.diff(c, axis=0).T))]
        n = int(a[-1] / (0.04 * o["sz"]))
        if n < 40:
            return q
        c = np.stack(
            [np.interp(np.linspace(0, a[-1], n, endpoint=False), a, c[:, t]) for t in (0, 1)], 1
        )
        area = np.sign(np.sum(c[:, 0] * np.roll(c[:, 1], -1) - c[:, 1] * np.roll(c[:, 0], -1)))
        m = np.mean([v for _, v in o["ev"]], 0)
        d = o["nose"] - m
        L = np.hypot(*d)
        d = d / L
        a, b = (c - m) @ d / L, (c - m) @ np.array([-d[1], d[0]]) / L
        top = np.flatnonzero((np.abs(b) < 0.45) & (a < 0))
        if not len(top):
            return q
        i0 = top[a[top].argmin()]
        keep = [i0]
        w = 5
        g = np.roll(c, w, 0)
        u, v = c - g, np.roll(c, -w, 0) - c
        turn = np.degrees(np.arctan2(u[:, 0] * v[:, 1] - u[:, 1] * v[:, 0], (u * v).sum(1))) * area
        for z_ in (1, -1):
            for t in range(1, n // 2):
                i = (i0 + z_ * t) % n
                if a[i] > 0.25 and turn[i] < -38 or np.hypot(*(c[i] - m)) > 3 * o["sz"]:
                    break
                keep.append(i)
        return q[cKDTree(c[keep]).query(q)[0] < 0.06 * o["sz"]]

    BD = dict(zip(names, shape.each(lambda k: ears_only(k, bound(k)), names)))

    def inner(k):
        """처진 귀와 볼 사이: 사진에서 강아지로 이어져 있는 자리는 3D에서도 비어 보이면 안 된다"""
        o = PH[k]
        if (
            len(o["ev"]) < 2
            or not (B.FLAT and B.kind == "drop")
            or np.mean(V["coat"]["L"][1]) > 0.030
        ):
            return np.zeros((0, 2))
        z = job.found[k].mask
        s = o["w"] / z.shape[1]
        y, x = np.nonzero(nd.binary_erosion(nd.binary_fill_holes(z), iterations=3))
        q = np.stack([x, y], 1) * s
        m = np.mean([v for _, v in o["ev"]], 0)
        d = o["nose"] - m
        L = np.hypot(*d)
        d = d / L
        a, b = (q - m) @ d / L, np.abs((q - m) @ np.array([-d[1], d[0]])) / o["sp"]
        q = q[(a > -0.6) & (a < 0.85) & (b > 0.75) & (b < 2.2)]
        return q[np.random.default_rng(0).permutation(len(q))][:60]

    IN = dict(zip(names, shape.each(inner, names)))

    def sil(c, q, o):
        """윤곽의 점마다 3D 머리에서 떨어진 거리(px). 머리 안쪽이면 -"""
        p, z = rays(c, q, o)
        d = headsdf(p)
        i = d.argmin(1)
        return d[np.arange(len(q)), i] * o["f"] / z[i]

    def pick(c, q, o, lim):
        """윤곽의 점마다 머리의 윤곽으로 볼지와, 3D 머리에서 떨어진 거리(px, 머리 안쪽이면 -)"""
        p, z = rays(c, q, o)
        d = headsdf(p)
        f = fold(p)
        t, n, l = shape.trunk(f)
        body = np.mean(V["coat"]["L"][1]) * 0.45
        bod = np.minimum(t, n) - body
        i = d.argmin(1)
        a = np.arange(len(q))
        m = d[a, i] * o["f"] / z[i]
        e = bod.min(1) * o["f"] / z[i]
        c3 = np.mean([v for _, v in o["ev"]] + [o["nose"]], 0)
        u = -(R_(c) @ np.array([0, 0, 1.0]))[:2] * [1, 1]
        u = u / max(np.hypot(*u), 1e-6)
        w = (q - c3) / np.maximum(np.hypot(*(q - c3).T), 1)[:, None]
        top = (w @ -u) > 0.6  # 머리 위쪽 윤곽은 뒤에 몸이 있어도 거의 머리다
        far = np.where(
            top,
            1.6 * lim,
            np.minimum(lim, lim if V["coat"]["type"] == "smooth" else 5 * 0.035 * o["sz"]),
        )
        on = (
            (m > -1.6 * lim * np.where(top, 1, 0.6))
            & (m < far)
            & ((e > np.abs(m) * np.where(top, 0.4, 1.2)) | ((m < 0) & top))
        )
        return (
            on,
            m,
        )  # m<0: 3D 머리가 사진 윤곽 밖으로 나온 곳. 정수리는 뒤에 몸이 있어도 틀린 곳이다. 볼 옆으로 부푼 털은 뒤에서 따로 잰다

    def surf(n=2600):
        g = np.random.default_rng(1)
        p = np.stack(
            [
                g.uniform(-0.10, 0.10, 60000),
                g.uniform(-0.33, -0.14, 60000),
                g.uniform(0.27, 0.43, 60000),
            ],
            1,
        ).astype(np.float32)
        p = p[p[:, 1] < -0.150]
        d = headsdf(p, 0.6)
        p = p[np.abs(d) < 0.0035]
        return p[:n]

    SF = surf()

    def away(k):
        """강아지 밖의 자리마다 강아지까지의 거리와, 그 그림의 한 칸이 사진의 몇 픽셀인지"""
        z = job.found[k].mask
        return nd.distance_transform_edt(~z) * PH[k]["w"] / z.shape[1], PH[k]["w"] / z.shape[1]

    MK = dict(zip(names, shape.each(away, names)))

    def outside(c, k):
        """3D 머리와 귀가 사진 속 강아지 밖으로 삐져나온 정도(머리 크기로 나눈 값)"""
        o = PH[k]
        u, z = proj(SF, c, o["f"], o["w"], o["h"])
        ok = (u[:, 0] >= 0) & (u[:, 1] >= 0) & (u[:, 0] < o["w"] - 1) & (u[:, 1] < o["h"] - 1)
        if ok.sum() < 100:
            return 1.0
        M, s = MK[k]
        j = (u[ok] / s).astype(int)
        return float(
            np.clip(
                M[j[:, 1].clip(0, M.shape[0] - 1), j[:, 0].clip(0, M.shape[1] - 1)] / o["sz"],
                0,
                0.5,
            ).mean()
        )

    def pose(c):
        p = -R_(c).T @ c[3:] - np.array([0, -0.2, 0.33])
        return round(float(np.degrees(np.arctan2(p[0], -p[1])))), round(
            float(np.degrees(np.arcsin(p[2] / np.linalg.norm(p))))
        )

    def begin(k):
        """사진 k를 찍은 카메라를 여러 방향에서 시작해 찾고, 그 가운데 윤곽까지 가장 잘 맞는 것을 고른다"""
        CD = []
        o = PH[k]
        best = None
        AT = np.array([0, -0.22, 0.325])
        two = len(o["ev"]) == 2
        Dp = (0.052 if two else 0.06) * o["f"] / max(o["sp"] if two else o["d"], 1)
        ev0 = o["ev"]
        q = BD[k][:220]
        S = 0.035 * o["sz"]
        for sd in (0,) if two else (1, -1):
            if sd:
                o["ev"] = [(sd, ev0[0][1])]
            r0 = roll_of(o, sd)
            known = marks(o)
            for y in (-50, -18, 0, 18, 50) if two else (sd * 55, sd * 90):
                for p in (-18, 8, 34):
                    for r in (r0,) if two else (r0 - 15, r0 + 15):
                        check()
                        c, cost = face_camera(
                            *known,
                            Dp,
                            float(np.sin(np.radians(r))) * (0.5 if two else 1),
                            1.2 if two else 0.8,
                            float(two),
                            start(y, p, r, Dp, AT),
                            np.r_[0.1, 0.1, 0.1, Dp * 0.1, Dp * 0.1, Dp * 0.2],
                            30,
                        )
                        m, far = pick(c, q, o, 8 * S)
                        v = np.abs(far[m]).mean() / S if m.sum() > 12 else 8
                        tilt = np.degrees(
                            np.arcsin(np.clip(-(R_(c) @ np.array([0, 0, 1.0]))[2], -1, 1))
                        )
                        out, ps = outside(c, k), pose(c)
                        sc = (
                            cost
                            + v * 0.7
                            - m.sum() * 0.012
                            + 1.2 * (1 - np.cos(np.radians(r0)))
                            + 0.0010 * max(abs(tilt - 6) - 22, 0) ** 2
                            + 45 * out
                            + 30 * lean(c, o) ** 2
                            + 30 * upside_down(c, r0)
                            + (
                                0.004 * max(abs(ps[0]) - 25, 0) ** 2
                                + 0.004 * max(abs(ps[1] - 8) - 20, 0) ** 2
                                if two
                                else 0
                            )
                        )
                        CD.append(
                            (
                                round(float(sc), 2),
                                ps,
                                round(float(cost), 2),
                                round(float(v), 2),
                                int(m.sum()),
                                round(out, 3),
                            )
                        )
                        if c[5] > 0.02 and (best is None or sc < best[0]):
                            best = (
                                sc,
                                c,
                                int(m.sum()),
                                (
                                    y,
                                    p,
                                    round(float(r)),
                                    "기울기",
                                    round(float(tilt)),
                                    "밖",
                                    round(out, 3),
                                ),
                                o["ev"],
                            )
        say(k, "후보", sorted({c[1]: c for c in sorted(CD, reverse=True)}.values())[:7])
        o["ev"] = best[4]
        say(k, "시작", round(best[0], 2), best[2], best[3], round(time.time() - t0))
        return best[1]

    cams = {k: begin(k) for k in names}
    KEYS = ["fw", "st", "sw", "sh", "fz", "fy", "cw", "ny", "nz", "ns", "mw", "ex", "ez", "er"]
    SIG = dict(
        fw=0.10,
        st=0.003,
        sw=0.06,
        sh=0.10,
        fz=0.004,
        fy=0.004,
        cw=0.12,
        nz=0.007,
        ns=0.12,
        mw=0.12,
        ex=0.0026,
        ez=0.0032,
        er=0.0006,
        el=0.20,
        ew=0.16,
        eo=9.0,
        eb=0.0035,
        eh=0.004,
    )
    KEYS += (
        ["el", "ew", "eo", "eb", "eh"]
        if B.EAR_UP
        else ["ew", "eo", "eb", "eh"] + ["et"] * (B.FLAT and B.kind == "drop")
    )
    SIG["et"] = 0.35
    SIG["eb"] = 0.006 if B.kind == "drop" else SIG["eb"]
    KEYS += ["cf"] * (HF[0] > 0.006) + ["ey"]
    SIG["ey"] = 0.006
    SIG["cf"] = 0.30
    e = V["ear"]
    if e["type"] == "drop" and V["coat"]["type"] != "smooth":
        # 귀에 긴 털이 덮인 만큼 더 크다. 맞출 때 안 쓴 사진 22장에서 이쪽이 5% 덜 어긋났다. 짧은 털과 선 귀는 차이가 없었다
        e["len"], e["wid"] = e["len"] * 1.15, e["wid"] * 1.10
    V["face"].update(
        el=e["len"],
        ew=e["wid"],
        eo=min(e["out"], PERK) if B.FLAT and B.kind == "drop" else e["out"],
        eb=e["x"],
        eh=e["z"],
        cf=1.0,
        ey=0.0,
        et=float(step(0.095, 0.065, np.float32(e["len"]))) * 0.8,
    )
    # 사진이 적으면 눈의 앞뒤 자리 같은 값이 흔들린다. 그만큼 품종의 보통 값을 더 믿는다
    hold = {1: 1.5, 2: 1.0}.get(len(names), 0.8)
    # 주둥이 길이는 사진이 여러 장이어도 거의 모른다. 같은 강아지의 왼쪽 사진과 오른쪽 사진에서 따로 재도 1cm씩 어긋난다.
    # 사진에 맞추게 두면 정면 사진이 많은 강아지의 주둥이가 길어진다
    SIG["ny"] = 0.0025 * hold
    SIG["fy"] = {1: 0.0020}.get(len(names), SIG["fy"])
    SIG["ex"] = {1: 0.0014, 2: 0.0020}.get(len(names), SIG["ex"])
    B0 = np.array([V["face"].get(k, B.P0.get(k)) for k in KEYS], float)
    sg = np.array([SIG[k] * (b if k in ("el", "ew") else 1) for k, b in zip(KEYS, B0)])
    base = dict(V["face"])
    x = np.zeros(len(KEYS) + 6 * len(names))
    nk = len(KEYS)

    for it in range(3):
        sel = {}
        for k in names:
            o = PH[k]
            S = 0.035 * o["sz"]
            q = BD[k]
            m, _ = pick(cams[k], q, o, (16, 10, 7)[it] * S)
            sel[k] = q[m][:130]
        c0 = {k: cams[k].copy() for k in names}
        xs = {k: np.r_[0.1, 0.1, 0.1, [c0[k][5] * 0.05] * 2, c0[k][5] * 0.1] for k in names}

        tries = _Tries(
            head,
            photos=[PH[k] for k in names],
            points=[np.r_[sel[k], IN[k] if len(IN[k]) > 20 else IN[k][:0]] for k in names],
            edge=[len(sel[k]) for k in names],
            cams=[c0[k] for k in names],
            steps=[xs[k] for k in names],
            base=base,
            keys=KEYS,
            usual=B0,
            spread=sg,
            sunk=MN,
        )
        tries.mouths = [tries.mouth_of(i) for i in range(len(names))]
        say(it, "입", dict(zip(names, tries.mouths)))
        last = [None, None, None]

        def res(x):
            check()
            r, spot = tries.all(x)
            last[:] = x.copy(), r, spot
            return np.concatenate([x[:nk] * hold] + r)

        def jac(x):
            if not np.array_equal(x, last[0]):
                res(x)  # 방금 잰 자리면 다시 재지 않는다
            _, r, spot = last
            J = np.zeros((nk + sum(map(len, r)), len(x)))
            J[:nk, :nk] = np.eye(nk) * hold
            J[nk:] = tries.slopes(x, r, spot)
            return J

        x[nk:] = 0
        s = least_squares(res, x, jac=jac, max_nfev=(12, 8, 8)[it])
        x = s.x
        tries.put(x)
        for i, k in enumerate(names):
            cams[k] = c0[k] + x[nk + 6 * i : nk + 6 * i + 6] * xs[k]
        say(it, "cost", round(s.cost, 2), {k: len(sel[k]) for k in names}, round(time.time() - t0))
    F = {**base, **{k: float(v) for k, v in zip(KEYS, B0 + np.clip(x[:nk], -2.6, 2.6) * sg)}}

    aside = lambda k: abs(np.degrees(np.arctan2(R_(cams[k])[2, 0], R_(cams[k])[2, 1])))

    def ear_spots(k):
        """사진 k에서 귀가 있을 만한 자리의 점들: (점마다 카메라에서 나가는 광선 위의 자리들(접은 값), 깊이, 강아지인 정도, 귀 없는 머리까지의 거리).
        머리나 몸에 가려 귀가 있는지 알 수 없는 점은 뺀다"""
        o, c = PH[k], cams[k]
        S = 0.035 * o["sz"]
        m = np.mean([v for _, v in o["ev"]], 0)
        up = (R_(c) @ np.array([0, 0, -1.0]))[:2]
        up = -up / np.hypot(*up)  # 사진에서 머리 위쪽
        g = np.arange(-3.4, 3.4, 0.075) * o["sz"]
        q = m + np.stack(np.meshgrid(g, g), -1).reshape(-1, 2)
        q = q[(q - m) @ up > -0.15 * o["sz"]]
        q = q[((q > 2) & (q < [o["w"] - 3, o["h"] - 3])).all(1)]
        z = nd.binary_opening(nd.binary_fill_holes(job.found[k].mask), iterations=1)
        s = o["w"] / z.shape[1]
        gap = (nd.distance_transform_edt(~z) - nd.distance_transform_edt(z)) * s / S
        j = (q / s).astype(int)
        gap = gap[j[:, 1].clip(0, z.shape[0] - 1), j[:, 0].clip(0, z.shape[1] - 1)]
        p, far = rays(c, q, o, n=24, near=0.075)
        f = fold(p)
        unit = o["f"] / S
        px = lambda d: d.min(1) / far[d.argmin(1)] * unit
        bare = px(head.skin(f, 1.0))
        t, n, _ = shape.trunk(f)
        body = px(np.minimum(t, n) - np.mean(V["coat"]["L"][1]) * 0.8)
        near = px(B.ear_field(f) - HF[3]) < 16
        ok = near & (bare > 0.4) & ((body > 3) | (gap > 0))
        if ok.sum() < 40:
            return None
        return f[ok], far, unit, _full(gap[ok]), bare[ok]

    EARS = [k for k in ("el", "ew", "eo", "eb", "eh", "ey") if k in KEYS]
    tip = 0.56 if B.kind != "prick" else V["ear"].get("blunt", 0.56)

    at = [KEYS.index(k) for k in EARS]
    ears_ = _Ears(B, dict(F), EARS, B0[at], sg[at], tip, HF[3])

    # 선 귀의 모양은 정면 사진에서만 바로 보인다. 옆모습까지 한꺼번에 맞춘 값은 어느 사진과도 안 맞는 가운데 값이라,
    # 정면에 가까운 사진들에만 다시 맞춘다. 벌어진 각도는 사진마다 다를 수 있어서 가장 정면인 사진의 것을 쓴다
    facing = min(names, key=aside)
    seen = [k for k in names if aside(k) < max(32, min(aside(facing), 50) + 1)] if B.EAR_UP else []
    seen = [s for k in sorted(seen, key=aside) if (s := ear_spots(k))]
    if seen:
        n = len(EARS) + 1
        turn_ = EARS.index("eo")
        x0 = np.r_[[np.clip(x[KEYS.index(k)], -2.6, 2.6) for k in EARS], 0]
        # 비스듬한 사진뿐이면 귀가 어디까지인지 잘 안 보인다. 그때는 품종의 보통 귀에 더 기댄다
        sure = 0.35 + 1.1 * float(step(28, 50, np.float32(aside(facing))))

        def look(use, starts):
            """use의 사진들에 맞는 귀 값들"""
            tried = beside.share(_fit_ears, [(ears_, use, sure, x) for x in starts])
            return min(tried, key=lambda s: s[1])[0]

        wide = x0 + 1.8 * (np.arange(n) == turn_)
        e = look(seen[:1], (x0, np.r_[0 * x0[:2] - 0.8, x0[2:]], wide))
        # 얼굴 각도를 잘못 읽은 사진의 귀는 가장 정면인 사진의 귀와 크게 어긋난다. 그런 사진은 빼고 함께 맞춘다
        use = seen[:1] + [
            p for p in seen[1:] if ears_.gap(e, p) < 1.6 * ears_.gap(e, seen[0]) + 1.2
        ]
        if len(use) > 1:
            e = look(use, (e,))
        ears = ears_.put(e[:n], B)
        say(
            "귀",
            facing,
            round(aside(facing)),
            [round(ears_.gap(e[:n], p), 1) for p in seen],
            len(use),
            {k: (round(F[k], 3), round(v, 3)) for k, v in ears.items()},
            V["ear"].get("blunt"),
        )
        if (
            ears["el"] * ears["ew"] > 0.35 * F["el"] * F["ew"]
        ):  # 귀를 뒤로 눕힌 사진이면 전의 값을 쓴다
            F.update(ears)
        elif B.kind == "prick":
            V["ear"]["blunt"] = tip
        B.set(**F)
    if B.FLAT and B.kind == "drop":
        F["eo"] = min(F["eo"], PERK + 3)
        F["ew"] = min(F["ew"], WIDE * F["el"])
    # 위에서 가까이 찍거나 고개를 든 사진에서는 정수리가 눌려 보인다. 그대로 두면 머리가 납작해진다
    F["sh"] = max(F["sh"], 0.93 - 0.4 * (0.93 - F["sh"]))
    V["face"] = F
    say("값", {k: (round(F[k], 4), round(float(z), 1)) for k, z in zip(KEYS, x[:nk])})
    return V, {
        k: dict(
            cam=cams[k].tolist(),
            f=PH[k]["f"],
            w=PH[k]["w"],
            h=PH[k]["h"],
            sil=float(np.median(np.abs(sil(cams[k], sel[k], PH[k]))) / PH[k]["sz"])
            if len(sel[k])
            else 9.0,
            sz=float(PH[k]["sz"]),
        )
        for k in names
    }
