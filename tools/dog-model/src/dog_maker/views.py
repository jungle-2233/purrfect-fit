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
    x, y = x.astype(np.int32), y.astype(np.int32)
    seen = np.flatnonzero((x >= 0) & (y >= 0) & (x < size) & (y < size))
    # 먼 것부터 찍어 가까운 것이 남게 한다. 0.02mm 단위로 줄 세우면 몇 배 빠르다
    far = ((z[seen].max(initial=0) - z[seen]) * 50000).astype(np.uint16)
    seen = seen[np.argsort(far, kind="stable")]
    top = np.full((size, size), -1)  # 칸마다 맨 앞에 남은 점
    top[y[seen], x[seen]] = seen
    hit = top >= 0
    who, depth = np.full((size, size), -1), np.full((size, size), 9.0)
    im = np.full((size, size, 3), 0.82)
    who[hit], im[hit], depth[hit] = ids[top[hit]], color[top[hit]], z[top[hit]]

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
        y, x = np.nonzero(
            (who < 0) & (near >= 0)
        )  # 털이 있는 칸 옆의 빈칸. 옆 칸들의 평균으로 메운다
        total, count = np.zeros((len(y), 3)), np.zeros(len(y))
        for dy in (-1, 0, 1):
            for dx in (-1, 0, 1):
                at = (y + dy).clip(0, size - 1), (x + dx).clip(0, size - 1)
                full = who[at] >= 0
                total += im[at] * full[:, None]
                count += full
        im[y, x] = total / count[:, None]
        who[y, x] = near[y, x]
    return (np.clip(im, 0, 1) * 255).astype(np.uint8), who
