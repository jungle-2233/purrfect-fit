"""강아지 몸의 모양(거리 함수). 단위 m, 앞 = -Y, 위 = +Z, 바닥 z=0.
몸통·목·다리의 자리는 모든 품종이 같다(치수 맞추기 fit.js가 이 자리를 쓴다). 얼굴·귀·꼬리는 breeds.py에서 품종마다 따로 정한다."""

import os
import threading
from concurrent.futures import ThreadPoolExecutor
from contextlib import contextmanager

import numpy as np
from scipy.spatial import cKDTree

from . import beside, fast, fast_gpu, on_gpu
from .stopping import check, with_reasons


def V(*a):
    return np.array(a, np.float32)


@fast.instead(fast.length, fast_gpu.length)
def length(v):
    """마지막 축(2칸이나 3칸)의 길이. x, y, z를 따로 떼어 계산하면 np.linalg.norm보다 열 배쯤 빠르다"""
    return np.sqrt(_sum(*(v[..., i] for i in range(v.shape[-1]))))


def _sum(x, y, *z):
    """제곱의 합"""
    a, b, c = x * x, y * y, z[0] * z[0] if z else None
    if c is None:
        a = a + b
    elif a.dtype == np.float64:
        a = a + c + b  # 더하는 차례가 달라지면 끝자리가 달라진다
    else:
        a = a + b + c
    return a


def shift(op, p, v):
    """op(p, v): 점 (..., 3)마다 같은 값 (3,)을 빼거나(np.subtract) 곱하기(np.multiply). 세 칸씩 계산하면 느려서 64점을 한 줄로 이어 한꺼번에 한다"""
    if on_gpu.on():
        return op(p, v)
    n = p.size // 3
    m = n - n % 64
    if m < 256 or not p.flags.c_contiguous:
        return op(p, v)
    q = p.reshape(-1, 3)
    o = np.empty(q.shape, np.result_type(p, v))
    op(q[:m].reshape(-1, 192), np.tile(v, 64), out=o[:m].reshape(-1, 192))
    op(q[m:], v, out=o[m:])
    return o.reshape(p.shape)


@fast.instead(fast.step, fast_gpu.step)
def step(a, b, x):
    t = np.clip((x - a) / (b - a), 0, 1)
    return t * t * (3 - 2 * t)


@fast.instead(fast.smin, fast_gpu.smin)
def smin(a, b, k):
    h = k - np.abs(a - b)
    if h.ndim == 0:
        h = np.maximum(h, 0) / k
        return np.minimum(a, b) - h * h * k * 0.25
    np.maximum(h, 0, out=h)
    h /= k
    h *= h
    h *= k
    h *= 0.25
    return np.minimum(a, b) - h


@fast.instead(None, fast_gpu.smax)
def smax(a, b, k):
    return -smin(-a, -b, k)


_seen = threading.local()


def apart(p):
    """점들의 x, y, z를 따로 이어 붙인 배열 셋. together 안에서는 같은 점을 한 번만 나눈다"""
    for q, c in getattr(_seen, "keep", ()):
        if q is p:
            return c
    return p[..., 0], p[..., 1], p[..., 2]


@contextmanager
def together(p):
    """이 안에서 ell과 cone이 점 p를 여러 번 재도 x, y, z를 한 번만 나눈다. p를 바꾸지 않는 동안에만 쓴다"""
    old = getattr(_seen, "keep", ())
    _seen.keep = ((p, tuple(p[..., i].copy() for i in range(3))), *old)
    try:
        yield
    finally:
        _seen.keep = old


@fast.instead(fast.ell, fast_gpu.ell)
def ell(p, c, r, rot=None):
    """타원 공. 점마다 세 칸을 돌지 않고 x, y, z를 따로 계산한다(답은 같고 네 배쯤 빠르다)"""
    c, r = V(*c), V(*r)
    s = r * r
    if p.ndim < 2:
        q = p - c if rot is None else (p - c) @ rot.astype(np.float32)
        a = length(q / r)
        return a * (a - 1) / np.maximum(length(q / s), 1e-6)
    if rot is None:
        x, y, z = (u - v for u, v in zip(apart(p), c))
    else:
        q = shift(np.subtract, p, c) @ rot.astype(np.float32)
        x, y, z = q[..., 0], q[..., 1], q[..., 2]
    a = np.sqrt(_sum(x / r[0], y / r[1], z / r[2]))
    b = np.sqrt(_sum(x / s[0], y / s[1], z / s[2]))
    np.maximum(b, 1e-6, out=b)
    t = a - 1
    t *= a
    t /= b
    return t


@fast.instead(fast.cone, fast_gpu.cone)
def cone(p, a, b, ra, rb):
    a, b = V(*a), V(*b)
    ab = b - a
    t = np.clip((shift(np.subtract, p, a) @ ab) / (ab @ ab), 0, 1)
    if p.ndim < 2:
        return length(p - a - t[..., None] * ab) - (ra + (rb - ra) * t)
    return np.sqrt(_sum(*(u - v - t * w for u, v, w in zip(apart(p), a, ab)))) - (
        ra + (rb - ra) * t
    )


@fast.instead(fast.rcone, fast_gpu.rcone)
def rcone(p, a, b, ra, rb):
    """굵기가 다른 두 공을 매끈하게 잇는다. cone은 굵기가 빨리 변하면 끝에 금이 가 보인다"""
    a, b = V(*a), V(*b)
    ab = b - a
    L = float(ab @ ab)
    r = ra - rb
    y = shift(np.subtract, p, a) @ ab
    z = y - L
    x2 = _sum(*((u - v) * L - e * y for u, v, e in zip(apart(p), a, ab)))
    A = L - r * r
    k = np.sign(r) * r * r * x2
    o = np.where(
        np.abs(y) * A * y * L < k,
        np.sqrt(x2 + y * y * L) / L - ra,
        (np.sqrt(x2 * A / L) + y * r) / L - ra,
    )
    return np.where(np.abs(z) * A * z * L > k, np.sqrt(x2 + z * z * L) / L - rb, o)


def rx(d):
    a = np.radians(d)
    c, s = np.cos(a), np.sin(a)
    return np.array([[1, 0, 0], [0, c, -s], [0, s, c]])


def ry(d):
    a = np.radians(d)
    c, s = np.cos(a), np.sin(a)
    return np.array([[c, 0, s], [0, 1, 0], [-s, 0, c]])


@fast.instead(fast.nrm, fast_gpu.nrm)
def nrm(v):
    return v / np.maximum(length(v)[..., None], 1e-9)


def fold(p):
    q = p.copy()
    q[..., 0] = np.abs(q[..., 0])
    return q


FPAW = -0.124


def fpaw():
    return FPAW - {**(B.LEAN or {}), **B.FRAME}.get("fore", 0)  # 앞발 자리


PARTS = ["torso", "neck", "leg", "paw", "skull", "muzzle", "ear", "tail"]
B = None  # 지금 만드는 품종


def use(breed):
    global B
    B = breed
    return B


def flap(p, base, tip, face, width, thick, cup=0.0, point=0.25, belly=0.35, bend=None):
    """귀 한 장: base에서 tip으로 뻗은 얇은 잎 모양. face = 귓속이 보는 방향, cup = 오목한 정도, point = 끝의 뾰족함"""
    base, tip = V(*base), V(*tip)
    L = np.linalg.norm(tip - base)
    u = (tip - base) / L
    f = V(*face)
    f = f - (f @ u) * u
    f /= np.linalg.norm(f)
    s = np.cross(u, f)
    q = shift(np.subtract, p, base)
    a, b, c = q @ u, q @ s, q @ f
    t = np.clip(a / L, -0.15, 1.0)
    if bend is not None:
        c = c - bend * np.clip(t, 0, 1) ** 2
    w = width * np.clip(
        1
        - np.where(
            t > belly,
            np.abs((t - belly) / (1 - belly)) ** (1.5 + 1.6 * point),
            np.abs((t - belly) / (belly + 0.55)) ** 1.9,
        ),
        0,
        1,
    )
    c = c + cup * w / width * (1 - (np.clip(b / np.maximum(w, 0.002), -1.2, 1.2)) ** 2) * step(
        -0.05, 0.3, t
    )  # 가운데가 뒤로 들어간다
    e = np.maximum(np.abs(b) - w, 0)
    o = np.maximum(np.maximum(a - L, -a - 0.15 * L), 0)
    edge = thick * (0.55 + 0.45 * (1 - np.clip(np.abs(b) / np.maximum(w, 0.002), 0, 1)))
    return (np.sqrt(e * e + o * o + c * c) - edge) * 0.8


def blade(p, base, tip, face, width, thick, cup=0.006, out=0.0, blunt=0.52, pinch=0.0):
    """선 귀: 밑동이 가장 넓고 끝이 둥근 세모. out = 바깥 가장자리가 부푼 정도, cup = 밑동이 깔때기처럼 오목한 정도, pinch = 밑동 바깥쪽이 좁아지는 정도"""
    base, tip = V(*base), V(*tip)
    L = np.linalg.norm(tip - base)
    u = (tip - base) / L
    f = V(*face)
    f = f - (f @ u) * u
    f /= np.linalg.norm(f)
    s = np.cross(u, f)
    s = s * np.sign(s[0])
    q = shift(np.subtract, p, base)
    return leaf(q @ u, q @ s, q @ f, L, width, thick, cup, out, blunt, pinch)


@fast.instead(fast.leaf)
def leaf(a, b, c, L, width, thick, cup, out, blunt, pinch):
    """blade의 세모까지의 거리. a, b, c: 밑동에서 끝 쪽, 옆, 두께 쪽으로 잰 자리, L: 밑동에서 끝까지"""
    t = np.clip(a / L, 0, 1)
    w = width * (1 - t**1.7) ** blunt * (1 - 0.10 * np.clip(-a / L, 0, 1))
    b = b - out * np.sin(np.pi * np.clip(t + 0.12, 0, 1)) * w
    if pinch:
        w = w * (1 - pinch * step(0.34, -0.20, a / L) * step(0, 0.3, b / np.maximum(w, 0.002)))
    r = np.clip(b / np.maximum(w, 0.002), -1.15, 1.15)
    c = c + (cup * (1 - 0.72 * t) * (w / width) ** 0.5) * (1 - r * r) - 0.0025 * t * t
    e = np.maximum(np.abs(b) - w, 0)
    o = np.maximum(np.maximum(a - L, -a - 0.20 * L), 0)
    edge = thick * (0.60 + 0.40 * (1 - np.clip(np.abs(r), 0, 1))) * (1 - 0.35 * t)
    return (np.sqrt(e * e + o * o + c * c) - edge) * 0.75


def smooth_tail(k=4):
    """관절 5개를 부드러운 곡선으로 잇는다(각진 꼬리 방지)"""
    if getattr(B, "_tail", (None,))[0] is not B.TAIL:
        B._tail = B.TAIL, _bend(k)  # 품종마다 한 번만 구한다
    return B._tail[1]


def _bend(k):
    P_ = np.c_[B.TAIL, B.TAIL_R]
    P_ = np.r_[[2 * P_[0] - P_[1]], P_, [2 * P_[-1] - P_[-2]]]
    o = []
    for i in range(1, len(P_) - 2):
        a, b, c, d = P_[i - 1 : i + 3]
        for t in np.arange(k) / k:
            o.append(
                0.5
                * (
                    2 * b
                    + (c - a) * t
                    + (2 * a - 5 * b + 4 * c - d) * t**2
                    + (3 * b - a - 3 * c + d) * t**3
                )
            )
    o = np.array(o + [P_[-2]])
    return o[:, :3], o[:, 3]


BODY = dict(
    wide=1.0,
    bone=1.0,
    muscle=1.0,
    fore=0.0,
    tuck=1.0,
    loin=1.0,
    chest=1.0,
    brisket=0.0,
    neck=(0.0420, 0.0350),
    throat=(0.0360, 0.0290),
    crest=0.0,
    thigh=1.0,
    rump=0.0,
    cannon=1.0,
)


def trunk(p):
    """몸통, 목, 다리. 어깨, 팔꿈치, 허벅지, 허리선을 뼈대대로 만들고 굵기와 자리만 품종마다 바꾼다(breeds.py의 LEAN, FRAME).
    옆에서 보면 가슴은 목에서 앞다리까지 한 줄로 내려오고, 뒷다리는 옆구리에서 뒤꿈치까지 곧게 좁아진다.
    y=-.05의 가슴둘레와 목둘레는 품종이 달라도 같게 둔다(치수 맞추기 fit.js가 이 자리를 쓴다).
    wide 몸통 폭, bone 다리 굵기, muscle 근육, fore 앞다리를 앞으로 옮긴 거리(m), tuck 허리가 올라간 정도, chest 앞가슴 크기, brisket 가슴 바닥을 내린 거리(m), crest 목덜미, rump 엉덩이를 뒤로 민 거리(m), cannon 발등 굵기"""
    L = {**BODY, "bone": B.leg, **(B.LEAN or {}), **B.FRAME}
    w, o, m, F, c = L["wide"], L["bone"], L["muscle"], L["fore"], L["chest"]
    t = ell(
        p,
        (0, -0.044, 0.2225 - L["brisket"] * 0.5),
        (0.0525 * w, 0.102, 0.0645 + L["brisket"] * 0.5),
    )
    t = smin(t, ell(p, (0, -0.086, 0.2620), (0.030 * w, 0.066, 0.0290)), 0.03)
    t = smin(
        t, ell(p, (0, -0.104 - 0.7 * F, 0.2280), (0.0370 * w, 0.0330 * c, 0.0420 * c)), 0.035
    )  # 앞가슴
    t = smin(
        t,
        ell(
            p,
            (0, 0.058, 0.2500 - 0.010 * (1 - L["tuck"])),
            (0.0390 * w * L["loin"], 0.090, 0.0365 + 0.016 * (1 - L["tuck"])),
        ),
        0.045,
    )  # 허리
    t = smin(
        t, ell(p, (0, 0.126 + L["rump"], 0.2460), (0.0420 * w * L["loin"], 0.056, 0.0430)), 0.04
    )  # 엉덩이
    n = rcone(p, (0, -0.098, 0.258), (0, -0.166, 0.322), *L["neck"])
    n = smin(n, rcone(p, (0, -0.120 - 0.6 * F, 0.222), (0, -0.192, 0.296), *L["throat"]), 0.03)
    if L["crest"]:
        n = smin(
            n,
            rcone(
                p, (0, -0.085, 0.275), (0, -0.158, 0.345), 0.030 * L["crest"], 0.026 * L["crest"]
            ),
            0.03,
        )
    f = ell(p, (0.0360 * w, -0.100 - 0.5 * F, 0.2300), (0.0190, 0.0330 * m, 0.0530), rx(14))
    f = smin(
        f,
        rcone(
            p,
            (0.0400 * w, -0.122 - 0.8 * F, 0.2120),
            (0.0430, -0.099 - F, 0.1620),
            0.0225 * m,
            0.0180 * o,
        ),
        0.02,
    )  # 어깨, 위팔
    f = smin(
        f,
        rcone(
            p, (0.0435, -0.1000 - F, 0.1600), (0.0425, -0.1090 - F, 0.0560), 0.0178 * o, 0.0108 * o
        ),
        0.014,
    )
    f = smin(
        f, ell(p, (0.0435, -0.0845 - F, 0.1610), (0.0085 * o, 0.0090, 0.0110)), 0.012
    )  # 아래팔, 팔꿈치
    f = smin(
        f,
        rcone(
            p, (0.0425, -0.1090 - F, 0.0560), (0.0420, -0.1175 - F, 0.0180), 0.0108 * o, 0.0116 * o
        ),
        0.010,
    )
    R, th, G = L["rump"], L["thigh"], 1.55
    q = shift(np.multiply, p, V(G, 1, 1))
    k = lambda x, y, z: (
        x * G,
        y,
        z,
    )  # 옆으로 납작한 허벅지: 옆폭을 G배로 늘려 재서 앞뒤로 넓고 옆으로 얇게 한다
    h = ell(p, (0.0330 * w, 0.1300 + R, 0.2030), (0.0245 * m, 0.0500 * m, 0.0560), rx(-6))
    h = smin(
        h,
        rcone(
            q,
            k(0.0365 * w, 0.1330 + R, 0.1820),
            k(0.0425, 0.1365 + R * 0.6, 0.1500),
            0.0420 * m * th,
            0.0295 * m * th,
        ),
        0.03,
    )  # 허벅지, 무릎
    h = smin(
        h,
        rcone(
            q,
            k(0.0425, 0.1370 + R * 0.6, 0.1480),
            k(0.0435, 0.1522, 0.1040),
            0.0285 * m * th,
            0.0116 * o,
        ),
        0.014,
    )
    h = smin(
        h,
        rcone(q, k(0.0435, 0.1522, 0.1040), k(0.0435, 0.1570, 0.0880), 0.0116 * o, 0.0110 * o),
        0.012,
    )  # 정강이, 뒤꿈치
    h = smin(
        h,
        rcone(
            p,
            (0.0435, 0.1570, 0.0880),
            (0.0435, 0.1510, 0.0200),
            0.0106 * o * L["cannon"],
            0.0108 * o * L["cannon"],
        ),
        0.016,
    )  # 발등
    return t, n, np.minimum(f, h)


CORES = min(
    os.cpu_count() or 1, 4
)  # 파이썬 스레드는 많을수록 서로 차례를 오래 기다린다. 4개까지 시험했다
_POOL = ThreadPoolExecutor(CORES)


class Shared:
    """옆 프로세스들(beside.py)과도 나눠 재는 거리 함수. f: 지금 품종(B)을 재는, 파일 맨 바깥에 있는 함수"""

    def __init__(self, f):
        self.f = f

    def __call__(self, p):
        return spread(self, p)[0]


def _measure(f, breed, parts):
    use(breed)
    return list(_POOL.map(lambda p: _inside(f, p), parts))


def spread(f, *many):
    """점 묶음마다 f를 여러 코어로 나눠 계산한다. 5만 점보다 잘게 나누면 스레드끼리 차례를 기다리느라, 크게 나누면 메모리를 오가느라 느려진다.
    답의 끝자리가 조각을 나눈 자리에 따라 달라서, 옆 프로세스가 있든 없든 똑같이 나눈다"""
    check()
    f, shared = (f.f, True) if isinstance(f, Shared) else (f, False)
    many = [p.astype(np.float32, copy=False) for p in many]
    n = [p.size // 3 for p in many]
    w = sum(n) // 50000
    if on_gpu.on() or w < 2 or min(n) < 20000 or getattr(_seen, "inside", False):
        return [f(p) for p in many]  # 이미 나눠 맡은 일 안에서는 더 나누지 않는다
    parts = np.array_split(np.concatenate(many) if len(many) > 1 else many[0], w)
    if shared:
        hands = min(beside.how_many(), w)
        ends = [w * k // hands for k in range(hands + 1)]
        pieces = [(f, B, parts[a:b]) for a, b in zip(ends, ends[1:])]
        r = sum(beside.share(_measure, pieces), [])
    else:
        r = _measure(f, B, parts)
    if isinstance(r[0], dict):
        return [{k: np.concatenate([d[k] for d in r]) for k in r[0]}]
    return np.split(np.concatenate(r), np.cumsum([len(p) for p in many])[:-1])


def halves(f, n):
    """0부터 n까지를 코어 수만큼 나눠 f(그 사이)를 같이 하고, 답들을 저마다 이어 붙인다"""
    if on_gpu.on() or getattr(_seen, "inside", False):
        return list(f(slice(0, n)))
    ends = [n * k // CORES for k in range(CORES + 1)]
    r = _POOL.map(lambda s: _inside(f, s), [slice(a, b) for a, b in zip(ends, ends[1:])])
    return [np.concatenate(v) for v in zip(*r)]


def rows(f, n):
    """halves와 같은데 f의 답이 배열 하나다"""
    return halves(lambda some: (f(some),), n)[0]


def each(work, many):
    """사진마다 하는 일처럼 서로 기다리지 않는 몇 가지를 여러 코어에서 함께 한다 → 답들(차례대로)"""
    if getattr(_seen, "inside", False):
        return list(map(work, many))
    return list(_POOL.map(with_reasons(lambda one: _inside(work, one)), many))


def nearest(at, to, k=1, workers=CORES, **how):
    """to의 자리마다 가장 가까운 at k개의 (거리, 번호). cKDTree.query와 답이 같다.
    가까운 자리끼리 이어서 찾으면 메모리에서 같은 곳을 읽어 1/4쯤 빠르다"""
    if on_gpu.on():
        return on_gpu.nearest(at, to, k)
    order = np.lexsort((to[:, :3] // 0.01).astype(np.int32).T)
    found = cKDTree(at).query(to[order], k=k, workers=workers, **how)
    out = tuple(np.empty_like(x) for x in found)
    for x, y in zip(out, found):
        x[order] = y
    return out


def _inside(f, p):
    _seen.inside = True
    try:
        return f(p)
    finally:
        _seen.inside = False


def parts(p):
    """p: (...,3), x는 접힌 값(>=0). 부위별 거리"""
    return spread(_parts, p)[0]


def owners(p):
    """점이 어느 부위에 드는지 볼 때 쓰는 거리. 살은 부위를 부드럽게 이어 목보다 1cm쯤 바깥에 있으므로, 귀에서 3mm 넘게 떨어진 살은 귀에서 더 멀다고 본다"""
    d = parts(p)
    g = B.ear_gap(p)
    d["ear"] = np.maximum(d["ear"], g + 8 * np.maximum(g - 0.003, 0))
    return d


def _parts(p):
    with together(p):
        return _all(p)


def _all(p):
    d = {}
    d["torso"], d["neck"], d["leg"] = trunk(p)
    k = B.paw

    def paw(y):
        b = ell(p, (0.043, y, 0.0155), (0.0165 * k, 0.021 * k, 0.0145))
        for tx, ty in ((-0.0122, -0.012), (-0.0043, -0.019), (0.0043, -0.019), (0.0122, -0.012)):
            b = smin(
                b,
                ell(p, (0.043 + tx * k, y + ty * k, 0.0112), (0.0060 * k, 0.0110 * k, 0.0100)),
                0.0030,
            )
        return smax(b, -(p[..., 2] - 0.001), 0.003)

    d["paw"] = np.minimum(paw(fpaw()), paw(B.HPAW))
    d["skull"], d["muzzle"], d["ear"] = B.head(p)
    P_, R_ = smooth_tail()
    T = [cone(p, P_[i], P_[i + 1], R_[i], R_[i + 1]) for i in range(len(P_) - 1)]
    t = T[0]
    for q in T[1:]:
        t = smin(t, q, getattr(B, "TSM", 0.002))
    d["tail"] = t
    return d


def field(f, x, y, z):
    """격자의 거리 값. 네 칸에 하나, 두 칸에 하나, 칸마다 차례로 촘촘하게 재면서, 겉면 가까운 칸만 다시 잰다(나머지는 이웃 값으로 채운다)"""
    every = lambda stride: [np.append(a[:-1:stride], a[-1]) for a in (x, y, z)]
    few = every(4)
    grid = np.stack(np.meshgrid(*few, indexing="ij"), -1).reshape(-1, 3)
    d = f(grid).reshape([len(a) for a in few]).astype(np.float32)
    for stride in (2, 1):
        axes = every(stride)
        for k in range(3):
            i = np.clip(np.searchsorted(few[k], axes[k], "right") - 1, 0, len(few[k]) - 2)
            t = (axes[k] - few[k][i]) / (few[k][i + 1] - few[k][i])
            d = fast.between(d, i, t.astype(np.float32), k)
        # 이웃 값으로 채운 거리는 성긴 칸의 대각선 절반(0.87칸)까지 틀릴 수 있다. 겉면에서 한 칸 안은 모두 다시 잰다
        near = fast.within(d, (0.87 * 2 + 1) * stride * (x[1] - x[0]))
        d[tuple(near.T)] = f(np.stack([a[near[:, k]] for k, a in enumerate(axes)], -1))
        few = axes
    return d


class Grid:
    """격자에 한 번 재 둔 거리. 점마다 다시 재는 것보다 수십 배 빠르고, 겉면 가까이에서는 0.1mm 안쪽으로 같다.
    x는 접은 값이라 0부터 있고, 격자 밖의 점은 격자까지 떨어진 만큼 더 멀다고 본다"""

    def __init__(self, d, x, y, z):
        self.d, self.axes, self.h = d, (x, y, z), float(x[1] - x[0])
        self.lo = V(x[0], y[0], z[0])
        self.hi = V(x[-1], y[-1], z[-1])
        self._there = None

    def __call__(self, p):
        return spread(self._at, p)[0]

    def _at(self, p):
        q = fold(p)
        c = np.clip(q, self.lo, self.hi)
        return self._read((c - self.lo) / self.h) + length(q - c)

    def _read(self, at):
        if not on_gpu.on():
            return fast.lookup(self.d, at)
        if self._there is None:  # 한 번만 보내 두고 계속 쓴다
            self._there = on_gpu.to_gpu(self.d)
        return fast.lookup(self._there, at)

    def on(self, *axes):
        """다른 격자(축마다의 자리)에서의 거리"""
        d = self.d
        for k, (old, new) in enumerate(zip(self.axes, axes)):
            i = np.clip(np.searchsorted(old, new, "right") - 1, 0, len(old) - 2)
            t = np.clip((new - old[i]) / (old[i + 1] - old[i]), 0, 1).astype(np.float32)
            d = fast.between(d, i, t, k)
        return d


def mouth(p):
    c, r, deg = B.MOUTH
    x = p[..., 0]
    p = p + (p[..., :1] ** 2 * B.BOW) * V(0, 0, 1)  # BOW: 입꼬리가 처진 정도
    d = ell(p, c, r, rx(deg))
    f = B.flews(p, 0)
    w = 0.0075 - 0.0040 * getattr(B, "jowl", lambda: 0.0)()
    w = min(w, 0.0095 - 0.5 * (B.PLUMP + 0.010))
    return np.maximum(
        d, (x - w + 0.02 * step(w - 0.0005, w + 0.0015, x)) * f + (1 - f) * -1.0
    )  # 처진 윗입술은 뚫지 않는다


def lids(p):
    G = B.GAZE
    q = shift(np.subtract, p, B.EYE)
    ball = length(q) - (B.EYE_R + B.LID[0])
    f = q @ G
    side = np.cross(G, V(0, 0, 1))
    side /= np.linalg.norm(side)
    up = np.cross(side, G)
    a, b = q @ side, q @ up
    b = b - B.SLANT * a
    oa, ob = B.OPEN
    a = a - B.APEX * B.EYE_R * np.minimum((b / ob) ** 2, 1)
    return ball, np.maximum(np.sqrt((a / oa) ** 2 + (b / ob) ** 2) - 1, -f / 0.004) * 0.0085


def lid_corner(q):
    """눈꼬리와 눈앞머리로 뾰족하게 길어진 검은 테(body._lids)에 든 정도(0~1)"""
    side = nrm(np.cross(B.GAZE, V(0, 0, 1)))
    d = q - B.EYE
    a, b = d @ side, d @ np.cross(side, B.GAZE)
    far = (np.abs(a) / B.OPEN[0] - 0.85) / np.where(a > 0, 0.72, 0.60)
    b = b - B.SLANT * a + np.where(a > 0, 0.35 * 0.46, 0) * B.EYE_R * np.clip(far, 0, 1)
    thick = 0.42 * B.EYE_R * np.clip(1 - far, 0, 1)
    return step(0, -0.0006, np.float32(np.abs(b) - thick)) * (far > 0)


def eye_gap(q):
    """눈알 가운데서 잰 거리. 눈꺼풀이 열린 테두리에서 잰 거리에 눈알 반지름을 더해, 눈을 작게 뜬 강아지도 테두리 바로 옆까지 털이 나게 한다"""
    r = np.linalg.norm(q - B.EYE, axis=1)
    if not B.SOCKET:
        return r
    G = B.GAZE
    d = q - B.EYE
    f = d @ G
    side = np.cross(G, V(0, 0, 1))
    side /= np.linalg.norm(side)
    up = np.cross(side, G)
    a, b = d @ side, d @ up
    b = b - B.SLANT * a
    oa, ob = B.OPEN
    a = a - B.APEX * B.EYE_R * np.minimum((b / ob) ** 2, 1)
    e = np.sqrt((a / oa) ** 2 + (b / ob) ** 2)
    e = (e - 1) * np.hypot(a, b) / np.maximum(e, 0.2) + B.EYE_R
    w = step(0.030, 0.016, r) * step(-0.001, 0.002, f)
    return (e * w + r * (1 - w)).astype(np.float32)


def skin(p):
    """살 겉면까지의 거리. p는 접지 않은 점"""
    return sdf(fold(p))


def sdf(p):
    """살 겉면까지의 거리(안쪽이 -). p는 parts와 같다"""
    return spread(_sdf, p)[0]


def _sdf(p):
    d = _parts(p)
    b = smin(d["torso"], d["neck"], 0.045)
    b = smin(b, d["leg"], 0.040)
    b = smin(b, d["paw"], 0.012)
    b = smin(b, d["tail"], 0.010)
    if B.body:
        b = b + B.body(p)
    hd = smin(d["skull"], d["muzzle"], B.STOP)
    ball, op = lids(p)
    hd = (
        smax(
            hd,
            B.SOCKET
            - length(
                shift(
                    np.subtract, shift(np.subtract, p, B.EYE), B.GAZE * (B.EYE_R * 0.42 + B.SOCKET)
                )
            ),
            0.005,
        )
        if B.SOCKET
        else hd
    )
    hd = smin(hd, ball, B.LID[1])
    hd = smax(hd, -op, 0.0015)
    if B.fold:
        hd = hd + B.fold(p, hd)
    hd = smax(hd, -mouth(p), 0.003)
    hd = smin(hd, d["ear"], B.EAR_JOIN)
    b = smin(b, hd, B.NAPE)
    return smax(b, -op, 0.0015)


def grad(f, p, e=4e-4, here=None):
    """거리가 커지는 쪽. p에서 잰 거리(here)를 알면 한쪽만 더 재서 절반만 계산한다"""
    d = [V(*(e if i == k else 0 for i in range(3))) for k in range(3)]
    if here is not None:
        return nrm(np.stack(spread(f, *(shift(np.add, p, v) for v in d)), -1) - here[:, None])
    a = spread(f, *(shift(op, p, v) for v in d for op in (np.add, np.subtract)))
    return nrm(np.stack([a[2 * k] - a[2 * k + 1] for k in range(3)], -1))


def weights(p, k=0.006):
    d = owners(fold(p))
    D = np.stack([d[n] for n in PARTS], -1)
    w = np.exp(-(D - D.min(-1, keepdims=True)) / k)
    return w / w.sum(-1, keepdims=True)


def along_tail(p):
    """꼬리의 어디쯤인지(0~마디 수), 꼬리 방향, 꼬리에서 바깥쪽 방향"""
    T = B.TAIL
    best = np.full(len(p), 1e9, like=p)
    s = np.zeros(len(p), np.float32, like=p)
    dr = np.zeros((len(p), 3), np.float32, like=p)
    near = np.zeros((len(p), 3), np.float32, like=p)
    for i in range(len(T) - 1):
        ab = T[i + 1] - T[i]
        t = np.clip(((p - T[i]) @ ab) / (ab @ ab), 0, 1)
        c = T[i] + t[:, None] * ab
        e = length(p - c)
        m = e < best
        best[m] = e[m]
        s[m] = i + t[m]
        dr[m] = ab / np.linalg.norm(ab)
        near[m] = c[m]
    return s, dr, nrm(p - near)
