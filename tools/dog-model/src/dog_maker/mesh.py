"""삼각형 그물의 면 수 줄이기와 겉면이 지나는 칸 찾기를 numba로 쓴 것.
fewer는 fast_simplification(C++)과 셈의 차례까지 같아서 점과 면이 끝자리까지, 순서까지 같다. 그쪽은 안 쓰는 값까지 삼각형마다
152바이트씩 들고 다녀 느리고, 도는 동안 파이썬을 붙잡아 옆 스레드까지 멈춘다."""

import fast_simplification
import numpy as np

from .fast import instead, kernel
from .shape import _POOL, CORES


@kernel
def _least(a, b):
    """C의 fmin. 한쪽이 숫자가 아니면 다른 쪽"""
    return a if a < b or b != b else b


@kernel
def _far(q, x, y, z):
    return (
        q[0] * x * x + 2 * q[1] * x * y + 2 * q[2] * x * z + 2 * q[3] * x + q[4] * y * y
        + 2 * q[5] * y * z + 2 * q[6] * y + q[7] * z * z + 2 * q[8] * z + q[9]
    )  # fmt: skip


@kernel
def _det(a, b, c, d, e, f, g, h, i):
    return a * e * i + c * d * h + b * f * g - c * e * g - a * f * h - b * d * i


@kernel
def _merged(i, j, at, plane, edge):
    """점 i와 j를 하나로 합칠 때 가장 알맞은 자리와 겉면에서 벗어나는 정도 → (정도, x, y, z)"""
    a, b = plane[i], plane[j]
    q = (
        a[0] + b[0], a[1] + b[1], a[2] + b[2], a[3] + b[3], a[4] + b[4],
        a[5] + b[5], a[6] + b[6], a[7] + b[7], a[8] + b[8], a[9] + b[9],
    )  # fmt: skip
    det = _det(q[0], q[1], q[2], q[1], q[4], q[5], q[2], q[5], q[7])
    if det != 0 and not (edge[i] and edge[j]):
        x = -1 / det * _det(q[1], q[2], q[3], q[4], q[5], q[6], q[5], q[7], q[8])
        y = 1 / det * _det(q[0], q[2], q[3], q[1], q[5], q[6], q[2], q[7], q[8])
        z = -1 / det * _det(q[0], q[1], q[3], q[1], q[4], q[6], q[2], q[5], q[8])
        return _far(q, x, y, z), x, y, z
    ax, ay, az, bx, by, bz = at[i, 0], at[i, 1], at[i, 2], at[j, 0], at[j, 1], at[j, 2]
    cx, cy, cz = (ax + bx) / 2, (ay + by) / 2, (az + bz) / 2
    one, two, mid = _far(q, ax, ay, az), _far(q, bx, by, bz), _far(q, cx, cy, cz)
    best = _least(one, _least(two, mid))
    if mid == best:
        return best, cx, cy, cz
    if two == best:
        return best, bx, by, bz
    return best, ax, ay, az


@kernel
def _measure(tri, at, plane, edge, err):
    """면마다 세 변을 합칠 때의 정도와, 그 가운데 가장 작은 것"""
    for t in range(len(tri)):
        a, b, c = tri[t, 0], tri[t, 1], tri[t, 2]
        err[t, 0] = _merged(a, b, at, plane, edge)[0]
        err[t, 1] = _merged(b, c, at, plane, edge)[0]
        err[t, 2] = _merged(c, a, at, plane, edge)[0]
        err[t, 3] = _least(err[t, 0], _least(err[t, 1], err[t, 2]))


@kernel
def _turns_over(x, y, z, i, j, tri, gone, up, at, first, many, whose, corner, drop):
    """점 i를 (x, y, z)로 옮기면 뒤집히거나 납작해지는 면이 있는지. drop: i와 j가 다 있어 없어질 면"""
    for k in range(many[i]):
        t = whose[first[i] + k]
        if gone[t]:
            continue
        s = corner[first[i] + k]
        a, b = tri[t, (s + 1) % 3], tri[t, (s + 2) % 3]
        if a == j or b == j:
            drop[k] = 1
            continue
        ax, ay, az = at[a, 0] - x, at[a, 1] - y, at[a, 2] - z
        far = np.sqrt(ax * ax + ay * ay + az * az)
        ax, ay, az = ax / far, ay / far, az / far
        bx, by, bz = at[b, 0] - x, at[b, 1] - y, at[b, 2] - z
        far = np.sqrt(bx * bx + by * by + bz * bz)
        bx, by, bz = bx / far, by / far, bz / far
        if abs(bx * ax + by * ay + bz * az) > 0.999:
            return True
        nx, ny, nz = ay * bz - az * by, az * bx - ax * bz, ax * by - ay * bx
        far = np.sqrt(nx * nx + ny * ny + nz * nz)
        nx, ny, nz = nx / far, ny / far, nz / far
        drop[k] = 0
        if up[t, 0] * nx + up[t, 1] * ny + up[t, 2] * nz < 0.2:
            return True
    return False


@kernel
def _link(tri, first, many, whose, corner):
    """점마다 그 점이 든 면들: whose[first부터 many개], corner는 그 면의 몇 번째 점인지"""
    many[:] = 0
    for t in range(len(tri)):
        for j in range(3):
            many[tri[t, j]] += 1
    start = 0
    for i in range(len(first)):
        first[i] = start
        start += many[i]
        many[i] = 0
    for t in range(len(tri)):
        for j in range(3):
            i = tri[t, j]
            whose[first[i] + many[i]] = t
            corner[first[i] + many[i]] = j
            many[i] += 1


@kernel
def _edges(tri, first, many, whose, edge):
    """그물의 끝에 있는 점: 이웃한 점이 둘레의 면들에 한 번만 나오는 자리"""
    seen, times = np.empty(3 * many.max() + 1, np.int32), np.empty(3 * many.max() + 1, np.int32)
    for i in range(len(first)):
        n = 0
        for k in range(many[i]):
            for c in range(3):
                j, at = tri[whose[first[i] + k], c], 0
                while at < n and seen[at] != j:
                    at += 1
                if at == n:
                    seen[n], times[n] = j, 0
                    n += 1
                times[at] += 1
        for k in range(n):
            if times[k] == 1:
                edge[seen[k]] = 1


@kernel
def _planes(tri, at, up, plane):
    """면마다 방향, 점마다 둘레의 면들까지의 거리를 재는 식의 합"""
    for t in range(len(tri)):
        a, b, c = tri[t, 0], tri[t, 1], tri[t, 2]
        ux, uy, uz = at[b, 0] - at[a, 0], at[b, 1] - at[a, 1], at[b, 2] - at[a, 2]
        vx, vy, vz = at[c, 0] - at[a, 0], at[c, 1] - at[a, 1], at[c, 2] - at[a, 2]
        x, y, z = uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx
        far = np.sqrt(x * x + y * y + z * z)
        x, y, z = x / far, y / far, z / far
        up[t, 0], up[t, 1], up[t, 2] = x, y, z
        w = -(at[a, 0] * x + at[a, 1] * y + at[a, 2] * z)
        for i in (a, b, c):
            q = plane[i]
            q[0] += x * x
            q[1] += x * y
            q[2] += x * z
            q[3] += x * w
            q[4] += y * y
            q[5] += y * z
            q[6] += y * w
            q[7] += z * z
            q[8] += z * w
            q[9] += w * w


@kernel
def _collapse(at, tri, up, plane, edge, err, first, many, whose, corner, faces, hard):
    n = len(at)
    gone, dirty = np.zeros(len(tri), np.uint8), np.zeros(len(tri), np.uint8)
    drops, others, cost = np.empty((2, 64), np.uint8), np.empty(256, np.int32), np.empty(256)
    left, used = len(tri), 0
    for turn in range(100):
        if left <= faces:
            break
        if turn % 5 == 0:
            if turn:
                keep = np.flatnonzero(gone == 0)
                tri, err, up = tri[keep], err[keep], up[keep]
                gone, dirty = np.zeros(len(tri), np.uint8), np.zeros(len(tri), np.uint8)
                _link(tri, first, many, whose, corner)
            used = 3 * len(tri)
        dirty[:] = 0
        most = 0.000000001 * np.power(np.float64(turn + 3), hard)
        for t in range(len(tri)):
            if err[t, 3] > most or gone[t] or dirty[t]:
                continue
            for j in range(3):
                if not err[t, j] < most:
                    continue
                a, b = tri[t, j], tri[t, (j + 1) % 3]
                if edge[a] != edge[b]:
                    continue
                _, x, y, z = _merged(a, b, at, plane, edge)
                room = max(many[a], many[b])
                if room > drops.shape[1]:
                    drops = np.empty((2, 2 * room), np.uint8)
                    others, cost = np.empty(8 * room, np.int32), np.empty(8 * room)
                if _turns_over(
                    x, y, z, a, b, tri, gone, up, at, first, many, whose, corner, drops[0]
                ):
                    continue
                if _turns_over(
                    x, y, z, b, a, tri, gone, up, at, first, many, whose, corner, drops[1]
                ):
                    continue
                at[a, 0], at[a, 1], at[a, 2] = x, y, z
                for k in range(10):
                    plane[a, k] = plane[b, k] + plane[a, k]
                if used + many[a] + many[b] > len(whose):
                    whose = np.concatenate((whose, np.empty(len(whose), np.int32)))
                    corner = np.concatenate((corner, np.empty(len(corner), np.int8)))
                start, known = used, 0
                for side, i in enumerate((a, b)):
                    for k in range(many[i]):
                        r = first[i] + k
                        o = whose[r]
                        if gone[o]:
                            continue
                        if drops[side, k]:
                            gone[o] = 1
                            left -= 1
                            continue
                        c = corner[r]
                        tri[o, c] = a
                        dirty[o] = 1
                        # a에 닿은 두 변만 달라졌다. 변 하나를 두 면이 같이 쓰니 한 번 잰 것은 다시 쓴다
                        for d in (1, 2):
                            x, m = tri[o, (c + d) % 3], 0
                            while m < known and others[m] != x:
                                m += 1
                            if m == known:
                                others[m], cost[m] = x, _merged(a, x, at, plane, edge)[0]
                                known += 1
                            err[o, c if d == 1 else (c + 2) % 3] = cost[m]
                        err[o, 3] = _least(err[o, 0], _least(err[o, 1], err[o, 2]))
                        whose[used], corner[used] = o, corner[r]
                        used += 1
                count = used - start
                if count <= many[a]:
                    for k in range(count):
                        whose[first[a] + k], corner[first[a] + k] = (
                            whose[start + k],
                            corner[start + k],
                        )
                else:
                    first[a] = start
                many[a] = count
                break
            if left <= faces:
                break
    tri = tri[np.flatnonzero(gone[: len(tri)] == 0)]
    name = np.full(n, -1, np.int32)
    for t in range(len(tri)):
        for j in range(3):
            name[tri[t, j]] = 0
    kept = np.flatnonzero(name == 0)
    for i in range(len(kept)):
        name[kept[i]] = i
    for t in range(len(tri)):
        for j in range(3):
            tri[t, j] = name[tri[t, j]]
    return at[kept], tri


def _quick_fewer(p, i, faces):
    # 점과 면은 고치면서 쓰는 값이라 늘 새로 만든다
    at, tri = np.array(p, np.float64), np.array(i, np.int32)
    n, many = len(at), len(tri)
    err, up, plane = np.empty((many, 4)), np.empty((many, 3)), np.zeros((n, 10))
    edge, first, count = (np.zeros(n, kind) for kind in (np.uint8, np.int32, np.int32))
    whose, corner = np.empty(6 * many, np.int32), np.empty(6 * many, np.int8)
    _planes(tri, at, up, plane)
    ends = [many * k // CORES for k in range(CORES + 1)]
    ready = [
        _POOL.submit(_measure, tri[a:b], at, plane, edge.copy(), err[a:b])
        for a, b in zip(ends, ends[1:])
    ]
    _link(tri, first, count, whose, corner)
    _edges(tri, first, count, whose, edge)
    for one in ready:
        one.result()
    return _collapse(at, tri, up, plane, edge, err, first, count, whose, corner, faces, 2.0)


@instead(_quick_fewer)
def fewer(p, i, faces):
    """그물(점 p, 면 i)의 면을 faces개까지 줄인다"""
    return fast_simplification.simplify(p, i, target_count=faces, agg=2)


@kernel
def _crossed(d, out):
    nx, ny, nz = d.shape
    out[:, 0], out[:, :, 0] = False, False
    out[0] = False
    some, every = np.empty(nz, np.uint8), np.empty(nz, np.uint8)
    for x in range(nx - 1):
        for y in range(ny - 1):
            a, b, c, e = d[x, y], d[x, y + 1], d[x + 1, y], d[x + 1, y + 1]
            for z in range(nz):
                i, j, k, l = a[z] > 0, b[z] > 0, c[z] > 0, e[z] > 0
                some[z], every[z] = i | j | k | l, i & j & k & l
            to = out[x + 1, y + 1]
            for z in range(nz - 1):
                to[z + 1] = (some[z] | some[z + 1]) != (every[z] & every[z + 1])


def _quick_crossed(d):
    out = np.empty(d.shape, np.bool_)
    _crossed(d, out)
    return out


@instead(_quick_crossed)
def crossed(d):
    """격자 d의 칸(뒤쪽 모서리의 번호로 부른다)마다 0이 지나는지. 모서리 여덟 개의 부호가 섞여 있으면 지난다"""
    s, out = d > 0, np.zeros(d.shape, bool)
    corners = [s[tuple(slice(k, k - 1 or None) for k in at)] for at in np.ndindex(2, 2, 2)]
    out[1:, 1:, 1:] = np.any(corners, 0) != np.all(corners, 0)
    return out
