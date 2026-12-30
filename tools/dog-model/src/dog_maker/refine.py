"""맞춘 얼굴 위에 사진에서 잰 눈과 코의 크기, 얼굴 둘레 털(갈기, 볼 털) 두께를 더하고, 짧은 털은 실제 몸 크기에 맞춰 줄인다."""

import numpy as np
from scipy import ndimage as nd

from . import anydog, shape
from .cam import Ro, proj
from .shape import fold, step


def ear_fluff(thick, ball):
    """처진 귀의 털이 부푼 두께를 귀뿌리부터 귀 끝 아래까지 네 칸으로. thick: 정면 사진에서 잰 값(못 잰 칸은 nan)
    귀뿌리에서 잰 두께에는 정수리에서 흘러내린 머리털이 섞여 있다(말티즈, 말티푸). 그대로 부풀리면 귀가 정수리보다 높은
    양 갈래 머리가 된다. ball: 머리와 귀를 한 공으로 깎은 강아지(푸들, 비숑)는 귀뿌리도 부푼다"""
    at, ok = np.arange(4), np.isfinite(thick)
    if ok.sum() < 2:
        return None
    most = (0.028,) * 4 if ball else (0.009, 0.018, 0.028, 0.028)
    return [round(float(x), 4) for x in np.clip(np.interp(at, at[ok], thick[ok]), 0, most)]


def outline(job, V, C):
    """얼굴 둘레가 머리 살에서 얼마나 떨어져 있는지(m, 모형 크기)"""
    B = anydog.Any().load(V)
    B.trim = None  # 속털만큼 살을 붙이기 전의 머리에서 잰다
    shape.B = B
    out = []
    for k, c in C.items():
        z = job.found[k].mask
        z = nd.binary_opening(nd.binary_fill_holes(z), iterations=2)
        e = z & ~nd.binary_erosion(z)
        y, x = np.nonzero(e)
        ok = (x > 3) & (y > 3) & (x < z.shape[1] - 4) & (y < z.shape[0] - 4)
        q = np.stack([x[ok], y[ok]], 1) * c["w"] / z.shape[1]
        cam = np.array(c["cam"])
        R = Ro.from_rotvec(cam[:3]).as_matrix()
        cen = np.array([0, -0.195, 0.338])
        u, _ = proj(cen[None], cam, c["f"], c["w"], c["h"])
        q = q[np.hypot(*(q - u[0]).T) < 4.5 * c["sz"]]
        if len(q) < 20:
            continue
        q = q[np.random.default_rng(0).permutation(len(q))[:900]]
        d = np.c_[(q[:, 0] - c["w"] / 2) / c["f"], (q[:, 1] - c["h"] / 2) / c["f"], np.ones(len(q))]
        z0 = (R @ cen + cam[3:])[2]
        # 머리 가운데를 지나는, 카메라를 마주 보는 평면에서 본다
        p = (d * z0 - cam[3:]) @ R
        t = np.linspace(-0.05, 0.05, 21)
        ray = (d @ R) / np.linalg.norm(d, axis=1)[:, None]
        P = (p[:, None] + ray[:, None] * t[None, :, None]).astype(np.float32)
        f = fold(P)
        s, m = B.bones(f)
        h = np.minimum(s, m)
        i = h.argmin(1)
        a = np.arange(len(q))
        h = h[a, i]
        Q = P[a, i]
        ear = (B.ear_field(f)).min(1)
        v = Q - cen
        ang = np.degrees(np.arctan2(np.abs(v[:, 0]), v[:, 2]))
        yaw = float(np.degrees(np.arctan2(R[2] @ np.array([1, 0, 0]), R[2] @ np.array([0, 1, 0]))))
        out.append((k, yaw, h, ang, ear, Q))
    # 정면에 가까운 사진부터. 비슷하게 정면이면(8도 안) 얼굴이 더 잘 맞은 사진이 먼저다. 잰 각도가 조금 달라졌다고 볼 털 두께가 바뀌지 않게
    front = min((abs(o[1]) for o in out), default=0) + 8
    return sorted(out, key=lambda o: (0, C[o[0]]["sil"]) if abs(o[1]) < front else (1, abs(o[1])))


SEC = ((0, 25), (25, 50), (50, 75), (75, 100), (100, 120), (120, 140))


def table(o, ymax=50, off=0.012, far=0.055):
    """정면에 가까운 사진들에서 방향별 두께(왼쪽, 오른쪽 중 작은 쪽: 몸이 뒤에 비친 쪽을 피한다)"""
    r = []
    for k, yaw, h, ang, ear, Q in o:
        if abs(yaw) > ymax:
            continue
        t, two = [], []
        for a, b in SEC:
            v = [
                np.median(h[s])
                for s in ((ang >= a) & (ang < b) & (ear > off) & (Q[:, 0] * g > 0) for g in (1, -1))
                if s.sum() > 5
            ]
            v = [x for x in v if x < far]
            t.append(min(v) if v else np.nan)
            two.append(len(v) == 2)  # far보다 먼 것은 얼굴 둘레 털이 아니라 몸이다
        for j in (3, 2, 1, 0):  # 한쪽만 보이는데 그 아래보다 훨씬 두꺼우면 뒤의 몸이나 꼬리다
            low = next((v for v in t[j + 1 :] if np.isfinite(v)), np.nan)
            next_to = np.isfinite(t[j + 1]) or (j > 0 and np.isfinite(t[j - 1]))
            many = 1.6 if low == t[j + 1] else 2.0
            if (not two[j] and t[j] > many * max(low, 0.004)) or (
                not next_to
                and t[j] > 3 * max(low, 0.004)  # 위아래와 이어지지 않고 홀로 두꺼운 곳은 귀다
            ):
                t[j] = np.nan
        r.append(t)
    return np.array(r) if r else np.full((1, len(SEC)), np.nan)


def blob(im, e, sp):
    """e 자리의 어두운 덩어리(눈, 코)의 크기를 sp로 나눈 값"""
    r = 0.36 * sp
    S = 64
    g = np.linspace(-1, 1, S) * r
    X, Y = np.meshgrid(e[0] + g, e[1] + g)
    L = nd.map_coordinates(im, [Y, X], order=1, mode="nearest")
    L = nd.gaussian_filter(L, 1.0)
    R = np.hypot(*np.meshgrid(np.linspace(-1, 1, S), np.linspace(-1, 1, S)))
    lo = np.percentile(L[R < 0.35], 12)
    hi = np.median(L[(R > 0.55) & (R < 1)])
    if hi - lo < 18:
        return None
    m = L < lo + 0.50 * (hi - lo)
    m = nd.binary_opening(nd.binary_fill_holes(m))
    lb, n = nd.label(m)
    if not n:
        return None
    c = lb[(R < 0.45) & m]
    if not len(c):
        return None
    k = np.bincount(c).argmax()
    q = lb == k
    y, x = np.nonzero(q)
    a = q.sum() * (2 * r / S) ** 2
    edge = (q & (R > 0.93)).sum() / q.sum()
    w = (np.percentile(x, 97) - np.percentile(x, 3)) * (2 * r / S)
    h = (np.percentile(y, 97) - np.percentile(y, 3)) * (2 * r / S)
    return np.sqrt(a * 4 / np.pi) / sp, w / sp, h / sp, edge, (hi - lo)


def nose_width(im, e, sp):
    """코를 가로지르는 줄마다 어두운 폭을 재서 넓은 쪽을 고른다(sp로 나눈 값). 벌린 입이나 콧수염 그늘과 이어져도 코 높이에서만 잰다"""
    r = 0.62 * sp
    S = 80
    g = np.linspace(-1, 1, S) * r
    X, Y = np.meshgrid(e[0] + g, e[1] + g)
    L = nd.gaussian_filter(nd.map_coordinates(im, [Y, X], order=1, mode="nearest"), 1.0)
    c = S // 2
    R = np.hypot(*np.meshgrid(np.linspace(-1, 1, S), np.linspace(-1, 1, S)))
    lo = np.percentile(L[R < 0.25], 15)
    hi = np.median(
        L[
            (np.abs(np.linspace(-1, 1, S))[None] > 0.62)
            & (np.abs(np.linspace(-1, 1, S))[:, None] < 0.45)
        ]
    )
    if hi - lo < 40:
        return None
    m = L < lo + 0.50 * (hi - lo)
    w = []
    for y in range(c - S // 6, c + S // 8):
        b = m[y]
        x = c
        if not b[x]:
            x = next((c + d for d in (-2, 2, -4, 4, -6, 6) if b[c + d]), None)
        if x is None:
            continue
        a = x
        while a > 0 and b[a - 1]:
            a -= 1
        z = x
        while z < S - 1 and b[z + 1]:
            z += 1
        w.append(z - a + 1 if a > 0 and z < S - 1 else np.nan)
    if len(w) < 6 or np.isfinite(w).mean() < 0.6:
        return None
    return float(np.nanpercentile(w, 75) * 2 * r / S / sp), float(hi - lo)


def noses(job, C):
    """정면에 가까운 사진에서 코 너비 / 두 눈 사이 거리"""
    RD = job.read
    o = []
    for n, c in C.items():
        p = RD["photos"][n]["pt"]
        if len(p["eyes"] or []) != 2 or not p["nose"]:
            continue
        R = Ro.from_rotvec(c["cam"][:3]).as_matrix()
        yaw = np.degrees(np.arctan2(R[2] @ np.array([1, 0, 0]), R[2] @ np.array([0, 1, 0])))
        if abs(yaw) > 38:
            continue
        e = np.array([v[:2] for v in p["eyes"]])
        sp = np.hypot(*(e[1] - e[0])) / np.cos(np.radians(yaw))
        im = np.asarray(job.images[n].convert("L"), float)
        s = im.shape[1] / RD["photos"][n]["size"][0]
        x = nose_width(im, np.array(p["nose"][:2]) * s, sp * s)
        if x:
            o.append((n, x[0], 0.0, x[1], round(float(yaw))))
    return o


def eyes(job):
    RD = job.read
    o = []
    for n, r in RD["photos"].items():
        p = r["pt"]
        if len(p["eyes"] or []) != 2:
            continue
        e = np.array([v[:2] for v in p["eyes"]])
        sp = np.hypot(*(e[1] - e[0]))
        im = np.asarray(job.images[n].convert("L"), float)
        s = im.shape[1] / r["size"][0]
        for v in e:
            x = blob(im, v * s, sp * s)
            o.append((n,) + (tuple(np.round(x, 2)) if x else ("-",)))
    return o


def refine(job, V, C):
    F = V["face"]
    c = V["coat"]
    m = lambda i: float(np.mean(c["L"][i]))
    # 1. 눈 크기: 두 눈 사이 거리에 견준 눈 너비. 잘 안 보이면(어두운 털) 보통 강아지 값
    q = {}
    [
        q.setdefault(x[0], []).append(x[2])
        for x in eyes(job)
        if len(x) == 6 and x[4] < 0.06 and x[5] > 70 and 0.18 < x[1] < 0.48
    ]
    q = [min(max(v), 1.6 * min(v)) if len(v) > 1 else v[0] for v in q.values()]
    pr = F["er"] / F["ex"] / 1.15
    k = pr if not q else float((np.median(q) * len(q) + pr * 1.5) / (len(q) + 1.5))
    k = min(k, 0.385 if F["ny"] > -0.262 else 0.36)
    V["eye"] = round(k, 3)
    half = k * F["ex"] / 0.95
    F["er"] = float(
        np.clip((half - 0.0009) / 0.955, 0.0042, 0.0098) / 0.80
    )  # 사진마다 가까운 쪽 눈. 사진에서 어두워 보이는 폭 = 열린 눈 + 검은 눈꺼풀(양쪽 0.9mm)
    # 눈을 뜬 모양: 눈 높이 / 너비
    q = [
        x[3] / x[2]
        for x in eyes(job)
        if len(x) == 6 and x[4] < 0.06 and x[5] > 70 and 0.18 < x[1] < 0.48 and x[2] > 0.05
    ]
    pr = 0.89 if c.get("round") == 2 or F["ny"] > -0.258 else 0.77
    k = pr if not q else float((np.median(q) * len(q) + pr * 3) / (len(q) + 3))
    F["eo_"] = float(np.clip((k * half - 0.0009) / (half - 0.0009) * 1.02, 0.55, 0.98))
    V["open"] = round(k, 2)
    # 코 크기: 두 눈 사이 거리에 견준 코 너비
    q = [x[1] for x in noses(job, C) if 0.30 < x[1] < 0.72 and x[2] < 0.08 and x[3] > 40]
    pr = F["ns"] * 0.0138 * 1.07 / F["ex"]
    k = pr if not q else float((np.median(q) * len(q) + pr * 0.6) / (len(q) + 0.6))
    F["ns"] = float(np.clip(k * F["ex"] / (0.0138 * 1.07), 0.50, 1.10))
    V["nose"] = round(k, 3)
    # 2. 얼굴 둘레 털
    V["ruff"] = None
    c["ball"] = None
    c["tight"] = job.read["curly"] > 0
    if c["type"] != "smooth" and C:
        o = outline(job, V, C)
        t = table(
            o,
            off=0.012 + (0.5 * m(7) if V["ear"]["type"] == "drop" and c.get("round") != 2 else 0),
            far=0.090 if c.get("round") == 2 else 0.055,
        )  # 처진 귀는 귀털이 부푼 만큼 더 떨어진 곳만 머리털로 본다
        n = int(np.isfinite(t).any(1).sum())
        # 볼의 두께는 사진 한 장에서 잰다. 여러 장의 가장 작은 값은 귀나 몸에 가린 사진의 값이다
        side = next((float(np.nanmin(v)) for v in t[:, 2:4] if np.isfinite(v).any()), np.nan)
        t = np.array(
            [next((float(v) for v in t[:, j] if np.isfinite(v)), np.nan) for j in range(t.shape[1])]
        )
        g = lambda *i: next((float(t[j]) for j in i if np.isfinite(t[j])), np.nan)
        side = (
            side
            if np.isfinite(side)
            else np.nan
            if V["ear"]["type"] == "drop" and c["type"] != "dense"
            else g(4)
        )
        top = g(0, 1)
        if c.get("round") == 2:
            h, u = np.nanmedian(t[2:5]), np.nanmedian(t[:2])
            c["ball"] = (
                [
                    float(np.clip(x, 0.016, 0.060))
                    for x in (h * 1.06 + 0.010, (u if np.isfinite(u) else h) - 0.002)
                ]
                if np.isfinite(h)
                else None
            )
            c["ears"] = None
            crown, out = np.nanmedian(t[:3]), np.nanmedian(t[3:5])
            apart = float(step(0.010, 0.020, np.float32(out - crown)))
            if (
                c["ball"] and apart > 0
            ):  # 귀 높이가 머리보다 훨씬 넓으면 귀가 머리와 한 공이 아니라 따로 늘어져 있다(푸들). long: 턱 아래까지 내려온 정도
                wide = float(np.clip(1.06 * crown + 0.004, 0.016, 0.060))
                c["ball"][0] += (min(wide, c["ball"][0]) - c["ball"][0]) * apart
                long = float(step(0.7, 1.0, np.float32(t[5] / out))) if np.isfinite(t[5]) else 0.0
                far = 0.25 * np.nanmin(t[3:5]) + 0.75 * np.nanmax(t[3:5])
                c["ears"] = [round(apart, 3), round(float(np.clip(far, 0.030, 0.080)), 4), long]
        else:
            nk = m(1)
            # 정면 사진이 없어서 못 재면 목털 길이로 짐작한다. 포메라니안처럼 목털이 길수록 더 부푼다
            pri = (0.30 + 0.14 * step(0.045, 0.065, np.float32(nk))) * nk
            pri = float(pri) if c["type"] == "dense" and nk > 0.03 else 0.0
            side = float(np.clip(side if np.isfinite(side) else pri, 0, 0.80 * nk))
            top = float(np.clip(top if np.isfinite(top) else 0.5 * side, 0, 0.90 * nk))
            if V["ear"]["type"] == "semi":
                # 옆으로 접힌 귀도 옆으로 부푼 털처럼 재진다. 갈기가 긴 콜리와 셸티 말고는 볼 털이 목털의 절반을 넘지 않는다
                side = min(side, (0.45 + 0.35 * float(step(0.064, 0.074, np.float32(nk)))) * nk)
                top = min(top, 0.30 * side)
            top = min(top, 1.3 * side + 0.006)
            # 짧고 빽빽한 볼 털(시바견, 허스키)은 겉면이 매끈하고, 긴 털(포메라니안)은 끝이 흩어진다
            plush = float(step(0.068, 0.044, np.float32(nk))) * (c["type"] == "dense")
            cap = lambda v, lo, hi: float(np.clip(v, lo, hi))
            mid = (
                cap(t[2], min(top, side), 1.15 * max(top, side))
                if np.isfinite(t[2])
                else top + (0.35 + 0.25 * plush) * (side - top)
            )
            if V["ear"]["type"] == "semi" and nk < 0.070:
                mid = min(mid, top + 0.7 * (side - top))
            # 짧은 볼 털은 볼에서 가장 두껍고 턱 쪽으로 얇아진다. 긴 갈기는 아래로 갈수록 두껍다
            least = (1 - 0.45 * plush) * side
            low = cap(g(4), least, 1.35 * side + 0.004) if np.isfinite(t[4]) else 1.1 * side
            jaw = cap(g(5), low, 1.6 * side + 0.006) if np.isfinite(t[5]) else 1.1 * low
            V["ruff"] = dict(
                side=round(side, 4),
                top=round(top, 4),
                prof=[round(min(v, 0.90 * nk), 4) for v in (top, mid, side, low, jaw)],
                hang=round(float(step(0.022, 0.040, np.float32(side))), 2),
                seen=n,
                plush=round(plush, 2),
                puff=round(
                    (0.35 if V["ear"]["type"] == "drop" and side < 0.026 else 0.56 + 0.22 * plush)
                    * min(side, 0.030)
                    * (c["type"] == "dense"),
                    4,
                ),
            )
            # 선 귀 옆으로 길게 늘어진 머리털(요크셔테리어처럼): 양쪽이 비슷하게 부푼 만큼
        V["fall"] = None
        if (
            V["ear"]["type"] == "drop"
            and c["type"] in ("long", "wavy", "wire")
            and not c.get("round")
            and np.mean(c["L"][4]) > 0.045
        ):  # 올드 잉글리시 쉽독처럼 얼굴 털이 아주 긴 강아지: 늘어진 귀에 가려 윤곽으로는 못 재서 머리털 길이로 정한다
            V["fall"] = round(float(np.clip(0.5 * np.mean(c["L"][4]), 0, 0.040)), 4)
        if V["ear"]["type"] != "drop" and c["type"] in ("long", "wavy") and c.get("round") != 2:
            w = []
            for k, yaw, h, ang, ear, Q in o:
                if abs(yaw) > 25:
                    continue
                v = [
                    [
                        np.median(h[s])
                        for s in (
                            (ang >= a) & (ang < b) & (ear > 0.012) & (Q[:, 0] * g > 0)
                            for g in (1, -1)
                        )
                        if s.sum() > 5
                    ]
                    for a, b in SEC[3:5]
                ]
                w += [min(x) for x in v if len(x) == 2 and max(x) < 1.8 * min(x)]
            if w and np.median(w) > 0.014:
                V["fall"] = round(float(np.clip(np.median(w), 0, 0.040)), 4)
                c["L"][7] = (
                    [max(float(np.mean(c["L"][7])), 0.022)] * len(c["L"][7])
                    if isinstance(c["L"][7], (list, tuple))
                    else max(c["L"][7], 0.022)
                )
        # 처진 귀의 털이 귀 살에서 밖으로 부푼 두께: 귀뿌리부터 귀 끝 아래까지 네 칸
        V["flare"] = None
        if V["ear"]["type"] == "drop" and m(7) > 0.015:
            r = []
            L_ = F.get("el", V["ear"]["len"])
            for k, yaw, h, ang, ear, Q in o:
                if abs(yaw) > 30:
                    continue
                v = []
                for a, b in ((0, 0.33), (0.33, 0.66), (0.66, 1.0), (1.0, 1.35)):
                    s = [
                        float(np.median(ear[x]))
                        for x in (
                            (Q[:, 2] < F["eh"] - L_ * a)
                            & (Q[:, 2] >= F["eh"] - L_ * b)
                            & (Q[:, 0] * g > 0)
                            & (ang > 45)
                            & (ear < h + 0.01)
                            for g in (1, -1)
                        )
                        if x.sum() > 4
                    ]
                    v.append(
                        np.nan
                        if not s
                        else min(s)
                        if max(s) > 0.030 and max(s) > 2.2 * min(s)
                        else np.mean(s)
                    )
                r.append(v)
            if r:
                t = np.array(r)[int(np.argmin([np.isnan(v).sum() for v in r]))]
                V["flare"] = ear_fluff(t, bool(c.get("ball")))
    # 3. 짧은 털은 큰 개일수록 몸에 견주어 짧다
    else:
        s = float(np.clip((38 / V["cm"]["backCm"]) ** 0.6, 0.6, 1.12))
        c["L"] = [(np.array(l, float) * s).tolist() for l in c["L"]]
