"""털 없는 몸(살, 코, 발톱, 눈, 눈꺼풀 테두리)의 삼각형 그물을 만든다. 모양은 shape.py의 거리 함수에서 온다."""

import numpy as np
from skimage.measure import marching_cubes

from . import beside, mesh, shape
from .shape import V, cone, ell, fold, grad, nrm, ry, sdf, smax, smin, step

SKIN_FACES = 92_000
NOSE_FACES = 10_000
DARK = V(0.014, 0.011, 0.011)  # 코, 발톱, 눈꺼풀 테두리의 색


def _axes(lo, hi, h):
    return [np.arange(a, b + h, h, dtype=np.float32) for a, b in zip(lo, hi)]


def _iso(f, lo, hi, h, mirror=False):
    """거리 함수가 0인 겉면. mirror면 x>=0 쪽만 계산해 왼쪽에 뒤집어 붙인다."""
    return _surface(shape.field(f, *_axes(lo, hi, h)), lo, h, mirror)


def _surface(a, lo, h, mirror):
    if mirror:
        a = np.concatenate([a[:0:-1], a], 0)
        lo = (-(a.shape[0] // 2) * h, *lo[1:])
    p, i, _, _ = marching_cubes(a, 0, spacing=(h, h, h), mask=mesh.crossed(a))
    return (p + V(*lo)).astype(np.float32), i[:, ::-1].astype(np.int64)


def _fewer(p, i, faces):
    return mesh.fewer(p, i, faces) if len(i) > faces else (p, i)


def _settle(p, i, f, steps):
    """면 수를 줄이며(_fewer) 어긋난 점을 겉면으로 되돌린다."""
    p = np.asarray(p, np.float32)
    d = f(p)
    out = grad(f, p, here=d)  # 조금만 옮기니 겉면으로 가는 방향은 한 번만 잰다
    for _ in range(steps):
        moved = p - out * np.clip(d, -0.003, 0.003)[:, None]
        far = f(moved)
        closer = np.abs(far) < np.abs(d)  # 입속처럼 깊이 접힌 곳에서는 더 멀어지기도 한다
        p, d = np.where(closer[:, None], moved, p), np.where(closer, far, d)
    return p.astype(np.float32), np.asarray(i)


def _outward(p, i, n):
    """면이 법선과 같은 쪽을 보게 뒤집는다."""
    q = p[i]
    away = (np.cross(q[:, 1] - q[:, 0], q[:, 2] - q[:, 0]) * n[i].mean(1)).sum(1) < 0
    return np.where(away[:, None], i[:, ::-1], i).astype(np.uint32)


def _smooth_normals(p, i):
    q = p[i]
    face = np.cross(q[:, 1] - q[:, 0], q[:, 2] - q[:, 0])
    n = np.stack([np.bincount(i.ravel(), np.repeat(face[:, k], 3), len(p)) for k in range(3)], 1)
    return nrm(n).astype(np.float32)


def _part(p, i, n, color):
    c = np.empty((len(p), 3), np.float32)
    c[:] = color
    return {"p": p.astype(np.float32), "n": n.astype(np.float32), "c": c, "i": _outward(p, i, n)}


def _nose_field(B):
    size = V(*B.NOSE_S)

    def nose(p):
        q = (fold(p) - B.NOSE * V(0, 1, 1)) / size
        d = ell(q, (0, 0.002, 0.0015), (0.0138, 0.0100, 0.0088))
        d = smin(d, ell(q, (0.0068, 0.001, -0.0015), (0.0078, 0.0092, 0.0068)), 0.004)
        d = smin(d, ell(q, (0, 0.001, -0.0060), (0.0050, 0.0085, 0.0060)), 0.004)
        hole = ell(q, (0.0062, -0.0078, -0.0008), (0.0029, 0.0062, 0.0023), ry(-24))
        slit = cone(q, (0.0066, -0.0070, -0.0010), (0.0128, -0.0028, -0.0034), 0.0012, 0.0007)
        d = smax(d, -np.minimum(hole, slit), 0.0016)
        groove = cone(q, (0, -0.0100, 0.0005), (0, -0.0088, -0.0120), 0.0007, 0.0009)
        return smax(d, -groove, 0.0014) * min(B.NOSE_S)

    return nose


def _claws(B):
    k = B.paw

    def claws(p):
        q, d = fold(p), None
        for y in (shape.fpaw(), B.HPAW):
            for tx, ty in (
                (-0.0122, -0.012),
                (-0.0043, -0.019),
                (0.0043, -0.019),
                (0.0122, -0.012),
            ):
                x0, y0 = 0.043 + tx * k, y + ty * k - 0.0085 * k
                c = cone(q, (x0, y0, 0.0105), (x0, y0 - 0.0060, 0.0050), 0.0022, 0.0008)
                d = c if d is None else np.minimum(d, c)
        return d

    points, faces, count = [], [], 0
    for lo, hi in (
        ((0.018, -0.20, 0), (0.07, -0.125, 0.02)),
        ((0.018, 0.09, 0), (0.07, 0.15, 0.02)),
    ):
        p, i = _iso(claws, lo, hi, 0.0009)
        for q, j in ((p, i), (p * V(-1, 1, 1), i[:, ::-1])):
            points.append(q)
            faces.append(j + count)
            count += len(q)
    return np.concatenate(points), np.concatenate(faces)


def _eye_axes(B, s):
    """눈알 가운데, 보는 방향, 옆, 위. s는 왼쪽 -1, 오른쪽 1"""
    gaze, center = B.GAZE * V(s, 1, 1), B.EYE * V(s, 1, 1)
    side = nrm(np.cross(gaze, V(0, 0, 1)))
    return center, gaze, side, np.cross(side, gaze)


def _eyes(B, rings=24, around=48):
    points, faces = [], []
    turn = 2 * np.pi * np.arange(around) / around
    for s in (-1, 1):
        center, gaze, side, up = _eye_axes(B, s)
        first = len(points) and sum(len(x) for x in points)
        a = (np.pi * 0.72 * np.arange(1, rings + 1) / rings)[:, None, None]
        circle = side * np.cos(turn)[:, None] + up * np.sin(turn)[:, None]
        points.append((center + gaze * B.EYE_R)[None])
        points.append((center + B.EYE_R * (gaze * np.cos(a) + np.sin(a) * circle)).reshape(-1, 3))
        j, nxt = np.arange(around), (np.arange(around) + 1) % around
        faces.append(np.stack([np.full(around, first), first + 1 + j, first + 1 + nxt], 1))
        for k in range(rings - 1):
            x, y = first + 1 + k * around + j, first + 1 + k * around + nxt
            faces += [np.stack([x, x + around, y + around], 1), np.stack([x, y + around, y], 1)]
    p, i = np.concatenate(points), np.concatenate(faces)
    m = np.where(p[:, :1] < 0, V(-1, 1, 1), V(1, 1, 1))
    n = nrm(p - B.EYE * m)
    # 눈에 비친 빛이 작고 눈꺼풀 바로 밑에 맺히게, 겉면을 실제보다 볼록하고 조금 아래를 보는 것으로 칠한다.
    # 공 모양 그대로면 가운데에 크게 번들거려 단추 눈으로 보인다
    gaze = B.GAZE * m
    shine = nrm(n + 0.30 * (n - (n * gaze).sum(1, keepdims=True) * gaze) - V(0, 0, 0.10))
    # 눈동자 색: 가운데(동공)부터의 각도로 정한다
    angle = np.degrees(
        np.arccos(
            np.clip(((p - B.EYE * m) * (getattr(B, "LOOK", B.GAZE) * m)).sum(1) / B.EYE_R, -1, 1)
        )
    )
    c = np.tile(V(0.05, 0.034, 0.03), (len(p), 1))
    for color, t in (
        (V(*B.IRIS) * 0.4, step(60, 55, angle)),
        (V(*B.IRIS), step(55, 46, angle) * step(30, 38, angle) * 0.85),
        (V(0.001, 0.001, 0.001), step(33, 29, angle)),
    ):
        c = c + (color - c) * t[:, None]
    return _part(p, i, shine, c)


def _lids(B, around=72):
    """검은 눈꺼풀: 눈알에 닿은 가장자리에서 살 위로 얇게 덮는 띠. 살에 뚫은 눈구멍의 거친 가장자리를 가린다.
    재는 동안 B의 눈을 감겨 두므로, B를 읽는 다른 일과 같이 하지 않는다"""
    shape.use(B)
    points, faces = [], []
    a, b = B.OPEN[0] * 0.955, B.OPEN[1] * 0.94
    open_, B.OPEN = B.OPEN, (1e-5, 1e-5)  # 눈을 감은 살의 모양
    closed = lambda p: sdf(fold(p))
    edges, lifted, highs = [], [], []
    for s in (-1, 1):
        center, gaze, side, up = _eye_axes(B, s)
        t = 2 * np.pi * np.arange(around) / around
        x = a * np.cos(t) + s * B.APEX * B.EYE_R * np.sin(t) ** 2
        y = b * np.sin(t) * (1 - 0.12 * s * np.cos(t)) + B.SLANT * s * x
        z = np.sqrt(np.maximum((B.EYE_R + 0.0002) ** 2 - x**2 - y**2, 0))
        flat = x[:, None] * side + y[:, None] * up
        q = center + flat + z[:, None] * gaze
        out = nrm(q - center)
        tx, ty = -a * np.sin(t) + s * B.APEX * B.EYE_R * np.sin(2 * t), b * np.cos(t)
        away = nrm(ty[:, None] * side - tx[:, None] * up)
        edges.append([q - out * 0.0005, q + out * 0.0004])
        # 눈꼬리와 눈앞머리: 검은 테가 양쪽 끝에서 뾰족하게 길어진다. 눈앞머리는 더 길고 아래로 처진다
        inner = s * np.cos(t) > 0
        tip = np.abs(np.cos(t)) ** 9 * B.EYE_R * np.where(inner, 0.46, 0.36)
        tip = tip * (0.35 if B.VEIL else 1)
        corner = (np.sign(np.cos(t)) * tip)[:, None] * side - (tip * inner * 0.35)[:, None] * up
        for wide, high in (
            (0.0004, 0.0003),
            (0.0008 + 0.8 * B.EYE_RIM, 0.0003),
            (0.0013 + B.EYE_RIM, -0.0005),
        ):
            lifted.append(q + away * wide + corner * min(wide / 0.0008, 1) + out * 0.0012)
            highs.append(np.full(around, high))
    p, high = np.concatenate(lifted), np.concatenate(highs)
    for _ in range(6):  # 두 눈의 세 줄을 한꺼번에 살 위로 옮긴다
        p = p - grad(closed, p) * (closed(p) - high)[:, None]
    lifted = np.split(p, len(lifted))
    for rows in (edges[0] + lifted[:3], edges[1] + lifted[3:]):
        first = sum(len(v) for v in points)
        points.append(np.concatenate(rows))
        j, nxt = np.arange(around), (np.arange(around) + 1) % around
        for k in range(len(rows) - 1):
            u, v = first + k * around, first + (k + 1) * around
            faces += [np.stack([u + j, v + j, v + nxt], 1), np.stack([u + j, v + nxt, u + nxt], 1)]
    B.OPEN = open_
    p, i = np.concatenate(points), np.concatenate(faces)
    n = _smooth_normals(p, i)
    c = np.repeat([B.EYE * V(-1, 1, 1), B.EYE], len(p) // 2, 0)
    if ((n * (p - c)).sum(1) < 0).mean() > 0.5:
        i, n = i[:, ::-1], -n
    # 젖은 살이지만 얇아서, 굽은 대로 빛을 받으면 눈을 두른 회색 고리로 보인다
    gaze = np.repeat([B.GAZE * V(-1, 1, 1), B.GAZE], len(p) // 2, 0)
    n = nrm(0.15 * n + gaze)
    return {"EyeRim": _part(p, i, n, DARK)}


def _small(B):
    """코, 발톱, 눈"""
    shape.use(B)
    nose = _nose_field(B)
    y, z = B.NOSE[1], B.NOSE[2]
    lo, hi = (0, y - 0.016, z - 0.018), (0.019, y + 0.016, z + 0.016)
    p, i = _settle(*_fewer(*_iso(nose, lo, hi, 0.00045, True), NOSE_FACES), nose, 2)
    q, j = _claws(B)
    return {
        "Nose": _part(p, i, grad(nose, p), DARK),
        "Claws": _part(q, j, _smooth_normals(q, j), DARK),
        "Eye": _eyes(B),
    }


def _do(work, *args):
    return work(*args)


def make_body(B):
    """부위 이름 → {p 점, n 법선, c 색, i 삼각형}. 살(Skin)의 색은 아직 없다(color_skin). Grid는 살까지의 거리"""
    skin = shape.Shared(shape.skin)
    lo, hi = (0, min(-0.325, B.NOSE[1] - 0.022), -0.004), (B.XMAX, 0.292, 0.455)
    axes = _axes(lo, hi, 0.0014)
    grid = shape.Grid(shape.field(skin, *axes), *axes)
    p, i = _surface(grid.d, lo, 0.0014, True)
    # 살의 면을 줄이는 일은 나눌 수 없어서, 그동안 옆 프로세스(beside.py)가 나머지 부위를 만든다
    (p, i), lids, small = beside.share(_do, [(_fewer, p, i, SKIN_FACES), (_lids, B), (_small, B)])
    p, i = _settle(p, i, skin, 3)
    return {"Skin": _part(p, i, grad(skin, p), 0), "Grid": grid, **lids, **small}


def color_skin(B, body):
    """살에 품종의 색을 넣는다. 옆에서 털을 심는 동안 하므로 B를 고치지 않는다"""
    S = body["Skin"]
    return {**body, "Skin": {**S, "c": np.asarray(B.skin(S["p"], S["n"]), np.float32)}}
