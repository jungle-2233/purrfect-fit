"""품종마다 다른 값: 두개골, 주둥이, 이마 꺾임, 눈, 코, 귀, 꼬리, 털 길이·결·색. 좌표는 shape.py와 같다(앞 = -Y, 위 = +Z, m)."""

import numpy as np

from . import shape
from .shape import (
    V,
    along_tail,
    blade,
    cone,
    ell,
    flap,
    fold,
    mouth,
    nrm,
    rx,
    ry,
    smax,
    smin,
    step,
    weights,
)


def srgb(*c):
    c = np.array(c, np.float32) / 255
    return np.where(c <= 0.04045, c / 12.92, ((c + 0.055) / 1.055) ** 2.4).astype(np.float32)


def mix(a, b, t):
    return a + (b - a) * np.asarray(t)[:, None]


interp = lambda x, a, b: np.interp(x, a, b).astype(np.float32)
TORSO, NECK, LEG, PAW, SKULL, MUZZLE, EAR, TAIL_ = range(8)

LEAN_HPAW = 0.1415
LEAN_HIND = [
    ("thigh", (0.036, 0.122, 0.212)),
    ("shin", (0.0425, 0.114, 0.148)),
    ("hmeta", (0.0435, 0.159, 0.092)),
    ("hpaw", (0.0435, 0.152, 0.025)),
]  # 뒷다리 관절


class Ctx:
    """털 뿌리(또는 피부 점)마다 어디에 있는지"""

    def __init__(c, B, p, n):
        c.p, c.n, c.q = p, n, fold(p)
        c.sg = np.where(p[:, 0] < 0, -1, 1).astype(np.float32)
        c.x, c.y, c.z = c.q.T
        c.w = weights(p)
        c.m = len(p)
        c.nx = n[:, 0] * c.sg
        c.de = shape.eye_gap(c.q)
        c.dn = np.linalg.norm(c.q - B.NOSE, axis=1)
        c.hd = np.clip(c.w[:, SKULL] + c.w[:, MUZZLE], 0, 1)
        c.ear = c.w[:, EAR]
        c.tail = c.w[:, TAIL_]
        c.leg = c.w[:, LEG] + c.w[:, PAW]
        c.body = c.w[:, TORSO] + c.w[:, NECK]
        c.s, c.td, c.to = along_tail(p)
        c.mo = B.lip(c.q, rig_jaw(B, c.q))

    def side(c, *v):
        return np.stack(
            [c.sg * v[0], np.full(c.m, v[1], like=c.p), np.full(c.m, v[2], like=c.p)], 1
        ).astype(np.float32)


def rig_jaw(B, q):
    """아래턱을 따라가는 점(rig.py와 같은 기준)"""
    return (
        (q[:, 2] < B.edge(q) - (B.NOTCH * np.exp(-((q[:, 0] / 0.0034) ** 2))))
        & (q[:, 1] < -0.206)
        & (q[:, 0] < (B.FLEW or 1))
    )


class Breed:
    XMAX = 0.115
    NOSE_RIM = (0.017, 0.009)
    LIP = (0.0004, 0.0018)
    NATIVE = False
    LEAN = None
    FRAME = {}
    RISE = (0, 0)
    LIGHT = 1.5
    TINT = None
    HPAW = LEAN_HPAW
    HIND = LEAN_HIND
    leg = 1.0
    paw = 1.0
    tuck = 0
    fold = None
    body = None
    STOP = 0.020
    SNOUT = 1.0
    HINGE = 0.2985
    SLANT = 0.0
    RIM = 0.0007
    NOSE_S = (1, 1, 1)
    IRIS = (0.016, 0.007, 0.004)
    APEX = 0.0
    SOCKET = 0.0
    EYE_RIM = 0.0  # 눈꺼풀 둘레에 털이 없이 드러난 검은 테의 폭(m)
    LID = (
        0.0016,
        0.006,
    )  # APEX: 눈꺼풀의 가장 높은 곳이 코 쪽으로 옮겨진 정도(눈알 반지름의 몇 배), SOCKET: 눈 둘레를 우묵하게 누르는 공의 반지름(m), LID: 눈꺼풀 두께와 둘레 살로 이어지는 폭(m)
    EYE_R = 0.0100
    OPEN = (0.0090, 0.0072)
    GAZE = nrm(V(0.36, -1, 0.03))
    EAR_UP = False
    EAR_AT = (0.046, -0.180, 0.362)
    EAR_TIP = (0.066, -0.176, 0.300)
    MOUTH = ((0, -0.262, 0.2835), (0.0165, 0.042, 0.0060), 13)
    TAIL = np.array(
        [
            [0, 0.165, 0.262],
            [0, 0.190, 0.285],
            [0, 0.202, 0.318],
            [0, 0.192, 0.348],
            [0, 0.168, 0.362],
        ],
        np.float32,
    )
    TAIL_R = [0.0125, 0.0105, 0.009, 0.0075, 0.005]
    shade = 1.0
    jawShut = -11.5
    earSwing = 1.0
    ratios = {}
    coatRef = 0.6
    wag = 1.0
    claw = (0.03, 0.026, 0.025)
    TONGUE = 0.85

    def shut(B, p, wide=1):
        """벌린 채로 만드는 턱을 다문 자리로 옮긴 좌표(rig.py의 턱관절과 jawShut). wide: 만드는 모양의 몇 배로 벌렸는지(0이면 다문 입)"""
        a = np.radians(np.float32(B.jawShut) * wide)
        c, s = np.float32(np.cos(a)), np.float32(np.sin(a))
        y, z = p[..., 1] + 0.206, p[..., 2] - B.HINGE
        return np.stack([p[..., 0], c * y - s * z - 0.206, s * y + c * z + B.HINGE], -1)

    def jaw(B, p, wide=1):
        """아래턱. 다물었을 때의 모양으로 정한다: JAW = 앞끝 y, 턱 바닥 z, 윗면 z, 반폭. 앞끝이 윗입술 바로 뒤에 와야 아래에서 봐도 입이 다물려 보인다"""
        q = B.shut(p, wide)
        y, lo, hi, w = B.JAW
        h = (hi - lo) / 2
        z = (hi + lo) / 2
        l = max(w * 0.95, 0.010)
        f = ell(q, (0, y + l, z), (w, l, h))
        f = smin(
            f, cone(q, (0, -0.203, 0.2925 - B.DEEP), (0, y + l + 0.004, z), 0.0125, h * 0.97), 0.008
        )
        return smin(
            f,
            cone(
                q,
                (B.JAW_BACK, -0.205, 0.2985),
                (w * 0.52, y + l + 0.003, z + h * 0.12),
                0.0100,
                h * 0.80,
            ),
            0.008,
        )

    def edge(B, p):
        """윗입술 끝선의 높이. 앞에서 보면 코 밑이 살짝 올라간 완만한 ㅅ 모양이다. BOW = 바깥으로 처진 정도"""
        (_, y, z), _, deg = B.MOUTH
        x = p[..., 0]
        return (
            z
            + np.float32(np.tan(np.radians(deg))) * (p[..., 1] - y)
            - B.flews(p)
            - B.BOW * x * x
            + B.NOTCH * np.exp(-((x / 0.0034) ** 2))
        )

    def flews(B, p, side=1):
        return np.zeros(p.shape[:-1], np.float32)  # 처진 윗입술의 길이

    def gap(B, p):
        """윗입술 아래, 입꼬리 앞의 빈자리(안쪽이 -)"""
        (_, y, _), (_, l, _), _ = B.MOUTH
        d = np.maximum(p[..., 2] - B.edge(p), p[..., 1] - (y + l * 0.62))
        return np.maximum(d, p[..., 0] - B.FLEW) if B.FLEW else d

    def head(B, p):
        s, m = B.bones(p)
        return s, smin(smax(m, -B.gap(p), B.PLUMP), B.jaw(p), 0.004), B.ear_field(p)

    def lip(B, p, jaw):
        """입술 끝에서 떨어진 거리. 입을 다물면 가려지는 자리는 0 이하. jaw = 아래턱을 따라가는 정도"""
        (_, y, _), (_, l, _), _ = B.MOUTH
        up = np.abs(p[..., 2] - B.edge(p))
        q = B.shut(p)
        lo = np.maximum(smax(B.bones(q)[1], -B.gap(q), 0.002), 0)
        d = np.maximum(np.where(jaw > 0.5, lo, up), p[..., 1] - (y + l * 0.66))
        return np.minimum(mouth(p), d)

    JAW_BACK = 0.0170  # 턱뼈 뒤쪽의 반폭(m)
    DEEP = 0.0  # 턱 밑이 목 쪽에서 더 내려온 깊이(m)
    PLUMP = 0.002  # 윗입술 끝이 둥글게 말린 정도(m)
    NOTCH = 0.0014
    JAW = (-0.2600, 0.2835, 0.2965, 0.0125)

    def lips(B, m, p, c, r):
        """윗입술: 좌우 두 덩이가 코 밑에서 얕은 골로 만난다"""
        x, y, z = c
        a, b, h = r
        m = smin(m, ell(p, c, r), 0.006)
        return smin(m, ell(p, (0, y + 0.0010, z + 0.0008), (a * 0.75, b, h * 0.93)), 0.003)

    def ear_gap(B, p):
        return np.full(
            p.shape[:-1], -1, np.float32
        )  # 귀까지의 거리가 ear_field보다 먼 자리에서만 쓴다(anydog.py)

    def ear_on(B, q):
        """귀뼈를 따라가는 정도. 늘어진 귀는 높이로, 그 밖에는 뿌리에서 끝으로 갈수록"""
        if not B.EAR_UP:
            return step(0.366, 0.340, q[:, 2])
        b, t = V(*B.EAR_AT), V(*B.EAR_TIP)
        return step(0.02, 0.32, (q - b) @ (t - b) / ((t - b) @ (t - b)))

    def ear_dir(B, c):
        t, b = V(*B.EAR_TIP), V(*B.EAR_AT)
        d = nrm(t - b)
        return c.side(*d)

    def flow(B, c):
        """털이 눕는 방향"""
        f = (
            c.w[:, TORSO : TORSO + 1] * V(0, 0.85, -0.35)
            + c.w[:, NECK : NECK + 1] * V(0, 0.75, -0.65)
            + c.leg[:, None] * V(0, 0.18, -1)
        )
        away = nrm(c.p - (B.NOSE + V(0, -0.004, 0.004)))
        f = (
            f
            + c.hd[:, None] * away
            + c.ear[:, None] * B.ear_dir(c)
            + c.tail[:, None] * (c.td + c.to * 0.5)
        )
        return nrm(f)

    def skin(B, p, n):
        c = Ctx(B, p, n)
        k = B.color(c) * B.SKIN
        pink = V(*B.PINK)
        k = mix(k, pink, c.ear * step(0.0, -0.35, B.ear_back(c)) * B.earPink)
        k = mix(
            k,
            V(0.018, 0.014, 0.014),
            step(
                B.EYE_R + B.EYE_RIM + (0.0003 if B.SOCKET else 0.0042),
                B.EYE_R + B.EYE_RIM + (-0.0005 if B.SOCKET else 0.0014),
                c.de,
            ),
        )
        k = mix(
            k,
            V(0.02, 0.016, 0.016),
            step(*B.NOSE_RIM, np.linalg.norm((c.q - B.NOSE) * V(1, 0.8, 1), axis=1)),
        )
        k = mix(
            k,
            V(0.03, 0.02, 0.021),
            step(max(0.0020, B.LIP[1] - 0.0002), 0.0004, c.mo) * c.w[:, MUZZLE],
        )
        return mix(k, V(0.035, 0.03, 0.03), step(0.004, 0.002, c.z))

    earPink = 0.8
    earBare = 0.75
    EAR_FACE = None
    EAR_JOIN = 0.006
    NAPE = 0.022
    PINK = (0.60, 0.36, 0.32)
    FLEW = None
    LEVEL = 0.0
    BOW = 0.0
    SKIN = 0.62
    EVEN = 0.0

    def ear_back(B, c):
        """귀 바깥쪽 +, 귓속 -"""
        return (c.n * c.side(*(-nrm(V(*B.EAR_FACE))))).sum(1)


class Pointy(Breed):
    """뾰족한 얼굴 무리가 같이 쓰는 계산(값은 품종마다 따로)"""

    EAR_UP = True
    earSwing = 0.12

    def ear_field(B, p):
        e = flap(p, B.EAR_AT, B.EAR_TIP, B.EAR_FACE, B.EAR_W, B.EAR_T, B.EAR_CUP, B.EAR_POINT, 0.22)
        return e


def blend(c, body, neck, leg, paw, head, ear, tail):
    return (
        c.w[:, TORSO] * body
        + c.w[:, NECK] * neck
        + c.w[:, LEG] * leg
        + c.w[:, PAW] * paw
        + c.hd * head
        + c.ear * ear
        + c.tail * tail
    )


def patches(p, seed, size=0.085):
    """얼룩: 부드러운 무늬. -1~1 안팎"""
    r = np.random.default_rng(seed)
    v = np.zeros(len(p))
    for k in range(7):
        d = r.normal(0, 1, 3)
        d /= np.linalg.norm(d)
        v += np.sin(p @ d * 6.283 / (size * r.uniform(0.8, 2.0)) + r.uniform(0, 6.283))
    return (v / 2.2).astype(np.float32)


def curls(c, V_):
    """부위마다 정한 곱슬 값을 털마다 섞는다. 값 = (lock, sp, amp, turns, flat, coh, thin, axis)"""
    g = lambda k: np.asarray((tuple(V_.get(k, V_["body"])) + (1.0,))[:8], np.float32)
    a = np.stack([g(k) for k in ("body", "neck", "leg", "paw", "head", "muzzle", "ear", "tail")])
    w = c.w / c.w.sum(1, keepdims=True)
    return dict(zip(("lock", "sp", "amp", "turns", "flat", "coh", "thin", "axis"), (w @ a).T))


SOFTS = ("amp", "lam", "rough", "loft", "t1", "t2", "t3", "big", "mid", "swirl")


def soft(c, V_):
    """부위마다 정한 부드러운 털 값(coat.py의 wool)을 털마다 섞는다"""
    base = V_["body"]
    a = np.stack(
        [
            [{**base, **V_.get(k, {})}[n] for n in SOFTS]
            for k in ("body", "neck", "leg", "paw", "head", "muzzle", "ear", "tail")
        ]
    ).astype(np.float32)
    w = c.w / c.w.sum(1, keepdims=True)
    return dict(zip(SOFTS, (w @ a).T))


class Groom:
    """둥글게 가위질한 머리와 다리. HEAD = 공 모양들(가운데, 반지름, 기울기), LEGS = 다리 털의 반지름[발목, 위]"""

    LEGS = (0.0250, 0.0300)
    claw = (0.42, 0.34, 0.30)
    TIPN = 0.08
    EYELIT = (0.40, 0.56, 0.78)
    EARS = (0.50, 0.34, 0.014)
    PLUME = (0.52, 0.16, 0.010)
    LAY = (
        0.26,
        0.0170,
        0.0150,
    )  # LAY = 머리털을 세우는 정도, 머리털이 겹겹이 쌓인 두께, 주둥이 털의 두께(m)

    def flow(B, c):
        """주둥이 털은 코를 가운데로 둥글게 퍼지고 아래로 처져 입을 덮는다"""
        f = Trim.flow(B, c)
        k = (c.w[:, MUZZLE] * step(0.016, 0.004, c.z - B.NOSE[2]))[:, None]
        fan = np.stack([c.sg * (c.x + 0.002), np.full(c.m, -0.004), c.z - B.NOSE[2] - 0.003], 1)
        return nrm(f * (1 - k) + (nrm(fan) + V(0, 0.05, -0.60)) * k).astype(np.float32)

    def coat(B, c):
        d = Trim.coat(B, c)
        mu = c.w[:, MUZZLE] * step(0.018, 0.006, c.z - B.NOSE[2])
        hd = c.hd * (1 - mu) * step(0.014, 0.024, c.de)
        base = d["L"] * d["lift"] * 0.5
        d["lift"] = d["lift"] * (1 - mu - hd) + 0.46 * mu + B.LAY[0] * hd
        d["layer"] = base * (1 - mu - hd) + B.LAY[2] * mu + B.LAY[1] * hd
        d["droop"] = d["droop"] * (1 - mu) + 0.62 * mu
        d["den"] = d["den"] * (1 + 0.8 * mu)
        for k, at in (("EARS", c.ear), ("PLUME", c.tail)):
            v = getattr(B, k)
            d["lift"] = d["lift"] * (1 - at) + v[0] * at
            d["droop"] = d["droop"] * (1 - at) + v[1] * at
            d["layer"] = (
                d["layer"] * (1 - at) + v[2] * at
            )  # 귀와 꼬리: 세우는 정도, 처지는 정도, 쌓인 두께(m)
        return d | soft(c, B.WOOL)

    def trim(B, C, q):
        h = None
        for ct, rd, *rt in B.HEAD:
            e = ell(q, ct, rd, *[ry(x) for x in rt])
            h = e if h is None else smin(h, e, 0.010)
        x, y, z = q[..., 0], q[..., 1], q[..., 2]
        ya = np.where(
            C.y[:, None] < 0.03, shape_fpaw() + 0.012, B.HPAW + 0.016 * step(0.03, 0.10, z)
        )
        g = np.hypot(x - 0.043, (y - ya) * 0.86) - (
            B.LEGS[0] + (B.LEGS[1] - B.LEGS[0]) * step(0.02, 0.11, z)
        )
        g = g - 0.16 * np.clip(z - 0.105, 0, 1) - 0.9 * np.clip(z - 0.135, 0, 1)
        head = ((C.hd + C.ear) > 0.5)[:, None]
        leg = (C.leg > 0.6)[:, None]
        return np.where(head, h, np.where(leg, g, -1))


def shape_fpaw():
    return shape.fpaw()


class Drop(Breed):
    """귀가 늘어진 긴 털 무리"""

    EAR_FACE = (-1, 0, -0.1)
    earBare = 0.6
    earPink = 0.7
    EAR_S = (1, 1, 1)
    LONG = True
    coatRef = 0.84
    BROW = 0
    CURL = None

    def ear_field(B, p):
        a, b, c = B.EAR_S
        return smin(
            ell(
                p,
                (0.0575, -0.178, 0.3360 - 0.034 * (c - 1)),
                (0.0060 * a, 0.0245 * b, 0.0350 * c),
                ry(-16) @ rx(6),
            ),
            ell(p, (0.041, -0.180, 0.3600), (0.014, 0.018, 0.008), ry(28)),
            0.012,
        )

    def flow(B, c):
        if not B.LONG:
            return super().flow(c)
        up = step(0.35, 0.95, c.n[:, 2])[:, None]
        f = c.body[:, None] * (
            c.side(0.55, 0.22, -0.75) * (1 - up) + c.side(0.95, 0.32, -0.15) * up
        ) + c.leg[:, None] * V(0, 0.10, -1)
        f = (
            f
            + c.ear[:, None] * B.ear_dir(c)
            + c.tail[:, None] * (c.td * 0.5 + c.to * 0.9 + c.side(0.25, 0, 0))
        )
        away = nrm(c.p - (B.NOSE + V(0, 0.010, 0.010)))
        fa = step(0.030, 0.012, c.x - 0.1 * (c.z - 0.33))[:, None]
        mu = c.w[:, MUZZLE : MUZZLE + 1] * step(0.0, 0.012, B.NOSE[2] + 0.010 - c.z)[:, None]
        h = away * (0.5 + 0.9 * fa) + c.side(0.75, 0.30, -0.55) * (
            0.35 + 0.65 * step(B.EYE[2] - 0.012, B.EYE[2] + 0.02, c.z)
        )[:, None] * (1 - 0.8 * fa)
        h = h * (1 - mu) + c.side(0.17, -0.05, -0.90) * mu
        return nrm(f + c.hd[:, None] * h)

    PAINT = dict(base=srgb(250, 247, 240), warm=srgb(247, 239, 224))

    def color(B, c):
        k = np.repeat(B.PAINT["base"][None], c.m, 0)
        k = mix(k, B.PAINT["warm"], c.ear * 0.45)
        ic = np.linalg.norm((c.q - B.EYE - V(-0.011, -0.004, -0.006)), axis=1)
        return mix(
            k,
            srgb(176, 142, 116),
            step(0.014, 0.004, ic) * 0.45 * c.hd + step(0.008, 0.001, c.mo) * 0.22 * c.w[:, MUZZLE],
        )

    # 털 길이(m): 몸, 목, 다리[발목, 무릎, 위], 정수리, 볼, 콧등, 수염, 귀, 꼬리
    NEAR = (0.020, 0.040)
    LEN = dict(
        body=0.095,
        neck=0.080,
        leg=[0.028, 0.040, 0.070],
        paw=0.016,
        crown=0.062,
        cheek=0.048,
        bridge=0.010,
        beard=0.030,
        ear=0.085,
        tail=0.105,
        layer=0.016,
    )

    def coat(B, c):
        K = B.LEN
        r = np.linalg.norm(c.q - B.NOSE - V(0, 0.010, 0.004), axis=1)
        up = step(B.EYE[2] + 0.004, B.EYE[2] + 0.022, c.z)
        near = step(*B.NEAR, r)
        Lh = K["bridge"] + (K["cheek"] - K["bridge"]) * near
        Lh = Lh * (1 - up) + K["crown"] * up
        low = c.w[:, MUZZLE] * step(0.002, 0.012, B.NOSE[2] - c.z)
        Lh = Lh * (1 - low) + K["beard"] * low
        Lh *= 1 - B.BROW * step(0.027, 0.014, c.de) * up
        Lh *= (
            1
            - 0.62 * step(0.0065, 0.0005, c.dn - 0.013)
            - 0.30 * step(0.024, 0.012, c.de) * (1 - up)
        )
        belly = step(-0.5, -0.95, c.n[:, 2])
        L = blend(
            c,
            K["body"] * (1 - 0.55 * belly),
            K["neck"],
            interp(c.z, [0.03, 0.10, 0.18], K["leg"]),
            K["paw"],
            Lh,
            K["ear"] * (1 - 0.6 * step(0.0, -0.4, B.ear_back(c))),
            K["tail"],
        )
        f = step(0.010, 0.045, L)
        return dict(
            L=L,
            lift=0.20 + 0.12 * (1 - f) - 0.06 * c.hd * up,
            droop=0.25 + 0.55 * f,
            sp=0.0040 + 0.0040 * f,
            cl=0.26 + 0.36 * f,
            wave=0,
            turns=0.5,
            mess=0.40,
            rad=0.060 + 0.012 * f,
            layer=K["layer"] * f + 0.004,
            den=1
            + 1.2 * c.hd
            + 0.7 * c.ear
            + 0.5 * c.w[:, PAW]
            + 1.3 * c.tail
            + 0.5 * step(0.5, 1, c.n[:, 2]) * c.body
            + 1.2 * step(0.016, 0.004, c.x) * c.hd * up,
        ) | (curls(c, B.CURL) if B.CURL else {})


class Trim:
    """짧게 미용: 몸은 고르게 짧고 얼굴은 동그랗게"""

    BROW = 0.5
    EVEN = 0.3
    LONG = False
    LASH = 0.3
    CURL = None
    LEN = dict(
        body=0.016,
        neck=0.018,
        leg=[0.016, 0.018, 0.018],
        paw=0.0120,
        crown=0.026,
        cheek=0.027,
        bridge=0.0070,
        beard=0.019,
        ear=0.028,
        tail=0.055,
        layer=0,
    )
    SOFT = dict(lift=0.36, cl=0.08, mess=0.22, droop=0.16)

    def flow(B, c):
        f = Breed.flow(B, c)
        low = (c.w[:, MUZZLE] * step(0.0, 0.012, B.NOSE[2] - c.z))[:, None]
        return nrm(f * (1 - low) + c.side(0.45, 0.1, -0.8) * low)

    def coat(B, c):
        S = B.SOFT
        d = Drop.coat(B, c)
        L = d["L"]
        belly = step(-0.5, -0.95, c.n[:, 2]) * c.body
        L = L * (1 + 0.25 * belly) * (1 - B.LASH * step(0.0225, 0.0135, c.de))
        f = step(0.030, 0.050, L)
        return dict(
            L=L,
            lift=S["lift"] - S["lift"] * (S.get("ear", 0.35) * c.ear + 0.30 * c.tail + 0.25 * f),
            droop=S["droop"] + 0.35 * f + 0.3 * c.ear,
            sp=S.get("sp", 0.0040) + 0.0025 * f,
            cl=S["cl"],
            wave=0,
            turns=0.5,
            mess=S["mess"],
            rad=0.070,
            den=1 + 0.8 * c.hd + 0.7 * c.ear + 0.4 * c.w[:, PAW] + 1.0 * c.tail,
        ) | (curls(c, B.CURL) if B.CURL else {})


class Pug(Pointy):
    """크고 네모난 머리, 눌린 얼굴에 넓게 늘어진 검은 입술, 콧등과 이마의 굵은 주름, 눈높이의 작은 코, 앞으로 접힌 세모 귀, 굵은 목, 등에 말린 꼬리"""

    LIGHT = 1.12
    label = "퍼그 (단모)"
    mesh = "pug"
    LEAN = dict(
        wide=1.03,
        bone=1.26,
        muscle=1.10,
        tuck=0.25,
        neck=(0.0475, 0.0400),
        throat=(0.0460, 0.0390),
        crest=1.0,
        loin=1.06,
        fore=0.015,
        chest=1.12,
    )
    HPAW = LEAN_HPAW
    HIND = LEAN_HIND
    paw = 0.96
    NOSE_RIM = (0.0115, 0.0080)
    BOW = 26.0
    SKIN = 0.80
    STOP = 0.008
    SNOUT = 0.42
    HINGE = 0.2965
    earSwing = 0.25
    wag = 0.35
    earBare = 0.5
    earPink = 0.1
    EAR_JOIN = 0.008
    NAPE = 0.026
    FLEW = 0.0165
    EYE = V(0.0292, -0.2236, 0.3265)
    EYE_R = 0.0106
    OPEN = (0.0100, 0.0078)
    GAZE = nrm(V(0.42, -1, 0.0))
    SLANT = 0.04
    IRIS = (0.014, 0.006, 0.003)
    NOSE = V(0, -0.2455, 0.3240)
    NOSE_S = (0.80, 0.66, 0.70)
    MOUTH = ((0, -0.2330, 0.2965), (0.0205, 0.0215, 0.0026), 3)
    jawShut = -6.5
    EAR_AT = (0.0385, -0.190, 0.3715)
    EAR_TIP = (0.0570, -0.2150, 0.3480)
    EAR_FACE = (-0.45, 0.35, -0.80)
    EAR_W, EAR_T = 0.0170, 0.0036
    TAIL = np.array(
        [
            [0, 0.156, 0.268],
            [0, 0.172, 0.294],
            [0, 0.157, 0.317],
            [0, 0.134, 0.312],
            [0, 0.137, 0.297],
        ],
        np.float32,
    )
    TAIL_R = [0.0155, 0.0155, 0.0150, 0.0140, 0.0100]
    LIP = (0.0012, 0.0034)
    ratios = dict(legs=0.72, head=1.14, muzzle=1, tail=1)
    cm = dict(neckCm=37, chestCm=50, backCm=27, weightKg=7.5)
    coatRef = 0.50
    shade = 0.72
    TONGUE = 1.0

    def ear_field(B, p):
        e = blade(p, B.EAR_AT, B.EAR_TIP, B.EAR_FACE, B.EAR_W, B.EAR_T, -0.0035, 0, 0.80)
        return smin(
            e, cone(p, (0.0290, -0.192, 0.3705), (0.0470, -0.178, 0.3650), 0.0050, 0.0045), 0.008
        )

    JAW = (-0.2430, 0.2765, 0.2955, 0.0145)

    def bones(B, p):
        s = ell(p, (0, -0.186, 0.3370), (0.0500, 0.049, 0.0420))
        s = smin(s, ell(p, (0, -0.206, 0.3460), (0.0420, 0.029, 0.0290)), 0.02)
        s = smin(s, ell(p, (0.036, -0.204, 0.3130), (0.0190, 0.027, 0.0220)), 0.02)
        s = smin(s, ell(p, (0.029, -0.2170, 0.3440), (0.0160, 0.0120, 0.0080)), 0.012)
        m = cone(p, (0, -0.212, 0.3130), (0, -0.2270, 0.3110), 0.0270, 0.0205)
        m = B.lips(m, p, (0.0120, -0.2350, 0.3065), (0.0140, 0.0130, 0.0115))
        m = smin(m, ell(p, (0.0225, -0.2290, 0.2985), (0.0130, 0.0160, 0.0165)), 0.010)
        for a, b, r in (
            ((0, -0.2405, 0.3365), (0.0110, -0.2385, 0.3330), 0.0050),
            ((0.0110, -0.2385, 0.3330), (0.0215, -0.2350, 0.3190), 0.0048),
            ((0.0215, -0.2350, 0.3190), (0.0300, -0.2260, 0.3060), 0.0040),
        ):
            m = smin(m, cone(p, a, b, r, r * 0.92), 0.0032)  # 코 위에서 볼로 내려오는 굵은 주름
        return s, m

    CREASE = [
        ((0.0185, 0.3370), (0.0245, 0.3215)),
        ((0.0245, 0.3215), (0.0315, 0.3085)),
        ((0.0315, 0.3085), (0.0325, 0.2925)),
    ]  # 코 옆에서 입꼬리 옆으로 내려오는 골

    def face(B, p):
        """얼굴 주름의 골(깊이 m). 눈썹을 둥글게 감싸는 주름, 미간의 세로 주름, 코 위에 접힌 주름, 눈 밑과 볼의 주름"""
        x, y, z = p[..., 0], p[..., 1], p[..., 2]
        g = lambda d, w: np.exp(-((d / w) ** 2))
        R = np.sqrt((x - 0.0300) ** 2 * 0.82 + (z - 0.3265) ** 2)
        wob = 0.0008 * np.sin(x * 380) + 0.0006 * np.sin(z * 610 + 1.3)
        up = step(0.330, 0.337, z)
        o = 0
        for r0, a, w, x1 in (
            (0.0202, 0.0034, 0.0019, 0.044),
            (0.0272, 0.0032, 0.0020, 0.043),
            (0.0345, 0.0024, 0.0019, 0.036),
        ):
            o = np.maximum(
                o, a * g(R - r0 - wob, w) * up * step(x1, x1 - 0.008, x) * step(0.0005, 0.0035, x)
            )
        o = np.maximum(
            o,
            0.0032
            * g(
                x - 0.0034 - 0.20 * np.clip(z - 0.352, -0.004, 1) - 0.0006 * np.sin(z * 500), 0.0016
            )
            * step(0.339, 0.345, z)
            * step(0.373, 0.363, z),
        )
        o = np.maximum(o, 0.0018 * g(z - 0.3655 - 0.22 * x, 0.0017) * step(0.018, 0.010, x))
        o = np.maximum(o, 0.0034 * g(z - 0.3420 + 0.55 * x, 0.0017) * step(0.020, 0.014, x))
        o = np.maximum(
            o, 0.0022 * g(R - 0.0200, 0.0018) * step(0.327, 0.319, z) * step(0.021, 0.028, x)
        )
        d = 9.0
        for (ax, az), (bx, bz) in B.CREASE:
            ux, uz = bx - ax, bz - az
            t = np.clip(((x - ax) * ux + (z - az) * uz) / (ux * ux + uz * uz), 0, 1)
            d = np.minimum(d, np.hypot(x - ax - t * ux, z - az - t * uz))
        o = np.maximum(o, 0.0030 * g(d, 0.0020))
        return o * step(-0.182, -0.206, y)

    def fold(B, p, hd):
        f = B.face(p)
        return (f - 0.45 * B.puff(p)) * step(
            B.EYE_R + 0.0020, B.EYE_R + 0.0060, np.linalg.norm(p - B.EYE, axis=-1)
        )

    def puff(B, p):
        """골과 골 사이가 도톰하게 부푼 정도"""
        x, z = p[..., 0], p[..., 2]
        R = np.sqrt((x - 0.0300) ** 2 * 0.82 + (z - 0.3265) ** 2)
        g = lambda d, w: np.exp(-((d / w) ** 2))
        return (
            0.0026
            * (g(R - 0.0237, 0.0028) + g(R - 0.0308, 0.0028) * step(0.044, 0.034, x))
            * step(0.330, 0.338, z)
            * step(-0.182, -0.206, p[..., 1])
            * step(0.002, 0.006, x)
        )

    def body(B, p):
        """몸 주름의 골(깊이 m). 목을 두르는 주름과 어깨를 넘어가는 주름"""
        x, y, z = p[..., 0], p[..., 1], p[..., 2]
        g = lambda d, w: np.exp(-((d / w) ** 2))
        t = (z - 0.245) * 0.7754 - (y + 0.115) * 0.6314
        o = 0
        for t0, a, k in ((0.009, 0.0036, 0.9), (0.029, 0.0042, 0.4), (0.048, 0.0034, 0.0)):
            o = np.maximum(
                o,
                a
                * g(t - t0 - 0.0030 * np.sin(x * 62 + k * 5) - 0.0010 * np.sin(z * 140 + k), 0.0044)
                * step(-0.050, -0.075, y)
                * step(0.200, 0.235, z + 0.35 * np.clip(-y - 0.09, 0, 1)),
            )
        for y0, a, k in ((-0.0620, 0.0032, 1.0), (-0.0380, 0.0024, 2.2)):
            o = np.maximum(
                o,
                a
                * g(y - y0 - 0.34 * (z - 0.27) - 0.0030 * np.sin(z * 70 + k), 0.0046)
                * step(0.190, 0.245, z),
            )
        o = np.maximum(
            o,
            0.0016
            * g(y - 0.078 + 0.35 * (z - 0.22) - 0.003 * np.sin(z * 110), 0.0040)
            * step(0.270, 0.245, z)
            * step(0.180, 0.205, z),
        )
        return o

    def coat(B, c):
        r = np.linalg.norm(c.q - V(0, -0.245, 0.312), axis=1)
        L = blend(
            c,
            0.0088,
            0.0082,
            interp(c.z, [0.02, 0.08, 0.16], [0.0042, 0.0054, 0.0080]),
            0.0036,
            interp(r, [0.012, 0.03, 0.05, 0.09], [0.0018, 0.0024, 0.0040, 0.0066]),
            0.0028,
            0.0085,
        )
        return dict(
            L=L,
            lift=0.048 + 0.02 * c.hd,
            droop=0.03,
            sp=0.0034,
            cl=0.05,
            wave=0,
            turns=0.5,
            rad=0.076,
            mess=0.03,
            layer=0.0012 + 0.0006 * c.body,
            den=1 + 1.4 * c.hd + 1.0 * c.ear + 0.4 * c.w[:, PAW] + 0.3 * c.tail,
        )

    def color(B, c):
        o, cream, black = srgb(236, 213, 178), srgb(247, 234, 212), srgb(50, 43, 41)
        k = np.repeat(o[None], c.m, 0)
        k = mix(k, cream, step(0.2, -0.7, c.n[:, 2]) * c.body * 0.6 + c.leg * 0.30)
        k = mix(
            k,
            srgb(168, 138, 106),
            step(0.016, 0.003, c.x) * step(0.6, 0.95, c.n[:, 2]) * c.body * 0.30,
        )
        w = np.sqrt(
            (c.x / 0.0385) ** 2
            + (
                (c.z - 0.3000)
                / np.where(c.z > 0.300, 0.0400 - 0.28 * np.clip(c.x - 0.010, 0, 0.03), 0.040)
            )
            ** 2
        )
        k = mix(
            k, black, step(1.12, 0.84, w) * step(-0.205, -0.217, c.y) * c.hd * 0.96
        )  # 주둥이를 덮는 검은 얼굴
        k = mix(
            k,
            black,
            step(
                B.EYE_R + 0.0125,
                B.EYE_R + 0.0045,
                np.linalg.norm((c.q - B.EYE - V(0.0005, 0, 0.0005)) * V(0.95, 1, 1.12), axis=1),
            )
            * 0.92
            * c.hd,
        )
        hd = B.fold(c.q, np.zeros(c.m, np.float32))
        k = mix(k, black, np.clip(hd / 0.0018, 0, 1) * 0.62 * c.hd)
        k = mix(
            k,
            srgb(150, 118, 84),
            np.clip(B.body(c.p) / 0.0026, 0, 1) * 0.55 * (c.body + c.leg).clip(0, 1),
        )
        k = mix(
            k,
            black,
            np.exp(-((c.x / 0.0060) ** 2) - ((c.z - 0.3600) / 0.0080) ** 2)
            * (c.y < -0.2)
            * 0.45
            * c.hd,
        )
        return mix(k, black, step(0.25, 0.55, c.ear) * 0.96)


class Mix(Groom, Trim, Drop):
    """처진 귀에 털을 바짝 깎은 강아지. anydog.py가 이 값에서 시작해 사진에 맞게 바꾼다"""

    label = "사진 맞춤"
    mesh = "mix"
    trim = None
    LIGHT = 1.08
    TINT = srgb(246, 232, 214)
    leg = 1.0
    paw = 1.05
    STOP = 0.013
    SNOUT = 0.90
    HINGE = 0.2985
    coatRef = 0.84
    TIPN = 0.10
    EYELIT = (0.42, 0.60, 0.80)
    shade = 0.55
    EVEN = 0.85
    EAR_S = (1.0, 1.16, 1.06)
    EAR_AT = (0.049, -0.180, 0.362)
    EYE = V(0.0262, -0.2300, 0.3335)
    EYE_R = 0.0102
    OPEN = (0.0098, 0.0078)
    GAZE = nrm(V(0.25, -1, 0.02))
    IRIS = (0.012, 0.006, 0.004)
    NOSE = V(0, -0.2820, 0.3080)
    NOSE_S = (0.86, 0.86, 0.88)
    NOSE_RIM = (0.0125, 0.0080)
    MOUTH = ((0, -0.2500, 0.2890), (0.0175, 0.0370, 0.0026), 4)
    JAW = (-0.2760, 0.2775, 0.2935, 0.0145)
    NOTCH = 0.0004
    TAIL = np.array(
        [
            [0, 0.165, 0.262],
            [0, 0.196, 0.274],
            [0, 0.226, 0.298],
            [0, 0.244, 0.330],
            [0, 0.246, 0.362],
        ],
        np.float32,
    )
    TAIL_R = [0.0125, 0.0105, 0.009, 0.0075, 0.005]
    wag = 1.0
    FRAME = dict(tuck=0.8)
    RISE = (0.026, 0.008)
    ratios = dict(legs=1.02, head=1.12, muzzle=1, tail=1)
    cm = dict(neckCm=27, chestCm=44, backCm=34, weightKg=7)
    CURL = None
    BROW = 0.10
    LASH = 0.10
    NEAR = (0.012, 0.040)
    LAY = (0.16, 0.0022, 0.0020)
    EARS = (0.30, 0.40, 0.008)
    PLUME = (0.40, 0.45, 0.008)
    LEN = {
        **Trim.LEN,
        "body": 0.0060,
        "neck": 0.0085,
        "leg": [0.017, 0.021, 0.012],
        "paw": 0.0110,
        "crown": 0.0062,
        "cheek": 0.0068,
        "bridge": 0.0034,
        "beard": 0.0050,
        "ear": 0.036,
        "tail": 0.062,
    }
    SOFT = dict(lift=0.18, cl=0.10, mess=0.16, droop=0.16, ear=0.10)
    WOOL = dict(
        body=dict(
            amp=0,
            lam=0.040,
            rough=0.30,
            loft=0.30,
            t1=0,
            t2=0.05,
            t3=0.12,
            big=0.015,
            mid=0.0060,
            swirl=0.12,
        ),
        neck=dict(amp=0.0004, swirl=0.20, t2=0.12),
        head=dict(amp=0, swirl=0.08, t1=0, t2=0.04, t3=0.10),
        muzzle=dict(amp=0, swirl=0.06, t1=0, t2=0.04, t3=0.08),
        ear=dict(
            amp=0.0058,
            lam=0.030,
            rough=0.22,
            loft=0.60,
            swirl=0.22,
            t1=0.45,
            t2=0.72,
            t3=0.80,
            mid=0.0075,
        ),
        leg=dict(amp=0.0016, swirl=0.30, t2=0.35, t3=0.4),
        paw=dict(amp=0.0010, t2=0.3),
        tail=dict(amp=0.0040, swirl=0.25, t2=0.4, t3=0.5),
    )
    PAINT = dict(base=srgb(244, 236, 222), warm=srgb(240, 226, 204))
    # 얼굴 값: 머리 폭·높이(배), 이마 높이·앞(m), 볼(배), 코 자리 y·z(m), 코 크기, 주둥이 폭·두께(배), 눈 자리 x·z(m), 눈 크기(m)
    P0 = dict(
        sw=1.0,
        sh=1.0,
        fz=0.0,
        fy=0.0,
        cw=1.0,
        ny=-0.2820,
        nz=0.3080,
        ns=0.86,
        mw=1.0,
        md=1.0,
        ex=0.0262,
        ez=0.3335,
        er=0.0102,
        st=0.0,
        fw=1.0,
    )
    P = P0

    def set(B, **P):
        """얼굴 값을 넣으면 코, 입, 턱, 눈이 살 겉면에 맞춰 따라온다"""
        B.P = P = {**B.P0, **P}
        ny, nz, mw, md = P["ny"], P["nz"], P["mw"], P["md"]
        B.NOSE = V(0, ny, nz)
        B.NOSE_S = (P["ns"], P["ns"], P["ns"] * 1.02)
        B.MOUTH = ((0, ny + 0.032, nz - 0.010 - 0.009 * md), (0.0175 * mw, 0.0370, 0.0026), 4)
        B.JAW = (ny + 0.006, nz - 0.0145 - 0.016 * md, nz - 0.0145, 0.0145 * mw)
        y = np.linspace(-0.30, -0.15, 301, dtype=np.float32)
        s, m = B.bones(np.stack([np.full_like(y, P["ex"]), y, np.full_like(y, P["ez"])], -1))
        d = np.minimum(s, m)
        i = int(np.argmax(d < 0))
        B.EYE = V(P["ex"], y[i] + 0.74 * P["er"], P["ez"])
        B.EYE_R = P["er"]
        B.OPEN = (P["er"] * 0.96, P["er"] * 0.765)
        B.NOSE_RIM = (0.0145 * P["ns"], 0.0093 * P["ns"])
        return B

    def bones(B, p):
        P = B.P
        w, h, ny, nz, mw, md = P["sw"], P["sh"], P["ny"], P["nz"], P["mw"], P["md"]
        dy, dz = ny + 0.2820, nz - 0.3080
        s = ell(p, (0, -0.187, 0.3380), (0.0450 * w, 0.052, 0.0430 * h))
        s = smin(
            s,
            ell(p, (0, -0.214 - P["fy"], 0.3460 + P["fz"]), (0.0350 * w * P["fw"], 0.030, 0.0275)),
            0.02,
        )
        s = smin(
            s,
            ell(p, (0.031 * w, -0.212, 0.3150 + dz * 0.3), (0.0170 * P["cw"], 0.026, 0.0165)),
            0.018,
        )
        m = cone(
            p,
            (0, -0.222, 0.3175 + dz * 0.35 + P["st"]),
            (0, ny + 0.018, nz - 0.002),
            0.0230 * mw,
            0.0165 * mw,
        )
        m = B.lips(m, p, (0.0100 * mw, ny + 0.017, nz - 0.0115), (0.0130 * mw, 0.0165, 0.0122 * md))
        m = smin(
            m,
            ell(
                p, (0.0170 * mw, -0.240 + dy * 0.5, nz - 0.0050), (0.0130 * mw, 0.026, 0.0130 * md)
            ),
            0.01,
        )
        return s, m

    def ear_field(B, p):
        a, b, c = B.EAR_S
        y, z = B.EAR_SH
        w = B.P["sw"] - 1
        return smin(
            ell(
                p,
                (0.0565 + 0.045 * w, -0.178 + y, 0.3350 + z - 0.034 * (c - 1)),
                (0.0060 * a, 0.0245 * b, 0.0350 * c),
                ry(-16) @ rx(6 + B.EAR_BACK),
            ),
            ell(p, (0.0405 + 0.035 * w, -0.180 + y, 0.3590 + z), (0.014, 0.018, 0.008), ry(28)),
            0.012,
        )

    EAR_SH = (0.006, -0.005)
    EAR_BACK = -10
    # 부위별 털: 길이(m), 세우는 정도, 쌓인 두께(m) = 몸, 목, 다리, 발, 이마, 콧등, 수염, 귀, 꼬리. 다리는 [발목, 무릎, 위]
    FUR = dict(
        L=(0.0100, 0.0150, [0.017, 0.021, 0.013], 0.0110, 0.0095, 0.0046, 0.0085, 0.044, 0.062),
        lift=(0.075, 0.11, 0.26, 0.22, 0.085, 0.07, 0.06, 0.26, 0.36),
        layer=(0.0026, 0.0032, 0.0060, 0.0040, 0.0028, 0.0016, 0.0020, 0.0070, 0.0080),
        droop=(0.03, 0.08, 0.22, 0.12, 0.03, 0.02, 0.60, 0.40, 0.45),
    )

    def coat(B, c):
        r = np.linalg.norm(c.q - B.NOSE - V(0, 0.010, 0.004), axis=1)
        near = step(*B.NEAR, r)
        low = c.w[:, MUZZLE] * step(0.002, 0.012, B.NOSE[2] - c.z)
        back = step(-0.2, 0.7, c.n[:, 1]) * step(0.05, 0.09, c.z)

        def part(k, leg=lambda v: v):
            b, n, l, p, cr, br, be, e, t = B.FUR[k]
            hd = br + (cr - br) * near
            hd = hd * (1 - low) + be * low
            return blend(c, b, n, leg(l), p, hd, e, t)

        L = part("L", lambda v: interp(c.z, [0.03, 0.10, 0.18], v) * (1 + 0.7 * back))
        L = (
            L
            * (1 - 0.62 * step(0.0065, 0.0005, c.dn - 0.013))
            * (1 - 0.35 * step(0.020, 0.012, c.de))
        )
        f = step(0.012, 0.030, L)
        return dict(
            L=L,
            lift=part("lift"),
            layer=part("layer"),
            droop=part("droop"),
            sp=0.0036 + 0.002 * f,
            cl=0.10,
            wave=0,
            turns=0.5,
            mess=0.08 + 0.12 * f,
            rad=0.074,
            den=1 + 1.2 * c.hd + 0.9 * c.ear + 0.4 * c.w[:, PAW] + 0.7 * c.tail,
        ) | soft(c, B.WOOL)

    def ear_dir(B, c):
        return nrm(c.side(0.30, 0.25, -0.95))
