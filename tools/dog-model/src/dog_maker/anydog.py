"""어떤 품종이든 부위 값만으로 만드는 강아지. 값은 table.py(품종마다의 보통 값)와 사진에서 온다. 모양 파일을 따로 두지 않는다."""

from functools import lru_cache

import numpy as np
from scipy.spatial import cKDTree

from . import head_shape, shape
from .breeds import MUZZLE, PAW, SKULL, Breed, Drop, Mix, Pug, blend, interp, soft, srgb
from .shape import (
    BODY,
    V,
    blade,
    cone,
    ell,
    length,
    nrm,
    rx,
    ry,
    sdf,
    shift,
    smax,
    smin,
    step,
)
from .stand import stand

PUG = Pug()
# 주둥이가 긴 정도(0~1). 긴 주둥이가 같은 굵기의 대롱처럼 뻗지 않고, 뿌리가 굵고 턱이 깊어 머리에서 자연스럽게 좁아지게 한다
longish = lambda ny: float(step(-0.274, -0.296, np.float32(ny)))
lerp = lambda a, b, t: a + (b - a) * t
NY = [
    -0.318,
    -0.2820,
    -0.2630,
    -0.2550,
    -0.2455,
]  # 코가 나온 정도마다의 입 자리 (긴 얼굴 → 납작한 얼굴)
at = lambda ny, v: float(np.interp(ny, NY, v))
EARS_ = ("drop", "prick", "semi", "button", "rose")
TAILS = {  # 꼬리 관절 5개 (y, z), 굵기 5개
    "curl": (
        ((0.158, 0.270), (0.172, 0.302), (0.156, 0.330), (0.122, 0.338), (0.092, 0.326)),
        (0.0130, 0.0122, 0.0112, 0.0098, 0.0062),
    ),
    "plume": (
        ((0.165, 0.266), (0.184, 0.300), (0.176, 0.332), (0.144, 0.352), (0.106, 0.350)),
        (0.0115, 0.0098, 0.0084, 0.0068, 0.0045),
    ),
    "up": (
        ((0.165, 0.262), (0.196, 0.274), (0.224, 0.298), (0.240, 0.330), (0.242, 0.362)),
        (0.0125, 0.0105, 0.0088, 0.0070, 0.0045),
    ),
    "hang": (
        ((0.160, 0.262), (0.190, 0.248), (0.207, 0.212), (0.214, 0.170), (0.226, 0.130)),
        (0.0125, 0.0108, 0.0092, 0.0074, 0.0045),
    ),
    "level": (  # 등 높이로 뻗어 밑으로 긴 털이 늘어진 꼬리(골든 리트리버, 세터)
        ((0.160, 0.264), (0.192, 0.264), (0.222, 0.255), (0.250, 0.239), (0.274, 0.218)),
        (0.0125, 0.0108, 0.0092, 0.0074, 0.0045),
    ),
    "dock": (
        ((0.158, 0.262), (0.172, 0.270), (0.181, 0.277), (0.188, 0.284), (0.193, 0.290)),
        (0.0130, 0.0125, 0.0118, 0.0108, 0.0085),
    ),
}
# 털 종류: 부위마다 lift(세우는 정도)·layer(쌓인 두께 = 길이의 배)·droop(처지는 정도)과 물결·뭉치
W0 = dict(
    amp=0,
    lam=0.040,
    rough=0.30,
    loft=0.30,
    t1=0,
    t2=0.05,
    t3=0.12,
    big=0.015,
    mid=0.0060,
    swirl=0.10,
)
COATS = {
    "smooth": dict(
        lift=(0.035, 0.045, 0.045, 0.06, 0.035, 0.03, 0.03, 0.02, 0.06),
        layer=0.08,
        droop=(0.02, 0.03, 0.03, 0.04, 0.02, 0.02, 0.03, 0.02, 0.04),
        wool=dict(body=W0),
    ),
    "dense": dict(
        lift=(0.36, 0.40, 0.26, 0.14, 0.22, 0.07, 0.12, 0.10, 0.42),
        layer=0.34,
        droop=(0.05, 0.06, 0.10, 0.05, 0.05, 0.02, 0.14, 0.05, 0.12),
        wool=dict(
            body={
                **W0,
                "amp": 0.0008,
                "lam": 0.060,
                "t1": 0.03,
                "t2": 0.07,
                "t3": 0.10,
                "mid": 0.0070,
                "swirl": 0.14,
            },
            tail=dict(t2=0.18, t3=0.30),
        ),
    ),
    "long": dict(
        lift=(0.20, 0.20, 0.20, 0.18, 0.16, 0.08, 0.10, 0.14, 0.34),
        layer=0.15,
        droop=(0.62, 0.60, 0.55, 0.20, 0.45, 0.05, 0.60, 0.62, 0.50),
        wool=dict(
            body={
                **W0,
                "amp": 0.0016,
                "lam": 0.070,
                "loft": 0.25,
                "t1": 0.22,
                "t2": 0.30,
                "t3": 0.40,
                "big": 0.017,
                "mid": 0.0070,
                "swirl": 0.12,
            },
            muzzle=dict(t1=0.05, t2=0.18),
            tail=dict(swirl=0.12),
        ),
    ),
    "wavy": dict(
        lift=(0.20, 0.34, 0.24, 0.16, 0.14, 0.07, 0.10, 0.24, 0.32),
        layer=0.17,
        droop=(0.28, 0.30, 0.38, 0.14, 0.10, 0.03, 0.40, 0.45, 0.45),
        wool=dict(
            body={
                **W0,
                "amp": 0.0022,
                "lam": 0.046,
                "loft": 0.40,
                "t1": 0.14,
                "t2": 0.30,
                "t3": 0.34,
                "big": 0.017,
                "mid": 0.0074,
                "swirl": 0.20,
            },
            head=dict(amp=0, t1=0, t2=0.05, t3=0.12),
            muzzle=dict(amp=0, t1=0, t2=0.04, t3=0.08),
            # 골든 리트리버의 목과 가슴 털은 굵은 물결로 갈라져 늘어진다
            neck=dict(amp=0.0075, lam=0.040, loft=0.70, t1=0.55, t2=0.70, t3=0.50, swirl=0.40),
            ear=dict(amp=0.0046, lam=0.032, loft=0.55, t1=0.35, t2=0.60, t3=0.70, swirl=0.22),
        ),
    ),
    "curly": dict(
        lift=(0.60, 0.60, 0.60, 0.50, 0.56, 0.16, 0.40, 0.40, 0.56),
        layer=0.24,
        droop=(0.10, 0.10, 0.10, 0.10, 0.10, 0.06, 0.22, 0.30, 0.16),
        wool=dict(
            body=dict(
                amp=0.0042,
                lam=0.021,
                rough=0.80,
                loft=0.95,
                t1=0.22,
                t2=0.62,
                t3=0.60,
                big=0.018,
                mid=0.0078,
                swirl=0.45,
            ),
            head=dict(amp=0.0038, mid=0.0074, swirl=0.34, t1=0.14, t2=0.66),
            muzzle=dict(amp=0.0020, mid=0.0062, swirl=0.18, t1=0.10, t2=0.45),
            ear=dict(swirl=0.20, t2=0.55),
            leg=dict(amp=0.0038),
            tail=dict(swirl=0.3),
        ),
    ),
    "wire": dict(
        lift=(0.30, 0.30, 0.36, 0.26, 0.26, 0.16, 0.26, 0.10, 0.30),
        layer=0.20,
        droop=(0.12, 0.12, 0.16, 0.10, 0.14, 0.05, 0.42, 0.08, 0.10),
        wool=dict(
            body={
                **W0,
                "amp": 0.0012,
                "lam": 0.030,
                "rough": 0.70,
                "loft": 0.50,
                "t1": 0.10,
                "t2": 0.34,
                "t3": 0.45,
                "big": 0.012,
                "mid": 0.0052,
                "swirl": 0.42,
            },
            muzzle=dict(swirl=0.20, t2=0.30),
            ear=dict(t2=0.05, swirl=0.1),
        ),
    ),
}


def drape(p, at, lean, turn, w, L, thick, tri=0.0):
    """늘어진 귀 한 장. 머리 옆에서 둥글게 넘어와 볼을 감싸며 내려온다.
    at: 앞 가장자리가 머리에 붙는 자리, lean: 끝이 바깥으로 나가는 거리(길이의 몇 배), turn: 위와 아래에서 뒤쪽이 벌어지는 각도,
    w: 반폭. tri=0이면 끝이 넓게 둥근 귀(바셋), 1이면 끝으로 갈수록 좁아지는 세모 귀(비글)"""
    u = nrm(V(lean, 0.0, -1.0))
    q = shift(np.subtract, p, V(*at))
    a = q @ u
    k = np.clip(a / L, 0, 1)
    # 위는 머리에 붙어 있고 내려올수록 뒤쪽이 벌어진다
    th = turn[1] - (turn[1] - turn[0]) * np.maximum(1 - k / 0.8, 0) ** 2
    c_, s_ = np.cos(th), np.sin(th)
    x = q[..., 0] * s_ + q[..., 1] * c_  # 앞 가장자리에서 뒤로
    o = (q[..., 0] - lean * np.maximum(a, 0)) * c_ - q[..., 1] * s_  # 귀 면에서 바깥으로
    e = _beside(_outline(tri, round(L / w, 1)), x / w, a / w) * w
    m = np.clip(x / w - 1, -1, 1)
    o = o - 0.0050 * (1 - m * m)  # 앞뒤 가장자리가 머리 쪽으로 살짝 말린다
    r = min(FOLD, 0.17 * L)
    # 위쪽 끝은 머리 속에서 나와 둥글게 넘어온다
    bend = np.where((a < r) & (o > -r), np.abs(np.hypot(r - a, o + r) - r), np.hypot(a, o + r))
    c = np.minimum(bend, np.hypot(np.maximum(r - a, 0), o))
    d = np.sqrt(e * e + c * c)
    return (d - thick * (0.55 + 0.45 * (1 - m * m))) * 0.85


PLUME = 0.100  # 비숑은 몸을 짧게 깎아도 꼬리털은 길게 늘어뜨린다(m)
PINCH = 0.80  # 선 귀의 밑동 바깥쪽이 머리로 좁아져 붙는 정도
FLARE = 26.0  # 처진 귀의 뒤쪽이 벌어지는 각도
LEAN = 0.02  # 처진 귀가 저절로 벌어지는 정도(길이의 몇 배)
FOLD = 0.013  # 귀가 머리에서 넘어오는 곳의 둥글기(m)


@lru_cache(8)
def _outline(tri, long, n=400):
    """귀 모양 한 장: 칸마다 귀에서 떨어진 거리(반폭의 몇 배, 귀 안은 0). 위쪽은 뒤로 갈수록 낮게 붙어 어깨가 둥글다"""
    k = np.linspace(0, 1, n)
    g = np.sqrt(np.maximum(1 - (np.maximum(k - 0.44, 0) / 0.56) ** 2.2, 0))
    t = np.sqrt(np.maximum(1 - (np.maximum(k - 0.26, 0) / 0.74) ** 1.8, 0))
    g = g * (1 - tri) + t * tri
    front = (1 - g) * (1 - 0.25 * tri)
    back = 1 + g - 0.25 * tri * (1 - g)
    back = smin(back, 0.40 + 1.75 * np.sin(np.pi / 2 * np.clip(k / 0.56, 0, 1)), 0.55)
    x, a = np.meshgrid(np.arange(*X_, CELL), np.arange(A_, long - A_, CELL))
    i = np.clip(np.rint(a / long * (n - 1)).astype(int), 0, n - 1)
    inside = (a >= 0) & (a <= long) & (x >= front[i]) & (x <= back[i])
    edge = np.concatenate([np.stack([v, k * long], 1) for v in (front, back)])
    edge = np.concatenate([edge, np.stack([np.linspace(front[0], back[0], 20), np.zeros(20)], 1)])
    d = cKDTree(edge).query(np.stack([x, a], -1))[0]
    return np.where(inside, 0, d).astype(np.float32)


X_, A_, CELL = (-0.8, 2.8), -0.8, 0.05  # 귀 모양 표의 범위와 한 칸(반폭의 몇 배)


def _beside(table, x, a):
    """귀 모양 표에서 거리 읽기. 표 밖은 표 끝까지의 거리를 더한다"""
    h, w = table.shape
    u, v = (x - X_[0]) / CELL, (a - A_) / CELL
    u_, v_ = np.clip(u, 0, w - 1.001), np.clip(v, 0, h - 1.001)
    i, j = u_.astype(np.int32), v_.astype(np.int32)
    s, t = u_ - i, v_ - j
    n = j * w + i
    T = np.asarray(table.ravel(), like=n)
    d = (T[n] * (1 - s) + T[n + 1] * s) * (1 - t) + (T[n + w] * (1 - s) + T[n + w + 1] * s) * t
    return d + np.hypot(u - u_, v - v_) * CELL


class Any(Mix):
    trim = None
    TSM = 0.008
    WINDOW = 0.0092  # WINDOW: 눈을 가리는 털을 비우는 반지름(눈알 반지름 1cm일 때)

    def load(B, V, name="any"):
        """V = 부위 값 한 벌(table.py의 칸과 같다)"""
        B.V = V
        B.mesh = "any-" + name
        B.label = V.get("label", "사진 맞춤")
        e = V["ear"]
        B.kind = e["type"]
        b = V["body"]
        B.FRAME = {k: v for k, v in b.items() if k in BODY}
        B.paw = b.get("paw", 1.05) * b.get("bone", 1.0) ** 0.5
        B.RISE = (b.get("rise", 0.020), b.get("rise", 0.020) * 0.3 - 0.004)
        B.ratios = dict(legs=b["legs"], head=b["head"], muzzle=1, tail=1)
        B.cm = V["cm"]
        y = V["tail"]
        P, R = TAILS[y["type"]]
        k = y.get("len", 1.0)
        p0 = np.array(P[0])
        B.TAIL = np.array([[0, *(p0 + (np.array(q) - p0) * k)] for q in P], np.float32)
        B.TAIL_R = [r * y.get("thick", 1.0) for r in R]
        B.wag = 0.45 if y["type"] in ("curl", "dock") else 0.8
        c = V["coat"]
        B.CF = float(V["face"].get("cf", 1.0))
        B.fur(c)
        B.skin_ = V.get("skin")
        if B.skin_:
            B.TINT = srgb(*B.skin_)
        return B.set(**V["face"])

    def fur(B, c):
        K = COATS[c["type"]]
        B.style = c["type"]
        L = c["L"]
        f = lambda v: float(np.mean(v))
        B.LONG = c["type"] == "long"
        B.FLAT = c["type"] in ("smooth", "dense", "wavy") and not c.get("round")
        K = dict(K)
        if c["type"] == "curly":
            K["wool"] = (
                {
                    **K["wool"],
                    "head": dict(
                        amp=0.0068,
                        lam=0.018,
                        rough=1.0,
                        loft=1.0,
                        mid=0.0070,
                        big=0.013,
                        swirl=0.2,
                        t1=0.12,
                        t2=0.70,
                    ),
                    "body": {
                        **K["wool"]["body"],
                        "amp": 0.0060,
                        "lam": 0.016,
                        "mid": 0.0060,
                        "big": 0.011,
                        "t1": 0.06,
                        "t2": 0.56,
                        "swirl": 0.05,  # 크면 털이 가마처럼 갈라져 뿌리가 거뭇하게 드러난다
                    },
                    "ear": dict(
                        amp=0.0066, lam=0.018, loft=1.0, mid=0.0070, swirl=0.2, t1=0.14, t2=0.72
                    ),
                }
                if c.get("tight")
                else {
                    **K["wool"],
                    "body": {
                        **K["wool"]["body"],
                        "amp": 0.0030,
                        "lam": 0.024,
                        "t1": 0.12,
                        "t2": 0.50,
                        "swirl": 0.34,
                    },
                    "ear": dict(swirl=0.26, t2=0.55),
                }
            )  # tight: 곱슬이 보이는 털, 아니면 빗어 부풀린 털
        B.PUFF = c.get("round") == 2
        B.FLUFFY = B.PUFF and not c.get("tight")
        B.FRINGED = c.get("round") == 1 and c["type"] in ("curly", "wavy", "long")
        B.RINGS = float(c["type"] == "curly" and bool(c.get("tight")))
        one = lambda i: f(L[i])
        lay = tuple(
            max(
                0.0004 if c["type"] == "smooth" else 0.0012,
                one(i) * K["layer"] * (1.2 if i in (0, 1) else B.CF if i == 4 else 1),
            )
            for i in range(9)
        )
        fl = lambda i, a, b: float(step(a, b, np.float32(one(i)))) * (c["type"] == "dense")
        up = [
            0.26 * fl(0, 0.028, 0.046),
            0.30 * fl(1, 0.034, 0.060),
            0.10 * fl(2, 0.018, 0.028),
            0,
            0.26 * fl(4, 0.013, 0.022),
            0,
            0.22 * fl(6, 0.014, 0.026),
            0,
            0.16 * fl(8, 0.05, 0.09),
        ]
        K = {
            **K,
            "lift": tuple(
                (a + b) * (B.CF if i == 4 else 1) for i, (a, b) in enumerate(zip(K["lift"], up))
            ),
        }  # 스피츠처럼 길고 빽빽한 털은 더 선다
        if t := c.get(
            "legs"
        ):  # 사진에서 잰 두께까지 서서 뻗는 다리 털. 끝은 ball의 leg가 고르게 자른다
            put = lambda v, x: (*v[:2], x, *v[3:])
            L = put(L, np.asarray(L[2], float) * (1.9 * t + 0.006) / one(2))
            lay = put(lay, 0.50 * t)
            K["lift"] = put(K["lift"], max(K["lift"][2], 0.62))
            K["droop"] = put(K["droop"], min(K["droop"][2], 0.12))
        B.FUR = dict(L=tuple(L), lift=K["lift"], layer=lay, droop=K["droop"])
        B.WOOL = K["wool"]
        B.coatRef = float(np.clip(one(0) / 0.040, 0.3, 0.9))
        B.EVEN = 0.85 if one(0) < 0.014 else 0.35
        B.shade = (0.56 if one(0) < 0.014 else 0.46) * (
            1
            - (0.60 if one(0) < 0.014 else 0.45)
            * float(step(0.45, 0.85, np.float32(B.V.get("bright", 0.6))))
        )
        B.BUSH = c.get("bush", 0.0)
        # 잔털이 나는 비율. 뻣뻣하고 거친 털에 많고, 곱게 빗은 긴 털에는 적고, 가위로 다듬거나 짧은 털에는 없다
        B.WILD = (
            {"wire": 0.11, "wavy": 0.035, "curly": 0.03, "long": 0.015, "dense": 0.01}.get(
                c["type"], 0.0
            )
            * float(step(0.016, 0.040, np.float32(one(0))))
            * (0.0 if c.get("round") or c.get("tight") else 1.0)
        )
        sm = c["type"] == "smooth"
        B.LIGHT = 1.12 if sm else 1.08
        B.SKIN = 0.82 if sm else 0.72
        B.FLATAO = 0.85 if sm else 0.0
        B.claw = (
            (0.045, 0.038, 0.036)
            if c["type"] in ("smooth", "dense", "wire")
            else (0.20, 0.16, 0.145)
        )
        B.BROWS = c.get("brows", 0.0)
        if c["type"] == "wavy" and not c.get(
            "round"
        ):  # 세터, 스패니얼, 골든: 귀와 몸은 길어도 얼굴 털은 짧고 살에 붙는다
            at_ = lambda v, **k: tuple(k.get("i%d" % i, x) for i, x in enumerate(v))
            F_ = B.FUR
            cap = lambda i, m: np.asarray(F_["L"][i], float) * min(1.0, m / one(i))
            B.FUR = dict(
                L=at_(F_["L"], i4=cap(4, 0.0100), i5=cap(5, 0.0040), i6=cap(6, 0.0070)),
                lift=at_(F_["lift"], i4=0.055, i5=0.03, i6=0.04),
                layer=at_(F_["layer"], i4=0.0012, i5=0.0008, i6=0.0009),
                droop=at_(F_["droop"], i4=0.04, i6=0.06),
            )
            B.WOOL = {
                **B.WOOL,
                "head": dict(amp=0, t1=0, t2=0.03, t3=0.06, swirl=0.05),
                "muzzle": dict(amp=0, t1=0, t2=0.02, t3=0.04, swirl=0.0),
            }
        if c["type"] == "dense" and not c.get(
            "round"
        ):  # 스피츠, 허스키: 주둥이 털은 짧고 살에 붙는다
            v = B.FUR
            cap = lambda i, m: np.asarray(v["L"][i], float) * min(1.0, m / one(i))
            B.FUR = dict(
                L=(*v["L"][:5], cap(5, 0.0040), cap(6, 0.0058), *v["L"][7:]),
                lift=(*v["lift"][:5], 0.05, 0.06, *v["lift"][7:]),
                layer=v["layer"],
                droop=(*v["droop"][:5], 0.02, 0.05, *v["droop"][7:]),
            )
        B.ROUND = bool(c.get("round"))
        B.VEIL = B.brow()
        # 털이 긴 얼굴은 눈꺼풀의 검은 테까지 눈으로 보인다. 테가 털에 덮이면 눈이 사진보다 작아 보인다
        B.EYE_RIM = 0.0014 if B.VEIL else 0.0
        B.WINDOW = (0.0112 if c.get("round") else Any.WINDOW) + (0.0018 - 0.0050 * B.VEIL) * (
            B.VEIL > 0
        )
        B.BEARD = c["type"] == "wire" and float(np.mean(c["L"][6])) >= 0.022
        if B.PUFF:
            K = {**K, "lift": (*K["lift"][:4], 0.34, 0.46, 0.60, 0.34, K["lift"][8])}
            B.FUR["lift"] = K["lift"]  # 비숑·푸들처럼 귀까지 한 공으로 깎은 머리
        if B.FLUFFY:  # 누우면 길어도 납작해 보인다. 솜처럼 살에서 일어선다
            v = B.FUR
            B.FUR = {
                **v,
                "lift": (0.80, 0.78, 0.72, *v["lift"][3:]),
                "droop": (0.05, 0.05, 0.06, *v["droop"][3:]),
            }
        if (
            B.PUFF and B.RINGS
        ):  # 푸들의 곱슬은 살에 눕지 않고 동글게 일어선다. 눕히면 털이 없는 듯 밋밋하다
            v = B.FUR
            B.FUR = {
                **v,
                "lift": (0.62, 0.62, 0.55, 0.50, *v["lift"][4:]),
                "droop": (0.05, 0.05, 0.08, 0.05, *v["droop"][4:]),
            }
        if c["type"] == "curly" or c.get("round"):
            h = one(4) * 0.51 * B.CF
            B.BALL = c.get("ball") or (h, h)
            B.trim = B.ball
            B.APART, B.HANG, B.HANG_LOW = c.get("ears") or (0.0, 0.0, 0.0)
            B.SHAPE = c.get("shape") if B.PUFF else None  # 사진에서 잰 머리와 귀의 윤곽
            if B.SHAPE:
                B.APART = B.SHAPE["apart"]
                B.HANG = max(B.SHAPE["ear"]) * 1.2 if B.SHAPE["ear"] else 0.0
                # 공처럼 빗어 세운 머리털은 뭉치지 않고 고르게 퍼진다
                head, k = B.WOOL["body"] | B.WOOL.get("head", {}), 0.35 + 0.65 * B.SHAPE["comb"]
                B.WOOL = {**B.WOOL, "head": head | dict(t1=head["t1"] * k, t2=head["t2"] * k)}
            c = {
                **c,
                "L": [
                    np.maximum(np.array(l, float), max(B.BALL) * 1.45)
                    if i == 4 and c.get("ball")
                    else l
                    for i, l in enumerate(L)
                ],
            }
            B.FUR["L"] = tuple(c["L"])
            lay = list(B.FUR["layer"])
            lay[4] = max(B.BALL) * 0.90
            lay[5], lay[6] = 0.0130, 0.0200
            br = B.FUR["L"]
            B.FUR["L"] = (*br[:5], max(br[5], 0.0220), max(br[6], 0.040), *br[7:])
            lay[7] = max(*B.BALL, B.HANG) * 0.90 if B.PUFF else lay[7]
            if B.HANG:
                long = np.maximum(np.array(B.FUR["L"][7], float), B.HANG * 1.15)
                B.FUR["L"] = (*B.FUR["L"][:7], long, *B.FUR["L"][8:])
            B.FUR["layer"] = tuple(
                lay
            )  # 머리털을 겹겹이 쌓아 둥근 겉면을 털 옆면으로 덮는다(끝만 보이면 지푸라기 같다)
        else:
            B.trim = None

    def set(B, **P):
        e = B.V["ear"]
        B.P = P = {
            **B.P0,
            "wr": 0.0,
            "el": e["len"],
            "ew": e["wid"],
            "eo": e["out"],
            "eb": e["x"],
            "eh": e["z"],
            "ef": e.get("ef", 0.6),
            "bend": e.get("bend", 128.0),
            "ey": 0.0,
            **P,
        }
        if B.ROUND and B.kind == "prick" and B.style == "dense":
            # 곰돌이처럼 깎은 포메라니안: 귀가 둥근 머리털 위로 솟지 않고 양옆에 낮게 묻힌다
            P["eb"] += 0.011
            P["eh"] -= 0.009
            P["eo"] = max(P["eo"], 34.0)
            P["ew"] *= 1.15
        ny, nz, mw, md = P["ny"], P["nz"], P["mw"], P["md"]
        # 불독의 코는 윗입술보다 나오지 않는다
        # 곱슬 털에 덮인 주둥이에서는 코도 털 속에 반쯤 묻힌다. 그대로면 코만 허공에 떠 보인다
        sunk = 0.0045 * (B.PUFF and B.RINGS)
        B.NOSE = V(0, ny + 0.0040 * P.get("lam", 0.0) - P.get("no", 0.0) + sunk, nz)
        B.NOSE_S = (
            P["ns"],
            P["ns"] * at(ny, (1, 1, 0.97, 0.92, 0.86)),
            P["ns"] * 1.20 * P.get("nh", 1.0),
        )
        P["eh"] += 0.030 * (P["sh"] - 1)
        h = at(ny, (0.0205, 0.0190, 0.0186, 0.0250, 0.0275)) - 0.009 * (1 - md)
        pad = P.get("pad", 0.0)
        mz = nz - h - 0.55 * pad
        half = at(ny, (0.058, 0.037, 0.0290, 0.0260, 0.0215))
        B.MOUTH = (
            (0, ny + at(ny, (0.052, 0.032, 0.0235, 0.0215, 0.0125)), mz),
            (0.0175 * mw * (0.5 + 0.5 * B.slim()), half, 0.0024),
            7,
        )
        B.SNOUT = at(ny, (1.2, 0.90, 0.62, 0.50, 0.42))
        B.jawShut = -11.5 - 1.2 * (B.style == "smooth") - 680.0 * P.get("fl", 0.0)
        B.BOW = at(ny, (-4.0, -5.0, -5.0, 6.0, 18.0))
        B.NOTCH = at(ny, (0.0024, 0.0022, 0.0020, 0.0014, 0.0010))
        g = B.jowl()
        B.JAW = (
            ny + at(ny, (0.0125, 0.0115, 0.0100, 0.0055, 0.0030)),
            mz - 0.0092 - 0.0015 * md - P.get("fl", 0.0) * (0.35 + 0.45 * g) - 0.003 * longish(ny),
            mz + 0.0045 + 0.0030 * g,
            (0.0118 + 0.0030 * float(step(0.005, 0.0, np.float32(P.get("fl", 0.0)))))
            * mw
            * lerp(1 - 14.0 * P.get("fl", 0.0), 0.92 * B.slim(), g),
        )
        B.DEEP = 0.006 * longish(ny)
        B.PLUMP = 0.002 + 0.006 * g
        B.JAW_BACK = lerp(0.0170, 0.0105 * B.slim(), g)  # 처진 입술 옆으로 턱이 삐져나오지 않게
        if k := P.get("lam", 0.0):  # 불독 입: 코 바로 밑에서 갈라져 양옆으로 길게 처진 윗입술
            W, D, za = B.muzzle()
            (_, my, _), (mx, half, thin), deg = B.MOUTH
            B.MOUTH = ((0, my, lerp(mz, za, k)), (mx, half, thin), deg)
            B.BOW *= 1 - k
            chin = (ny + 0.0040, za - 0.95 * D - 0.0040, za + 0.0130, 0.78 * W)
            B.JAW = tuple(lerp(a, b, k) for a, b in zip(B.JAW, chin))
            B.PLUMP = 0.002 + 0.009 * k
        B.STOP = at(ny, (0.020, 0.013, 0.010, 0.009, 0.008))
        y = np.linspace(-0.30, -0.15, 301, dtype=np.float32)
        s, m = B.bones(np.stack([np.full_like(y, P["ex"]), y, np.full_like(y, P["ez"])], -1))
        d = np.minimum(s, m)
        i = max(int(np.argmax(d < 0)), 1)
        at_ = float(
            y[i - 1] + (y[i] - y[i - 1]) * np.clip(d[i - 1] / max(d[i - 1] - d[i], 1e-9), 0, 1)
        )
        B.EYE = V(P["ex"], at_ + 0.80 * P["er"], P["ez"])
        B.EYE_R = P["er"]
        B.GAZE = nrm(
            V(at(ny, (0.50, 0.48, 0.43, 0.37, 0.36)), -1, at(ny, (0.24, 0.22, 0.16, 0.10, 0.04)))
        )  # 긴 얼굴의 눈은 조금 위를 향해 열려, 위에서 봐도 동그랗다
        B.APEX = 0.20
        B.SOCKET = 0.020
        B.LID = (0.0010, 0.0035)
        B.OPEN = (
            P["er"] * 0.80,
            P["er"] * 0.80 * P.get("eo_", 0.80 if getattr(B, "PUFF", 0) or ny > -0.258 else 0.70),
        )  # 눈알은 눈꺼풀이 열린 폭보다 조금 크다
        B.SLANT = (
            -0.12
            if B.kind == "prick" and B.style == "dense"
            else 0.05
            if B.kind == "drop"
            else -0.03
        )
        B.SLANT += 0.26 * P.get("fat", 0.0) + 0.24 * P.get("level", 0.0)
        if B.FLUFFY:
            B.SLANT -= 0.05  # 눈꼬리가 처지면 우울해 보인다
        B.NOSE_RIM = (0.0145 * P["ns"], 0.0093 * P["ns"])
        B.LOOK = nrm(
            B.GAZE * V(0, 1, 1) + V(0.36 * -B.GAZE[1], 0, 0)
        )  # 눈은 옆을 조금 보게 뚫려 있어도 눈동자는 앞을 본다
        # 수염이나 긴 털이 입을 덮는 강아지가 아니면 입술 선이 보인다
        B.HUSH = 0.9 if B.ROUND or B.BEARD or B.style in ("long", "curly") else 0.0
        B.fold = B.crease if P["wr"] > 0.05 or P.get("lam", 0.0) or P.get("fat", 0.0) else None
        # 목과 어깨의 주름은 짧은 털에서만 보인다
        B.body = B.rolls if P["wr"] > 0.60 and B.style == "smooth" else None
        B.LIP = (
            (0.0004, 0.0018) if B.HUSH else (0.0003, 0.0021)
        )  # 넓게 비우면 다문 입이 까맣게 벌어져 보인다
        B.SMILE = 0.75 * (
            B.ROUND and B.style in ("wavy", "curly")
        )  # 얼굴을 짧게 깎은 강아지는 입술 선이 털 사이로 보인다
        return B.ears(P)

    def ears(B, P):
        """귀 값: el 길이, ew 반폭(m), eo 바깥으로 기운 각도, eb·eh 뿌리 자리 x·z(m)"""
        x, z, L, a = P["eb"], P["eh"], P["el"], np.radians(P["eo"])
        k = B.kind
        B.EAR_W = P["ew"]
        B.EAR_T = 0.0044 if k != "button" else 0.0038
        B.EAR_CUP = 0.34 * P["ew"]
        B.EAR_OUT = 0.08
        B.EAR_JOIN = 0.012
        B.EAR_FACE = (0.38, -1, 0.02)
        B.earBare = (
            0.97
            if B.style == "smooth"
            else 0.50
            if B.style == "dense"
            else 0.42
            if B.style == "wire"
            else 0.30
        )
        B.earPink = 0.85 if B.style in ("smooth", "dense") else 0.5
        B.EAR_UP = k != "drop"
        B.XMAX = 0.115
        if k == "drop":
            B.EAR_FACE = (-0.77, 0.64, -0.1) if B.FLAT else (-1, 0, -0.1)
            B.EAR_AT = (0.049, -0.180 + P["ey"], z)
            B.EAR_TIP = (0.066, -0.176 + P["ey"], z - L)
            B.earBare = 0.6
            B.earSwing = 1.0
            if (
                B.PUFF and B.SHAPE and B.HANG
            ):  # 크게 부푼 귀의 속살이 계산하는 자리 밖으로 나가지 않게
                x, h = np.linspace(0.05, 0.20, 76), head_shape.MIDDLE[2] + B.SHAPE["at"][1]
                line = np.stack(
                    np.broadcast_arrays(
                        x[:, None],
                        head_shape.EAR_Y + B.SHAPE.get("back", 0.0),
                        h + np.linspace(-0.05, 0.03, 9),
                    ),
                    -1,
                )
                wide = x[(B.ear_puff(line.astype(np.float32), 0.60) < 0.002).any(1)]
                B.XMAX = float(max(B.XMAX, wide.max(initial=0) + 0.004))
            return B
        y = -0.181 + P["ey"]
        B.EAR_AT = (x, y, z)
        up = V(np.sin(a), 0.04, np.cos(a))
        B.earSwing = 0.12
        if k == "prick":
            B.EAR_TIP = tuple(V(*B.EAR_AT) + up * L)
        elif k == "semi":
            B.EAR_TIP = tuple(V(*B.EAR_AT) + up * L)
            B.earSwing = 0.22
        elif k == "button":
            B.EAR_FACE = (-0.35, 0.55, -0.75)
            B.EAR_TIP = tuple(V(*B.EAR_AT) + nrm(V(0.40 + 0.3 * np.sin(a), -0.55, -0.78)) * L)
            if (
                P["wr"] > 0.6
            ):  # 퍼그의 귀는 머리 옆에 붙어 앞으로 늘어진다. 넓은 쪽이 바깥을 보면 아가미처럼 벌어져 보인다
                B.EAR_FACE = (-0.74, 0.28, -0.59)
                B.EAR_TIP = tuple(V(*B.EAR_AT) + nrm(V(0.42 + 0.3 * np.sin(a), -0.42, -0.84)) * L)
            B.earSwing = 0.25
        elif k == "rose":
            B.EAR_FACE = (0.80, 0.20, 0.45)
            B.EAR_TIP = tuple(V(*B.EAR_AT) + nrm(V(0.20 + 0.5 * np.sin(a), 0.90, -0.10)) * L)
            B.earSwing = 0.2
        B.XMAX = float(
            np.clip(max(B.EAR_TIP[0], B.EAR_AT[0]) + P["ew"] * 0.8 + 0.012, 0.115, 0.148)
        )
        return B

    def ear_field(B, p):
        ear = B.ear_flap(p)
        if (
            B.PUFF and B.HANG
        ):  # 푸들의 귀는 털 공이다. 납작한 귀에서만 털이 나면 공이 다 차지 않는다
            thin = 0.0 if B.SHAPE else 0.030 * (1 - B.APART)
            ear = smin(ear, B.ear_puff(p, 0.60) + thin, 0.010)
        return ear

    def ear_flap(B, p):
        P = B.P
        k = B.kind
        x, z, L, w = P["eb"], P["eh"], P["el"], P["ew"]
        o_ = p
        p = shift(np.subtract, p, V(0, P["ey"], 0))  # ey: 귀가 붙은 자리의 앞뒤
        if k == "drop":
            t = P["sw"] - 1
            h = L * 0.5
            o = np.sin(np.radians(P["eo"]))
            if B.FLAT:
                a = np.radians(P.get("ea", FLARE))
                lo = drape(
                    p,
                    (
                        x + 0.040 * t + 0.0068 - 0.55 * w * np.sin(a),
                        -0.176 - w * np.cos(a),
                        z + 0.004,
                    ),
                    o + LEAN,
                    (np.radians(14.0), a),
                    w,
                    L,
                    0.0054,
                    round(float(np.clip(P.get("et", 0.0), 0, 1)), 3),
                )  # 귀는 옆에 납작 붙지 않고 뒤쪽이 벌어져 앞에서도 넓게 보인다
                root = ell(
                    p, (x + 0.040 * t - 0.004, -0.188, z - 0.006), (0.012, 0.018, 0.012), ry(20)
                )
                return smin(lo, root, 0.010)
            top = ell(p, (x + 0.035 * t, -0.176, z), (0.014, 0.018, 0.008), ry(28))
            x = x + 0.040 * t
            lo = ell(
                p,
                (x + 0.016, -0.172, z + 0.006 - h),
                (0.0060, w, h),
                ry(-16 + P["eo"] - 10) @ rx(-4),
            )
            return smin(lo, top, 0.012)
        p_, p = p, o_
        if k == "prick":
            return blade(
                p,
                B.EAR_AT,
                B.EAR_TIP,
                B.EAR_FACE,
                w,
                B.EAR_T,
                B.EAR_CUP,
                B.EAR_OUT,
                B.V["ear"].get("blunt", 0.56),
                PINCH,
            )
        if k == "semi":
            # 서다가 위쪽이 앞으로 꺾인 귀: 꺾이는 줄에서 공간을 돌려, 곧은 귀 하나를 두 조각으로 이어 쓴다
            A, u = V(*B.EAR_AT), nrm(V(*B.EAR_TIP) - V(*B.EAR_AT))
            f = V(*B.EAR_FACE)
            f = nrm(f - (f @ u) * u)
            cut = L * P.get("ef", 0.60)
            g = lambda q: blade(
                q, B.EAR_AT, B.EAR_TIP, B.EAR_FACE, w, B.EAR_T, B.EAR_CUP * 0.6, 0.06, 0.50, PINCH
            )
            q = p - A
            h, c = q @ u - cut, q @ f
            th = np.radians(P.get("bend", 128))
            r = 0.0045
            C_, S_ = np.cos(th), np.sin(th)
            c1 = c - r
            h2 = h * C_ + c1 * S_ - 0.0
            c2 = -h * S_ + c1 * C_ + r  # 꺾인 뒤의 (길이, 두께) 자리
            back = p + ((h2 - h)[..., None]) * u + ((c2 - c)[..., None]) * f
            return smin(smax(g(p), h, 0.002), smax(g(back), -h2, 0.002), 0.005)
        if k == "button":
            e = blade(p, B.EAR_AT, B.EAR_TIP, B.EAR_FACE, w, B.EAR_T, -0.0035, 0, 0.75)
            return smin(
                e,
                cone(
                    p_,
                    (x - 0.010, -0.190, z - 0.001),
                    (x + 0.008, -0.178, z - 0.006),
                    0.0052,
                    0.0047,
                ),
                0.008,
            )
        e = blade(p, B.EAR_AT, B.EAR_TIP, B.EAR_FACE, w, B.EAR_T, -0.004, 0, 0.8)
        return smin(
            e,
            cone(
                p_, (x - 0.010, -0.186, z - 0.002), (x + 0.006, -0.176, z - 0.004), 0.0052, 0.0050
            ),
            0.008,
        )

    def ear_gap(B, p):
        gap = B.flap_gap(p)
        return np.minimum(gap, B.ear_puff(p, 0.60)) if B.PUFF and B.HANG else gap

    def flap_gap(B, p):
        """처진 귀까지의 거리. ear_field는 납작한 타원의 옆쪽에서 실제보다 훨씬 가깝게 나와, 그대로 쓰면 귀 뒤의 어깨 살이 귀로 잡힌다"""
        if B.kind != "drop" or B.FLAT:
            return Breed.ear_gap(B, p)
        P = B.P
        w, h, t = P["ew"], P["el"] * 0.5, P["sw"] - 1
        x, y, z = P["eb"], -0.172 + P["ey"], P["eh"]
        q = (p - V(x + 0.040 * t + 0.016, y, z + 0.006 - h)) @ (
            ry(-16 + P["eo"] - 10) @ rx(-4)
        ).astype(np.float32)
        flat = q[..., 1:]
        a = length(flat / V(w, h))
        wide = a * (a - 1) / np.maximum(length(flat / V(w * w, h * h)), 1e-6)
        lo = np.hypot(
            np.maximum(np.abs(q[..., 0]) - 0.0060, 0), np.maximum(wide, 0)
        )  # 납작한 판의 두께 방향과 넓은 방향을 따로 잰다
        top = length(
            np.maximum(np.abs(p - V(x + 0.035 * t, y - 0.004, z)) - V(0.018, 0.018, 0.016), 0)
        )
        return np.minimum(lo, top)

    def muzzle(B):
        """불독처럼 납작한 주둥이의 크기: 반폭, 윗입술이 가운데에서 양옆으로 처지는 길이, 가운데 갈라지는 높이(m)"""
        P = B.P
        return (
            0.0235 * P["mw"],
            0.004 + 0.85 * P.get("pad", 0.0),
            P["nz"] - 0.0230 * P.get("mh", 1.0),
        )

    def pads(B, p):
        """불독의 주둥이: 코 밑에서 만나 아래로 갈수록 벌어지며 처진 두툼한 윗입술 두 쪽과, 입꼬리로 이어지는 볼"""
        P = B.P
        ny, nz = P["ny"], P["nz"]
        W, D, za = B.muzzle()
        long = min(ny + 0.2560, 0.0)  # 불독보다 주둥이가 긴 만큼(-)
        h = P.get(
            "mh", 1.0
        )  # 퍼그처럼 입술이 코 바로 밑에서 갈라지면 입술도 그만큼 낮다. 그대로면 코를 덮는다
        m = cone(p, (0, -0.216, 0.3190), (0, ny + 0.0140, nz - 0.0060), 0.0250, 0.0150)
        m = smin(
            m,
            ell(
                p,
                (0.70 * W, -0.2260 + 0.45 * long, za - 0.10 * D),
                (0.40 * W, 0.0200 - 0.50 * long, 0.0130 + 0.38 * D),
            ),
            0.010,
        )
        lip = ell(
            p,
            (0.50 * W, ny + 0.0120 - 0.30 * long, za + 0.0020 - 0.28 * D),
            (0.52 * W, 0.0170 - 0.30 * long, (0.0130 + 0.60 * D) * (0.35 + 0.65 * h)),
            ry(-16),
        )
        mid = ell(p, (0, ny + 0.0125, za + 0.0060 * h), (0.34 * W, 0.0140, 0.0130 * h))
        lip = smin(lip, mid, 0.0030)
        return smin(m, lip, 0.0050)

    def slim(B):
        """긴 주둥이의 폭: 눈 사이가 좁은 강아지는 입가도 그만큼 좁다. 납작한 얼굴은 그대로"""
        return 1 - (1 - float(step(-0.264, -0.250, np.float32(B.P["ny"])))) * (
            1 - float(np.clip(B.P["ex"] / 0.0245, 0.70, 1.0))
        )

    def under(B, p):
        """속털의 두께(m). 볼 털이 빽빽하거나 머리를 둥글게 깎은 강아지는 긴 털만으로는 털이 누워서 얼굴이 사진보다 좁다.
        속털만큼은 살로 둥글게 채우고 그 위에 털을 심는다. 눈 둘레와 주둥이, 귀뿌리는 그대로 둔다"""
        R = B.V.get("ruff")
        round_cut = B.PUFF and B.trim is not None
        f = 0.36 * min(B.BALL) if round_cut else R.get("puff", 0) if R else 0
        if not f:
            return np.float32(0)
        x, y, z = p[..., 0], p[..., 1], p[..., 2]
        w = step(-0.222, -0.196, y) * step(0.245, 0.285 if round_cut else 0.320, z)
        w = w * step(0.012, 0.034, length(p - B.EYE))
        if not round_cut:
            side = np.degrees(np.arctan2(np.abs(x), z - 0.338))
            w = w * step(48, 84, side) * (0.25 + 0.75 * step(-0.095, -0.185, y))
            if R.get("side"):  # 턱 쪽 털이 볼보다 얇으면 살도 그만큼 얇다
                low = np.interp(side, (88, 110, 130), R["prof"][2:])
                w = w * np.minimum(low / R["side"], 1)
        return (f * w).astype(np.float32)

    def bones(B, p):
        P = B.P
        w, h, ny, nz, mw, md = P["sw"], P["sh"], P["ny"], P["nz"], P["mw"], P["md"]
        dy, dz = ny + 0.2820, nz - 0.3080
        b = float(step(-0.264, -0.250, np.float32(ny)))
        kx = B.slim()
        kl = 0.5 + 0.5 * kx
        s = ell(p, (0, -0.187, 0.3380), (0.0450 * w, 0.052, 0.0430 * h))
        s = smin(
            s,
            ell(p, (0, -0.214 - P["fy"], 0.3460 + P["fz"]), (0.0350 * w * P["fw"], 0.030, 0.0275)),
            0.02,
        )
        s = smin(
            s,
            ell(
                p,
                (0.031 * w, -0.212, 0.3150 + dz * 0.3 * (1 - b)),
                (0.0170 * P["cw"], 0.026, 0.0165),
            ),
            0.018,
        )
        if fat := P.get(
            "fat", 0.0
        ):  # 차우차우: 눈 위로 내려온 이마 살과 눈 밑에서 턱까지 늘어진 볼살
            ex, ez = P["ex"], P["ez"]
            s = smin(
                s,
                ell(
                    p,
                    (ex + 0.0030, -0.2160, ez + 0.0150),
                    (0.0180 * fat, 0.0150 * fat, 0.0085 * fat),
                    ry(-14),
                ),
                0.006,
            )
            s = smin(
                s,
                ell(
                    p,
                    (ex + 0.0110, -0.2130, ez - 0.0210),
                    (0.0180 * fat, 0.0200 * fat, 0.0175 * fat),
                ),
                0.008,
            )
        s = s - B.under(p)
        L = lerp
        kc = kx**0.6
        pad = P.get("pad", 0.0)
        m = (
            0.5
            * (1 + kc)
            * cone(
                shift(np.multiply, p, V(1 / kc, 1, 1)),
                (0, -0.222 + 0.004 * b, L(0.3175 + dz * 0.35, 0.3170, b) + P["st"]),
                (0, ny + max(L(0.016, 0.0145, b), 0.0165 * mw - 0.0030), nz - L(0.002, 0.0085, b)),
                0.0230 * mw * (1 + 0.15 * longish(ny)),
                0.0165 * mw,
            )
        )
        m = B.lips(
            m,
            p,
            (
                L(0.0100, 0.0118, b) * mw * kl,
                ny + L(0.0140, 0.0122, b),
                nz - L(0.0115, 0.0183, b) - 0.42 * pad,
            ),
            (0.0130 * mw * kl, L(0.0165, 0.0130, b), 0.0122 * md + 0.50 * pad),
        )
        m = smin(
            m,
            ell(
                p,
                (
                    L(0.0170, 0.0200, b) * mw * kx,
                    L(-0.240 + dy * 0.5, -0.229, b),
                    nz - L(0.0050, 0.0135, b) - 0.60 * pad,
                ),
                (
                    L(0.0130, 0.0110, b) * mw * kx + 0.10 * pad,
                    L(0.026 - dy * 0.25, 0.017, b),
                    L(0.0130, 0.0120, b) * md + 0.62 * pad,
                ),
            ),
            0.01,
        )
        f = P.get("fl", 0.0)
        if kx < 0.98:
            g = min((1 - kx) / 0.20, 1.0)
            m = smin(
                m,
                ell(
                    p,
                    (0.0225, -0.2245 + dy * 0.3, nz + 0.0030),
                    (0.0170 * g, 0.0230 * g, 0.0160 * g),
                ),
                0.012,
            )  # 주둥이가 좁으면 볼과 사이가 패인다. 볼에서 주둥이로 서서히 좁아지게 메운다
        if f:
            g = B.jowl()
            m = smin(
                m,
                ell(
                    p,
                    (
                        (0.0128 - 0.0012 * g) * mw * kx,
                        ny + 0.0300 + 0.0040 * g,
                        nz - 0.0170 - f * 0.55,
                    ),
                    ((0.0070 + 0.0018 * g) * mw, 0.0220 + 0.0050 * g, 0.0090 + f * 0.55),
                ),
                0.008,
            )  # 처진 윗입술
        if k := P.get("lam", 0.0):
            m = m * (1 - k) + B.pads(p) * k
        return s, m

    def flews(B, p, side=1):
        """처진 윗입술의 길이(m). side=0이면 처진 자리인 정도(0~1)"""
        f = B.P.get("fl", 0.0)
        g = B.jowl()
        u = step(B.P["ny"] + 0.066 + 0.010 * g, B.P["ny"] + 0.040 + 0.010 * g, p[..., 1])
        if not side:
            return u * np.float32(f > 0)
        x = p[..., 0]
        d = step(0.0030, 0.0100, x)
        if g:  # 많이 처진 입술은 코 밑에서부터 비스듬히 갈라져 그 사이로 턱이 보인다
            d = d * (1 - g) + g * np.clip((x - 0.0012) / (0.0135 * B.P["mw"] * B.slim()), 0, 1)
        d = np.float32(f) * d
        if k := B.P.get("lam", 0.0):
            W, D, _ = B.muzzle()
            t = np.clip((x - 0.0015) / (0.95 * W), 0, 1)
            # 많이 처진 입술(불독, 복서)은 끝이 뾰족하지 않고 둥근 주머니처럼 늘어진다
            bag = (
                0.90
                * np.sin(np.pi / 2 * np.minimum(t / 0.68, 1))
                * (1 - 0.30 * (np.maximum(t - 0.68, 0) / 0.32) ** 2)
            )
            t = t + (bag - t) * B.saggy()
            d = d * (1 - k) + k * D * t
        return d * u

    def jowl(B):
        """그레이트데인, 마스티프처럼 입술이 많이 처진 정도(0~1): 앞에서 보면 두 입술이 'ㅅ'으로 갈라지고 옆에서는 입꼬리까지 덮는다"""
        return float(step(0.008, 0.014, np.float32(B.P.get("fl", 0.0))))

    def brow(B):
        """눈썹 털이 눈 위쪽을 덮는 정도(눈알 반지름으로 나눈 값). 얼굴 털이 긴 강아지는 눈이 다 드러나지 않고 윗부분이 털에 가린다"""
        if B.style not in ("curly", "wavy", "long", "wire") or not (
            B.ROUND or B.style in ("curly", "long")
        ):
            return 0.0
        shut = 1 - 0.75 * step(
            0.65, 0.85, np.float32(B.V.get("open", 0.75))
        )  # 사진에서 눈이 동그랗게 다 보이면 덮지 않는다
        veil = 0.50 * float(shut * step(0.010, 0.020, np.float32(np.mean(B.FUR["L"][4]))))
        # 공처럼 부풀린 머리(비숑)의 이마 털은 따로 놓는다(coat.bangs)
        return 0.20 if B.FLUFFY else veil

    def brows(B, c):
        """눈 바로 위에 난 털인 정도(0~1)"""
        if not B.VEIL:
            return np.zeros(c.m, np.float32, like=c.p)
        return (
            step(0.024, 0.014, c.de)
            * step(0.0005, 0.0050, c.z - B.EYE[2])
            * step(0.022, 0.012, np.abs(c.x - B.EYE[0]))
            * c.hd
        )

    def saggy(B):
        """불독과 복서처럼 납작한 얼굴에 입술이 아주 많이 처진 정도(0~1). 퍼그와 보스턴테리어는 0"""
        return float(step(0.016, 0.022, np.float32(B.muzzle()[1]))) * B.P.get("lam", 0.0)

    def mouth_line(B, p):
        """털에 덮인 입이 다물린 선인 정도. p: 털끝의 자리. 코 밑으로 짧게 내려와 양옆으로 처지며 벌어진다"""
        x, y, z = np.abs(p[:, 0]), p[:, 1], p[:, 2]
        w = (0.016 if B.FLUFFY else 0.021) * B.P["mw"]
        line = B.MOUTH[0][2] - 0.001 - 0.16 * np.maximum(x - 0.004, 0) ** 1.15 / w**0.15
        lips = np.exp(-(((z - line) / 0.0022) ** 2)) * step(1.25 * w, 0.85 * w, x)
        groove = step(0.0026, 0.0010, x) * step(line - 0.002, line + 0.001, z) * (z < B.P["nz"])
        return np.maximum(lips, 0.7 * groove) * step(B.P["ny"] + 0.045, B.P["ny"] + 0.030, y)

    def snout_edge(B, p):
        """둥글게 깎은 푸들의 주둥이와 볼이 만나는 골인 정도. p: 털끝의 자리(머리를 기준으로 사진에서 잰 크기)"""
        x, y, z = p[:, 0], p[:, 1], p[:, 2]
        h = min(min(B.BALL) / 0.62, 0.028)
        r = np.hypot(
            x / (0.034 * B.P["mw"] + h * 0.66), (z - B.P["nz"] + 0.0125) / (0.022 + h * 0.48)
        )
        ring = np.exp(-(((r - 1.08) / 0.17) ** 2))
        return ring * step(-0.190, -0.212, y) * step(B.EYE[2] + 0.004, B.EYE[2] - 0.006, z)

    def lip_rim(B, c):
        """입술의 털 없는 어두운 끝선인 정도. 윗입술이 처진 강아지는 더 넓다. 털이 입을 덮는 강아지는 0"""
        if B.HUSH:
            return np.zeros(c.m, np.float32, like=c.p)
        f = float(step(0.004, 0.012, np.float32(B.P.get("fl", 0.0))))
        near = np.maximum(
            0.75 * step(0.0030, 0.0008, c.mo),
            f * step(0.0050, 0.0016, np.abs(c.z - B.edge(c.q))) * step(-0.203, -0.212, c.y),
        )
        # 코에서 입까지 내려오는 가운데 골
        ny, nz = B.P["ny"], B.P["nz"]
        philtrum = (
            0.75
            * step(0.0019, 0.0007, c.x)
            * step(nz - 0.0060, nz - 0.0090, c.z)
            * step(-0.0020, 0.0005, c.z - B.edge(c.q))
            * step(ny + 0.0260, ny + 0.0180, c.y)
        )
        return np.maximum(near, philtrum) * step(0.3, 0.6, c.w[:, MUZZLE])

    def crease(B, p, hd):
        q = p - (B.EYE - Pug.EYE) * V(1, 0.5, 1)
        G = PUG
        f = 0.0
        if B.P["wr"] > 0.05:
            up = 1 if B.P["wr"] > 0.95 else step(-0.010, 0.002, p[..., 2] - B.EYE[2])
            f = B.P["wr"] * up * (G.face(q) - 0.45 * G.puff(q))
        if B.P.get("lam", 0.0):
            f = np.maximum(f, 0.0032 * B.cheek_fold(p))
        if fat := B.P.get("fat", 0.0):
            f = np.maximum(f, 0.0040 * fat * B.eye_fold(p))
        return f * step(B.EYE_R + 0.0020, B.EYE_R + 0.0060, length(p - B.EYE))

    def eye_fold(B, p):
        """차우차우의 눈 둘레 주름인 정도(0~1): 미간에서 눈썹 살 위로 넘어가는 골과, 눈앞머리에서 볼로 비스듬히 내려오는 골"""
        ex, ez = B.P["ex"], B.P["ez"]
        x, z, out = p[..., 0], p[..., 2], 0.0
        for path, wide in (
            (((0.0030, 0.0080), (0.0060, 0.0200), (0.0160, 0.0290), (0.0300, 0.0260)), 0.0026),
            (((-0.0110, 0.0040), (-0.0050, -0.0090), (0.0060, -0.0130), (0.0190, -0.0060)), 0.0024),
            (((-0.0050, -0.0090), (-0.0020, -0.0210), (0.0020, -0.0340)), 0.0024),
        ):
            d = 9.0
            first = path is not None and wide == 0.0026
            for (ax, az), (bx, bz) in zip(path, path[1:]):
                if not first:  # 눈을 가운데로 잰 자리
                    ax, bx = ax + ex, bx + ex
                az, bz = az + ez, bz + ez
                ux, uz = bx - ax, bz - az
                t = np.clip(((x - ax) * ux + (z - az) * uz) / (ux * ux + uz * uz), 0, 1)
                d = np.minimum(d, np.hypot(x - ax - t * ux, z - az - t * uz))
            out = np.maximum(out, np.exp(-((d / wide) ** 2)))
        return out * step(-0.196, -0.208, p[..., 1])

    def cheek_fold(B, p):
        """콧등 옆에서 주둥이를 감싸며 입꼬리로 내려오는 주름인 정도(0~1)"""
        P = B.P
        W, D, za = B.muzzle()
        nz = P["nz"]
        path = (
            (0.0090, nz + 0.0135),
            (0.0040 + 0.36 * W, nz + 0.0085),
            (0.70 * W, nz - 0.0005),
            (0.92 * W, nz - 0.0110),
            (1.02 * W, za - 0.10 * D),
            (1.04 * W, za - 0.60 * D),
            (0.98 * W, za - 1.10 * D),
        )
        x, z, d = p[..., 0], p[..., 2], 9.0
        for (ax, az), (bx, bz) in zip(path, path[1:]):
            ux, uz = bx - ax, bz - az
            t = np.clip(((x - ax) * ux + (z - az) * uz) / (ux * ux + uz * uz), 0, 1)
            d = np.minimum(d, np.hypot(x - ax - t * ux, z - az - t * uz))
        return P["lam"] * np.exp(-((d / 0.0021) ** 2)) * step(-0.206, -0.218, p[..., 1])

    def rolls(B, p):
        """목을 두르고 어깨로 넘어가는 주름의 골(깊이 m). 미리 만든 퍼그와 같다"""
        return 0.7 * min(1.15 * B.P["wr"], 1.0) * (1 - 0.55 * B.saggy()) * PUG.body(p)

    def furrow(B, c):
        """주름의 골에 지는 어두운 줄의 세기(0~1). 살을 파기만 하면 털에 덮여 주름이 안 보인다"""
        out = np.zeros(c.m, np.float32, like=c.p)
        much = min(1.1 * B.P["wr"], 1.0)
        if B.fold:
            deep = B.fold(c.q, np.zeros(c.m, np.float32, like=c.p))
            if much > 0.05:
                out = 0.55 * much * np.clip(deep / (0.0032 * much), 0, 1) * c.hd
            if B.P.get("lam", 0.0):
                out = np.maximum(out, 0.40 * B.cheek_fold(c.q) * c.hd)
            if fat := B.P.get("fat", 0.0):
                out = np.maximum(out, 0.70 * fat * B.eye_fold(c.q) * c.hd)
        if B.body:
            out = np.maximum(
                out, 0.22 * much**0.5 * np.clip(B.body(c.p) / 0.0034, 0, 1) * (1 - c.hd)
            )
        return out

    def ear_puff(B, q, size=1.0, placed=False):
        """머리에서 따로 늘어진 귀털의 둥근 겉면(푸들). B.HANG: 머리 살에서 귀 끝까지 옆으로 나온 만큼, size: 속살이면 1보다 작게"""
        if B.SHAPE:
            if not placed:
                q = B.placed(q)
            x, z = B.SHAPE["at"]
            reach = np.array(B.SHAPE["ear"]) * size
            return B.ratios["head"] * head_shape.star(
                q,
                (x, head_shape.EAR_Y + B.SHAPE.get("back", 0.0), head_shape.MIDDLE[2] + z),
                np.append(head_shape.ROUND, 360),
                np.append(reach, reach[0]),
                min(0.036, 1.1 * float(np.mean(reach))) * size,
            )
        w = 0.022 + 0.19 * B.HANG
        out = 0.0450 * B.P["sw"] + B.HANG
        low = 0.026 * B.HANG_LOW
        size = np.array((w, 0.036, 0.0480 + low)) * size
        return ell(q, (out - w, -0.176, 0.3180 - low), tuple(size))

    def mustache(B, q):
        """둥글게 깎은 머리의 도톰한 콧수염"""
        h = min(min(B.BALL) / 0.62, 0.028)
        # 푸들의 주둥이 털은 코 둘레까지 동그랗게 부풀어 코가 그 가운데에 박힌다
        full = B.RINGS
        z = B.P["nz"] - 0.0125 + 0.0015 * full
        tall = 0.022 + h * 0.48 + 0.004 * full
        if B.SHAPE:  # 사진에서 잰 턱보다 밑으로 처지지 않게
            tall = float(np.clip(z - (head_shape.MIDDLE[2] - B.SHAPE["chin"]), 0.024, tall))
        return ell(
            q,
            (0, B.P["ny"] + 0.030 - 0.003 * full, z),
            (0.034 * B.P["mw"] + h * 0.66, 0.034 + h * 0.20 + 0.003 * full, tall),
        )

    def dome(B, q):
        """둥글게 깎은 머리의 겉면까지의 거리. 사진에서 윤곽을 쟀으면(head_shape) 그 모양이고, 못 쟀으면 너비와 높이만 맞춘 공이다"""
        a, b = B.BALL
        if B.SHAPE:
            # 앞뒤로는 이마와 뒤통수가 턱보다 깊다
            deep = np.interp(head_shape.TURN, (90, 130), (0.052 + (a + b) * 0.40, 0.040 + a * 0.65))
            # 볼은 주둥이보다 뒤에 있다. 이마만큼 부풀리면 주둥이가 볼에 묻혀 얼굴이 납작해진다
            front = np.interp(
                head_shape.TURN,
                (45, 85, 130),
                (0.052 + (a + b) * 0.36, 0.046 + a * 0.24, 0.038 + a * 0.24),
            )
            middle = 0, -0.188, head_shape.MIDDLE[2]
            e = head_shape.star(q, middle, head_shape.TURN, B.SHAPE["head"], deep, front)
            return smin(e, B.mustache(q), 0.003)
        w = B.P["sw"]
        e = ell(
            q,
            (0, -0.184, 0.3470 - max(0, a - b) * 0.35),
            (0.0450 * w + a, 0.052 + (a + b) * 0.40, 0.0430 + b + max(0, a - b) * 0.35),
        )
        jaw = (0.0430 * w + a * 0.96, 0.036 + a * 0.65, 0.028 + a * 0.60)
        e = smin(e, ell(q, (0, -0.200, 0.3130), jaw), 0.012)
        return smin(e, B.mustache(q), 0.003)

    def combed(B, c):
        """둥글게 깎은 머리에서 털이 사방으로 서지 않고 밑으로 흐르는 정도: 눈높이 아래의 볼과 머리 옆"""
        low = step(B.EYE[2] + 0.030, B.EYE[2] - 0.012, c.z)
        return B.SHAPE["comb"] * c.hd * low * step(0.010, 0.026, np.abs(c.x))

    def placed(B, p):
        """점 p가 화면에 섰을 때의 자리를, 머리를 기준으로 사진에서 잰 크기(head_shape)로. 화면은 머리를 키우면서 털의 길이는 그대로 두고,
        턱 아래로 늘어진 귀는 몸처럼 세운다(stand.py). 그만큼 미리 맞춰 두지 않으면 머리가 작고 귀 밑이 잘려 보인다"""
        flat = p.reshape(-1, 3)
        middle = V(0, -0.190, 0.345)
        at = stand(np.r_[middle[None], flat], B.cm, B.ratios, B.RISE)
        return (middle + (at[1:] - at[0]) / B.ratios["head"]).astype(np.float32).reshape(p.shape)

    def room(B, c):
        """살에서 깎은 겉면까지 털이 자랄 자리(m)를 보통 두께로 나눈 값: 머리, 귀. 사진에서 윤곽을 잰 머리는 방향마다 두께가 다르다"""
        head = ear = np.ones(len(c.q), np.float32)
        if B.PUFF and B.SHAPE:
            q = B.placed(c.q)
            head = np.clip(-B.dome(q) * B.ratios["head"] / max(B.BALL), 0.25, 1.6)
            if B.HANG:
                ear = np.clip(-B.ear_puff(q, placed=True) / B.HANG, 0.25, 1.3)
        on = c.hd > 0.5
        return np.where(on, head, np.where(c.ear > 0.5, ear, 1.0)).astype(np.float32)

    def ball(B, C, q):
        """둥글게 깎은 머리와 다리: 머리뼈 겉에서 머리털 길이만큼 떨어진 둥근 겉면 밖은 자른다.
        겉면은 털이 난 부위마다 다르다. 저마다 그 겉면을 쓰는 털만 잰다"""

        def shown(q, root):
            # 뿌리는 화면에 설 자리로, 털은 머리가 커지는 만큼 짧게 본다
            if not B.SHAPE:
                return q
            return B.placed(root)[:, None] + (q - root[:, None]) / np.float32(B.ratios["head"])

        head = lambda q, root: B.dome(shown(q, root))
        thick = B.V["coat"].get("legs") or np.mean(B.FUR["L"][2]) * 0.78

        skin = lambda q: sdf(q.reshape(-1, 3)).reshape(q.shape[:-1])
        full = bool(B.V["coat"].get("legs"))

        def leg(q, root, far=None):
            x, y, z = q[..., 0], q[..., 1], q[..., 2]
            ya = np.where(
                root[:, 1:2] < 0.03,
                shape.fpaw() + 0.012,
                B.HPAW + 0.016 * step(0.03, 0.10, z),
            )
            g = np.hypot(x - 0.043, (y - ya) * 0.86) - (0.013 + thick + 0.006 * step(0.02, 0.11, z))
            g = g - 0.16 * np.clip(z - 0.105, 0, 1)
            out = g - 0.9 * np.clip(z - 0.135, 0, 1)
            if full:
                # 어깨와 허벅지에서는 몸의 겉면에 맞춘다. 다리 털 길이대로 두면 어깨에 갈기가 있는 것처럼 부푼다
                up = np.flatnonzero((z > 0.06).any(1))
                far = skin(q[up]) if far is None else far[up]
                out[up] = np.maximum(out[up], flank(q[up], root[up], far))
            return out

        def flank(q, root, far):
            # far: 살에서 떨어진 거리. 다리 털의 두께에서 몸 털의 두께로 위로 갈수록 이어진다
            t = (0.65 if B.RINGS else 0.52 if B.PUFF else 0.35) * B.FUR["L"][0] + 0.004
            t = t + (max(thick, t) - t) * step(0.22, 0.12, q[..., 2])
            # 뿌리보다 한참 밑까지 처진 털끝은 살에 붙은 것만 남긴다. 팔꿈치와 허벅지 끝에서 술처럼 늘어지지 않게 한다
            low = step(0.018, 0.045, root[:, 2:3] - q[..., 2])
            return far - t * (1 - 0.55 * low)

        def joint(q, root):
            # 다리가 몸에 이어지는 자리(팔꿈치 뒤, 엉덩이). 다리 털만큼 길어진 털이 치마처럼 뻗지 않게 한다
            far = skin(q)
            low = np.where(q[..., 2] < 0.23, leg(q, root, far), 1.0)
            return np.minimum(flank(q, root, far), low)

        def body(q, _):  # 몸도 가위로 다듬어 겉면이 고르다
            return skin(q) - B.FUR["L"][0] * 0.52

        def ear(q, root):
            q = shown(q, root)
            out = B.dome(q) - 0.003
            if B.APART:
                puff = B.ear_puff(q, placed=True)
                out = out * (1 - B.APART) + np.minimum(puff, out + 0.006) * B.APART
            return out

        def mixed(q, root):
            # 부위가 갈리는 자리의 털도 빠짐없이 다듬는다. 남겨 두면 귀털만큼 길어져 철사처럼 삐져나온다
            # leg의 겉면은 위로 갈수록 넓어져서 다리 높이에서만 쓴다
            far = skin(q)
            low = np.where(q[..., 2] < 0.23, leg(q, root, far), 1.0)
            return np.minimum(np.minimum(far - B.FUR["L"][0] * 0.52, head(q, root)), low)

        def tail(
            q, root
        ):  # 푸들은 꼬리 끝의 털을 둥글게 남기고, 비숑은 꼬리털을 안 깎고 늘어뜨린다
            if not B.RINGS:
                return skin(q) - PLUME
            g = step(0.060, 0.030, length(root - np.float32(B.TAIL[-1])))[:, None]
            return skin(q) - B.FUR["L"][0] * 0.52 - 0.014 * g

        out = np.full(q.shape[:-1], -1, np.float64)
        left = np.ones(len(q), bool)
        for on, cut in (
            (C.hd > 0.5, head),
            ((C.ear > 0.5) & bool(B.PUFF), ear),
            ((C.body > 0.5) & bool(B.PUFF), body),
            ((C.tail > 0.5) & bool(B.PUFF), tail),
            ((C.leg > 0.6) & (C.z < 0.23), leg),
            ((C.leg > 0.1) & (full and not B.PUFF), joint),
            (np.full(len(q), bool(B.PUFF)), mixed),
        ):
            on = np.flatnonzero(on & left)
            left[on] = False
            if len(on):
                out[on] = cut(q[on], C.q[on])
        return out

    def lion(B):
        """처진 귀까지 갈기에 묻히는 강아지(티베탄 마스티프처럼 갈기가 두꺼운 빽빽한 털)"""
        R = B.V.get("ruff")
        return bool(R) and B.kind == "drop" and B.style == "dense" and R["side"] > 0.026

    def mane(B, c):
        """갈기와 볼 털: 얼굴 뒤쪽 둘레에서 사진에서 잰 두께만큼 서서 뻗는 털. (두께, 그 자리인 정도)"""
        R = B.V.get("ruff")
        if not R or max(R["side"], R["top"]) < 0.004:
            return None, None
        drop = B.kind == "drop" and not B.lion()
        up = step(0.30, 0.85, c.n[:, 2])
        y0 = -0.222 + (0.050 * (1 - up) if drop else 0)
        ang = np.degrees(np.arctan2(np.abs(c.n[:, 0]), c.n[:, 2]))
        # 볼과 턱 밑은 이마보다 앞, 입가 바로 뒤부터 부푼다
        low = step(55, 95, ang) * (not drop or 0.6 * (B.style == "dense"))
        w = (
            step(y0 - 0.014 * low, y0 - 0.014 * low + 0.046 - 0.016 * np.maximum(low, drop), c.y)
            * step(-0.036, -0.112, c.y)
            * step(0.215, 0.262, c.z)
            * (1 - c.ear)
        )
        t = np.interp(ang, (20, 62, 88, 110, 130), R["prof"]).astype(
            np.float32
        )  # 정수리, 귀 옆, 볼, 턱 옆, 턱 밑
        # 속털을 살로 채운 만큼 털은 덜 부푼다
        t = t - 0.8 * B.under(c.q)
        if B.kind != "drop":
            t = t * (
                1
                - 0.75
                * step(
                    0.026, 0.010, np.linalg.norm(c.q - V(*B.EAR_AT) - V(0, -0.008, 0.004), axis=1)
                )
            )  # 귀뿌리 바로 앞은 귀를 가리지 않게
        t = t + (
            0.020 * step(0.018, 0.040, t)
            + (0.004 + 0.008 * B.wide()) * step(0.008, 0.024, t) * (not drop)
        ) * step(
            -0.165, -0.135, c.y
        )  # 목은 머리보다 가늘어서, 긴 갈기는 그만큼 더 길어야 얼굴 둘레로 보인다
        if B.lion():  # 사자 갈기는 뒷덜미에서 볏처럼 서지 않고 둥글게 넘어간다
            t = t * (1 - 0.45 * up)
        if B.kind == "semi":
            w = w * (
                1 - 0.85 * step(0.30, 0.80, c.n[:, 2]) * step(-0.200, -0.170, c.y)
            )  # 콜리 무리는 뒷덜미 털이 서지 않고 눕는다
        return t, w * step(0.000, 0.010, t)

    def wide(B):
        """목털이 얼굴보다 넓게 부푸는 품종인 정도(말라뮤트, 포메라니안). 사진에서 잰 턱 옆 털의 두께로 정한다"""
        R = B.V.get("ruff")
        return step(0.026, 0.034, R["prof"][3]) if R else 0

    def fall(B, c):
        """귀 앞뒤에서 볼 옆으로 늘어지는 긴 머리털: (두께, 그 자리인 정도)"""
        t = B.V.get("fall")
        if not t:
            return None, None
        return t, c.hd * (1 - c.w[:, MUZZLE]) * step(0.016, 0.030, np.abs(c.q[:, 0])) * step(
            -0.226, -0.206, c.y
        ) * step(0.282, 0.300, c.z)

    def flow(B, c):
        f, (_, g) = B.flow_(c), B.fall(c)
        return (
            f if g is None else nrm(f * (1 - g[:, None]) + c.side(0.72, 0.12, -0.55) * g[:, None])
        )

    def flow_(B, c):
        t, g = B.mane(c)
        up = step(0.30, 0.85, c.n[:, 2])
        if g is None:
            return B.lay(c)
        g = (g * step(0.022, 0.050, t) * (0.40 + 0.25 * step(0.026, 0.044, t)))[:, None]
        r = c.p - V(0, 0, 0.318)
        # 볼 옆에서는 뒤로 흐른다. 바깥으로만 뻗으면 볼 한가운데가 가마처럼 갈라진다
        cheek = step(0.30, 0.75, np.abs(c.n[:, 0])) * (1 - up)
        r[:, 1] = -0.012 + 0.10 * up * (B.kind == "semi" or B.lion()) + 0.042 * cheek
        r[:, 1] += (
            0.050 * B.V["ruff"].get("plush", 0.0) * (1 - up)
        )  # 짧고 빽빽한 볼 털은 뒤로 눕는다
        h = (
            np.maximum(B.V["ruff"]["hang"], 0.55 * step(0.036, 0.024, t))
            * step(0.95, 0.10, c.n[:, 2])
        )[:, None]
        r = nrm(r) * (1 - 0.30 * h) + V(0, 0.42, -0.62) * h
        return nrm(
            nrm(B.lay(c)) * (1 - g) + nrm(r) * g
        )  # 긴 갈기는 바깥으로 섰다가 뒤와 아래로 흐른다

    def lay(B, c):
        f, k = B.lay_(c), B.brows(c)[:, None]
        if B.PUFF and B.SHAPE:
            # 민들레처럼 얼굴 가운데에서 사방으로만 뻗으면 강아지가 모두 똑같아 보인다. 볼의 털은 빗은 대로 밑으로 흐른다
            g = (B.combed(c))[:, None]
            f = nrm(f) * (1 - g) + c.side(0.42, 0.10, -0.90) * g
        # 눈썹 털은 앞으로 나왔다가 눈 위로 내려온다
        return nrm(f * (1 - k) + c.side(0.25, -0.55, -0.75) * k) if B.VEIL else f

    def lay_(B, c):
        if B.style == "long":
            return Drop.flow(B, c)
        f = Breed.flow(B, c)
        if (
            B.VEIL and B.style == "wavy"
        ):  # 말티즈처럼 이마 털이 가운데에서 갈라져 양옆으로 흘러내린다
            top = step(B.EYE[2] - 0.004, B.EYE[2] + 0.016, c.z) * c.w[:, SKULL]
            mid = step(0.016, 0.003, c.x)
            g = (top * (1 - 0.65 * mid))[:, None]
            f = nrm(f) * (1 - g) + c.side(0.78, 0.18, -0.42) * g
        k = 1.0 if B.style in ("curly", "wire") else 0.0
        if k:
            low = (c.w[:, MUZZLE] * step(0.0, 0.012, B.NOSE[2] - c.z))[:, None] * k
            f = f * (1 - low) + c.side(0.40, -0.1, -0.85) * low
        if (
            B.ROUND or B.BEARD
        ):  # 둥글게 깎은 얼굴과 네모난 수염: 주둥이 털은 코를 가운데로 퍼지고 아래로 처져 입을 덮는다
            k = (c.w[:, MUZZLE] * step(0.016, 0.004, c.z - B.NOSE[2]))[:, None]
            fan = np.stack(
                [c.sg * (c.x + 0.002), np.full(c.m, -0.004, like=c.p), c.z - B.NOSE[2] - 0.003], 1
            )
            f = nrm(f) * (1 - k) + (nrm(fan) + V(0, 0.05, -0.60)) * k
        return nrm(f)

    def tipped(B, c):
        """앞으로 꺾여 내려온 귀 끝인 정도와 그 끝이 뻗는 방향"""
        A, u = V(*B.EAR_AT), nrm(V(*B.EAR_TIP) - V(*B.EAR_AT))
        f = V(*B.EAR_FACE)
        f = nrm(f - (f @ u) * u)
        q = c.q - A
        th = np.radians(B.P.get("bend", 128))
        cut = B.P["el"] * B.P.get("ef", 0.60)
        return step(0.0005, 0.0020, q @ f - np.maximum(0.5 * (cut - q @ u), 0)) * step(
            cut - B.P["el"], cut - B.P["el"] * 0.9, q @ u
        ) * c.ear, u * np.cos(th) + f * np.sin(th)

    def ear_back(B, c):
        v = Breed.ear_back(B, c)
        return (
            v * (1 - 2 * B.tipped(c)[0]) if B.kind == "semi" else v
        )  # 꺾인 끝은 귀의 바깥쪽이 앞을 본다

    def ear_dir(B, c):
        if B.kind == "drop":
            f = Mix.ear_dir(B, c)
            R = B.V.get("flare")
            if not R or B.PUFF:
                return f
            R = np.minimum(R, 0.010) if B.lion() else R
            t = np.interp((B.P["eh"] - c.z) / B.P["el"], (0.15, 0.5, 0.85, 1.15), R).astype(
                np.float32
            )
            g = (step(0.008, 0.022, t) * step(-0.35, 0.10, B.ear_back(c)))[:, None]
            return nrm(f * (1 - g) + c.side(0.95, 0.20, -0.62) * g)
        f = Breed.ear_dir(B, c)
        if B.kind == "semi":
            k, d = B.tipped(c)
            f = f * (1 - k[:, None]) + c.side(*d) * k[:, None]
        return f

    def rim(B, c):
        """귀의 가장자리인 정도(귀 면이 아니라 옆을 보는 자리)"""
        u = nrm(V(*B.EAR_TIP) - V(*B.EAR_AT))
        a = np.radians(B.P.get("ea", FLARE))
        f = V(-np.cos(a), np.sin(a), -0.12) if B.kind == "drop" and B.FLAT else V(*B.EAR_FACE)
        f = nrm(f - (f @ u) * u)
        return c.ear * step(0.75, 0.35, np.abs((c.n * c.side(*f)).sum(1)))

    def coat(B, c):
        r = np.linalg.norm(c.q - B.NOSE - V(0, 0.010, 0.004), axis=1)
        near = step(0.012, max(0.034, 0.020 - (B.NOSE[1] + 0.224) * 0.5), r)
        if B.style == "dense" and not B.ROUND:
            near = step(0.020, max(0.044, 0.026 - (B.NOSE[1] + 0.224) * 0.62), r)
        low = c.w[:, MUZZLE] * step(0.002, 0.012, B.NOSE[2] - c.z)
        back = step(-0.2, 0.7, c.n[:, 1]) * step(0.05, 0.09, c.z)

        def part(k, leg=lambda v: v):
            b, n, l, p, cr, br, be, e, t = B.FUR[k]
            hd = br + (cr - br) * near
            hd = hd * (1 - low) + be * low
            return blend(c, b, n, leg(l), p, hd, e, t)

        L = part(
            "L",
            lambda v: (
                interp(c.z, [0.03, 0.10, 0.18], v)
                * (1 + 0.7 * back * (B.style not in ("smooth", "curly")))
            ),
        )
        room = B.room(c)
        # 처지고 구부러진 털도 겉면까지 닿아야 윤곽이 뾰족뾰족하지 않다. 남는 길이는 가위질로 자른다
        L = L * room * (1.35 if B.PUFF and B.SHAPE else 1.0)
        belly = step(-0.5, -0.95, c.n[:, 2]) * c.body
        stop = (
            max(
                B.ROUND > 0,
                step(0.018, 0.026, np.float32(np.mean(B.FUR["L"][4])))
                * (B.style in ("long", "wire", "wavy")),
            )
            * step(B.P["ex"] + 0.012, B.P["ex"] - 0.002, c.x)
            * step(0.036, 0.022, c.z - B.EYE[2])
            * step(-0.020, -0.006, c.z - B.EYE[2])
        )
        shag = (B.style == "dense") * step(
            0.024, 0.036, np.float32(np.mean(B.FUR["L"][0]))
        )  # 말라뮤트처럼 속털이 두꺼운 긴 겹털
        waist = shag * c.body * step(0.35, -0.35, c.n[:, 2]) * step(-0.060, 0.010, c.y)
        feather = B.style in ("long", "wavy")  # 골든 리트리버처럼 가슴 밑과 배에 늘어진 장식 털
        under = step(0.15, -0.55, c.n[:, 2]) * c.body
        L = L * np.where(
            feather,
            1 + 0.45 * under,
            1 - 0.25 * belly * (np.mean(B.FUR["L"][0]) > 0.02) * (1 - shag),
        )
        L = (
            L
            * (1 - 0.62 * step(0.0065, 0.0005, c.dn - 0.013))
            * (1 - 0.35 * step(0.020, 0.012, c.de))
        )
        L = np.where(
            (c.hd > 0.5) & (L > 0.010),
            np.minimum(
                L,
                np.maximum(
                    0.0045
                    + (
                        1.7
                        - (1.05 + 0.45 * step(0.028, 0.036, np.float32(np.mean(B.FUR["L"][4]))))
                        * stop
                    )
                    * np.maximum(c.de - B.EYE_R, 0),
                    0.004,
                ),
            ),
            L,
        )  # 눈 가까이는 눈을 덮지 않을 만큼 짧게
        if B.VEIL:
            L = L + np.maximum(0.0085 + 0.70 * np.maximum(c.de - B.EYE_R, 0) - L, 0) * B.brows(c)
        L = L * (
            1 - 0.28 * (B.style == "dense") * (1 - 0.55 * shag) * np.clip(c.body + c.leg, 0, 1)
        )
        L = L * (1 + 0.35 * waist)  # 배와 옆구리 털이 길어서 허리가 잘록해 보이지 않는다
        lift, droop, layer = part("lift"), part("droop"), part("layer") * room
        if B.PUFF and B.SHAPE:
            droop = droop + 0.22 * B.combed(c)
        thick = 1.0
        if B.PUFF and B.RINGS:  # 푸들은 꼬리 끝의 털을 둥글게 남긴다
            g = c.tail * step(0.060, 0.030, length(c.p - np.float32(B.TAIL[-1])))
            L = L + np.maximum(0.040 - L, 0) * g
            lift, droop, thick = lift + (0.80 - lift) * g, droop * (1 - 0.7 * g), 1 + 1.2 * g
        elif B.PUFF:
            g = c.tail * step(0.004, 0.030, length(c.p - np.float32(B.TAIL[0])))
            L = L + np.maximum(PLUME - L, 0) * g
            lift, droop = lift + (0.50 - lift) * g, droop + (0.45 - droop) * g
        t, g = B.mane(c)
        # 얇은 갈기는 볼 옆으로 뻗치지 않고 볼을 따라 눕는다
        if g is not None:
            plush = B.V["ruff"].get("plush", 0.0)
            h = np.maximum(B.V["ruff"]["hang"], 0.55 * step(0.036, 0.024, t)) * step(
                0.95, 0.10, c.n[:, 2]
            )
            L = (
                L
                + np.maximum(
                    (t + 0.006 - 0.004 * plush)
                    * (1.45 - 0.30 * step(0.02, 0.045, t))
                    * (1 + 0.45 * h)
                    - L,
                    0,
                )
                * g
            )
            lie = 0.12 * plush  # 시바견의 볼 털은 서지 않고 볼을 따라 눕는다
            lift = lift + np.maximum(0.26 - lie + 0.36 * step(0.020, 0.044, t) - lift, 0) * g
            droop = droop * (1 - (0.4 + 0.45 * step(0.026, 0.044, t)) * g * (1 - h)) + 0.22 * h * g
            layer = np.maximum(layer, t * 1.05 * g)
            k = (
                step(-0.172, -0.142, c.y)
                * step(0.95, 0.30, c.n[:, 2])
                * g
                * (B.style == "dense")
                * (1 - B.wide())
            )
            droop = droop + 0.30 * k  # 목 옆의 긴 털은 옆으로 뻗지 않고 아래로 흐른다
            lift = lift * (1 - 0.30 * k)
            thick = 1 + (1.7 + 1.5 * step(0.02, 0.045, t)) * g
        t, g = B.fall(c)
        if g is not None:
            L = L + np.maximum(0.050 + 1.0 * t - L, 0) * g
            lift = lift + (0.50 - lift) * g
            droop = droop + np.maximum(0.80 - droop, 0) * g
            layer = np.maximum(layer, t * 0.80 * g)
            thick = thick * (1 + 1.2 * g)
        R = B.V.get("flare")
        if (
            R and B.kind == "drop" and not B.PUFF
        ):  # 처진 귀의 긴 털: 사진에서 잰 두께만큼 밖으로 부풀린다
            R = np.minimum(R, 0.010) if B.lion() else R  # 갈기에 묻힌 귀는 따로 부풀지 않는다
            u = (B.P["eh"] - c.z) / B.P["el"]
            t = np.interp(u, (0.15, 0.5, 0.85, 1.15), R).astype(np.float32)
            g = c.ear * step(-0.35, 0.10, B.ear_back(c)) * step(0.006, 0.012, t)
            L = L + np.maximum(1.75 * t + 0.010 - L, 0) * g
            lift = lift + np.maximum(0.30 + 14.0 * t - lift, 0) * g
            droop = droop * (1 - 0.35 * g * step(0.010, 0.022, t))
            layer = np.maximum(layer, 0.80 * t * g)
            thick = thick * (1 + (0.5 + 45.0 * t) * g)
        if B.BEARD and not B.ROUND:  # 수염: 코 옆과 턱에서 두툼하게 부풀어 네모나게
            g = c.w[:, MUZZLE] * step(-0.001, -0.011, c.z - B.NOSE[2])
            lift = lift + (0.46 - lift) * g
            droop = droop + (0.46 - droop) * g
            layer = np.maximum(layer, 0.013 * g)
            L = L + (np.clip(0.75 * L, 0.018, 0.030) - L) * g
            thick = thick * (1 + 2.0 * g)
        if B.BROWS:
            L = L * (1 + B.BROWS * step(0.026, 0.017, c.de) * step(0.004, 0.012, c.z - B.EYE[2]))
        if B.kind != "drop":
            L = L * (
                1
                - 0.45
                * c.ear
                * step(
                    0.02,
                    0.40,
                    ((c.q - V(*B.EAR_AT)) @ (V(*B.EAR_TIP) - V(*B.EAR_AT)))
                    / float(((V(*B.EAR_TIP) - V(*B.EAR_AT)) ** 2).sum()),
                )
                * (np.mean(B.FUR["L"][7]) < 0.03)
            )
        if B.kind in ("prick", "semi") and B.style != "smooth":
            g = c.ear * step(0.05, -0.35, B.ear_back(c))
            L = L * (1 + 0.35 * g)
            lift = lift + 0.14 * g
            thick = thick * (
                1 + (2.2 if B.style in ("dense", "long") else 1.0) * g
            )  # 귓속 털: 성기면 어두운 살이 비쳐 얼룩져 보인다
        g = c.tail * step(0.024, 0.044, L) * (B.style in ("dense", "long"))
        thick = thick * (1 + 1.8 * g)  # 말아 올린 꼬리는 성기면 가운데 살과 그늘이 비친다
        layer = layer * (1 + 0.6 * g)
        edge = (
            1
            - 0.50 * B.rim(c)
            - 0.45
            * c.w[:, MUZZLE]
            * step(-0.10, -0.65, c.n[:, 2])
            * step(0.012, 0.004, c.z - B.MOUTH[0][2])
        )  # 짧은 털은 귀 가장자리와 입술 끝에서 더 짧아 윤곽이 매끈하다
        f = step(0.012, 0.040, L)
        short = step(0.010, 0.005, L)
        if B.style == "smooth":
            # 짧고 매끈한 강아지의 얼굴 털은 몇 mm뿐이고 가늘다. 굵고 길면 볼과 이마가 덥수룩해 보인다
            face = np.maximum(c.hd, 0.7 * c.ear)
            face = face * (
                1 - 0.6 * c.w[:, MUZZLE] * step(0.010, 0.002, c.mo)
            )  # 입술의 검은 살은 덮는다
            L = L * (1 - 0.55 * face)
            return dict(
                L=np.maximum(
                    L,
                    float(np.clip((38 / B.cm["backCm"]) ** 0.6, 0.62, 1))
                    * (0.0088 - 0.0055 * face)
                    * (1 - 0.55 * step(0.0085, 0.0005, c.dn - 0.013))
                    * (1 - 0.35 * step(0.020, 0.012, c.de)),
                )
                * edge,
                lift=part("lift"),
                layer=np.minimum(part("layer"), 0.0022),
                droop=part("droop"),
                sp=0.0034,
                cl=0.05,
                wave=0,
                turns=0.5,
                rad=0.120 * (1 - 0.5 * np.maximum(c.hd, 0.5 * c.ear)),
                mess=0.03,
                den=1 + 3.4 * c.hd + 1.2 * c.ear + 0.4 * c.w[:, PAW] + 0.4 * c.tail,
            )  # 짧고 매끈한 털은 퍼그처럼 살에 붙여 가지런히
        # 몸 털이 길어도 얼굴 털은 짧고 가늘어 살에 붙는다(골든 리트리버, 시바견). 몸 털과 같은 굵기면 얼굴이 털 인형처럼 덥수룩하다
        if B.style == "wavy" and not B.ROUND:
            # 귀 앞의 볼에는 귀털과 목털의 긴 길이가 섞여 든다. 그대로 두면 볼에 빗자루 같은 긴 털이 뻗는다(골든 리트리버)
            front = (c.w[:, SKULL] + c.w[:, MUZZLE] > c.ear) * step(-0.165, -0.190, c.y)
            front = front * step(0.285, 0.300, c.z)
            L = L + (np.minimum(L, 0.0105) - L) * front
        fine = c.hd * step(0.018, 0.012, L) * (not B.ROUND) * (B.style in ("dense", "wavy", "long"))
        L = L * (1 - 0.30 * fine * step(0.004, 0.008, L))
        lift = lift * (1 - 0.35 * fine)
        layer = layer * (1 - 0.35 * fine)
        return (
            dict(
                L=L,
                lift=lift,
                layer=layer,
                droop=droop,
                sp=0.0036 + 0.0025 * f,
                cl=0.10,
                wave=0,
                turns=0.5,
                mess=0.08
                + 0.14 * f
                + (0.25 if B.style == "wire" else 0)
                + (0 if B.mane(c)[1] is None else 0.10 * B.mane(c)[1]),
                rad=(0.072 - 0.004 * f) * (1 - 0.35 * fine),
                den=(
                    1
                    + (1.2 + 2.0 * fine) * c.hd
                    + 0.9 * c.ear
                    + 0.5 * c.w[:, PAW]
                    + 0.8 * c.tail
                    + 0.4 * short
                    + 1.4 * c.w[:, MUZZLE] * (B.style in ("dense", "wavy")) * (not B.ROUND)
                )
                * thick,
            )
            | soft(c, B.WOOL)
            | B.ringlets(c, L)
        )

    def ringlets(B, c, L):
        """곱슬 강아지의 털이 한 가닥씩 말린 모양(coat.curl). 결대로 뻗기만 하면 부풀린 폭탄 머리로 보인다.
        짧은 털과 주둥이에서는 덜 말리고, 몸의 가닥은 머리보다 가늘다"""
        if not B.RINGS:  # 비숑의 털은 말린 가닥으로 모이지 않는다. 모으면 양털처럼 뭉쳐 보인다
            return {}
        small = (1 - 0.35 * c.w[:, MUZZLE]) * (0.80 + 0.20 * np.maximum(c.hd, c.ear))
        # 길게 부풀린 머리는 살에서 멀어질수록 가닥이 굵어져 헝클어져 보인다. 가늘게 나누고 끝에서만 만다
        long = step(0.028, 0.042, L) * np.maximum(c.hd, c.ear)
        return dict(
            lock=B.RINGS * (1 - 0.6 * c.w[:, MUZZLE]) * step(0.010, 0.018, L) * (1 - 0.30 * long),
            sp=0.0085 * small * (1 - 0.45 * long),
            amp=0.0065 * small * (1 + 0.15 * long),
            start=0.40 * long,
            turns=np.clip(L / 0.026, 0.4, 1.2)
            * (1 + 0.25 * long),  # 점이 아홉 개라 더 말면 도로 곧아 보인다
            flat=0.0,
            coh=0.1,
            thin=0.28
            + 0.06
            * np.clip(c.body + c.leg, 0, 1)
            * bool(B.PUFF),  # 몸의 가닥이 가늘면 그 사이로 살이 비쳐 허전하다
            axis=0.85 if B.PUFF else np.where(c.hd + c.ear > 0.5, 0.85, 0.5) if B.trim else 0.5,
        )
