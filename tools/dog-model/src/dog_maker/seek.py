"""사진을 찍은 카메라 찾기(cam.best_camera)를 numba로 쓴 것. scipy의 least_squares(trf, 틀린 정도가 큰 점은 덜 믿는 loss)와
셈의 차례까지 같아서 답도 끝자리까지 같다. scipy는 한 걸음마다 파이썬 함수를 수백 번 불러, 카메라 하나를 찾는 데 5밀리초씩 걸린다.

numpy의 log1p, arcsin, 거듭제곱은 CPU에 따라 끝자리가 다른 것을 쓰므로, 그것만 numpy를 불러 계산한다(objmode)."""

import warnings

import numba
import numpy as np
from numba import objmode

from .fast import kernel

# numpy를 부르는 동안에는 다른 스레드가 못 돈다는 알림. 알고 쓴다
warnings.filterwarnings("ignore", "Code running in object mode", numba.NumbaWarning)
BODY, FACE = 0, 1
EPS = np.finfo(float).eps


@kernel
def _log1p(x):
    with objmode(y="float64[::1]"):
        y = np.log1p(x)
    return y


@kernel
def _arcsin(x):
    with objmode(y="float64[::1]"):
        y = np.arcsin(x)
    return y


@kernel
def _powers(x):
    with objmode(a="float64[::1]", b="float64[::1]"):
        a, b = x**-0.5, x**-1.5
    return a, b


@kernel
def _cube(x):
    with objmode(y="float64[::1]"):
        y = x**3
    return y


@kernel
def _root(x):
    """numpy 숫자 하나의 x ** 0.5"""
    with objmode(y="float64"):
        y = float(np.float64(x) ** 0.5)
    return y


@kernel
def _total(x):
    """np.sum과 같은 차례로 더한다"""
    n = len(x)
    if n < 8:
        s = 0.0
        for i in range(n):
            s += x[i]
        return s
    if n <= 128:
        r = np.empty(8)
        for k in range(8):
            r[k] = x[k]
        i = 8
        while i < n - n % 8:
            for k in range(8):
                r[k] += x[i + k]
            i += 8
        s = ((r[0] + r[1]) + (r[2] + r[3])) + ((r[4] + r[5]) + (r[6] + r[7]))
        while i < n:
            s += x[i]
            i += 1
        return s
    half = n // 2
    half -= half % 8
    return _total(x[:half]) + _total(x[half:])


@kernel
def _norm(x):
    return np.sqrt(np.dot(x, x))


@kernel
def _turn(v, R):
    a = np.sqrt(v[0] * v[0] + v[1] * v[1] + v[2] * v[2])
    far, si, co = max(a, 1e-12), np.sin(a), np.cos(a)
    x, y, z = v[0] / far, v[1] / far, v[2] / far
    k = 1 - co
    R[0, 0], R[0, 1], R[0, 2] = co + x * x * k, x * y * k - z * si, x * z * k + y * si
    R[1, 0], R[1, 1], R[1, 2] = y * x * k + z * si, co + y * y * k, y * z * k - x * si
    R[2, 0], R[2, 1], R[2, 2] = z * x * k - y * si, z * y * k + x * si, co + z * z * k


@kernel
def _errors(kind, C, P, p, t, a, out):
    """카메라(C의 줄)마다 틀린 정도. P: 3D의 자리, p: 사진 속 자리, t: 자리마다의 무게, a: 그 밖의 값들"""
    n, R = len(P), np.empty((3, 3))
    look = np.empty(len(C))
    f, w, h = a[0], a[1], a[2]
    for m in range(len(C)):
        c, e = C[m], out[m]
        _turn(c, R)
        q = np.dot(P, R.T)
        if kind == BODY:
            for i in range(n):
                x, y, z = q[i, 0] + c[3], q[i, 1] + c[4], q[i, 2] + c[5]
                e[2 * i] = (x / z * f + w - p[i, 0]) / a[3] * t[i]
                e[2 * i + 1] = (y / z * f + h - p[i, 1]) / a[3] * t[i]
            continue
        S, nose, near, eye, side, D, sine, tilt, two = (
            a[3],
            a[4],
            a[5],
            a[6],
            a[7],
            a[8],
            a[9],
            a[10],
            a[11],
        )
        z = 0.0
        for i in range(n):
            x, y, z = q[i, 0] + c[3], q[i, 1] + c[4], q[i, 2] + c[5]
            e[2 * i] = (x / z * f + w - p[i, 0]) / S
            e[2 * i + 1] = (y / z * f + h - p[i, 1]) / S
        e[2 * n - 2] *= 0.8
        e[2 * n - 1] *= 0.8
        i = 2 * n
        if nose > 0:
            e[i] = (near / z - nose) / S / 2.0
            i += 1
        if eye != 0:
            behind = -eye * R[2, 0]
            e[i] = max(0.0, 0.55 - behind) * 4 + max(0.0, 0.90 - behind) * side
            i += 1
        e[i] = (c[5] - D) / D * 1.5
        e[i + 1] = (R[0, 2] - sine) * tilt
        g = np.dot(c[3:6], R)
        x, y, z = -g[0], -g[1] - -0.2, -g[2] - 0.33
        look[m] = z / np.sqrt(x * x + y * y + z * z)
    if kind == FACE:
        look = _arcsin(look)
        for m in range(len(C)):
            out[m, out.shape[1] - 1] = (look[m] * (180.0 / np.pi) - 8) / 20 * a[11]


@kernel
def _slope(kind, x, nudge, P, p, t, a, wide):
    e = np.empty((7, wide))
    _errors(kind, x + nudge, P, p, t, a, e)
    J = np.empty((6, wide))  # scipy의 J를 눕힌 것. 메모리에 놓인 차례까지 같아야 곱한 답이 같다
    for k in range(6):
        for i in range(wide):
            J[k, i] = (e[k + 1, i] - e[0, i]) / 1e-7
    return J


@kernel
def _cost(kind, f, scale, square):
    z = (f / scale) ** 2
    if kind == BODY:
        rho = _log1p(z)
    else:
        rho = 2 * (np.sqrt(1 + z) - 1)
    return 0.5 * square * _total(rho)


@kernel
def _weigh(kind, J, f, scale, square):
    """loss에 맞춰 J와 f를 고친다(scale_for_robust_loss_function)"""
    z = (f / scale) ** 2
    t = 1 + z
    if kind == BODY:
        one, two = 1 / t, -1 / (t * t)
    else:
        one, two = _powers(t)
        two = -0.5 * two
    two = two / square
    s = one + 2 * two * (f * f)
    for i in range(len(s)):
        s[i] = np.sqrt(EPS if s[i] < EPS else s[i])
    f *= one / s
    for k in range(6):
        for i in range(len(s)):
            J[k, i] *= s[i]


@kernel
def _phi(alpha, suf, s, Delta):
    denom = s * s + alpha
    far = _norm(suf / denom)
    return far - Delta, -_total(suf * suf / _cube(denom)) / far


@kernel
def _within(m, uf, s, V, Delta, alpha):
    """solve_lsq_trust_region → (걸음, alpha)"""
    suf = s * uf
    full = s[-1] > EPS * m * s[0]
    if full:
        p = -np.dot(V, uf / s)
        if _norm(p) <= Delta:
            return p, 0.0
    upper, lower = _norm(suf) / Delta, 0.0
    if full:
        phi, prime = _phi(0.0, suf, s, Delta)
        lower = -phi / prime
    if not full and alpha == 0:
        alpha = max(0.001 * upper, _root(lower * upper))
    for _ in range(10):
        if alpha < lower or alpha > upper:
            alpha = max(0.001 * upper, _root(lower * upper))
        phi, prime = _phi(alpha, suf, s, Delta)
        if phi < 0:
            upper = alpha
        ratio = phi / prime
        lower = max(lower, alpha - ratio)
        alpha -= (phi + Delta) * ratio / Delta
        if abs(phi) < 0.01 * Delta:
            break
    p = -np.dot(V, suf / (s * s + alpha))
    p *= Delta / _norm(p)
    return p, alpha


@kernel
def _seek(kind, x0, d, scale, square, most, nudge, P, p, t, a, wide):
    """trf_no_bounds → (카메라, 틀린 정도)"""
    x = x0.copy()
    f = np.empty((1, wide))
    _errors(kind, x.reshape(1, 6), P, p, t, a, f)
    f, times = f[0], 1
    J = _slope(kind, x, nudge, P, p, t, a, wide)
    cost = _cost(kind, f, scale, square)
    # scipy는 처음의 cost만 0.5 * sum(rho * scale²)로 더한다
    z = (f / scale) ** 2
    rho = (_log1p(z) if kind == BODY else 2 * (np.sqrt(1 + z) - 1)) * square
    cost = 0.5 * _total(rho)
    _weigh(kind, J, f, scale, square)
    g = np.dot(J, f)
    Delta = _norm(x0 * (1 / d))
    if Delta == 0:
        Delta = 1.0
    alpha, done = 0.0, False
    while True:
        if np.abs(g).max() < 1e-8:
            done = True
        if done or times == most:
            break
        gh, Jh = d * g, J * d.reshape(6, 1)
        U, s, Vt = np.linalg.svd(Jh.T, False)
        # scipy의 U와 Vt는 줄마다 이어서 놓여 있다
        V, uf = np.ascontiguousarray(Vt).T, np.dot(np.ascontiguousarray(U).T, f)
        gain, xn, fn, costn = -1.0, x, f, cost
        while gain <= 0 and times < most:
            step_h, alpha = _within(wide, uf, s, V, Delta, alpha)
            Js = np.dot(Jh.T, step_h)
            hoped = -(0.5 * np.dot(Js, Js) + np.dot(step_h, gh))
            step = d * step_h
            xn = x + step
            e = np.empty((1, wide))
            _errors(kind, xn.reshape(1, 6), P, p, t, a, e)
            fn = e[0]
            times += 1
            far = _norm(step_h)
            if not np.all(np.isfinite(fn)):
                Delta = 0.25 * far
                continue
            costn = _cost(kind, fn, scale, square)
            gain = cost - costn
            if hoped > 0:
                ratio = gain / hoped
            elif hoped == 0 and gain == 0:
                ratio = 1.0
            else:
                ratio = 0.0
            new = Delta
            if ratio < 0.25:
                new = 0.25 * far
            elif ratio > 0.75 and far > 0.95 * Delta:
                new = Delta * 2.0
            if (gain < 1e-8 * cost and ratio > 0.25) or _norm(step) < 1e-8 * (1e-8 + _norm(x)):
                done = True
                break
            alpha *= Delta / new
            Delta = new
        if gain > 0:
            x, f, cost = xn, fn, costn
            J = _slope(kind, x, nudge, P, p, t, a, wide)
            _weigh(kind, J, f, scale, square)
            g = np.dot(J, f)
    return x, cost


NUDGE = np.r_[np.zeros((1, 6)), np.eye(6)] * 1e-7


def body(P, p, t, sz, f, w, h, c, wide, scale, most):
    a = np.array([f, w / 2, h / 2, sz])
    P, p, t = (np.ascontiguousarray(v, float) for v in (P, p, t))
    return _seek(BODY, c, wide, scale, scale**2, most, NUDGE, P, p, t, a, 2 * len(P))


def face(P, p, f, w, h, S, nose, near, eye, side, D, sine, tilt, two, c, wide, most):
    a = np.array([f, w / 2, h / 2, S, nose, near, eye, side, D, sine, tilt, two], float)
    P, p, t = np.ascontiguousarray(P, float), np.ascontiguousarray(p, float), np.ones(len(P))
    size = 2 * len(P) + (nose > 0) + (eye != 0) + 3
    return _seek(FACE, c, wide, 1.0, 1.0, most, NUDGE, P, p, t, a, size)
