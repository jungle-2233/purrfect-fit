"""GPU에서 수천 번 부르는 작은 계산들을 torch로 짧게 다시 쓴 것. fast.py의 GPU판이다.
GPU는 털 7만 올을 한 번 더하는 것보다, 더하라고 시키는 데 더 오래 걸린다. 그래서 시키는 횟수를 줄인다: 거리를 재는 여덟 줄이 세 줄이 된다.

- shape.py와 fast.py의 numpy 함수 위에 @instead(빠른 것, GPU에서 빠른 것)로 붙인다. 식은 numpy 함수를 읽으면 된다.
- 다루지 못하는 모양의 값이 오면 None을 준다. 그러면 numpy로 쓴 식을 on_gpu.py가 한 줄씩 한다.
- 더하는 차례가 달라 답의 끝자리는 numpy와 다르다. tests/test_on_gpu.py가 둘을 견준다."""

import torch
from torch.linalg import vector_norm

from .on_gpu import G, constant


def _is_float(*arrays):
    """모두 GPU에 있는 같은 정밀도의 소수 배열인지"""
    kind = arrays[0].t.dtype if isinstance(arrays[0], G) else None
    return kind in (torch.float32, torch.float64) and all(
        isinstance(a, G) and a.t.dtype == kind for a in arrays
    )


def _is_points(p):
    return _is_float(p) and p.t.ndim == 2 and p.t.shape[1] == 3


def _is_number(*values):
    return all(type(v) in (float, int) for v in values)


def length(v):
    return G(vector_norm(v.t, dim=-1)) if _is_float(v) else None


def nrm(v):
    return G(torch.nn.functional.normalize(v.t, dim=-1, eps=1e-9)) if _is_float(v) else None


def step(a, b, x):
    if not (_is_float(x) and _is_number(a, b)):
        return None
    t = torch.sub(x.t, a).mul_(1 / (b - a)).clamp_(0, 1)
    return G(torch.rsub(t, 3, alpha=2).mul_(t).mul_(t))


def smin(a, b, k):
    if not (_is_float(a, b) and _is_number(k)):
        return None
    a, b = a.t, b.t
    near = torch.rsub(torch.sub(a, b).abs_(), k).clamp_(min=0)
    return G(torch.minimum(a, b).addcmul_(near, near, value=-0.25 / k))


def smax(a, b, k):
    if not (_is_float(a, b) and _is_number(k)):
        return None
    a, b = a.t, b.t
    near = torch.rsub(torch.sub(a, b).abs_(), k).clamp_(min=0)
    return G(torch.maximum(a, b).addcmul_(near, near, value=0.25 / k))


def ell(p, c, r, rot=None):
    if not _is_points(p):
        return None
    kind = p.t.dtype
    q = p.t - constant(c, kind)
    if rot is not None:
        q = q @ constant(rot, kind)
    a = vector_norm(q / constant(r, kind), dim=1)
    b = vector_norm(q.div_(constant(tuple(x * x for x in r), kind)), dim=1).clamp_(min=1e-6)
    return G((a - 1).mul_(a).div_(b))


def _along(p, a, b):
    """점마다 a에서 떨어진 만큼과, 그것이 a에서 b로 가는 쪽으로 얼마인지. 그쪽(ab)과 그 길이의 제곱"""
    kind = p.t.dtype
    ab = tuple(float(y) - float(x) for x, y in zip(a, b))
    q, way = p.t - constant(a, kind), constant(ab, kind)
    return q, q @ way, way, sum(x * x for x in ab)


def cone(p, a, b, ra, rb):
    if not _is_points(p):
        return None
    q, t, ab, square = _along(p, a, b)
    t = t.div_(square).clamp_(0, 1)
    far = vector_norm(q.addcmul_(t[:, None], ab, value=-1), dim=1)
    return G(far.sub_(t, alpha=float(rb - ra)).sub_(float(ra)))


def rcone(p, a, b, ra, rb):
    if not _is_points(p):
        return None
    # 옆으로 떨어진 거리 x와, 두 공의 가운데를 잇는 줄을 따라 잰 자리 y로 본다
    q, y, ab, square = _along(p, a, b)
    long, r = square**0.5, float(ra - rb)
    if abs(r) >= long:
        return None  # 한 공이 다른 공 안에 있다
    y = y.div_(long)
    x = vector_norm(q.addcmul_(y[:, None], ab, value=-1 / long), dim=1)
    slant = (square - r * r) ** 0.5
    side = (x * (slant / long)).add_(y, alpha=r / long).sub_(float(ra))
    # 옆면에 수직으로 내린 자리가 a의 공과 b의 공 사이에 있는지
    at = torch.mul(y, slant).sub_(x, alpha=r)
    start, end = torch.hypot(x, y).sub_(float(ra)), torch.hypot(x, y - long).sub_(float(rb))
    return G(torch.where(at < 0, start, torch.where(at > slant * long, end, side)))


def lookup(d, at):
    if not (_is_float(d) and _is_points(at)):
        return None
    d, size = d.t, d.t.shape
    last = tuple(n - 1 for n in size)
    none, most = constant((0, 0, 0), torch.float64), constant(last, torch.float64)
    at = torch.clamp(at.t.double(), none, most)
    low = at.long()
    share = at.sub_(low).to(d.dtype).unbind(1)
    # 앞칸과 뒤칸(2)의 번호를 축마다 구해 더하면 둘레 여덟 칸(2, 2, 2)의 번호가 된다
    both = torch.stack((low, torch.minimum(low + 1, constant(last, torch.int64))))
    i, j, k = both.mul_(constant((size[1] * size[2], size[2], 1), torch.int64)).unbind(2)
    value = torch.take(d, i[:, None, None] + j[:, None] + k)
    for one in share:
        value = torch.lerp(*value.unbind(0), one)
    return G(value)


def through(grid, at, go, wide):
    if not _is_float(grid, *at) or grid.t.dtype != torch.float32:
        return None
    cell = None
    for v, far, n in zip(at, go.T, grid.t.shape):
        one = (v.t[..., None] + constant(far, torch.float32)).long().clamp_(0, n - 1)
        cell = one if cell is None else cell.mul_(n).add_(one)
    return G(torch.take(grid.t, cell) @ constant(wide, torch.float32))


def waves(p, some):
    way = constant([one * 6.283 / long for one, long, _ in some], torch.float64).T
    at = (p.t.double() @ way).add_(constant([start for *_, start in some], torch.float64))
    return G(at.sin_().sum(1).float())
