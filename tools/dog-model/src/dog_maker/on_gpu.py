"""numpy로 쓴 계산 몇 가지를 GPU에서 한다. 같은 계산식을 두 벌 쓰지 않으려고, 식은 그대로 두고 배열만 GPU에 있는 것(G)으로 바꿔 넣는다.

- 함수에 @run을 붙이면 그 안의 np.clip, np.stack, 더하기, 자리 고르기를 torch가 GPU에서 한다. 식과 차례는 numpy와 같다.
- 진짜 GPU 서버에서 하나씩 재어 CPU보다 훨씬 빠른 계산에만 붙였다. 작은 계산은 GPU에 시키고 받아 오는 시간이 더 길다.
- GPU가 없으면 붙이지 않은 것과 같다. 환경 변수 DOG_MATH=0이면 GPU가 있어도 CPU로 한다. torch면 CPU의 torch로 한다(시험용).
- 답의 끝자리는 CPU와 조금 다르다. 살의 모양(body.py)처럼 끝자리만 달라도 털의 자리가 모두 바뀌는 계산에는 붙이지 않는다.
- GPU의 메모리가 모자라면 그 계산만 CPU로 다시 한다."""

import functools
import logging
import operator
import os
import threading

import numpy as np
import torch
from dog_look.gpu import DEVICE

log = logging.getLogger(__name__)
WANT = os.environ.get("DOG_MATH")
ON = WANT == "torch" or (WANT != "0" and DEVICE.startswith("cuda"))
WHERE = torch.device(DEVICE)
IS_TRIAL = WHERE.type == "cpu"  # GPU 없이 시험하는 중(DOG_MATH=torch)

_T = {
    np.dtype(a): b
    for a, b in (
        (np.float32, torch.float32), (np.float64, torch.float64), (np.bool_, torch.bool),
        (np.int64, torch.int64), (np.int32, torch.int32), (np.uint8, torch.uint8),
        (np.int8, torch.int8), (np.int16, torch.int16), (np.uint16, torch.uint16),
        (np.uint32, torch.uint32), (np.float16, torch.float16),
    )
}  # fmt: skip
_N = {b: a for a, b in _T.items()}
FEW = 64  # 칸이 이보다 적은 배열은 상수(코 자리, 회전)로 보고 기억해 둔다
_small: dict = {}


def _send(a):
    """numpy 배열 → GPU. 작은 상수(코 자리, 회전 등)는 기억해 두고 다시 보내지 않는다"""
    a = np.asarray(a)
    if a.size <= FEW:
        key = a.dtype.char, a.shape, a.tobytes()
        t = _small.get(key)
        if t is None:
            if len(_small) > 20000:
                _small.clear()
            t = _small[key] = torch.from_numpy(np.array(a)).to(WHERE, non_blocking=True)
        return t
    if not a.flags.c_contiguous or not a.flags.writeable or any(s < 0 for s in a.strides):
        a = np.array(a, order="C")
    t = torch.from_numpy(a)
    if DEVICE == "cpu":
        return t.clone()
    # 고정된 메모리(pin_memory)에 옮겨 담은 뒤 보내야, GPU가 하던 일이 끝나기를 기다리지 않는다
    return t.pin_memory().to(WHERE, non_blocking=True)


def constant(values, kind):
    """작은 상수(숫자들의 tuple이나 배열)를 kind(torch의 정밀도)로 GPU에 둔 것. 기억해 두고 나눠 쓰니 고치면 안 된다"""
    if type(values) is not tuple:
        return _send(np.asarray(values, _N[kind]))
    t = _small.get((values, kind))
    if t is None:
        t = _small[values, kind] = _send(np.asarray(values, _N[kind]))
    return t


_here = threading.local()


def on():
    """지금 이 스레드가 @run이 붙은 계산을 GPU에서 하는 중인지"""
    return getattr(_here, "on", False)


def run(f):
    """f의 계산을 GPU에서 한다. f에 넣은 numpy 배열은 GPU로 보내고, 나온 답은 다시 numpy로 바꾼다"""
    if not ON:
        return f

    @functools.wraps(f)
    def there(*args):
        if on():
            return f(*args)
        _here.on = True
        try:
            return _back(f(*(_sent(a) for a in args)))
        except torch.OutOfMemoryError:
            log.warning("GPU의 메모리가 모자라 %s를 CPU로 계산합니다", f.__name__)
        except RuntimeError, TypeError:  # torch가 내는 오류. 느려져도 강아지는 만들어 준다
            if IS_TRIAL:
                raise
            log.exception("GPU에서 오류가 나 %s를 CPU로 계산합니다", f.__name__)
        finally:
            _here.on = False
        torch.cuda.empty_cache()
        return f(*args)

    return there


def to_gpu(a):
    """배열을 GPU로 보낸다. GPU에서 하는 중이 아니면 그대로 준다"""
    if not on() or isinstance(a, G):
        return a
    t = _send(a)
    return G(t.clone() if t.numel() <= FEW else t)  # 기억해 둔 상수를 고치지 않게


def to_cpu(a):
    return a.numpy() if isinstance(a, G) else a


def spread_to(x, m, dtype, like):
    """값 하나나 (m,) 배열을 (m,) 배열로. like가 있는 곳(GPU나 CPU)에 만든다"""
    if not isinstance(like, G):
        return np.broadcast_to(np.asarray(x, dtype), (m,)).copy()
    return G(torch.broadcast_to(to_gpu(x).t.to(_T[np.dtype(dtype)]), (m,)).clone())


def _sent(a):
    if isinstance(a, np.ndarray) and a.size > FEW and a.dtype in _T:
        return to_gpu(a)
    return {k: _sent(v) for k, v in a.items()} if type(a) is dict else a


def _back(a):
    if isinstance(a, dict):
        return {k: _back(v) for k, v in a.items()}
    if isinstance(a, (tuple, list)):
        return type(a)(_back(v) for v in a)
    return to_cpu(a)


def _weak(x):
    return type(x) in (int, float, bool)


def _dtype(x):
    return _N[x.t.dtype] if isinstance(x, G) else x if _weak(x) else np.asarray(x).dtype


def _one_value(x, kind):
    """숫자 하나를 GPU에 둔다. CPU에서 만들어 보내면(torch.tensor) 그때마다 GPU가 하던 일을 다 끝내기를 기다리게 되어, GPU에서 채운다"""
    key = kind.char, x, str(x)  # -0.0과 0.0은 같다고 나와서 글자로도 가른다
    t = _small.get(key)
    if t is None:
        if len(_small) > 20000:
            _small.clear()
        t = _small[key] = torch.full((), x, dtype=_T[kind], device=WHERE)
    return t


def _arg(x, dtype):
    """계산에 넣을 값. 숫자 하나는 숫자로, 배열은 dtype의 텐서로"""
    if isinstance(x, G):
        x = x.t
    elif _weak(x):
        return x
    elif isinstance(x, np.generic) or (isinstance(x, np.ndarray) and x.ndim == 0):
        return dtype.type(x).item() if dtype.kind != "b" else bool(x)
    else:
        x = _send(np.asarray(x))
    return x if x.dtype == _T[dtype] else x.to(_T[dtype])


def _both(op, floats=False):
    def f(a, b):
        if (x := _ready(a)) is not None and (y := _ready(b, x)) is not None:
            # 가장 흔한 것. 아래처럼 정밀도를 따지는 것이 계산을 시키는 것만큼 걸린다
            return op(x, y)
        kind = np.result_type(_dtype(a), _dtype(b))
        if floats and kind.kind != "f":
            kind = np.dtype(np.float64)
        x, y = _arg(a, kind), _arg(b, kind)
        if not torch.is_tensor(x):
            x = _one_value(x, kind)
        elif not torch.is_tensor(y) and op in _TENSORS:
            y = _one_value(y, kind)
        return op(x, y)

    def _ready(x, a=None):
        """바로 계산할 수 있는 값이면 그 값: 소수 배열 a. a가 있으면 정밀도가 같은 배열이나 숫자 하나"""
        if type(x) is G:
            t = x.t
            return t if (t.dtype == a.dtype if a is not None else t.is_floating_point()) else None
        return x if a is not None and type(x) in (float, int) and op not in _TENSORS else None

    return f


_TENSORS = {torch.maximum, torch.minimum, torch.hypot, torch.arctan2}


def _one(op, floats=True):
    def f(a):
        kind = _dtype(a)
        if floats and kind.kind != "f":
            kind = np.dtype(np.float64)
        return op(_arg(a, kind))

    return f


def _pow(x, y):
    return x * x if not torch.is_tensor(y) and y == 2 else torch.pow(x, y)


def _matmul(a, b):
    kind = np.result_type(_dtype(a), _dtype(b))
    return torch.matmul(_arg(a, kind), _arg(b, kind))


UFUNC = {
    np.add: _both(torch.add), np.subtract: _both(torch.sub), np.multiply: _both(torch.mul),
    np.true_divide: _both(torch.true_divide, True), np.power: _both(_pow),
    np.remainder: _both(torch.remainder), np.floor_divide: _both(torch.floor_divide),
    np.maximum: _both(torch.maximum), np.minimum: _both(torch.minimum),
    np.hypot: _both(torch.hypot, True), np.arctan2: _both(torch.arctan2, True),
    np.less: _both(torch.lt), np.less_equal: _both(torch.le), np.greater: _both(torch.gt),
    np.greater_equal: _both(torch.ge), np.equal: _both(torch.eq), np.not_equal: _both(torch.ne),
    np.bitwise_and: _both(operator.and_), np.bitwise_or: _both(operator.or_),
    np.sqrt: _one(torch.sqrt), np.exp: _one(torch.exp), np.log: _one(torch.log),
    np.sin: _one(torch.sin), np.cos: _one(torch.cos), np.tan: _one(torch.tan),
    np.degrees: _one(torch.rad2deg), np.radians: _one(torch.deg2rad),
    np.rint: _one(torch.round), np.floor: _one(torch.floor), np.ceil: _one(torch.ceil),
    np.absolute: _one(torch.abs, False), np.negative: _one(torch.neg, False),
    np.sign: _one(torch.sign, False), np.invert: _one(torch.bitwise_not, False),
    np.matmul: _matmul,
}  # fmt: skip

FUNC = {}


def _at(i):
    """numpy의 자리 고르기 → (torch의 것, 뒤집을 축)"""
    many = i if type(i) is tuple else (i,)
    out, turn, axis, plain = [], [], 0, True
    for x in many:
        if isinstance(x, G):
            x, plain = x.t, False
            if x.dtype not in (torch.bool, torch.int64):
                x = x.long()
        elif isinstance(x, (np.ndarray, list)):
            x, plain = _send(np.asarray(x)), False
            if x.dtype not in (torch.bool, torch.int64):
                x = x.long()
        elif isinstance(x, slice):
            if x.step is not None and x.step < 0:
                if x.step != -1 or not plain:
                    return None
                turn.append(axis)
                # a[:0:-1]처럼 뒤에서부터: 같은 범위를 앞에서부터 고른 뒤 뒤집는다
                lo = None if x.stop is None else x.stop + 1
                hi = None if x.start is None or x.start == -1 else x.start + 1
                x = slice(lo, hi)
            axis += 1
        elif isinstance(x, np.integer):
            x = int(x)
        elif x is None:
            axis += 1
        elif x is Ellipsis and len(turn):
            return None
        out.append(x)
    return tuple(out), turn


class G:
    """GPU에 있는 배열. numpy 배열처럼 쓴다"""

    __slots__ = ("t",)
    __array_priority__ = 1000

    def __init__(self, t):
        self.t = t

    shape = property(lambda s: tuple(s.t.shape))
    ndim = property(lambda s: s.t.ndim)
    size = property(lambda s: s.t.numel())
    dtype = property(lambda s: _N[s.t.dtype])
    T = property(lambda s: G(s.t.permute(*range(s.t.ndim - 1, -1, -1))))
    itemsize = property(lambda s: s.dtype.itemsize)

    def numpy(self):
        return self.t.cpu().numpy()

    def __array__(self, dtype=None, copy=None):
        a = self.numpy()
        return a if dtype is None else a.astype(dtype)

    def __array_ufunc__(self, ufunc, method, *args, out=None, **how):
        f = UFUNC.get(ufunc)
        if method == "__call__" and f and not how:
            t = f(*args)
            if out is None:
                return G(t)
            if isinstance(out[0], G):
                out[0].t.copy_(t)
            else:
                out[0][...] = t.cpu().numpy()
            return out[0]
        args = [_back(a) for a in args]
        if out is not None:
            how["out"] = tuple(_back(o) for o in out)
        return getattr(ufunc, method)(*args, **how)

    def __array_function__(self, func, types, args, kwargs):
        f = FUNC.get(func)
        if f:
            answer = f(*args, **kwargs)
            if answer is not NotImplemented:
                return answer
        return func(*_back(args), **{k: _back(v) for k, v in kwargs.items()})

    def __getitem__(self, i):
        found = _at(i)
        if found is None:
            return self.numpy()[i]
        t = self.t[found[0]]
        return G(torch.flip(t, found[1]) if found[1] else t)

    def __setitem__(self, i, v):
        self.t[_at(i)[0]] = _arg(v, self.dtype)

    def __len__(self):
        return self.t.shape[0]

    def __iter__(self):
        return (G(x) for x in self.t.unbind(0))

    def __float__(self):
        return float(self.item())

    def __int__(self):
        return int(self.item())

    def __index__(self):
        return int(self.item())

    def __bool__(self):
        return bool(self.item())

    def __round__(self, n=None):
        return round(float(self), n)

    def __format__(self, how):
        return format(self.item(), how)

    def __repr__(self):
        return f"G({self.t!r})"

    def item(self):
        return self.t.item()

    def astype(self, dtype, copy=True):
        dtype = np.dtype(dtype)
        if dtype == self.dtype:
            return G(self.t.clone()) if copy else self
        return G(self.t.to(_T[dtype]))

    def copy(self):
        return G(self.t.clone())

    def reshape(self, *shape):
        shape = shape[0] if len(shape) == 1 and np.ndim(shape[0]) else shape
        return G(self.t.reshape([int(n) for n in shape]))

    def ravel(self):
        return G(self.t.reshape(-1))

    flatten = ravel

    def clip(self, lo=None, hi=None):
        return clip(self, lo, hi)

    def argmax(self, axis=None):
        t = self.t.to(torch.uint8) if self.t.dtype == torch.bool else self.t
        return G(first_most(t, axis))

    def __getattr__(self, name):
        """여기에 없는 것은 numpy로 바꿔서 한다"""
        if name.startswith("__"):
            raise AttributeError(name)
        return getattr(self.numpy(), name)


def first_most(t, axis):
    """가장 큰 값이 여럿이면 numpy처럼 맨 앞의 것"""
    if axis is None:
        t, axis = t.reshape(-1), 0
    top = t.amax(axis, keepdim=True)
    n = t.shape[axis]
    shape = [1] * t.ndim
    shape[axis] = n
    order = torch.arange(n, 0, -1, device=t.device, dtype=torch.int32).reshape(shape)
    return torch.argmax((t == top) * order, axis)


def _reduce(name, op):
    def f(a, axis=None, dtype=None, out=None, keepdims=False, **more):
        if more or out is not None or not isinstance(a, G):
            return NotImplemented
        t = a.t
        if name in ("sum", "mean") and not t.is_floating_point():
            t = t.to(torch.int64 if name == "sum" else torch.float64)
        if axis is None:
            axis = tuple(range(t.ndim))
        return G(op(t, axis, keepdims))

    return f


for _name, _op in {
    "sum": lambda t, a, k: t.sum(a, keepdim=k),
    "mean": lambda t, a, k: t.mean(a, keepdim=k),
    "max": lambda t, a, k: t.amax(a, keepdim=k),
    "min": lambda t, a, k: t.amin(a, keepdim=k),
    "any": lambda t, a, k: t.any(a, keepdim=k),
    "all": lambda t, a, k: t.all(a, keepdim=k),
}.items():
    _f = _reduce(_name, _op)
    FUNC[getattr(np, _name)] = _f
    setattr(G, _name, _f)


def _operator(u, turned=False):
    """u의 기호(+, - 등). numpy를 거치지 않고 바로 계산한다"""
    op = UFUNC[u]
    if turned:
        return lambda a, b: G(op(b, a))
    return lambda a, b: G(op(a, b))


def _in_place(u):
    """a += b 같은 것. 정밀도가 그대로면 새 배열을 만들지 않는다"""
    quick = {np.add: "add_", np.subtract: "sub_", np.multiply: "mul_", np.true_divide: "div_"}
    name = quick.get(u)

    def f(a, b):
        t, v = a.t, b.t if type(b) is G else b
        if (
            name
            and t.is_floating_point()
            and (type(b) in (float, int) or type(b) is G and v.dtype == t.dtype)
        ):
            getattr(t, name)(v)
        else:
            t.copy_(UFUNC[u](a, b))
        return a

    return f


for _name, _u in dict(
    add=np.add, sub=np.subtract, mul=np.multiply, truediv=np.true_divide, pow=np.power, mod=np.remainder,
    floordiv=np.floor_divide, matmul=np.matmul, **{"and": np.bitwise_and, "or": np.bitwise_or},
).items():  # fmt: skip
    setattr(G, f"__{_name}__", _operator(_u))
    setattr(G, f"__r{_name}__", _operator(_u, True))
    setattr(G, f"__i{_name}__", _in_place(_u))
for _name, _u in dict(
    lt=np.less, le=np.less_equal, gt=np.greater, ge=np.greater_equal, eq=np.equal, ne=np.not_equal
).items():
    setattr(G, f"__{_name}__", _operator(_u))
G.__hash__ = None
G.__neg__ = lambda a: np.negative(a)
G.__abs__ = lambda a: np.absolute(a)
G.__invert__ = lambda a: np.invert(a)


def also(func):
    def put(f):
        FUNC[func] = f
        return f

    return put


@also(np.clip)
def clip(a, lo=None, hi=None, **more):
    kind = np.result_type(*(_dtype(x) for x in (a, lo, hi) if x is not None))
    t = _arg(a, kind)
    if not torch.is_tensor(t):
        return NotImplemented
    lo, hi = (None if x is None else _arg(x, kind) for x in (lo, hi))
    if torch.is_tensor(lo) or torch.is_tensor(hi):
        for x, op in ((lo, torch.maximum), (hi, torch.minimum)):
            if x is not None:
                t = op(t, x if torch.is_tensor(x) else _one_value(x, kind))
        return G(t)
    return G(torch.clamp(t, lo, hi))


def _list(many):
    kind = np.result_type(*(_dtype(x) for x in many))
    many = [_arg(x, kind) for x in many]
    return [x if torch.is_tensor(x) else _one_value(x, kind) for x in many]


@also(np.stack)
def stack(many, axis=0):
    return G(torch.stack(_list(list(many)), axis))


@also(np.concatenate)
def concatenate(many, axis=0):
    return G(torch.cat(_list(list(many)), axis))


@also(np.where)
def where(ok, *two):
    if not two:
        return NotImplemented
    kind = np.result_type(*(_dtype(x) for x in two))
    a, b = (_arg(x, kind) for x in two)
    ok = _arg(ok, np.dtype(bool))
    if not torch.is_tensor(ok):
        ok = _one_value(ok, np.dtype(bool))
    if not torch.is_tensor(a) and not torch.is_tensor(b):
        a = _one_value(a, kind)
    return G(torch.where(ok, a, b).to(_T[kind]))


@also(np.cross)
def cross(a, b):
    a, b = _list([a, b])
    x, y, z = a.unbind(-1)
    u, v, w = b.unbind(-1)
    return G(torch.stack([y * w - z * v, z * u - x * w, x * v - y * u], -1))


@also(np.linalg.norm)
def norm(a, ord=None, axis=None, keepdims=False):
    if ord is not None:
        return NotImplemented
    t = a.t if a.t.is_floating_point() else a.t.double()
    t = t * t
    return G(torch.sqrt(t.sum() if axis is None else t.sum(axis, keepdim=keepdims)))


@also(np.take_along_axis)
def take_along_axis(a, i, axis):
    return G(
        torch.take_along_dim(to_gpu(a).t, i.t.long() if isinstance(i, G) else _send(i).long(), axis)
    )


@also(np.zeros_like)
def zeros_like(a, dtype=None):
    return G(torch.zeros_like(a.t, dtype=_T[np.dtype(dtype)] if dtype else None))


def _made(fill):
    def f(shape, *value, dtype=None, **more):
        if value and fill is not None:
            dtype = value[0]
        fill_ = value[0] if fill is None else fill
        if fill is None and len(value) > 1:
            dtype = value[1]
        dtype = np.dtype(dtype or (np.float64 if fill is not None else np.asarray(fill_).dtype))
        shape = [int(n) for n in (tuple(shape) if np.ndim(shape) else (shape,))]
        return G(torch.full(shape, fill_, dtype=_T[dtype], device=WHERE))

    return f


FUNC[np.zeros], FUNC[np.ones], FUNC[np.empty], FUNC[np.full] = (_made(x) for x in (0, 1, 0, None))


@also(np.asarray)
def asarray(a, dtype=None, **more):
    a = to_gpu(a)
    return a if dtype is None else a.astype(dtype, False)


@also(np.arange)
def arange(*a, dtype=None, **more):
    return to_gpu(np.arange(*a, dtype=dtype))


@also(np.flatnonzero)
def flatnonzero(a):
    return G(torch.nonzero(a.t.reshape(-1), as_tuple=True)[0])


@also(np.gradient)
def gradient(a, axis=None):
    if axis != 1:
        return NotImplemented
    t = a.t
    out = torch.empty_like(t)
    out[:, 1:-1] = (t[:, 2:] - t[:, :-2]) / 2
    out[:, 0], out[:, -1] = t[:, 1] - t[:, 0], t[:, -1] - t[:, -2]
    return G(out)


@also(np.interp)
def interp(x, xs, ys):
    xs, ys = _send(np.asarray(xs, np.float64)), _send(np.asarray(ys, np.float64))
    t = x.t.double()
    i = (torch.searchsorted(xs, t.contiguous(), right=True) - 1).clamp(0, len(xs) - 2)
    u = ((t - xs[i]) / (xs[i + 1] - xs[i])).clamp(0, 1)
    return G(ys[i] + (ys[i + 1] - ys[i]) * u)


@also(np.percentile)
def percentile(a, q, axis=None, **more):
    if more or not isinstance(a, G) or not a.size:
        return NotImplemented
    t = a.t if a.t.is_floating_point() else a.t.double()
    kind = t.dtype
    t, _ = torch.sort(t.reshape(-1) if axis is None else t.movedim(axis, 0), 0)
    out = []
    for one in np.atleast_1d(q):
        at = float(one) / 100 * (len(t) - 1)
        i = min(int(at), len(t) - 1)
        lo, hi = t[i], t[min(i + 1, len(t) - 1)]
        out.append(lo + (hi - lo) * (at - i))
    return G(torch.stack(out).double() if np.ndim(q) else out[0].to(kind))


@also(np.median)
def median(a, axis=None, keepdims=False, **more):
    if keepdims:
        return NotImplemented
    return percentile(a, 50, axis)


@also(np.bincount)
def bincount(i, weights=None, minlength=0):
    i = to_gpu(i).t.long()
    if weights is None:
        return G(torch.bincount(i, minlength=int(minlength)))
    w = to_gpu(weights).t.double()
    size = max(int(minlength), int(i.max()) + 1 if len(i) else 0)
    return G(torch.zeros(size, dtype=torch.float64, device=WHERE).index_add_(0, i, w))


@also(np.ravel_multi_index)
def ravel_multi_index(at, shape):
    out = 0
    for x, n in zip(at, shape):
        out = out * int(n) + x.astype(np.int64)
    return out


def blur(a, sigma):
    """scipy의 gaussian_filter와 같은 무게로 뭉갠다. 둘레는 거울처럼 접는다.
    한 줄을 뭉개는 것을 행렬 하나를 곱하는 것으로 한다. GPU는 행렬 곱이 가장 빠르다"""
    t, r = a.t.float(), int(4.0 * sigma + 0.5)
    w = np.exp(-0.5 / sigma**2 * np.arange(-r, r + 1) ** 2)
    w = _send((w / w.sum()).astype(np.float32))
    for axis in range(t.ndim):
        n = t.shape[axis]
        row = torch.arange(n, device=WHERE)[:, None]
        seen = (row + torch.arange(-r, r + 1, device=WHERE)) % (2 * n)
        seen = torch.where(seen < n, seen, 2 * n - 1 - seen)
        mix = torch.zeros((n, n), device=WHERE).scatter_add_(1, seen, w.expand(n, -1))
        t = torch.tensordot(t, mix, ([axis], [1])).movedim(-1, axis)
    return G(t.to(a.t.dtype).contiguous())


def most(a, k):
    """줄마다 가장 큰 k개의 번호를 큰 것부터"""
    return G(torch.topk(a.t, k, dim=1)[1])


@also(np.sort)
def sort(a, axis=-1, **more):
    return G(torch.sort(a.t, dim=axis)[0])


PAIRS = 4e6  # 견줄 쌍이 이보다 적으면 모두와 견주는 것이 칸을 나누는 것보다 빠르다


def _far(b, a):
    """b의 줄마다 a의 모든 줄까지의 거리. torch.cdist는 GPU에서 한 쌍씩 계산해 열 배 느리다"""
    d = 0
    for x, y in zip(b.T, a.T):
        d = d + torch.square_(x[:, None] - y)
    return d.sqrt_()


def nearest(at, to, k=1):
    """to의 자리마다 가장 가까운 at k개의 (거리, 번호). cKDTree.query와 답이 같다.
    앞 세 칸(x, y, z)으로 네모 칸을 나눠 두고 둘레 27칸 안에서만 찾는다. 못 채운 자리만 칸을 두 배로 키워 다시 찾는다"""
    a, b = (to_gpu(x).t for x in (at, to))
    kind, n = torch.promote_types(a.dtype, b.dtype), len(a)
    middle = a.double().mean(0)
    a, b = ((x.double() - middle).float() for x in (a, b))
    far = torch.full((len(b), min(k, n)), float("inf"), device=WHERE)
    near = torch.full((len(b), min(k, n)), n, dtype=torch.int64, device=WHERE)
    left = torch.arange(len(b), device=WHERE)
    if n * len(b) > PAIRS:
        some = b[:: max(1, len(b) // 200)]
        d = torch.topk(_far(some, a), min(k, n), largest=False)[0]
        wide = max(float(torch.quantile(d[:, -1], 0.8)) * 1.02, 1e-6)
        for _ in range(3):
            u, i = _in_cells(a, b[left], min(k, n), wide)
            done = u[:, -1] <= wide
            far[left[done]], near[left[done]] = u[done], i[done]
            left = left[~done]
            if len(left) * n < PAIRS:
                break
            wide *= 2
    for part in torch.split(left, max(1, 2**24 // n)):
        d = _far(b[part], a)
        far[part], near[part] = torch.topk(d, min(k, n), dim=1, largest=False, sorted=True)
    if k > n:  # 자리가 모자라면 scipy처럼 (inf, 자리 수)로 채운다
        far = torch.nn.functional.pad(far, (0, k - n), value=float("inf"))
        near = torch.nn.functional.pad(near, (0, k - n), value=n)
    far = far.to(kind)
    return (G(far[:, 0]), G(near[:, 0])) if k == 1 else (G(far), G(near))


_AROUND = None


def _in_cells(a, b, k, wide, most=1.5e7):
    """한 변이 wide인 칸으로 나눠, 둘레 27칸에 든 a 가운데 가장 가까운 k개. 모자란 자리의 거리는 inf"""
    global _AROUND
    if _AROUND is None:
        go = torch.arange(-1, 2, device=WHERE)
        _AROUND = torch.cartesian_prod(go, go, go)
    lo = torch.minimum(a[:, :3].amin(0), b[:, :3].amin(0)) - 2 * wide
    size = 2_000_000  # 한쪽의 칸 수가 이보다 많을 일은 없다
    cell = lambda x: ((x[:, :3] - lo) / wide).long()
    one = lambda c: (c[..., 0] * size + c[..., 1]) * size + c[..., 2]
    kinds, order = torch.sort(one(cell(a)))
    a = a[order]
    want = one(cell(b)[:, None] + _AROUND)
    start = torch.searchsorted(kinds, want.contiguous())
    count = torch.searchsorted(kinds, want.contiguous(), right=True) - start
    total = count.sum(1)
    fars, nears, first = [], [], 0
    rows = max(1, int(most // max(int(total.max()), k)))
    for s, c, t in zip(
        torch.split(start, rows), torch.split(count, rows), torch.split(total, rows)
    ):
        m, w = len(s), max(int(t.max()), k)
        # 줄마다 길이가 다른 후보들을 한 줄로 잇는다
        c, s = c.reshape(-1), s.reshape(-1)
        ends = torch.cumsum(c, 0)
        i = torch.arange(int(ends[-1]), device=WHERE)
        i = i - torch.repeat_interleave(ends - c, c) + torch.repeat_interleave(s, c)
        row = torch.repeat_interleave(torch.arange(m, device=WHERE), t)
        col = torch.arange(len(row), device=WHERE) - torch.repeat_interleave(
            torch.cumsum(t, 0) - t, t
        )
        d = torch.full((m, w), float("inf"), device=WHERE)
        who = torch.full((m, w), 0, dtype=torch.int64, device=WHERE)
        d[row, col] = torch.sqrt(((a[i] - b[first + row]) ** 2).sum(1))
        who[row, col] = i
        d, j = torch.topk(d, k, dim=1, largest=False, sorted=True)
        fars.append(d)
        nears.append(order[torch.take_along_dim(who, j, 1)])
        first += m
    return torch.cat(fars), torch.cat(nears)
