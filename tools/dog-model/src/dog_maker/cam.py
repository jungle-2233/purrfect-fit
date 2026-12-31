import numpy as np
from scipy.optimize import least_squares
from scipy.spatial.transform import Rotation as Ro

from . import fast


def turn(v):
    """회전 벡터 → 회전 행렬. 얼굴을 맞출 때 몇만 번 부르는데, scipy의 Rotation은 부를 때마다 준비가 길다"""
    a = float(np.sqrt(v @ v))
    if a < 1e-8:
        return Ro.from_rotvec(v).as_matrix()
    x, y, z = v / a
    s, c = np.sin(a), np.cos(a)
    k = 1 - c
    return np.array(
        [
            [c + x * x * k, x * y * k - z * s, x * z * k + y * s],
            [y * x * k + z * s, c + y * y * k, y * z * k - x * s],
            [z * x * k - y * s, z * y * k + x * s, c + z * z * k],
        ]
    )


# 카메라: x 오른쪽, y 아래, z 앞
def proj(P, c, f, w, h):
    q = P @ turn(c[:3]).T + c[3:6]
    return np.stack([q[:, 0] / q[:, 2] * f + w / 2, q[:, 1] / q[:, 2] * f + h / 2], 1), q[:, 2]


@fast.instead(fast.turns)
def turns(v):
    """회전 벡터 여러 개 → 회전 행렬 여러 개"""
    a = np.sqrt((v * v).sum(1))
    x, y, z = (v / np.maximum(a, 1e-12)[:, None]).T
    s, c = np.sin(a), np.cos(a)
    k = 1 - c
    return np.stack(
        [
            np.stack([c + x * x * k, x * y * k - z * s, x * z * k + y * s], 1),
            np.stack([y * x * k + z * s, c + y * y * k, y * z * k - x * s], 1),
            np.stack([z * x * k - y * s, z * y * k + x * s, c + z * z * k], 1),
        ],
        1,
    )


def projs(P, C, f, w, h):
    """카메라 여러 대(C)로 한꺼번에 proj → (카메라, 점, 2), (카메라, 점)"""
    q = P @ turns(C[:, :3]).transpose(0, 2, 1) + C[:, None, 3:]
    return q[..., :2] / q[..., 2:] * f + np.array([w / 2, h / 2]), q[..., 2]


def best_camera(errors, c, **how):
    """errors(카메라 여러 대) → 카메라마다의 틀린 정도. 기울기를 잴 카메라 여섯 대를 한 번에 재서 하나씩 잴 때보다 몇 배 빠르다"""
    nudge = np.r_[np.zeros((1, 6)), np.eye(6)] * 1e-7

    def slope(c):
        e = errors(c + nudge)
        return (e[1:] - e[0]).T / 1e-7

    return least_squares(lambda c: errors(c[None])[0], c, jac=slope, **how)


def start(yaw, pitch, roll, D, at):
    # 머리가 카메라를 정면으로 보는 자세에서 시작
    base = np.array([[1, 0, 0], [0, 0, -1], [0, 1, 0]], float)  # x→x, z→-y, y→z
    R = Ro.from_euler("zxy", [roll, pitch, yaw], degrees=True).as_matrix() @ base
    return np.r_[Ro.from_matrix(R).as_rotvec(), -R @ at + np.array([0, 0, D])]


def fit(P3, p2, wt, f, w, h, inits, at):
    best = None
    for y, p, r, D in inits:
        c0 = start(y, p, r, D, at)
        g = lambda c: ((proj(P3, c, f, w, h)[0] - p2) * wt[:, None]).ravel()
        s = least_squares(
            g, c0, loss="soft_l1", f_scale=8, x_scale=np.r_[0.1, 0.1, 0.1, 0.02, 0.02, 0.05]
        )
        if (proj(P3, s.x, f, w, h)[1] > 0).all() and (best is None or s.cost < best.cost):
            best = s
    return best


def fit_body(P3, p2, wt, sz, f, w, h):
    """사진 속 몸을 찍은 카메라. 짝지은 자리(P3 ↔ p2)로 맞추고, 카메라와 어긋난 정도(sz로 나눈 가운데 값)를 돌려준다"""
    x_ = np.r_[0.1, 0.1, 0.1, 0.02, 0.02, 0.1]

    def fit_(c, s, n, few=1):
        """few: 점을 몇 개에 하나씩만 볼지"""
        P, p, t = P3[::few], p2[::few], wt[::few, None]
        g = lambda C: ((projs(P, C, f, w, h)[0] - p) / sz * t).reshape(len(C), -1)
        return best_camera(g, c, loss="cauchy", f_scale=s, x_scale=x_, max_nfev=n)

    D = f * 0.5 / np.hypot(*(p2.max(0) - p2.min(0)))
    at = (np.median(p2, 0) - [w / 2, h / 2]) / f * D
    best = None
    few = max(len(P3) // 150, 1)  # 어느 쪽에서 찍었는지만 고를 때는 150점이면 된다
    for yaw in range(0, 360, 30):
        s = fit_(
            start(yaw, 12, 0, D, np.array([0, 0, 0.19])) + np.r_[0, 0, 0, at, 0], 0.35, 12, few
        )
        if s.x[5] > 0 and (best is None or s.cost < best.cost):
            best = s
    if best is None:
        return None, 9.0
    c = fit_(best.x, 0.25, 40).x
    e = np.hypot(*(proj(P3, c, f, w, h)[0] - p2).T) / sz
    return c, float(np.median(e[wt > 0.2])) if (wt > 0.2).sum() > 20 else 9.0
