"""털 심기: 뿌리에서 끝까지 조금씩 자라게 하며 결 방향 → 중력 → 몸에 눌림을 차례로 적용한다."""

import numpy as np

from . import beside, fast, fast_gpu, on_gpu, shape
from .breeds import EAR, MUZZLE, PAW, Ctx
from .shape import V, fold, grad, halves, length, nearest, nrm, rows, step
from .stopping import check


def curl(T, pos, own, root, nor, cid, dd, fly, tv, r, eye):
    """진짜 곱슬: 이웃한 털이 한 가닥(lock)으로 붙어 같은 모양으로 말린다. 털마다 따로 휘면 부시시해 보인다.
    sp 가닥 사이 간격(m), amp 말린 반지름(m), turns 바퀴 수, flat 0 = 용수철처럼 말림, 1 = 살을 따라 좌우로 물결침, coh 옆 가닥과 물결이 맞는 정도, start 말리기 시작하는 곳(0 뿌리 ~ 1 끝), thin 가닥 끝의 굵기 비율, axis 말리면서 짧아진 가닥 길이의 비율, lock 가닥에 붙는 정도"""
    m, K = len(root), len(tv)
    G = lambda k: T[k][cid][:, None]
    h = own[cid] * G("axis")[..., None]
    tg = np.gradient(h, axis=1)
    tg = nrm(tg)
    nn = nor[cid][:, None] - (nor[cid][:, None] * tg).sum(-1, keepdims=True) * tg
    nn = nrm(nn + 1e-5)
    sd = np.cross(tg, nn)
    q = root[cid]
    f = np.zeros(m)
    g = np.random.default_rng(3)
    for lam in (0.030, 0.042, 0.055):
        d = nrm(g.normal(0, 1, 3))
        f += np.sin(q @ d * 6.283 / lam + g.uniform(0, 6.283)) * 0.5
    rnd = r.uniform(0, 1, m)[cid]
    coh = T["coh"][cid]
    ph = 6.283 * (coh * f * 0.5 + (1 - coh) * rnd)[:, None]
    hand = np.where(r.random(m) < 0.5, -1, 1)[cid][:, None]
    size = r.uniform(0.78, 1.22, m)[cid][:, None]
    along = np.clip((tv - G("start")) / (1 - G("start")), 0, 1)
    th = 6.283 * G("turns") * r.uniform(0.85, 1.15, m)[cid][:, None] * along
    A = G("amp") * size
    env = np.clip(tv * 2.6, 0, 1)
    fl = G("flat")
    a = A * (1 - fl) * (1 - np.cos(th))
    b = A * (1 - fl) * np.sin(th) * hand
    w = np.sin(th + ph) - np.sin(ph) * (1 - env)
    a = a + A * fl * 0.45 * np.sin(th + ph + 1.1) * env
    b = b + A * fl * w * env
    c = h + a[..., None] * nn + b[..., None] * sd
    off = (root - q)[:, None]
    thin = G("thin")
    wd = thin + (1 - thin) * (1 - step(0, 0.32, tv))
    c = (
        c
        - off * (1 - wd)[..., None]
        + nn
        * (r.normal(0, 0.30, m)[:, None] * T["sp"][:, None] * thin * step(0, 0.32, tv))[..., None]
    )
    e = (r.uniform(0.74, 1.03, m)[:, None] * tv * (K - 1)).clip(0, K - 1.001)
    i = e.astype(int)
    u = (e - i)[..., None]
    n_ = np.arange(m)[:, None]
    c = c[n_, i] * (1 - u) + c[n_, i + 1] * u
    k = (
        T["lock"]
        * step(0.012, 0.021, eye)
        * np.exp(-((dd / (T["sp"] * 1.35)) ** 6))
        * np.where(fly, 0.35, 1)
        * ((nor * nor[cid]).sum(1) > 0.5)
        * r.uniform(0.88, 1, m)
    )
    return pos + (c - pos) * k[:, None, None]


def noise(p, seed, size, n=6):
    """부드러운 무늬. 평균 0, 흩어짐 1 안팎. size = 한 무늬의 크기(m)"""
    r = np.random.default_rng(seed)
    some = [
        (nrm(r.normal(0, 1, 3)), size * r.uniform(1.4, 2.8), r.uniform(0, 6.283)) for _ in range(n)
    ]
    return _waves(p, some) / (n / 2) ** 0.5


@fast.instead(None, fast_gpu.waves)
def _waves(p, some):
    """물결 여러 개의 합. some: 물결마다 나아가는 방향, 길이(m), 처음 자리"""
    v = np.zeros(len(p), np.float32, like=p)
    for way, long, start in some:
        v += np.sin(p @ way * 6.283 / long + start).astype(np.float32)
    return v


def gather(pos, root, nor, sp, k, keep, dens, tv, r):
    """가까운 털끼리 한 뭉치로 모은다. 중심을 아무렇게나 뽑아 뭉치 크기가 들쭉날쭉하다. sp 뭉치 크기(m), k 모이는 정도, keep 끝에서 남는 굵기"""
    m = len(root)
    c = np.flatnonzero(r.random(m) < np.clip(1 / (dens * (sp * 1000) ** 2 * 0.8), 0, 1))
    P6 = np.concatenate([root, nor * 0.009], 1)
    _, j = nearest(P6[c], P6 + r.normal(0, 1, (m, 6)) * sp[:, None] * 0.10)
    cid = c[j]
    same = ((nor * nor[cid]).sum(1) > 0.45) & (np.linalg.norm(root - root[cid], axis=1) < sp * 2.2)
    w = (k * same * r.uniform(0.55, 1, m)).astype(np.float32)[:, None] * tv[None] ** 1.25
    return fast.pull(pos, root, cid, w, keep), cid


def wool(T, own, root, nor, L, eye, tv, dens, r):
    """부드러운 털: 물결은 옆 털과 이어지고, 크고 작은 뭉치가 세 겹으로 겹친다. 같은 크기의 뭉치를 고르게 깔면 비늘이나 뜨개처럼 보인다.
    amp 물결 폭(m), lam 물결 한 번의 길이(m), rough 뭉치마다 물결이 어긋나는 정도, tuft (큰, 중간, 가는) 뭉치가 모이는 정도, big·mid 뭉치 크기(m)"""
    m = len(root)
    fine = np.full(m, 0.0022, np.float32, like=root)
    far = step(0.010, 0.020, eye)
    P = own
    P, _ = gather(P, root, nor, fine, T["t3"], 0.30, dens, tv, r)
    c = np.flatnonzero(r.random(m) < np.clip(1 / (dens * (T["mid"] * 1000) ** 2 * 0.8), 0, 1))
    P6 = np.concatenate([root, nor * 0.009], 1)
    _, j = nearest(P6[c], P6)
    s = L[:, None] * tv
    ph = (
        6.283 * s / T["lam"][:, None] * r.uniform(0.8, 1.25, len(c))[j][:, None]
        + (
            2.6 * noise(root, 21, 0.030)
            + T["rough"] * r.uniform(-3.14, 3.14, len(c))[j]
            + r.normal(0, 0.25, m)
        )[:, None]
    )
    A = (T["amp"] * r.uniform(0.55, 1.4, len(c))[j] * far)[:, None] * step(0, 0.40, tv)
    ph, A = ph.astype(np.float32), A.astype(np.float32)

    def wave(at):
        tg = nrm(np.gradient(P[at], axis=1))
        sd = nrm(np.cross(tg, nor[at, None]) + 1e-5)
        up = np.cross(sd, tg)
        side = (np.sin(ph[at]) - np.sin(ph[at, :1])) * A[at]
        high = (np.cos(ph[at]) - np.cos(ph[at, :1])) * (A[at] * T["loft"][at, None])
        return P[at] + side[..., None] * sd + high[..., None] * up

    P = rows(wave, m)
    P, _ = gather(P, root, nor, T["mid"], T["t2"] * far, 0.28, dens, tv, r)
    P, _ = gather(P, root, nor, T["big"], T["t1"] * far, 0.55, dens, tv, r)
    return P


def scissor(B, C, pos, root, L, r, short=0.0):
    """가위질: 정해 둔 둥근 모양(B.trim) 밖으로 나간 털끝을 자른다. short: 그보다 더 짧게 자를 길이(m)"""
    m, K = pos.shape[:2]
    far = B.trim(C, fold((pos + root[:, None]).reshape(-1, 3)).reshape(m, K, 3))
    rough = r.normal(0, 0.0011, m) + (r.random(m) < 0.05) * r.uniform(0, 0.005, m) - short

    def cut(at):
        d, h = far[at] - rough[at, None], pos[at]
        out = d > 0
        out[:, 0] = False
        hit = out.any(1)
        i = np.where(hit, out.argmax(1), K - 1)
        n = np.arange(len(h))
        a, b = d[n, i - 1], d[n, i]
        u = np.where(hit, i - 1 + np.clip(-a / np.maximum(b - a, 1e-6), 0, 1), K - 1)
        u = u.astype(np.float32)
        u = np.maximum(u, np.clip(0.0045 / np.maximum(L[at], 0.001), 0, 1) * (K - 1))
        e = np.linspace(0, 1, K)[None] * u[:, None]
        k = np.minimum(e.astype(int), K - 2)
        f = (e - k)[..., None]
        k_ = n[:, None]
        return h[k_, k] * (1 - f) + h[k_, k + 1] * f, L[at] * u / (K - 1)

    return halves(cut, m)


def bangs(B, C, pos, root, L, r):
    """이마 털이 눈 위를 덮은 강아지(비숑): 눈 바로 위의 털이 앞으로 나왔다가 눈 위쪽을 지나 내려온다.
    결대로 눕힌 털은 눈을 피해 자르므로 따로 놓는다. pos와 L을 고친다"""
    K, R = pos.shape[1], B.EYE_R
    up = nrm(V(0, 0, 1) - B.GAZE[2] * B.GAZE)
    side = np.cross(up, B.GAZE) * np.sign(np.cross(up, B.GAZE)[0])
    rel = C.q - B.EYE
    a, b = rel @ side / R, rel @ up / R
    i = np.flatnonzero((C.hd > 0.5) & (np.abs(a) < 1.5) & (b > 0.55) & (b < 2.3) & (C.de < 1.6 * R))
    i = i[r.random(len(i)) < 0.92]
    if not len(i):
        return
    x = np.clip(a[i] * 0.9 + r.normal(0, 0.12, len(i)) + 0.12, -1.25, 1.35)
    # 눈의 둥근 윗선을 따라 조금만 덮는다. 눈꼬리 쪽을 더 덮으면 우울한 눈이, 눈앞머리 쪽을 더 덮으면 화난 눈이 된다
    lo, hi = (-0.05, 0.20) if B.FLUFFY else (0.10, 0.40)
    shut = float(step(0.84, 0.62, np.float32(B.V.get("open", 0.8))))
    low = B.OPEN[1] / R - lo - hi * shut - 0.28 * x**2 + r.normal(0, 0.10, len(i))
    sphere = np.sqrt(np.maximum(1.10 - x**2 - low**2, 0.10))
    end = B.EYE + R * (x[:, None] * side + low[:, None] * up + (sphere + 0.06)[:, None] * B.GAZE)
    start = C.q[i]
    mid = (start + end) / 2 + R * 0.55 * B.GAZE + R * 0.20 * up
    t = np.linspace(0, 1, K)[None, :, None]
    path = (1 - t) ** 2 * start[:, None] + 2 * t * (1 - t) * mid[:, None] + t**2 * end[:, None]
    path[..., 0] *= C.sg[i][:, None]
    path[:, 0] = root[i]
    pos[i] = path
    L[i] = length(np.diff(path, axis=1)).sum(1)


def clear_eye(pos, L, keep, c, cam, w, veil=0.0):
    """눈앞 비우기: 눈 c를 cam 쪽에서 볼 때 반지름 w 안으로 들어오는 털은 들어오기 전에 자르고, 그 안에서 난 털은 뺀다(keep).
    화면에서 늘리는 털은 옆 털의 모양을 따라 하므로 조금 넉넉히 자른다. veil: 눈 위쪽에서 털이 덮어도 되는 정도(반지름으로 나눈 값)"""
    by = np.flatnonzero((length(pos - c) < 0.08).any(1))
    rel = pos[by] - c
    al = rel @ cam
    per = rel - al[..., None] * cam
    if veil:
        up = nrm(V(0, 0, 1) - cam[2] * cam)
        high = per @ up
        per = per + (np.maximum(high, 0) * veil / (1 - veil))[..., None] * up
    pl = np.linalg.norm(per, axis=2)
    K = al.shape[1]
    fr = (al > 0) & (al < 0.05)
    keep[by] &= ~(fr[:, 0] & (pl[:, 0] < w))
    e = np.clip(pl[:, 0] - 0.0014, w, w + 0.0010)[:, None]
    g = np.where(fr, pl - e, 1.0)  # 눈에서 먼 털은 볼 것도 없다
    out = g < 0
    out[:, 0] = False
    o = np.flatnonzero(out.any(1) & keep[by])
    i = by[o]
    if len(i) == 0:
        return pos, L
    k = out[o].argmax(1)
    a, b = np.minimum(g[o, k - 1], 0.004), g[o, k]
    u = k - 1 + np.clip(a / np.maximum(a - b, 1e-6), 0, 1) * (a > 0)
    u = np.maximum(u, 0)
    keep[i] &= u * L[i] / (K - 1) > 0.0015
    t = np.linspace(0, 1, K)[None] * u[:, None]
    n = np.minimum(t.astype(int), K - 2)
    f = (t - n)[..., None]
    r = np.arange(len(i))[:, None]
    h = pos[i]
    pos = pos.copy()
    L = L.copy()
    pos[i] = h[r, n] * (1 - f) + h[r, n + 1] * f
    L[i] *= u / (K - 1)
    return pos, L


def clump(T, own, root, cid, dd, nor, d, L, fly, tv, r, C):
    """기본 털과 곱슬 가닥: 가닥 하나의 중심 털로 모인다"""
    m, K = own.shape[:2]
    cen = own[cid] * (L / np.maximum(L[cid], 1e-4))[:, None, None].clip(0.5, 1.6)
    tight = np.exp(-((dd / (T["sp"] * 1.7)) ** 4))
    kp = (T["cl"] * tight * np.where(fly, 0.2, 1) * r.uniform(0.6, 1.1, m)).clip(0, 0.97)[
        :, None
    ] * tv[None] ** 1.1
    off = (root - root[cid])[:, None]
    same = ((nor * nor[cid]).sum(1) > 0.6)[:, None]
    kp = kp * same
    pos = own * (1 - kp[..., None]) + (cen - off * 0.80) * kp[..., None]
    e1 = nrm(np.cross(d, V(0.31, 0.92, 0.23)))
    e2 = np.cross(d, e1)
    ph = r.uniform(0, 6.283, m)[cid] + r.normal(0, 0.35, m)
    an = ph[:, None] + 6.283 * (T["turns"] * r.uniform(0.7, 1.3, m)[cid])[:, None] * tv
    A = (T["wave"] * r.uniform(0.5, 1.4, m)[cid])[:, None] * np.clip(tv * 2.5, 0, 1)
    pos = (
        pos
        + (A * np.cos(an))[..., None] * e1[:, None]
        + (A * np.sin(an) * 0.6)[..., None] * e2[:, None]
    )
    if "lock" in T:
        pos = curl(T, pos, own, root, nor, cid, dd, fly, tv, r, C.de)
    return pos


EVEN = 64


def _thick(B, p, n, area):
    """살의 면마다 털이 얼마나 날지. p, n, area: 면의 가운데, 방향, 넓이"""
    shape.use(B)
    C = Ctx(B, p, n)
    den = np.broadcast_to(np.asarray(B.coat(C)["den"], np.float64), (len(p),)).copy()
    den = (
        den
        * (1 - 0.55 * C.w[:, 0] * step(-0.35, -0.9, C.n[:, 2]) * step(0.02, 0.09, C.y))
        * step(
            B.EYE_R + 0.4 * B.EYE_RIM + (0.0006 if B.SOCKET else 0.0010),
            B.EYE_R + 0.4 * B.EYE_RIM + (0.0013 if B.SOCKET else 0.0024),
            C.de,
        )
    )  # 사타구니는 성기게, 눈에는 없음
    if B.SOCKET:
        den *= 1 + 3.2 * step(
            0.010, 0.0015, C.de - B.EYE_R - 0.4 * B.EYE_RIM
        )  # 눈 둘레의 짧은 털은 촘촘해야 살이 안 비친다
    hush = getattr(B, "HUSH", 0.0) * step(
        B.MOUTH[0][1] + B.MOUTH[1][1] - 0.006, B.MOUTH[0][1] + B.MOUTH[1][1] - 0.018, C.y
    )
    den *= (
        np.where(
            C.w[:, MUZZLE] > 0.3,
            step(*B.LIP, C.mo) * (1 - hush) + step(0.0001, 0.0008, C.mo) * hush,
            1,
        )
        * step(
            0.86,
            1.12,
            np.linalg.norm(
                (C.q - B.NOSE - V(0, 0.002, 0)) / (V(0.0138, 0.0125, 0.0110) * V(*B.NOSE_S)), axis=1
            ),
        )
        * np.where(C.n[:, 2] < -0.6, step(0.004, 0.009, C.z), 1)
    )
    t = ((C.z - 0.245) * 0.7754 - (C.y + 0.115) * 0.6314) / 0.09027
    u = np.clip((t - 0.25) / 0.75, 0, 1)
    den *= 1 + max(0, (B.RISE[0] * 0.7754 + B.RISE[1] * 0.6314) / 0.09027) * 8 * u * (1 - u) * (
        1 - C.ear
    )  # 목이 늘어나는 만큼(fit.js의 rise) 촘촘히
    if B.EAR_FACE is not None:
        den *= 1 - B.earBare * C.w[:, EAR] * step(0.0, -0.4, B.ear_back(C))
    return area * den


def how_many(D, want):
    """살의 면마다 털을 몇 올쯤 심을지. 이것으로 난수를 뽑아서, 끝자리만 달라도 그 뒤의 털이 모두 다른 자리에 날 수 있다.
    그래서 GPU가 있어도 CPU로 계산한다. 옆 프로세스(beside.py)와 나눌 때도 끝자리가 같게 EVEN의 배수에서 자른다.
    면이 9만 개라 괜찮다. 조각이 2만 개보다 작으면 numpy가 행렬을 다른 방법으로 곱해서 끝자리가 달라진다"""
    P, N, F = D["p"], D["n"], D["i"]
    a, b, c = P[F[:, 0]], P[F[:, 1]], P[F[:, 2]]
    area = np.linalg.norm(np.cross(b - a, c - a), axis=1) / 2
    faces = (a + b + c) / 3, nrm(N[F].mean(1)), area
    many = beside.how_many()
    ends = [len(F) * k // many // EVEN * EVEN for k in range(many)] + [len(F)]
    pieces = [(shape.B, *(x[i:j] for x in faces)) for i, j in zip(ends, ends[1:])]
    e = np.concatenate(beside.share(_thick, pieces))
    return e * (want * 1.02 / e.sum())


@on_gpu.run
def grow(D, want, each, f, K=9, seed=5):
    """each: how_many(D, want)의 답, f: 살까지의 거리(shape.Grid)"""
    B = shape.B
    r = np.random.default_rng(seed)
    P, N, F = D["p"], D["n"], on_gpu.to_cpu(D["i"])
    fi = np.repeat(np.arange(len(F)), r.poisson(on_gpu.to_cpu(each)))
    m = len(fi)
    u, v = r.random(m), r.random(m)
    s = u + v > 1
    u[s], v[s] = 1 - u[s], 1 - v[s]
    bc = np.stack([1 - u - v, u, v], 1).astype(np.float32)
    root = (P[F[fi]] * bc[..., None]).sum(1)
    nor = nrm((N[F[fi]] * bc[..., None]).sum(1))
    C = Ctx(B, root, nor)
    T = {k: on_gpu.spread_to(x, m, np.float32, root) for k, x in B.coat(C).items()}
    hush = getattr(B, "HUSH", 0.0) * step(
        B.MOUTH[0][1] + B.MOUTH[1][1] - 0.006, B.MOUTH[0][1] + B.MOUTH[1][1] - 0.018, C.y
    )
    T["L"] = (
        T["L"] * (1 - 0.62 * (1 - hush) * C.w[:, MUZZLE] * step(0.0115, 0.0020, C.mo))
        if B.LIP[1] > 0.002
        else T["L"]
    )  # 입술 가까이는 짧게
    if smile := getattr(B, "SMILE", 0.0):
        near = step(0.0085, 0.0020, C.mo) * step(0.020, 0.012, C.x) * step(-0.215, -0.225, C.y)
        T["L"] = T["L"] * (1 - smile * C.w[:, MUZZLE] * near)
    L = T["L"] * r.normal(1, 0.11, m).clip(0.55, 1.4)
    rings = T.get("lock", 0.0) > 0.3  # 한 가닥씩 말린 곱슬에는 곧게 삐져나온 털이 거의 없다
    fly = r.random(m) < np.where(rings, 0.012, 0.035)
    L[fly] *= 1 + 0.25 * r.random(fly.sum())
    # 잔털: 털이 길고 거친 강아지는 결을 벗어난 가는 털이 제멋대로 길게 삐져나온다. 눈 가까이와 코, 발에는 없다
    wild = r.random(m) < getattr(B, "WILD", 0.0) * np.where(rings, 0.15, 1) * step(
        0.014, 0.030, C.de
    ) * step(0.010, 0.030, length(C.q - B.NOSE)) * (1 - C.w[:, PAW]) * step(0.010, 0.022, T["L"])
    # 긴 털에서는 몇 배로 늘이면 철사처럼 한 올씩 떠 보이므로, 늘이는 길이를 묶는다
    L[wild] += np.minimum(L[wild] * r.uniform(0.15, 0.75, int(wild.sum())), 0.012)
    short = ~wild & (r.random(m) < 0.22)
    L[short] *= r.uniform(0.55, 0.9, int(short.sum()))
    # 가닥: 무작위 중심 중 가장 가까운 것에 모인다
    tree = np.flatnonzero(
        r.random(m) < np.clip(1 / (want / 1.1e5 * T["den"] * (T["sp"] * 1000) ** 2 * 0.8), 0, 1)
    )
    P6 = np.concatenate([root, nor * 0.009], 1)
    if "lock" in T:  # 곱슬 가닥은 굵기가 고르다: 가운데로 두 번 옮겨 고르게 나눈다
        for _ in range(2):
            _, j = nearest(P6[tree], P6)
            w_ = np.bincount(j, minlength=len(tree)).clip(1)
            mid = np.stack([np.bincount(j, P6[:, k], len(tree)) for k in range(6)], 1) / w_[:, None]
            tree = np.unique(on_gpu.to_cpu(nearest(P6, mid)[1]))
    lk = "lock" in T
    dd, j = nearest(
        (P6 if lk else root)[tree], (P6 if lk else root) + r.normal(0, 0.0005, (m, 6 if lk else 3))
    )
    cid = tree[j]
    dd = (
        np.linalg.norm(root - root[cid], axis=1) if lk else dd
    )  # 귀처럼 얇은 곳에서 앞뒷면 털이 한 가닥이 되지 않게 살의 방향도 같이 본다
    big = tree[r.random(len(tree)) < 0.10]
    big = big[nearest(root[big], root)[1]]
    fl = B.flow(C)
    fl = (
        fl + np.stack([noise(root, 31 + k, 0.034) for k in range(3)], 1) * T["swirl"][:, None]
        if "swirl" in T
        else fl
    )
    tan = nrm(fl - (fl * nor).sum(1, keepdims=True) * nor)
    jit = r.normal(0, 1, (m, 3)).astype(np.float32)
    li = np.clip(T["lift"], 0, 1)[:, None]
    ms = T.get("mess", np.ones(m, np.float32, like=root))[
        :, None
    ]  # mess: 결이 흐트러진 정도(1 = 복슬복슬, 0 = 빗은 털)
    d = nrm(
        nor * li
        + tan * (1 - li)
        + (jit * 0.07 * (0.35 + 0.65 * ms) + (jit[cid] * 0.10 + jit[big] * 0.12) * ms)
        * (0.4 + 1.2 * li)
    )
    d[wild] = nrm(d[wild] + jit[wild] * 0.17 + nor[wild] * 0.12)
    H = (T["layer"] if "layer" in T else L * li[:, 0] * 0.5) * r.random(m) ** 0.7
    away = C.de < 0.022
    soft = "swirl" in T
    near = soft and not getattr(
        B, "LONG", False
    )  # near: 짧게 깎은 얼굴은 눈 가까이까지 털이 있고, 긴 털은 눈을 덮지 않게 넓게 비킨다
    if away.any():
        h = nrm(C.q - B.EYE)
        h[:, 0] *= C.sg
        k = (step(*((0.016, 0.010) if near else (0.022, 0.012)), C.de) * (0.55 if near else 0.7))[
            :, None
        ]
        if getattr(B, "VEIL", 0.0):
            k = k * (1 - 0.9 * B.brows(C)[:, None])
        d = nrm(d * (1 - k) + (nrm(h - (h * nor).sum(1, keepdims=True) * nor) + nor * 0.25) * k)

    def bend(some):
        """some번째 털들을 뿌리부터 한 마디씩 키운다 → (마디마다의 자리, 끝의 방향)"""
        x, way, ds = root[some], d[some], L[some] / (K - 1)
        path = [np.zeros_like(x)]
        g = T["droop"][some] * np.minimum(ds / 0.008, 1.5) * 0.55 * (1 + 0.3 * wild[some])
        for i in range(1, K):
            way = nrm(way + g[:, None] * V(0, 0, -1))
            x = x + way * ds[:, None]
            t = i / (K - 1)
            need = 0.0009 + H[some] * min(1, t * 1.6)
            fx = f(x)
            bad = np.flatnonzero(fx < need)
            if len(bad):
                G = grad(f, x[bad], 7e-4, fx[bad])
                x[bad] += G * (need[bad] - fx[bad]).clip(0, 0.006)[:, None]
                dn = (way[bad] * G).sum(1, keepdims=True)
                e = way[bad] - np.minimum(dn, 0) * G
                tb = tan[some][bad]
                tb = tb - (tb * G).sum(1, keepdims=True) * G
                way[bad] = nrm(
                    e + tb * (0.75 - np.linalg.norm(e, axis=1, keepdims=True)).clip(0, 1)
                )  # 등 한가운데처럼 갈 곳을 잃은 털은 결대로 눕힌다
            path.append(x - root[some])
        return np.stack(path, 1), way

    check()
    own, d = halves(bend, m)
    check()
    if soft:
        tv = np.linspace(0, 1, K, dtype=np.float32)
        pos = wool(T, own, root, nor, L, C.de, tv, want / 1.1e5 * T["den"], r)
        if "lock" in T:
            if getattr(B, "trim", None):
                # 말기 전에 먼저 자른다. 다 말린 뒤에만 자르면 가닥의 잘린 끝이 바늘처럼 밖을 향한다
                own, L = scissor(B, C, own, root, L, r, 0.8 * T["amp"])
                pos, _ = scissor(B, C, pos, root, L, r, 0.8 * T["amp"])
            pos = curl(T, pos, own, root, nor, cid, dd, fly, tv, r, C.de)
    else:
        pos = clump(
            T, own, root, cid, dd, nor, d, L, fly, np.linspace(0, 1, K, dtype=np.float32), r, C
        )
    pos[wild] = own[wild]  # 잔털은 가닥으로 모이지 않는다
    if getattr(B, "trim", None):
        pos, L = scissor(B, C, pos, root, L, r)
    check()
    pos = pos + root[:, None]
    pos[:, 0] = root
    q = pos.reshape(-1, 3)
    fx = f(q)
    bad = np.flatnonzero((fx < 0.0006) & (np.tile(np.arange(K), m) > 0))
    q[bad] += grad(f, q[bad], 7e-4, fx[bad]) * (0.0009 - fx[bad])[:, None]
    R = B.OPEN[0] / 0.0097 if B.SOCKET else B.EYE_R / 0.0100
    keep = np.ones(m, bool, like=root)
    L0 = L.copy()
    veil = getattr(B, "VEIL", 0.0)
    # 눈까지 닿을 수 있는 털만 본다. 가닥으로 모이며 조금 옮겨지는 만큼 넉넉히 잡는다
    eyed = np.flatnonzero(C.de < 0.10 + 1.3 * L)

    def open_eyes(some):
        at = eyed[some]
        pos_, L_, keep_ = pos[at], L[at], keep[at]
        q = pos_.reshape(-1, 3)
        for s in (-1, 1):
            c = B.EYE * V(s, 1, 1)
            G = B.GAZE * V(s, 1, 1)
            rel = q - c
            al = rel @ G
            per = rel - al[:, None] * G
            pl = np.linalg.norm(per, axis=1)
            pr = np.where(per[:, 2] > 0, 0.0074 * (1 - veil), 0.0088) * R
            i = np.flatnonzero((al > 0) & (al < 0.04) & (pl < pr) & (np.abs(q[:, 0]) > 0.006))
            q[i] += (
                per[i]
                / np.maximum(pl[i], 1e-5)[:, None]
                * ((pr[i] - pl[i]) * (0.4 + 0.6 * np.clip(pl[i] / pr[i], 0, 1)))[:, None]
            )
            for cam, z in (
                (G, 1),
                (V(0, -1, 0.05), 1),
                (V(0.62 * s, -0.78, 0.10), 1),
                (V(0.95 * s, -0.30, 0.10), 0.74),
                *(
                    (
                        (V(-0.30 * s, -0.95, 0.05), 1),
                        (V(0, -0.85, 0.53), 1),
                        (V(-0.28 * s, -0.90, 0.33), 1),
                    )
                    if B.EYE_RIM
                    else ()
                ),
            ) + (((V(0.25 * s, -0.83, 0.50), 1),) if np.mean(B.FUR["L"][4]) > 0.030 else ()):
                pos_, L_ = clear_eye(
                    pos_,
                    L_,
                    keep_,
                    c + G * 0.004 * (z == 1),
                    nrm(cam),
                    getattr(B, "WINDOW", 0.0072 if near else 0.0098 if soft else 0.0086) * R * z,
                    veil,
                )
            q = pos_.reshape(-1, 3)
        return pos_, L_, keep_

    pos[eyed], L[eyed], keep[eyed] = halves(open_eyes, len(eyed))
    # 납작한 얼굴의 긴 털(페키니즈)이 작은 코를 덮지 않게, 코앞으로 들어오는 털도 조금 넉넉히 자른다. 코 밑의 윗입술에서 난 털은 둔다
    wide = 0.0125 * B.NOSE_S[0]
    by = np.flatnonzero(length(C.q - B.NOSE) < 0.03 + 1.3 * L)
    by = by[(C.q[by, 1] > B.NOSE[1]) | (np.hypot(C.q[by, 0], C.q[by, 2] - B.NOSE[2]) > wide)]
    ok = np.ones(len(by), bool, like=root)
    for x in (0, -0.6, 0.6):
        pos[by], L[by] = clear_eye(pos[by], L[by], ok, B.NOSE, nrm(V(x, -1, 0.05)), 1.25 * wide)
    keep[by] &= ok
    q = pos.reshape(-1, 3)
    i = np.flatnonzero(
        ~keep
        & (C.de > B.EYE_R + 0.4 * B.EYE_RIM + 0.0007)
        & (C.de < B.EYE_R + 0.016)
        & (C.hd > 0.5)
    )  # 눈을 가려 뺀 털 자리에는 눈에서 바깥으로 누운 솜털을 심는다. 비워 두면 눈 둘레에 맨살 띠가 보인다
    if len(i):
        h = nrm(C.q[i] - B.EYE)
        h[:, 0] *= C.sg[i]
        n = nor[i]
        h = nrm(
            h
            - (h * n).sum(1, keepdims=True) * n
            + nrm(tan[i]) * 0.35
            + n * 0.22
            + r.normal(0, 0.10, (len(i), 3))
        )
        l = np.minimum(
            L0[i], 0.0032 + 0.60 * (C.de[i] - B.EYE_R - 0.4 * B.EYE_RIM - 0.0007)
        ) * r.uniform(0.8, 1.2, len(i))
        tt = np.linspace(0, 1, K)[None, :, None]
        pos[i] = root[i][:, None] + (h[:, None] * tt - n[:, None] * 0.20 * tt**2) * l[:, None, None]
        L[i] = l
        keep[i] = True
        q = pos.reshape(-1, 3)
    if getattr(B, "FLUFFY", False) or getattr(B, "FRINGED", False):
        bangs(B, C, pos, root, L, r)
        q = pos.reshape(-1, 3)
    my, mz = B.MOUTH[0][1:]
    ln = B.MOUTH[1][1]
    over = (
        (
            (np.abs(q[:, 0]) < 0.0165)
            & (q[:, 1] < my)
            & (q[:, 2] < mz - 0.0045)
            & (q[:, 2] > mz - 0.042)
            & (q[:, 1] > my - 1.4 * ln)
        )
        .reshape(m, K)
        .any(1)
    )
    q[:, 2] = np.maximum(q[:, 2], 0.0006)
    pos = q.reshape(m, K, 3)
    col = B.color(C) * (
        1 + (r.normal(0, 0.07, m) + r.normal(0, 0.05, m)[cid])[:, None] * (0.35 + 0.65 * ms)
    )
    edge = B.EYE_R + 0.4 * B.EYE_RIM
    rim = step(edge + (0.0018 if B.SOCKET else 0.0030), edge + 0.0008, C.de) * 0.6
    col = col + (V(0.03, 0.02, 0.018) - col) * rim[:, None]
    wid = T["rad"] * 1e-3 * r.normal(1, 0.13, m).clip(0.6, 1.4) * (1 - 0.35 * wild)
    return {
        k: v[keep].astype(np.float32)
        for k, v in dict(
            pos=pos,
            col=col.clip(0.004, 0.96),
            rad=wid,
            root=root,
            nor=nor,
            w=C.w,
            over=over,
            len=L,
            droop=np.clip(T["droop"] * 1.6, 0, 1),
        ).items()
    }
