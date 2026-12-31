"""사진 조명의 색: 화면 전체(밝은 쪽 평균)와 코(검고 색이 없는 곳)가 같은 쪽으로 치우쳤을 때만, 둘 중 약한 만큼 걷어 낸다"""

import numpy as np

from . import fast
from .cam import proj

lin = lambda a: np.where(a <= 0.04045, a / 12.92, ((a + 0.055) / 1.055) ** 2.4)
LIN = lin(np.arange(256) / 255.0)  # 사진의 색은 256가지뿐이라 미리 계산해 둔다
LIN5 = np.power(LIN, 5)


def cast(im, cam=None, f=None, nose=None, ns=1.0, dog=None, colored=0.0):
    a = np.asarray(im)
    e, count = fast.mean_lit(a, LIN, LIN5)
    e1 = np.power(e, 1 / 5) if count > 100 else np.ones(3)
    c = lambda e: np.array([np.log(e[0] / e[1]), np.log(e[2] / e[1])])
    g = c(e1)
    # 색이 있는 강아지(colored)가 사진을 꽉 채우면 평균은 조명이 아니라 털의 색이다. 배경(dog의 바깥)도 같은 쪽으로 물든 만큼만
    # 조명으로 본다. 흰 강아지는 털에 도는 색이 조명이라 그대로 둔다
    if colored > 0:
        rest = a[~dog]
        light = LIN[rest.max(1)]
        rest = rest[(light > 0.004) & (light < 0.97)]
    if colored > 0 and len(rest) > 500:
        r = c(np.power(LIN5[rest].mean(0), 1 / 5))
        both = np.where(np.sign(g) == np.sign(r), np.sign(g) * np.minimum(abs(g), abs(r)), 0)
        g = g * (1 - colored) + both * colored
    n = None
    if cam is not None:
        h, w = a.shape[:2]
        u, z = proj(np.array([nose]), np.array(cam), f, w, h)
        r = max(3, 0.0085 * ns * f / z[0])
        x0, y0 = (int(max(at - r, 0)) for at in u[0])
        part = a[y0 : int(max(u[0, 1] + r + 2, 0)), x0 : int(max(u[0, 0] + r + 2, 0))]
        y, x = np.mgrid[: part.shape[0], : part.shape[1]]
        m = np.hypot(x + x0 - u[0, 0], y + y0 - u[0, 1]) < r
        if m.sum() > 12:
            q = LIN[part[m]]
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
