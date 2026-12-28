"""만든 3D를 화면 없이 숫자 계산만으로 찍는다. 털을 점으로 찍고 빈틈을 메운다."""

import numpy as np
from scipy import ndimage as nd

CENTER = np.array([0, -0.03, 0.205])
SPAN = 0.66  # 화면 한 변에 담는 길이(m)


def splat(b, points, ids, color, az, el, size):
    """az, el 쪽에서 본 그림과, 칸마다 어느 털인지. b는 Bin, color는 점마다의 색(0~1)"""
    a, e = np.radians([az, el])
    look = np.array([np.sin(a) * np.cos(e), -np.cos(a) * np.cos(e), np.sin(e)])
    right = np.cross(-look, [0, 0, 1])
    right /= np.linalg.norm(right)
    up = np.cross(right, -look)
    k = size / SPAN

    def place(p):
        q = p - CENTER
        return (q @ right) * k + size / 2, size / 2 - (q @ up) * k, -(q @ look)

    x, y, z = place(points)
    x, y = x.astype(int), y.astype(int)
    seen = np.flatnonzero((x >= 0) & (y >= 0) & (x < size) & (y < size))
    seen = seen[np.argsort(-z[seen])]  # 먼 것부터 찍어 가까운 것이 남게
    who = np.full((size, size), -1)
    im = np.full((size, size, 3), 0.82)
    depth = np.full((size, size), 9.0)
    who[y[seen], x[seen]] = ids[seen]
    im[y[seen], x[seen]] = color[seen]
    depth[y[seen], x[seen]] = z[seen]

    for part in ("Eye", "Nose"):
        v = b.arr(part + "P").reshape(-1, 3)
        x, y, z = place(np.stack([v[:, 0], -v[:, 2], v[:, 1]], 1))
        x, y = x.astype(int), y.astype(int)
        ok = (x >= 0) & (x < size - 1) & (y >= 0) & (y < size - 1)
        ok &= z < depth[np.where(ok, y, 0), np.where(ok, x, 0)] + 0.002
        for dy in (0, 1):
            for dx in (0, 1):
                im[y[ok] + dy, x[ok] + dx] = 0.06

    for _ in range(3):
        near = nd.maximum_filter(who, 3)
        hole = (who < 0) & (near >= 0)
        share = nd.uniform_filter((who >= 0).astype(float), 3)
        mean = [nd.uniform_filter(np.where(who >= 0, im[..., c], 0), 3) for c in range(3)]
        im[hole] = np.stack(mean, -1)[hole] / share[hole][:, None]
        who[hole] = near[hole]
    return (np.clip(im, 0, 1) * 255).astype(np.uint8), who
