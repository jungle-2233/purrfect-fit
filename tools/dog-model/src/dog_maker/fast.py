"""3D를 만드는 계산 가운데 오래 걸리는 것만 numba로 다시 쓴 것.
numpy는 더하기 한 번, 곱하기 한 번마다 배열을 새로 만든다. numba는 점 하나의 계산을 끝까지 하고 다음 점으로 넘어가 몇 배 빠르다.

- 무엇을 계산하는지는 numpy로 쓴 함수를 읽으면 된다. 그 위에 @instead(빠른 것)를 붙여 두면 빠른 것이 대신 계산한다.
- 답은 끝자리까지 같다. 더하고 곱하는 차례를 numpy와 똑같이 썼기 때문이다. tests/test_fast.py가 둘을 견준다.
- numpy 함수를 고치면 빠른 것도 같이 고친다. 어려우면 @instead를 떼면 된다. 느려질 뿐 답은 같다.
- 환경 변수 DOG_FAST=0이면 모두 numpy로 계산한다."""

import functools
import os

import numba
import numpy as np
from scipy.ndimage import map_coordinates

from . import fast_gpu, on_gpu

ON = os.environ.get("DOG_FAST") != "0"
PAIRS = {}  # 이름 → (빠른 것, numpy로 쓴 것)
THERE = {}  # 이름 → (GPU에서 빠른 것, numpy로 쓴 것)

# 파이썬을 붙잡지 않아 다른 스레드가 함께 돌고, 기계어로 바꾼 것을 파일에 적어 둬 다음에 켤 때 다시 쓴다.
# 답이 달라질 수 있는 fastmath는 쓰지 않는다
kernel = numba.njit(nogil=True, cache=True, error_model="numpy")


def instead(quick, there=None):
    """아래 함수 대신 quick이 계산한다. quick은 다루지 못하는 모양의 값이 오면 None을 주고, 그러면 아래 함수가 계산한다.
    there: GPU에서 하는 중일 때(on_gpu.run) quick 대신 계산하는 것(fast_gpu.py)"""

    def put(plain):
        if quick:
            PAIRS[plain.__name__] = quick, plain
        if there:
            THERE[plain.__name__] = there, plain
        if not ON:
            return plain

        @functools.wraps(plain)
        def either(*args, **more):
            fast = there if on_gpu.on() else quick
            answer = fast and fast(*args, **more)
            return plain(*args, **more) if answer is None else answer

        return either

    return put


def is_real(a):
    """소수(float32, float64) 배열인지"""
    return isinstance(a, np.ndarray) and a.ndim > 0 and a.dtype.char in "fd"


def is_plain(*arrays):
    """메모리에 한 줄로 이어진 소수 배열들인지"""
    return all(is_real(a) and a.flags.c_contiguous for a in arrays)


def is_points(p):
    """점 (..., 3)의 float32 배열인지"""
    return is_plain(p) and p.ndim > 1 and p.shape[-1] == 3 and p.dtype == np.float32


def is_number(*values):
    """배열의 정밀도를 바꾸지 않는 파이썬 숫자들인지"""
    return all(type(v) in (float, int) for v in values)


# ── 거리 함수(shape.py)


@kernel
def _length(v, out):
    if v.itemsize == 4:
        for i in range(len(v)):
            x, y, z = v[i, 0], v[i, 1], v[i, 2]
            out[i] = np.sqrt(x * x + y * y + z * z)
    else:
        for i in range(len(v)):
            x, y, z = v[i, 0], v[i, 1], v[i, 2]
            out[i] = np.sqrt(x * x + z * z + y * y)


def length(v):
    if not is_plain(v) or v.shape[-1] != 3:
        return None
    out = np.empty(v.shape[:-1], v.dtype)
    _length(v.reshape(-1, 3), out.reshape(-1))
    return out


@kernel
def _nrm(v, far, tiny, out):
    for i in range(len(v)):
        s = max(far[i], tiny)
        for k in range(3):
            out[i, k] = v[i, k] / s


def nrm(v):
    far = length(v)
    if far is None:
        return None
    out = np.empty(v.shape, v.dtype)
    _nrm(v.reshape(-1, 3), far.reshape(-1), v.dtype.type(1e-9), out.reshape(-1, 3))
    return out


@kernel
def _step(x, a, wide, zero, one, two, three, out):
    for i in range(len(x)):
        t = (x[i] - a) / wide
        t = zero if t < zero else (one if t > one else t)
        out[i] = t * t * (three - two * t)


def step(a, b, x):
    if not is_real(x) or not is_number(a, b):
        return None
    x = np.ascontiguousarray(x)
    out, T = np.empty(x.shape, x.dtype), x.dtype.type
    _step(x.reshape(-1), T(a), T(b - a), T(0), T(1), T(2), T(3), out.reshape(-1))
    return out


@kernel
def _smin(a, b, k, zero, quarter, out):
    for i in range(len(a)):
        x, y = a[i], b[i]
        h = k - abs(x - y)
        h = (h if h > zero else zero) / k
        out[i] = (x if x < y else y) - h * h * k * quarter


def smin(a, b, k):
    if not is_plain(a, b) or a.shape != b.shape:
        return None
    T = np.result_type(a, b).type
    if not is_number(k) and type(k) is not T:
        return None
    out = np.empty(a.shape, T)
    _smin(a.reshape(-1), b.reshape(-1), T(k), T(0), T(0.25), out.reshape(-1))
    return out


ROW = 512  # x, y, z를 이만큼씩 따로 떼어 계산한다. 그래야 여러 점을 한 번에 계산하는 명령(SIMD)이 쓰인다


@kernel
def _minus(p, v, out):
    for i in range(len(p)):
        for k in range(3):
            out[i, k] = p[i, k] - v[k]


def minus(p, v):
    out = np.empty(p.shape, np.float32)
    _minus(p.reshape(-1, 3), v, out.reshape(-1, 3))
    return out


@kernel
def _ell(p, c, r, s, one, tiny, out):
    row = np.empty((3, ROW), np.float32)
    for start in range(0, len(p), ROW):
        n = min(ROW, len(p) - start)
        for i in range(n):
            for k in range(3):
                row[k, i] = p[start + i, k] - c[k]
        to = out[start : start + n]
        for i in range(n):
            x, y, z = row[0, i] / r[0], row[1, i] / r[1], row[2, i] / r[2]
            a = np.sqrt(x * x + y * y + z * z)
            x, y, z = row[0, i] / s[0], row[1, i] / s[1], row[2, i] / s[2]
            b = np.sqrt(x * x + y * y + z * z)
            to[i] = (a - one) * a / (b if b > tiny else tiny)


def ell(p, c, r, rot=None):
    if not is_points(p):
        return None
    c, r = np.array(c, np.float32), np.array(r, np.float32)
    out = np.empty(p.shape[:-1], np.float32)
    if rot is not None:
        p, c = minus(p, c) @ rot.astype(np.float32), np.zeros(3, np.float32)
    _ell(p.reshape(-1, 3), c, r, r * r, np.float32(1), np.float32(1e-6), out.reshape(-1))
    return out


@kernel
def _cone(p, along, a, ab, long, ra, grow, zero, one, out):
    row = np.empty((3, ROW), np.float32)
    for start in range(0, len(p), ROW):
        n = min(ROW, len(p) - start)
        for i in range(n):
            for k in range(3):
                row[k, i] = p[start + i, k] - a[k]
        to, y = out[start : start + n], along[start : start + n]
        for i in range(n):
            t = y[i] / long
            t = zero if t < zero else (one if t > one else t)
            u, v, w = row[0, i] - t * ab[0], row[1, i] - t * ab[1], row[2, i] - t * ab[2]
            to[i] = np.sqrt(u * u + v * v + w * w) - (ra + grow * t)


def cone(p, a, b, ra, rb):
    kinds = {type(ra), type(rb)}
    if not is_points(p) or not kinds <= {float, int, np.float64}:
        return None
    T = np.float64 if np.float64 in kinds else np.float32
    a, b = np.array(a, np.float32), np.array(b, np.float32)
    ab, out = b - a, np.empty(p.shape[:-1], T)
    along = (minus(p, a) @ ab).reshape(-1)
    zero, one = np.float32(0), np.float32(1)
    _cone(p.reshape(-1, 3), along, a, ab, ab @ ab, T(ra), T(rb - ra), zero, one, out.reshape(-1))
    return out


@kernel
def _rcone(p, along, a, ab, L, A, turn, r, ra, rb, out):
    row = np.empty((3, ROW), np.float32)
    for start in range(0, len(p), ROW):
        n = min(ROW, len(p) - start)
        for i in range(n):
            for k in range(3):
                row[k, i] = p[start + i, k] - a[k]
        to, line = out[start : start + n], along[start : start + n]
        for i in range(n):
            y = line[i]
            z = y - L
            u, v, w = (
                row[0, i] * L - ab[0] * y,
                row[1, i] * L - ab[1] * y,
                row[2, i] * L - ab[2] * y,
            )
            x2 = u * u + v * v + w * w
            k = turn * np.float64(x2)
            near = np.sqrt(x2 + y * y * L) / L - ra
            side = (np.sqrt(x2 * A / L) + y * r) / L - ra
            far = np.sqrt(x2 + z * z * L) / L - rb
            o = near if np.float64(abs(y) * A * y * L) < k else side
            to[i] = far if np.float64(abs(z) * A * z * L) > k else o


def rcone(p, a, b, ra, rb):
    if not is_points(p) or not is_number(ra, rb):
        return None
    a, b = np.array(a, np.float32), np.array(b, np.float32)
    ab, out, T = b - a, np.empty(p.shape[:-1], np.float32), np.float32
    L, r = float(ab @ ab), ra - rb
    turn = float(np.sign(r) * r * r)
    along = (minus(p, a) @ ab).reshape(-1)
    many = p.reshape(-1, 3), along, a, ab, T(L), T(L - r * r), turn, T(r), T(ra), T(rb)
    _rcone(*many, out.reshape(-1))
    return out


@kernel
def _leaf_along(a, L, one, tenth, pi, early, t, slim, turn):
    zero = one - one
    for i in range(len(a)):
        x = a[i] / L
        y = -a[i] / L
        t[i] = zero if x < zero else (one if x > one else x)
        slim[i] = one - tenth * (zero if y < zero else (one if y > one else y))
        x = t[i] + early
        turn[i] = pi * (zero if x < zero else (one if x > one else x))


@kernel
def _leaf(a, b, c, t, slim, power, wave, L, low, width, thick, cup, out, pinch, k, far):
    zero, one, two, three = k[0], k[1], k[2], k[3]
    for i in range(len(a)):
        w = width * power[i] * slim[i]
        x = b[i] - out * wave[i] * w
        if pinch != zero:
            s = (a[i] / L - k[4]) / k[5]
            s = zero if s < zero else (one if s > one else s)
            v = (x / max(w, k[6]) - zero) / k[7]
            v = zero if v < zero else (one if v > one else v)
            w = w * (one - pinch * (s * s * (three - two * s)) * (v * v * (three - two * v)))
        r = x / max(w, k[6])
        r = -k[8] if r < -k[8] else (k[8] if r > k[8] else r)
        z = c[i] + (cup * (one - k[9] * t[i]) * np.sqrt(w / width)) * (one - r * r)
        z = z - k[10] * t[i] * t[i]
        e = max(abs(x) - w, zero)
        o = max(max(a[i] - L, -a[i] - low), zero)
        edge = thick * (k[11] + k[12] * (one - min(abs(r), one))) * (one - k[13] * t[i])
        far[i] = (np.sqrt(e * e + o * o + z * z) - edge) * k[14]


def leaf(a, b, c, L, width, thick, cup, out, blunt, pinch):
    if not is_plain(a, b, c) or not a.dtype == b.dtype == c.dtype or type(L) is not np.float32:
        return None
    if not is_number(width, thick, cup, out, blunt, pinch):
        return None
    T, line = a.dtype.type, [v.reshape(-1) for v in (a, b, c)]
    t, slim, turn, far = (np.empty(a.size, T) for _ in range(4))
    _leaf_along(line[0], T(L), T(1), T(0.10), T(np.pi), T(0.12), t, slim, turn)
    # 지수와 sin은 numpy가 끝자리까지 같은 답을 내도록 numpy로 계산한다
    power, wave = (1 - t**1.7) ** blunt, np.sin(turn)
    k = (0, 1, 2, 3, 0.34, -0.20 - 0.34, 0.002, 0.3, 1.15, 0.72, 0.0025, 0.60, 0.40, 0.35, 0.75)
    size = (T(L), T(0.20 * L), T(width), T(thick), T(cup), T(out), T(pinch))
    _leaf(*line, t, slim, power, wave, *size, np.array(k, T), far)
    return far.reshape(a.shape)


# ── 격자


@kernel
def _between(d, i, t, one, out):
    """d: (앞, 칸, 뒤). 가운데 축을 섞는다"""
    for x in range(len(d)):
        for y in range(len(i)):
            a, b, u, v = d[x, i[y]], d[x, i[y] + 1], one - t[y], t[y]
            for z in range(d.shape[2]):
                out[x, y, z] = a[z] * u + b[z] * v


def _quick_between(d, i, t, axis):
    if not is_plain(d, t) or d.dtype != t.dtype:
        return None
    size = d.shape[:axis] + (len(i),) + d.shape[axis + 1 :]
    out, shape = np.empty(size, d.dtype), (int(np.prod(d.shape[:axis])), -1)
    to = out.reshape(shape[0], len(i), int(np.prod(d.shape[axis + 1 :])))
    _between(d.reshape(shape[0], d.shape[axis], to.shape[2]), i, t, d.dtype.type(1), to)
    return out


@instead(_quick_between)
def between(d, i, t, axis):
    """격자 d에서 axis 쪽으로 이웃한 두 칸(i번과 그다음)을 섞는다. t: 다음 칸을 섞는 정도(0~1)"""
    t = t.reshape([-1 if k == axis else 1 for k in range(d.ndim)])
    return np.take(d, i, axis) * (1 - t) + np.take(d, i + 1, axis) * t


@kernel
def _within(d, limit, out):
    """out이 모자라면 있는 만큼만 적는다 → 모두 몇 칸인지"""
    n = 0
    for x in range(d.shape[0]):
        for y in range(d.shape[1]):
            for z in range(d.shape[2]):
                if abs(d[x, y, z]) < limit:
                    if n < len(out):
                        out[n, 0], out[n, 1], out[n, 2] = x, y, z
                    n += 1
    return n


def _quick_within(d, limit):
    if not is_plain(d) or d.ndim != 3:
        return None
    limit = d.dtype.type(limit)
    out = np.empty((d.size // 8, 3), np.int64)  # 겉면 가까운 칸은 많아야 이만큼이다
    n = _within(d, limit, out)
    if n > len(out):
        out = np.empty((n, 3), np.int64)
        _within(d, limit, out)
    return out[:n]


@instead(_quick_within)
def within(d, limit):
    """격자 d에서 크기가 limit보다 작은 칸들의 번호(x, y, z)"""
    return np.stack(np.nonzero(np.abs(d) < limit), -1)


@kernel
def _lookup(d, at, out):
    a, b, c = d.shape
    for n in range(len(at)):
        x = min(max(np.float64(at[n, 0]), 0.0), a - 1.0)
        y = min(max(np.float64(at[n, 1]), 0.0), b - 1.0)
        z = min(max(np.float64(at[n, 2]), 0.0), c - 1.0)
        i, j, k = int(x), int(y), int(z)
        u, v, w = x - i, y - j, z - k
        i2, j2, k2 = min(i + 1, a - 1), min(j + 1, b - 1), min(k + 1, c - 1)
        t = d[i, j, k] * (1 - u) * (1 - v) * (1 - w)
        t += d[i, j, k2] * (1 - u) * (1 - v) * w
        t += d[i, j2, k] * (1 - u) * v * (1 - w)
        t += d[i, j2, k2] * (1 - u) * v * w
        t += d[i2, j, k] * u * (1 - v) * (1 - w)
        t += d[i2, j, k2] * u * (1 - v) * w
        t += d[i2, j2, k] * u * v * (1 - w)
        t += d[i2, j2, k2] * u * v * w
        out[n] = t


def _quick_lookup(d, at):
    if not is_plain(d) or d.ndim != 3 or not is_points(at):
        return None
    out = np.empty(len(at), d.dtype)
    _lookup(d, at, out)
    return out


@instead(_quick_lookup, fast_gpu.lookup)
def lookup(d, at):
    """격자 d의 값을 칸 사이의 자리 at (점, 3)에서 읽는다. 둘레 여덟 칸을 섞고, 격자 밖은 가장자리 값이다"""
    return map_coordinates(d, at.T, order=1, mode="nearest")


@kernel
def _through(flat, size, x, y, z, go, wide, out):
    a, b, c = size
    for n in range(len(x)):
        total = np.float32(0)
        for k in range(len(wide)):
            i = min(max(int(np.int32(x[n] + go[k, 0])), 0), a - 1)
            j = min(max(int(np.int32(y[n] + go[k, 1])), 0), b - 1)
            m = min(max(int(np.int32(z[n] + go[k, 2])), 0), c - 1)
            total += flat[(i * b + j) * c + m] * wide[k]
        out[n] = total


def _quick_through(grid, at, go, wide):
    if not is_plain(grid, *at, go, wide) or grid.ndim != 3 or grid.dtype != np.float32:
        return None
    out = np.empty(at[0].shape, np.float32)
    _through(grid.reshape(-1), grid.shape, *(v.reshape(-1) for v in at), go, wide, out.reshape(-1))
    return out


@instead(_quick_through, fast_gpu.through)
def through(grid, at, go, wide):
    """자리마다 go만큼씩 나아가며 그 칸의 grid 값에 wide를 곱해 모두 더한다. 격자 밖은 가장자리 칸으로 본다.
    at: 자리의 x, y, z(칸), go: (걸음, 3), wide: 걸음마다의 폭. 모두 float32"""
    total, flat = np.zeros(at[0].shape, np.float32, like=at[0]), grid.ravel()
    for far, w in zip(go, wide):
        cell = 0
        for v, x, n in zip(at, far, grid.shape):
            cell = cell * n + np.clip((v + x).astype(np.int32), 0, n - 1)
        total += flat[cell] * w
    return total


# ── 가까운 것끼리 섞기


@kernel
def _blend(value, near, share, out):
    for a in range(len(near)):
        for c in range(value.shape[1]):
            out[a, c] = value[near[a, 0], c] * share[a, 0]
        for b in range(1, near.shape[1]):
            j, w = near[a, b], share[a, b]
            for c in range(value.shape[1]):
                out[a, c] += value[j, c] * w


def _quick_blend(value, near, share):
    if not is_plain(value, share) or value.ndim != 2 or not near.shape[1]:
        return None
    out = np.empty((len(near), value.shape[1]), np.result_type(value, share))
    _blend(value, np.ascontiguousarray(near), share, out)
    return out


@instead(_quick_blend)
def blend(value, near, share):
    """자리마다 near번 값들에 share를 곱해 더한다. value: (수, 색), near와 share: (자리, 가까운 것)"""
    return (value[near] * share[..., None]).sum(1)


@kernel
def _mean_of(value, near, count, out):
    for a in range(len(near)):
        for c in range(value.shape[1]):
            out[a, c] = value[near[a, 0], c]
        for b in range(1, near.shape[1]):
            for c in range(value.shape[1]):
                out[a, c] += value[near[a, b], c]
        for c in range(value.shape[1]):
            out[a, c] /= count


def _quick_mean_of(value, near):
    if not is_plain(value) or value.ndim != 2 or not near.shape[1]:
        return None
    out = np.empty((len(near), value.shape[1]), value.dtype)
    _mean_of(value, np.ascontiguousarray(near), value.dtype.type(near.shape[1]), out)
    return out


@instead(_quick_mean_of)
def mean_of(value, near):
    """자리마다 near번 값들의 평균. value: (수, 색), near: (자리, 가까운 것)"""
    return value[near].mean(1)


@kernel
def _pull(pos, root, to, w, rest, out):
    for a in range(len(pos)):
        c = to[a]
        for k in range(3):
            go = (root[c, k] - root[a, k]) * rest
            for b in range(pos.shape[1]):
                p = pos[a, b, k]
                out[a, b, k] = p + (pos[c, b, k] + go - p) * w[a, b]


def _quick_pull(pos, root, to, w, keep):
    if not is_plain(pos, root, w) or not is_number(keep):
        return None
    out = np.empty(pos.shape, np.result_type(pos, root, w))
    _pull(pos, root, to, w, root.dtype.type(1 - keep), out)
    return out


@instead(_quick_pull)
def pull(pos, root, to, w, keep):
    """털 pos (올, 점, 3)를 to번 털 쪽으로 w만큼 당긴다. keep: 끝에서 남는 굵기"""
    tgt = pos[to] + (root[to] - root)[:, None] * (1 - keep)
    return pos + (tgt - pos) * w[..., None]


@kernel
def _best(score, top, out):
    for i in range(1, len(score)):
        for j in range(score.shape[1]):
            if score[i, j] > top[j]:
                top[j], out[j] = score[i, j], i


def _quick_best(score):
    if not is_plain(score) or score.ndim != 2:
        return None
    out = np.zeros(score.shape[1], np.int64)
    _best(score, score[0].copy(), out)
    return out


@instead(_quick_best)
def best(score):
    """세로줄마다 가장 큰 값이 몇 번째 줄에 있는지"""
    return score.argmax(0)


# ── 사진


@kernel
def _pick(table, a, out):
    for i in range(len(a)):
        out[i] = table[a[i]]


def _quick_pick(table, a):
    if a.dtype != np.uint8:
        return None
    a = np.ascontiguousarray(a)
    out = np.empty(a.shape, table.dtype)
    _pick(table, a.reshape(-1), out.reshape(-1))
    return out


@instead(_quick_pick)
def pick(table, a):
    """0~255마다의 값을 적은 표(table)에서 찾는다"""
    return table[a]


@kernel
def _mean_lit(a, light, value):
    r = g = b = 0.0
    n = 0
    for y in range(a.shape[0]):
        for x in range(a.shape[1]):
            top = light[max(a[y, x, 0], a[y, x, 1], a[y, x, 2])]
            if 0.004 < top < 0.97:
                r += value[a[y, x, 0]]
                g += value[a[y, x, 1]]
                b += value[a[y, x, 2]]
                n += 1
    return r, g, b, n


def _quick_mean_lit(a, light, value):
    if a.dtype != np.uint8 or a.shape[2] != 3 or not a.flags.c_contiguous:
        return None
    *total, n = _mean_lit(a, light, value)
    return np.array(total) / max(n, 1), n


@instead(_quick_mean_lit)
def mean_lit(a, light, value):
    """사진 a에서 너무 어둡지도 밝지도 않은 칸의 (value의 색마다 평균, 칸 수). light와 value: 0~255마다의 값을 적은 표"""
    top = light[a.max(2)]
    p = a[(top > 0.004) & (top < 0.97)]
    return value[p].sum(0) / max(len(p), 1), len(p)


@kernel
def _paint_out(pixels, mask, value):
    for y in range(mask.shape[0]):
        for x in range(mask.shape[1]):
            if not mask[y, x]:
                pixels[y, x] = value


def _quick_paint_out(pixels, mask, value):
    if pixels.ndim != 3 or not pixels.flags.c_contiguous or mask.dtype != bool:
        return None
    _paint_out(pixels, np.ascontiguousarray(mask), pixels.dtype.type(value))
    return pixels


@instead(_quick_paint_out)
def paint_out(pixels, mask, value):
    """mask 밖의 칸을 모두 value로 칠한다. pixels를 바로 바꾸고 돌려준다"""
    pixels[~mask] = value
    return pixels


# ── 카메라(cam.py)


@kernel
def _middle(c, sure, mask, at, side, out):
    for n in range(len(at)):
        y0, x0 = at[n, 0] * side, at[n, 1] * side
        for use in (sure, mask):  # 안쪽 점이 적은 칸은 강아지인 점을 다 본다
            many = np.zeros((3, 256), np.int64)
            count = 0
            for y in range(y0, min(y0 + side, c.shape[0])):
                for x in range(x0, min(x0 + side, c.shape[1])):
                    if use[y, x]:
                        count += 1
                        for k in range(3):
                            many[k, c[y, x, k]] += 1
            if count > 30:
                break
        for k in range(3):
            total, low, high = 0, -1, -1
            for v in range(256):
                total += many[k, v]
                if low < 0 and total > (count - 1) // 2:
                    low = v
                if total > count // 2:
                    high = v
                    break
            out[n, k] = (low + high) / 2 if count else np.nan


def _quick_middle(c, sure, mask, at, side):
    if c.dtype != np.uint8 or c.ndim != 3 or not len(at):
        return None
    out = np.empty((len(at), 3))
    _middle(c, sure, mask, at, side, out)
    return out


@instead(_quick_middle)
def middle(c, sure, mask, at, side):
    """사진 c를 한 변이 side인 칸으로 나눠, 칸 at(줄, 칸 번호)마다 sure인 점들의 가운데 색. 30개가 안 되면 mask인 점들로 본다"""
    out = []
    for y, x in at * side:
        part = slice(y, y + side), slice(x, x + side)
        use = sure[part] if sure[part].sum() > 30 else mask[part]
        out.append(np.median(c[part][use], 0))
    return np.array(out)


@kernel
def _turns(v, a, s, c, out):
    for i in range(len(v)):
        far, si, co = max(a[i], 1e-12), s[i], c[i]
        x, y, z = v[i, 0] / far, v[i, 1] / far, v[i, 2] / far
        k = 1 - co
        out[i, 0] = co + x * x * k, x * y * k - z * si, x * z * k + y * si
        out[i, 1] = y * x * k + z * si, co + y * y * k, y * z * k - x * si
        out[i, 2] = z * x * k - y * si, z * y * k + x * si, co + z * z * k


def turns(v):
    if v.dtype != np.float64 or v.ndim != 2:
        return None
    a, out = np.sqrt((v * v).sum(1)), np.empty((len(v), 3, 3))
    _turns(np.ascontiguousarray(v), a, np.sin(a), np.cos(a), out)
    return out


# ── 화면에 선 자리(stand.py)


@kernel
def _bend(a, b, x):
    t = (x - a) / (b - a)
    t = 0.0 if t < 0.0 else (1.0 if t > 1.0 else t)
    return t * t * (3.0 - 2.0 * t)


@kernel
def _settle(p, g, n, stretch, legs, big, back, up, out):
    for i in range(len(p)):
        x, y, z = np.float64(p[i, 0]), np.float64(p[i, 2]), -np.float64(p[i, 1])
        ax = abs(x)
        head = _bend(0.18, 0.21, z + (y - 0.25) * 0.5)
        leg = 1 - _bend(0.12, 0.17, y)
        trunk = (1 - _bend(0.295, 0.325, y)) * (1 - head)
        X = x + g * (x * (1 - leg) * trunk + np.sign(x) * 0.043 * _bend(0.0, 0.02, ax) * leg)
        yy = min(max(y, 0.15), 0.285)
        Y = y + g * (yy + (0.285 - yy) * head - 0.15)
        Z = z + stretch * (_bend(-0.085, 0.07, z) - 0.5)
        dy, dz = y - 0.245, z - 0.115
        t = (dy * 0.7754 + dz * 0.6314) / 0.09027
        v = dz * 0.7754 - dy * 0.6314 - 0.004
        w = _bend(0.3, 0.72, t) * (1 - _bend(0.9, 1.25, t)) * (1 - _bend(0.046, 0.056, ax)) * n
        X, Y, Z = X + w * x, Y - w * v * 0.6314, Z + w * v * 0.7754
        Y = Y + legs * 0.125 * _bend(0.005, 0.16, y)
        ear = _bend(0.046, 0.056, ax) * _bend(0.262, 0.285, y) * _bend(0.142, 0.155, z)
        high = max(_bend(0.25, 1.0, t), ear)
        Y, Z = Y + high * back, Z + high * up
        h = max(_bend(0.85, 1.2, t), ear) * big
        out[i, 0], out[i, 1] = X + h * x, -(Z + h * (z - 0.165))
        out[i, 2] = Y + h * (y - 0.315)


def settle(p, *how):
    if not is_plain(p) or p.ndim != 2:
        return None
    out = np.empty(p.shape)
    _settle(p, *(float(v) for v in how), out)
    return out
