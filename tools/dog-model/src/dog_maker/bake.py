"""몸에 털을 심고 그늘을 계산해 웹에서 여는 파일(dog.bin)로 묶는다."""

import json
import struct
from concurrent.futures import ThreadPoolExecutor
from itertools import pairwise

import numpy as np
from scipy.ndimage import gaussian_filter1d

from . import coat, fast, on_gpu, rig, shape
from .binio import Bin
from .memory import in_pieces
from .shape import CORES, PARTS, fold, halves, length, nearest, nrm, step
from .stand import stand
from .stopping import check, with_reasons

GROWN = 90_000  # 그늘을 계산할 때 심는 털 수
KEPT = 70_000  # 파일에 넣는 털 수. 나머지는 화면의 animated/grow.js가 심는다
SINK = 0.0014  # 짧은 털의 뿌리를 살 밑으로 묻는 깊이(m)
FULL = 420_000  # 기기가 버틸 때 화면이 이 수까지 늘린다
POINTS = 9  # 털 한 올의 점 수
# 그늘 계산이 쓰는 코어. 옆에서 색을 칠하고 있어, 다 쓰면 색칠이 늦어진다
BESIDE = max(1, CORES // 2)

# 털이 얼마나 빽빽한지 담는 격자
CELL = 0.0016
CORNER = np.array([-0.168, -0.360, -0.004])
SHAPE = np.array([210, 410, 304])
SPARE = 8  # 털이 난 칸 둘레에 남기는 빈 칸. 뭉갤 때 번지는 폭(6칸)보다 넓다

_sun = np.array([0.45, -0.55, 0.70])
SUN = (_sun / np.linalg.norm(_sun)).astype(np.float32)


def _sky(count=16):
    """둥근 하늘에서 고르게 고른 방향"""
    gold = (1 + 5**0.5) / 2
    z = np.linspace(0.96, -0.70, count)
    turn, r = 2 * np.pi * np.arange(count) / gold, np.sqrt(1 - z * z)
    return np.stack([np.cos(turn) * r, np.sin(turn) * r, z], 1).astype(np.float32)


def _side(p, n):
    """자리와 살의 방향을 함께 견줄 값"""
    return np.concatenate([p, n * 0.006], 1)


def _each(work, many):
    """many마다 work를 여러 코어로 한다. GPU에는 차례로 시킨다"""
    if on_gpu.on():
        return map(work, many)
    with ThreadPoolExecutor(BESIDE) as pool:
        return list(pool.map(with_reasons(work), many))


def _blur(a, sigma):
    """scipy의 gaussian_filter와 같은 답을 여러 코어로 낸다. 한 방향씩 뭉개고, 그 방향이 아닌 쪽으로 나눠 맡는다"""
    if on_gpu.on():
        return on_gpu.blur(a, sigma)
    with ThreadPoolExecutor(BESIDE) as pool:
        for axis in range(3):
            out, side = np.empty_like(a), 1 if axis == 0 else 0
            pieces = zip(np.array_split(a, BESIDE, side), np.array_split(out, BESIDE, side))
            list(pool.map(lambda x: gaussian_filter1d(x[0], sigma, axis, output=x[1]), pieces))
            a = out
    return a


def _solid(grid, lo, hi):
    """격자의 lo칸부터 hi칸 앞까지에서 살이 찬 자리(1). grid는 살까지의 거리(shape.Grid)"""
    x, y, z = (CORNER[i] + CELL * (np.arange(lo[i], hi[i]) + 0.5) for i in range(3))
    x, back = np.unique(np.abs(x).round(6), return_inverse=True)  # 왼쪽과 오른쪽이 같다
    return step(0.0008, -0.0012, grid.on(*(a.astype(np.float32) for a in (x, y, z))))[back]


class _Shade:
    """털이 빽빽한 정도로 빛이 얼마나 막히는지 계산한다"""

    def __init__(self, B, pos, width, grid):
        # 강아지가 있는 칸만 둔다. 둘레에 빈 칸을 남겨 두어 그 밖은 비었다고 봐도 답이 같다
        ends = ((pos.reshape(-1, 3) - CORNER) / CELL).astype(np.int32)
        lo = np.maximum(on_gpu.to_cpu(ends.min(0)) - SPARE, 0)
        hi = np.minimum(on_gpu.to_cpu(ends.max(0)) + SPARE + 1, SHAPE)
        self.corner, self.shape = CORNER + lo * CELL, hi - lo
        a, c = pos[:, :-1], pos[:, 1:]
        length, fur = np.linalg.norm(c - a, axis=2), np.zeros(self.shape, np.float32, like=pos)
        with ThreadPoolExecutor(1) as beside:
            solid = beside.submit(_solid, grid, lo, hi)
            for u in (0.17, 0.5, 0.83):
                q = ((a + (c - a) * u - self.corner) / CELL).astype(np.int32).reshape(-1, 3)
                ok = ((q >= 0) & (q < self.shape)).all(1)
                at = np.ravel_multi_index(tuple(q[ok].T), self.shape)
                fur += np.bincount(
                    at, (length * width[:, None] / 3).reshape(-1)[ok], fur.size
                ).reshape(self.shape)
            fur /= CELL**3
            self.density = _blur(fur, 0.8)
            self.density += on_gpu.to_gpu(solid.result()) * 900
        self.curl = _blur(fur, 1.5)
        self.k = B.shade * 222e3 / len(pos)

    def cell(self, p):
        q = np.clip(((p - self.corner) / CELL).astype(np.int32), 0, self.shape - 1)
        return q[..., 0], q[..., 1], q[..., 2]

    def at(self, grid, p):
        return grid[self.cell(p)]

    def slope(self, grid, p):
        """p가 든 칸에서 grid가 바뀌는 정도. np.gradient(grid)에서 p의 칸만 계산한 것과 같다"""
        q, found = self.cell(p), []
        for i in range(3):
            lo, hi = list(q), list(q)
            lo[i], hi[i] = np.maximum(q[i] - 1, 0), np.minimum(q[i] + 1, self.shape[i] - 1)
            found.append((grid[tuple(hi)] - grid[tuple(lo)]) / (hi[i] - lo[i]).astype(grid.dtype))
        return np.stack(found, 1)

    def place(self, p):
        """p가 몇 번째 칸인지(소수). x, y, z 따로"""
        return [((p[..., c] - self.corner[c]) / CELL).astype(np.float32) for c in range(3)]

    def march(self, at, d, steps, k):
        """at(place의 답)에서 d 쪽으로 나아가며 털에 막히지 않고 남는 빛"""
        check()
        ends = [steps[0] * 0.5, *((x + y) / 2 for x, y in pairwise(steps)), steps[-1] * 1.15]
        go = np.array([d * x / CELL for x in steps], np.float32)
        total = fast.through(self.density, at, go, np.diff(ends).astype(np.float32))
        return np.exp(-total * k * self.k)


def _light_fur(B, H, shade):
    """털마다의 그늘(ao), 햇빛(sun), 빛을 받는 방향(normal)"""
    pos, root, nor, K = H["pos"], H["root"], H["nor"], POINTS
    eye = lambda q: step(0.030, 0.015, np.linalg.norm(fold(q) - B.EYE, axis=1))
    lit = getattr(B, "EYELIT", (0.26, 0.46, 0.6))  # 눈 둘레 털의 가장 어두운 정도(뿌리, 끝, 햇빛)

    # 가까운 털끼리 이어서 재면 격자에서 가까운 자리를 이어 읽어 빠르다
    if on_gpu.on():
        near = np.arange(len(pos), like=pos)
    else:
        near = np.lexsort(((root - CORNER) / 0.02).astype(np.int32).T)
    half = shade.place(pos[near, ::2])
    ao, total = np.zeros(half[0].shape, np.float32, like=pos), 0
    sky, steps = _sky(), [0.002, 0.0045, 0.008, 0.014, 0.024, 0.040, 0.064]
    for d, light in zip(sky, _each(lambda d: shade.march(half, d, steps, 0.15), sky)):
        w = 0.55 + 0.45 * d[2]
        ao += w * light
        total += w
    ao[near] = ao / total
    ao = np.stack(
        [
            ao[:, i // 2] if i % 2 == 0 else (ao[:, i // 2] + ao[:, i // 2 + 1]) / 2
            for i in range(K)
        ],
        1,
    )
    ao = np.maximum(ao, eye(root)[:, None] * np.linspace(lit[0], lit[1], K))
    sun = [
        shade.march(shade.place(pos[:, i]), SUN, [0.0022, 0.005, 0.009, 0.015, 0.024], 0.20)
        for i in (4, 6, 8)
    ]
    sun = np.maximum(np.stack(sun, 1).mean(1), eye(root) * lit[2])

    # 짧은 털은 격자보다 얇게 누워 있어 그늘이 얼룩처럼 뭉친다. 둘레 털과 평균 내어 매끈하게 한다
    sleek = np.maximum(step(0.013, 0.0065, H["len"]), B.EVEN)
    i = np.flatnonzero(sleek > 0.01)
    g = np.random.default_rng(4).choice(len(pos), min(len(pos), 45000), replace=False)
    g = g[sleek[g] > 0.3]
    if (sleek > 0.3).sum() > 1000 and len(g) >= 100:
        _, j = nearest(_side(root[g], nor[g]), _side(root[i], nor[i]), 40, BESIDE)
        k = sleek[i]
        flat = getattr(B, "FLATAO", 0.0) * k[:, None]
        ao_g, sun_g = ao[g], sun[g]
        ao[i] += (in_pieces(lambda at: fast.mean_of(ao_g, j[at]), len(i)) - ao[i]) * k[:, None]
        sun[i] += (in_pieces(lambda at: sun_g[j[at]].mean(1), len(i)) - sun[i]) * k
        ao[i] = (
            ao[i] * (1 - flat) + ao[i].mean(1, keepdims=True) * np.linspace(0.92, 1.06, K) * flat
        )

    dg = -shade.slope(shade.curl, pos[:, 5])
    size = np.linalg.norm(dg, axis=1, keepdims=True)
    dg = dg / np.maximum(size, 1e-6) * np.clip(size / np.percentile(size, 60), 0, 1)
    dg = dg * (1 - 0.92 * sleek)[:, None]
    loose = np.clip(H["w"][:, 6] + H["w"][:, 7], 0, 1)[:, None]  # 귀와 꼬리
    tip = nrm(pos[:, -1] - pos[:, 0])
    normal = nrm(
        nor * (0.75 - 0.35 * loose) + dg * (0.85 - 0.25 * loose) + tip * (0.25 + 0.35 * loose)
    )
    return ao, sun, normal, sleek, eye


def _light_skin(B, S, H, shade, sleek, eye):
    """살마다의 그늘(ao)과, 그 위에 선 털의 높이(h), 색(c)"""
    height = ((H["pos"] - H["root"][:, None]) * H["nor"][:, None]).sum(2).max(1)
    near, j = nearest(H["root"], S["p"], 12, BESIDE)
    high = np.where(near[:, 0] < 0.006, np.median(height[j], 1), 0)
    ao, total = np.zeros(len(S["p"]), np.float32, like=S["p"]), 0
    sky, steps = _sky(), [0.004, 0.008, 0.014, 0.024, 0.040, 0.064]
    above = shade.place(S["p"] + S["n"] * 0.003)
    for d, light in zip(sky, _each(lambda d: shade.march(above, d, steps, 0.15), sky)):
        w = 0.55 + 0.45 * d[2]
        facing = np.clip((S["n"] @ d) * 3 + 0.4, 0, 1)
        ao += w * facing * light
        total += w * 0.55
    ao /= total
    if (sleek > 0.3).sum() > 1000:
        g = np.random.default_rng(5).choice(len(ao), min(len(ao), 40000), replace=False)
        _, m = nearest(_side(S["p"][g], S["n"][g]), _side(S["p"], S["n"]), 24, BESIDE)
        ao += (ao[g][m].mean(1) - ao) * np.median(sleek[j], 1)
    color = S["c"]
    if (
        B.TINT is not None
    ):  # 털 사이로 비치는 살을 털 색으로 맞춘다. 눈꺼풀, 입술처럼 어두운 자리는 그대로 둔다
        c = np.sqrt(color)
        k = np.clip((c.mean(1) * 255 - 95) / 50, 0, 1)[:, None] * 0.9
        color = (c + (np.sqrt(B.TINT) * 0.95 - c) * k) ** 2
    return {"ao": np.maximum(ao, eye(S["p"]) * 0.3), "h": high, "c": color}


def _to_web(q):
    """위가 Z인 좌표를 three.js(위가 Y)로"""
    return np.stack([q[..., 0], q[..., 2], -q[..., 1]], -1)


def _u8(x):
    return np.clip(np.round(x * 255), 0, 255).astype(np.uint8)


def _u16(x):
    return np.clip(np.round(x * 65535), 0, 65535).astype(np.uint16)


def _i8(x):
    return np.clip(np.round(x * 127), -127, 127).astype(np.int8)


class _File:
    """dog.bin의 내용: 머리말 길이, 머리말 JSON, 숫자 배열들"""

    def __init__(self):
        self.parts, self.index, self.size = [], {}, 0

    def put(self, name, a):
        a = np.ascontiguousarray(a)
        data = a.tobytes()
        self.index[name] = [str(a.dtype), self.size, a.size]
        data += b"\0" * (-len(data) % 8)
        self.parts.append(data)
        self.size += len(data)

    def join(self, other):
        for name, (kind, at, count) in other.index.items():
            self.index[name] = [kind, at + self.size, count]
        self.parts += other.parts
        self.size += other.size

    def pack(self, meta):
        head = json.dumps({**meta, "arrays": self.index}).encode()
        head += b" " * (-(len(head) + 4) % 8)
        return Bin(struct.pack("<I", len(head)) + head + b"".join(self.parts))


@on_gpu.run
def _moves(p, is_cut):
    """뼈를 따라 움직이는 정도(뼈 번호, 무게)와 숨 쉴 때 부푸는 정도. is_cut: 여러 코어로 나눈다. 나눈 자리에서 끝자리가 달라질 수 있다"""
    f = lambda some: (*rig.top3(rig.bones(p[some])), rig.breath(p[some]))
    return halves(f, len(p)) if is_cut else f(slice(None))


def _raised(root, pos, w):
    """화면은 강아지를 치수에 맞춰 세우면서(stand.py) 털뿌리만 옮기고 털의 방향은 그대로 둔다. 그러면 목둘레가 줄어 비스듬해진
    목 앞과 옆에서는 누운 짧은 털이 살 속에 묻혀 회색 살이 드러난다. 짧은 털을 그곳의 살과 같은 쪽으로 기울여 둔다.
    긴 털과 머리의 털은 그대로 둔다. 털끝이 다른 부위까지 뻗어 있어, 옮기면 둥글게 깎은 머리와 갈기가 찌그러진다. w: 털마다의 부위 무게"""
    B = shape.B
    move = lambda p: stand(p, B.cm, B.ratios, B.RISE)
    head = w[:, [PARTS.index(n) for n in ("skull", "muzzle", "ear")]].sum(1)
    much = step(0.030, 0.016, length(pos[:, -1] - root)) * np.clip(1 - head, 0, 1)
    some = np.flatnonzero(much > 0)
    pos = pos.copy()

    def lean(at):
        i = some[at]
        new = move(pos[i].reshape(-1, 3)).reshape(pos[i].shape) - move(root[i])[:, None]
        old = pos[i] - root[i][:, None]
        return (old + (new - old) * much[i][:, None, None],)

    if len(some):
        pos[some] = root[some][:, None] + halves(lean, len(some))[0]
    return pos.astype(np.float32)


def _put_fur(file, H, width):
    """털 배열들. 그늘(pts의 위쪽 비트)과 빛을 받는 방향(nor)은 _lit_fur가 채운다"""
    lo, size = np.array([-0.15, -0.01, -0.30]), np.array([0.30, 0.50, 0.66])
    root = _to_web(H["root"])
    delta = _to_web(_raised(H["root"], H["pos"], H["w"])) - root[:, None]
    # 짧은 털은 서로 안 덮여서 화면에서 어둡게 그려지는 뿌리가 점처럼 보인다. 뿌리 쪽을 살 밑으로 묻는다
    short = step(0.018, 0.011, np.linalg.norm(delta[:, -1], axis=1))
    sink = (
        SINK
        * short[:, None]
        * step(0.46, 0.27, np.linspace(0, 1, delta.shape[1], dtype=np.float32))
    )
    delta = delta - _to_web(H["nor"])[:, None] * sink[..., None]
    ext = np.maximum(np.abs(delta).max((1, 2)), 0.001)
    reach = float(np.ceil(ext.max() * 200) / 200)
    q = np.clip(np.round((delta / ext[:, None, None] * 0.5 + 0.5) * 510), 0, 511).astype(np.uint32)
    bone, weight, breath = _moves(H["root"], True)
    arrays = {
        "root": np.c_[_u16((root - lo) / size), _u16(ext / reach)],
        "pts": q[..., 0] | q[..., 1] << 9 | q[..., 2] << 18,
        "col": np.c_[_u8(np.sqrt(H["col"])), _u8(width / 0.001)],
        "bone": np.c_[bone, _u8(np.clip(H["droop"], 0, 1))],
        "wgt": np.c_[_u8(weight[:, :2]), _u8(breath), _u8(H["over"] * 1.0)],
        "nor": np.zeros((len(root), 4), np.int8),
    }
    for name, a in arrays.items():
        file.put(name, a)
    return lo, size, reach


def _lit_fur(pts, ao, sun, normal, r):
    a = np.clip(ao / 0.62 * 31 + r.random((len(ao), 1)) - 0.5, 0, 31).round().astype(np.uint32)
    return {"pts": pts.reshape(a.shape) | a << 27, "nor": np.c_[_i8(_to_web(normal)), _i8(sun)]}


def _put_skin(file, body):
    """살과 발톱은 뼈를 따라 휘고, 코·눈·눈꺼풀은 머리에 붙어 있다. 색과 그늘(sCol), 털의 높이(sWgt)는 _lit_skin이 채운다"""
    S, C = body["Skin"], body["Claws"]
    join = lambda key: np.concatenate([S[key], C[key]])
    p = join("p")
    bone, weight, breath = _moves(p, False)
    breath[len(S["p"]) :] = 0  # 발톱
    file.put("sPos", _to_web(p).astype(np.float32))
    file.put("sNor", np.c_[_i8(_to_web(join("n"))), np.zeros(len(p), np.int8)])
    file.put("sCol", np.zeros((len(p), 4), np.uint8))
    file.put("sBone", np.c_[bone, np.zeros(len(p), np.uint8)])
    file.put("sWgt", np.c_[_u8(weight[:, :2]), _u8(breath), np.zeros(len(p), np.uint8)])
    # 넓이가 0인 면이 털 없는 자리에 하나라도 있으면 화면(grow.js)이 새 털을 한 올도 못 심는다
    face = np.concatenate([S["i"], C["i"] + len(S["p"])])
    corner = p[face].astype(np.float32).astype(np.float64)
    area = np.linalg.norm(
        np.cross(corner[:, 1] - corner[:, 0], corner[:, 2] - corner[:, 0]), axis=1
    )
    file.put("sIdx", face[area > 1e-12].ravel().astype(np.uint32))
    for name in ("Nose", "Eye", "EyeRim"):
        X = body[name]
        file.put(name + "P", _to_web(X["p"]).astype(np.float32))
        file.put(name + "N", _to_web(X["n"]).astype(np.float32))
        file.put(name + "I", X["i"].ravel().astype(np.uint32))
        if name == "Eye":
            file.put("EyeC", X["c"].astype(np.float32))


def _lit_skin(B, weights, skin):
    """skin: _light_skin의 답. weights: 털의 높이가 아직 빈 sWgt"""
    n = len(weights) // 4 - len(skin["h"])  # 발톱
    height = np.r_[skin["h"], np.zeros(n)]
    ao = np.r_[skin["ao"], np.full(n, 0.7)]
    # 털이 2.5~5mm보다 긴 자리는 살을 밝혀 7만 올에서도 검게 비치지 않게 한다
    w = np.clip((height / 0.05 * 255 - 12) / 14, 0, 1)
    color = np.concatenate([skin["c"], np.broadcast_to(B.claw, (n, 3))])
    color = np.clip(color * (1 + (B.LIGHT - 1) * w[:, None]) ** 2, 0, 1)
    ao = ao + (np.maximum(ao, 235 / 255) - ao) * w
    weights = weights.reshape(-1, 4).copy()
    weights[:, 3] = _u8(height / 0.05)
    return {"sCol": np.c_[_u8(np.sqrt(color)), _u8(ao)], "sWgt": weights}


def _breed_meta(B, name, reach):
    web = lambda q: [float(q[0]), float(q[2]), float(-q[1])]
    (_, my, mz), (_, ml, _), deg = B.MOUTH
    far = my - ml * 0.24
    return {
        "name": name,
        "label": B.label,
        "reach": reach,
        "cm": B.cm,
        "ratios": B.ratios,
        "rise": [float(v) for v in B.RISE],
        "jawShut": B.jawShut,
        "earUp": B.EAR_UP,
        "earSwing": B.earSwing,
        "coatRef": B.coatRef,
        "wag": B.wag,
        "tongue": web((0, my + ml * 0.57, mz)),
        "mouth": web((0, far, mz - 0.0045 + np.tan(np.radians(deg)) * (far - my))),
        "tongueSize": B.TONGUE,
    }


def grow(body):
    """몸(body.make_body)에 털을 심는다"""
    want = GROWN * 1.06
    each = coat.how_many(body["Skin"], want)
    H = coat.grow(body["Skin"], want, each, body["Grid"])
    r = np.random.default_rng(2)
    order = r.permutation(len(H["pos"]))[:GROWN]
    H = {k: v[order] for k, v in H.items()}
    H["width"] = H["rad"] * 4.6  # 웹에서 그리는 굵기
    return H


def plant(B, body, hair, name="made"):
    """몸과 털을 묶는다 → (강아지(Bin), 그늘을 잴 때 쓸 털). 색은 품종의 보통 색이고 그늘은 아직 없다. hair: grow의 답을 주는 함수"""
    rig.setup()
    file, skin = _File(), _File()
    _put_skin(skin, body)  # 털이 다 나기를 기다리는 동안 먼저 한다
    H = hair()
    lo, size, reach = _put_fur(file, {k: v[:KEPT] for k, v in H.items()}, H["width"][:KEPT])
    file.join(skin)
    bones = [
        {"name": n, "parent": rig.P[n], "at": [rig.J[n][0], rig.J[n][2], -rig.J[n][1]]}
        for n in rig.NAMES
    ]
    meta = {
        "K": POINTS,
        "breed": _breed_meta(B, name, reach),
        "strands": len(H["pos"][:KEPT]),
        "full": FULL,
        "lo": lo.tolist(),
        "size": size.tolist(),
        "sun": _to_web(SUN).astype(float).tolist(),
        "bones": bones,
    }
    return file.pack(meta), H


@on_gpu.run
def _all_light(B, H, S, grid):
    """털의 그늘(ao), 햇빛(sun), 빛을 받는 방향(normal)과 _light_skin의 답"""
    shade = _Shade(B, H["pos"], H["width"], grid)
    H = {k: v[:KEPT] for k, v in H.items()}  # 나머지는 그늘에만 쓴다
    ao, sun, normal, sleek, eye = _light_fur(B, H, shade)
    return ao, sun, normal, _light_skin(B, S, H, shade, sleek, eye)


def _coils(B, H, ao, sun, size=0.0075):
    """길게 부풀린 곱슬머리(푸들). 털 한 올의 점이 아홉 개라 작은 곱슬로는 못 말아, 겉에서 사방으로 뻗은 부챗살로 보인다.
    동글동글한 곱슬 사이의 그늘을 털마다의 점에 넣는다"""
    w = H["w"][: len(ao)]
    head = w[:, [PARTS.index(n) for n in ("skull", "ear")]].sum(1)
    much = B.RINGS * step(0.022, 0.036, H["len"][: len(ao)]) * step(0.4, 0.7, head)
    on = np.flatnonzero(much > 0.02)
    if not B.PUFF or len(on) < 200:
        return ao, sun
    at = H["pos"][on]
    gap = step(0.45, 0.05, np.abs(coat.noise(at.reshape(-1, 3), 11, size))).reshape(at.shape[:2])
    much = much[on, None] * np.linspace(0.5, 1, POINTS, dtype=np.float32)
    ao, sun = ao.copy(), sun.copy()
    ao[on] *= 1 + much * (0.15 - 0.75 * gap)
    sun[on] *= 1 - 0.5 * (much * gap)[:, POINTS // 2 :].mean(1)
    return ao, sun


def light(B, body, file, H):
    """plant의 답을 받아, 털과 살에 그늘과 햇빛을 넣은 새 Bin을 돌려준다"""
    keys = ("pos", "width", "root", "nor", "len", "w")
    ao, sun, normal, skin = _all_light(B, {k: H[k] for k in keys}, body["Skin"], body["Grid"])
    ao, sun = _coils(B, H, ao, sun)
    lit = _lit_fur(file.arr("pts"), ao, sun, normal, np.random.default_rng(3))
    lit |= _lit_skin(B, file.arr("sWgt"), skin)
    file = file.copy()
    for name, a in lit.items():
        file.put(name, a)
    return file
