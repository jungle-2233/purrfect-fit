"""scipy.ndimage와 똑같이 쓴다. 자주 부르는 다섯(뭉개기, 깎기, 깎았다 불리기, 구멍 메우기, 바깥까지의 거리)만 numba로 더 빨리 하고, 나머지는 scipy 것을 그대로 준다.
다섯도 흔한 부름만 빠르게 한다. 모르는 값이 오면 scipy가 한다. 답은 scipy와 끝자리까지 같다(tests/test_fast.py)"""

import numpy as np
from scipy import ndimage as nd

from . import on_gpu
from .fast import instead, is_plain, kernel

ROW = 256  # 이만큼씩 나눠 계산한다


def __getattr__(name):
    return getattr(nd, name)


@kernel
def _mirror(i, n):
    """0~n 밖의 칸을 안으로 접는다: (d c b a | a b c d | d c b a)"""
    i %= 2 * n
    return i if i < n else 2 * n - 1 - i


@kernel
def _blur_last(a, w, out):
    """마지막 축으로 뭉갠다. a: (줄, 칸), w: 가운데부터의 거리마다의 무게"""
    r, n = len(w) - 1, a.shape[1]
    line, total = np.empty(n + 2 * r), np.empty(ROW)
    for x in range(len(a)):
        for i in range(-r, n + r):
            line[i + r] = a[x, _mirror(i, n)]
        for start in range(0, n, ROW):
            m = min(ROW, n - start)
            here = line[start:]
            for i in range(m):
                total[i] = here[i + r] * w[0]
            for j in range(r, 0, -1):
                before, after = here[r - j : r - j + m], here[r + j : r + j + m]
                for i in range(m):
                    total[i] += (before[i] + after[i]) * w[j]
            for i in range(m):
                out[x, start + i] = total[i]


@kernel
def _blur_middle(a, w, out):
    """가운데 축으로 뭉갠다. a: (앞, 칸, 뒤)"""
    r, n = len(w) - 1, a.shape[1]
    total = np.empty(ROW)
    for x in range(len(a)):
        for i in range(n):
            for start in range(0, a.shape[2], ROW):
                m = min(ROW, a.shape[2] - start)
                here = a[x, i, start : start + m]
                for c in range(m):
                    total[c] = np.float64(here[c]) * w[0]
                for j in range(r, 0, -1):
                    before = a[x, _mirror(i - j, n), start : start + m]
                    after = a[x, _mirror(i + j, n), start : start + m]
                    for c in range(m):
                        total[c] += (np.float64(before[c]) + np.float64(after[c])) * w[j]
                for c in range(m):
                    out[x, i, start + c] = total[c]


def _quick_blur(a, sigma, *more, **how):
    if more or how or not is_plain(a) or not np.isscalar(sigma) or not sigma > 1e-15:
        return None
    r = int(4.0 * float(sigma) + 0.5)
    w = np.exp(-0.5 / (sigma * sigma) * np.arange(-r, r + 1) ** 2)
    w = (w / w.sum())[r:]
    for axis in range(a.ndim):
        out = np.empty(a.shape, a.dtype)
        if axis == a.ndim - 1:
            _blur_last(a.reshape(-1, a.shape[-1]), w, out.reshape(-1, a.shape[-1]))
        else:
            size = int(np.prod(a.shape[:axis])), a.shape[axis], int(np.prod(a.shape[axis + 1 :]))
            _blur_middle(a.reshape(size), w, out.reshape(size))
        a = out
    return a


@instead(_quick_blur)
def gaussian_filter(a, sigma, *more, **how):
    if isinstance(a, on_gpu.G):
        return on_gpu.blur(a, sigma)
    return nd.gaussian_filter(a, sigma, *more, **how)


def _times(a, more, how):
    """참거짓 그림을 몇 번 깎을지. 빠른 것이 모르는 부름이면 0"""
    if more or set(how) - {"iterations"} or a.dtype != bool or a.ndim != 2 or min(a.shape) < 3:
        return 0
    return how.get("iterations", 1)


@kernel
def _erode(a, times):
    h, w = a.shape
    for _ in range(times):
        out = np.zeros((h, w), np.uint8)
        for y in range(1, h - 1):
            for x in range(1, w - 1):
                side = a[y - 1, x] & a[y + 1, x] & a[y, x - 1] & a[y, x + 1]
                out[y, x] = a[y, x] & side
        a = out
    return a


@kernel
def _dilate(a, times):
    h, w = a.shape
    for _ in range(times):
        wide = np.zeros((h + 2, w + 2), np.uint8)  # 둘레에 빈 칸을 한 줄 두른다
        wide[1:-1, 1:-1] = a
        out = np.empty((h, w), np.uint8)
        for y in range(h):
            for x in range(w):
                side = wide[y, x + 1] | wide[y + 2, x + 1] | wide[y + 1, x] | wide[y + 1, x + 2]
                out[y, x] = wide[y + 1, x + 1] | side
        a = out
    return a


def _bytes(a):
    return np.ascontiguousarray(a).view(np.uint8)


def _quick_erosion(a, *more, **how):
    times = _times(a, more, how)
    return _erode(_bytes(a), times).view(bool) if times > 0 else None


@instead(_quick_erosion)
def binary_erosion(a, *more, **how):
    return nd.binary_erosion(a, *more, **how)


def _quick_opening(a, *more, **how):
    times = _times(a, more, how)
    return _dilate(_erode(_bytes(a), times), times).view(bool) if times > 0 else None


@instead(_quick_opening)
def binary_opening(a, *more, **how):
    return nd.binary_opening(a, *more, **how)


@kernel
def _fill(a):
    """그림 가장자리의 빈 칸에서 이어지는 빈 칸만 비우고, 나머지는 모두 채운다"""
    h, w = a.shape
    out = np.ones((h, w), np.uint8)
    todo, n = np.empty(h * w, np.int64), 0
    for y in range(h):
        for x in range(0, w, 1 if y in (0, h - 1) else w - 1):
            if not a[y, x]:
                out[y, x], todo[n] = 0, y * w + x
                n += 1
    while n:
        n -= 1
        y, x = todo[n] // w, todo[n] % w
        for v, u in ((y - 1, x), (y + 1, x), (y, x - 1), (y, x + 1)):
            if 0 <= v < h and 0 <= u < w and out[v, u] and not a[v, u]:
                out[v, u], todo[n] = 0, v * w + u
                n += 1
    return out


def _quick_fill(a, *more, **how):
    return _fill(_bytes(a)).view(bool) if _times(a, more, how) == 1 and not how else None


@instead(_quick_fill)
def binary_fill_holes(a, *more, **how):
    return nd.binary_fill_holes(a, *more, **how)


@kernel
def _far(a, out):
    """칸마다 가장 가까운 빈 칸까지의 거리. 세로로 잰 거리를 먼저 구하고, 가로로는 칸마다의 포물선 가운데 가장 낮은 것을 고른다"""
    h, w = a.shape
    far = np.int64(h + w)  # 세로줄에 빈 칸이 없다
    up = np.empty((h, w), np.int64)
    for x in range(w):
        up[0, x] = far if a[0, x] else 0
    for y in range(1, h):
        for x in range(w):
            up[y, x] = min(up[y - 1, x] + 1, far) if a[y, x] else 0
    for y in range(h - 2, -1, -1):
        for x in range(w):
            up[y, x] = min(up[y, x], up[y + 1, x] + 1)
    low = np.empty(w, np.int64)  # 가장 낮은 포물선들
    start = np.empty(w, np.int64)  # 그것이 가장 낮아지는 첫 칸
    for y in range(h):
        g, n = up[y], 0
        low[0] = start[0] = 0
        for x in range(1, w):
            while n >= 0:
                i, at = low[n], start[n]
                if (at - i) ** 2 + g[i] ** 2 <= (at - x) ** 2 + g[x] ** 2:
                    break
                n -= 1
            if n < 0:
                n = 0
                low[0] = x
            else:
                i = low[n]
                at = 1 + (x * x - i * i + g[x] ** 2 - g[i] ** 2) // (2 * (x - i))
                if at < w:
                    n += 1
                    low[n], start[n] = x, at
        for x in range(w - 1, -1, -1):
            i = low[n]
            out[y, x] = np.sqrt(np.float64((x - i) ** 2 + g[i] ** 2))
            if x == start[n]:
                n -= 1


def _quick_far(a, *more, **how):
    if _times(a, more, how) != 1 or how or a.all():
        return None
    out = np.empty(a.shape)
    _far(_bytes(a), out)
    return out


@instead(_quick_far)
def distance_transform_edt(a, *more, **how):
    return nd.distance_transform_edt(a, *more, **how)
