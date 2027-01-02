"""강아지 뼈대: 관절 위치(블렌더 좌표, 앞=-Y 위=+Z)와 점마다 어떤 뼈를 따라갈지. 귀·꼬리·턱은 품종 값을 쓴다."""

import numpy as np

from . import shape
from .shape import FPAW, V, along_tail, fold, nrm, owners, parts, step

FRONT = [
    ("scap", (0.030, -0.080, 0.255)),
    ("upper", (0.040, -0.118, 0.200)),
    ("fore", (0.044, -0.090, 0.150)),
    ("fmeta", (0.042, -0.110, 0.052)),
    ("fpaw", (0.042, -0.116, 0.022)),
]
J, P, NAMES, ID = {}, {}, [], {}


def front():
    d = shape.fpaw() - FPAW
    return [(n, (x, y + d * k, z)) for (n, (x, y, z)), k in zip(FRONT, (0.5, 0.8, 1, 1, 1))]


def setup():
    B = shape.B
    HIND = B.HIND
    ex, ey, ez = B.EAR_AT
    J.update(
        {
            "pelvis": (0, 0.105, 0.245),
            "spine": (0, 0.040, 0.245),
            "chest": (0, -0.040, 0.243),
            "neck1": (0, -0.106, 0.256),
            "neck2": (0, -0.140, 0.286),
            "head": (0, -0.168, 0.312),
            "jaw": (0, -0.206, B.HINGE),
            "earL": (ex, ey, ez),
            "earR": (-ex, ey, ez),
        }
    )
    P.update(
        {
            "pelvis": None,
            "spine": "pelvis",
            "chest": "spine",
            "neck1": "chest",
            "neck2": "neck1",
            "head": "neck2",
            "jaw": "head",
            "earL": "head",
            "earR": "head",
        }
    )
    for i in range(4):
        J[f"tail{i}"] = tuple(float(v) for v in B.TAIL[i])
        P[f"tail{i}"] = f"tail{i - 1}" if i else "pelvis"
    for s, k in ((1, "L"), (-1, "R")):
        for chain_, top in ((front(), "chest"), (HIND, "pelvis")):
            prev = top
            for n, j in chain_:
                J[n + k] = (s * j[0], j[1], j[2])
                P[n + k] = prev
                prev = n + k
    NAMES[:] = list(J)
    ID.update({n: i for i, n in enumerate(NAMES)})


def chain(p, joints, r):
    """관절을 지나갈수록 다음 뼈로 넘어가는 비율. joints[0]은 시작점(항상 따라감)"""
    joints = [V(*j) for j in joints]
    t = []
    for i in range(1, len(joints)):
        a = joints[i] - joints[i - 1]
        b = joints[i + 1] - joints[i] if i + 1 < len(joints) else a
        n = nrm(a) + nrm(b)
        n /= np.linalg.norm(n)
        t.append(step(-r[i - 1], r[i - 1], (p - joints[i]) @ n))
    out = []
    k = np.ones(len(p), np.float32, like=p)
    for x in t:
        out.append(k * (1 - x))
        k = k * x
    return np.stack(out + [k], -1)


def bones(p):
    """p (n,3) → (n, 뼈 수) 비율"""
    B = shape.B
    HIND = B.HIND
    q = fold(p)
    d = owners(q)
    W = np.zeros((len(p), len(NAMES)), np.float32, like=p)
    L = p[:, 0] >= 0

    def share(items):
        D = np.stack([a for a, _ in items], -1)
        k = np.array([b for _, b in items])
        w = np.exp(-(D - D.min(-1, keepdims=True)) / k)
        return (w / w.sum(-1, keepdims=True)).T

    trunk, hd, ear, leg, tail = share(
        [
            (np.minimum(d["torso"], d["neck"]), 0.012),
            (np.minimum(d["skull"], d["muzzle"]) - 0.002, 0.009),
            (d["ear"], EAR),
            (np.minimum(d["leg"], d["paw"]), 0.011),
            (d["tail"], 0.006),
        ]
    )
    hd = hd + ear
    tors, neck = (
        share([(d["torso"], 0.026), (d["neck"], 0.026)]) * trunk
    )  # 몸통과 목은 넓게 섞는다. 좁게 섞으면 핥으려고 숙일 때 목덜미 살이 한곳에서만 늘어나 털 사이가 벌어진다
    y, z = p[:, 1], p[:, 2]
    a = step(0.095, 0.035, y)
    b = step(0.000, -0.070, y)
    tb = np.stack([1 - a, a * (1 - b), a * b], -1)
    for i, n in enumerate(("pelvis", "spine", "chest")):
        W[:, ID[n]] += tors * tb[:, i]
    c = chain(p, [(0, -0.06, 0.235), J["neck1"], J["neck2"], J["head"]], [0.048, 0.036, 0.028])
    low = step(0.200, 0.245, z)
    c[:, 0] += c[:, 1:].sum(1) * (1 - low)
    c[:, 1:] *= low[:, None]
    for i, n in enumerate(("chest", "neck1", "neck2", "head")):
        W[:, ID[n]] += neck * c[:, i]
    # 턱: 입 가운데 면보다 아래, 턱관절보다 앞
    (_, my, mz), _, deg = B.MOUTH
    zm = mz + np.tan(np.radians(deg)) * (y - my)
    far = -0.206 - 0.026 * B.SNOUT
    jaw = step(0.0012, -0.0012, z - zm + B.flews(q) + B.BOW * q[:, 0] ** 2) * (
        step(B.FLEW + 0.003, B.FLEW - 0.003, q[:, 0]) if B.FLEW else 1
    )
    jaw = np.where(y < far, jaw, jaw * step(-0.206, far, y)) * step(
        -0.200, -0.206 - 0.009 * B.SNOUT, y
    )
    e = share([(np.minimum(d["skull"], d["muzzle"]), 0.004), (d["ear"], 0.004)])[1] * B.ear_on(q)
    W[:, ID["jaw"]] += hd * jaw
    W[:, ID["earL"]] += hd * (1 - jaw) * e * L
    W[:, ID["earR"]] += hd * (1 - jaw) * e * ~L
    W[:, ID["head"]] += hd * (1 - jaw) * (1 - e)
    fr = step(0.03, -0.01, y)
    cf = chain(q, [j for _, j in front()], [0.022, 0.016, 0.010, 0.0055])
    ch = chain(q, [j for _, j in HIND], [0.018, 0.012, 0.0055])
    top = step(0.165, 0.225, z)
    for i, (n, _) in enumerate(FRONT):
        for k, m in (("L", L), ("R", ~L)):
            W[:, ID[n + k]] += leg * fr * cf[:, i] * m * (1 - 0.55 * top)
    for i, (n, _) in enumerate(HIND):
        for k, m in (("L", L), ("R", ~L)):
            W[:, ID[n + k]] += leg * (1 - fr) * ch[:, i] * m * (1 - 0.55 * top)
    W[:, ID["chest"]] += leg * fr * 0.55 * top
    W[:, ID["pelvis"]] += leg * (1 - fr) * 0.55 * top
    s = along_tail(p)[0]
    base = step(0.05, 0.45, s)
    ks = [step(i - 0.3, i + 0.3, s) for i in (1, 2, 3)]
    for i in range(4):
        W[:, ID[f"tail{i}"]] += (
            tail * base * (1 if i == 0 else ks[i - 1]) * (1 if i == 3 else 1 - ks[i])
        )
    W[:, ID["pelvis"]] += tail * (1 - base)
    return W / np.maximum(W.sum(1, keepdims=True), 1e-6)


EAR = 0.004  # 늘어진 귀에 닿은 목 살이 귀를 따라가지 않게 좁게 섞는다


def top3(W):
    """큰 비율 3개만 남긴다. 버리는 네 번째 비율을 셋에서 빼야, 옆 점과 뼈 구성이 달라도 이어진다. 안 빼면 고개를 숙일 때 살이 계단처럼 어긋나 털이 살 밑에 묻힌다"""
    i = np.argsort(-W, 1)[:, :4]
    w = np.take_along_axis(W, i, 1)
    w = w[:, :3] - w[:, 3:] + np.array([1e-4, 0, 0], np.float32)
    w /= w.sum(1, keepdims=True)
    return i[:, :3].astype(np.uint8), w


def breath(p):
    """숨 쉴 때 부푸는 정도 0~1: 갈비뼈가 가장 크고 배로 갈수록 작다"""
    d = parts(fold(p))
    t = step(
        0.012,
        0.0,
        d["torso"] - np.minimum(np.minimum(d["leg"] + 0.004, d["neck"] + 0.004), d["tail"] + 0.01),
    )
    y = p[:, 1]
    return t * np.where(
        y < -0.03, np.exp(-(((y + 0.03) / 0.075) ** 2)), np.exp(-(((y + 0.03) / 0.10) ** 2))
    )
