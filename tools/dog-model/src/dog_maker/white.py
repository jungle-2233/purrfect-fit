"""사진 조명의 색: 화면 전체(밝은 쪽 평균)와 코(검고 색이 없는 곳)가 같은 쪽으로 치우쳤을 때만, 둘 중 약한 만큼 걷어 낸다"""

import numpy as np

from .cam import proj

lin = lambda a: np.where(a <= 0.04045, a / 12.92, ((a + 0.055) / 1.055) ** 2.4)


def cast(im, cam=None, f=None, nose=None, ns=1.0):
    a = lin(np.asarray(im, float) / 255.0)
    v = (a.max(2) > 0.004) & (a.max(2) < 0.97)
    p = a[v]
    e1 = np.power(np.power(p, 5).mean(0), 1 / 5) if len(p) > 100 else np.ones(3)
    c = lambda e: np.array([np.log(e[0] / e[1]), np.log(e[2] / e[1])])
    g = c(e1)
    n = None
    if cam is not None:
        h, w = a.shape[:2]
        u, z = proj(np.array([nose]), np.array(cam), f, w, h)
        r = max(3, 0.0085 * ns * f / z[0])
        y, x = np.mgrid[:h, :w]
        m = np.hypot(x - u[0, 0], y - u[0, 1]) < r
        if m.sum() > 12:
            q = a[m]
            L = q.sum(1)
            s = (L >= np.percentile(L, 55)) & (L < 2.8)
            n = c(np.median(q[s], 0) + 1e-3)
    if n is None:
        t = g * 0.4
    else:
        t = np.where(np.sign(g) == np.sign(n), np.sign(g) * np.minimum(abs(g), abs(n)), 0)
    t = np.sign(t) * np.maximum(np.abs(t) - 0.05, 0)
    t = t * (
        0.35 + 0.50 * float(np.clip((np.abs(t).max() - 0.35) / 0.45, 0, 1))
    )  # 약한 기운은 조금만 뺀다. 보호자는 사진 속 색과 견준다
    k = np.exp(-np.array([t[0], 0, t[1]]))
    k /= k @ np.array([0.2126, 0.7152, 0.0722]) / 1.0
    return np.clip(k, 0.4, 2.8), g, n
