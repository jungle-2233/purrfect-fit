import numpy as np
from scipy.optimize import least_squares
from scipy.spatial.transform import Rotation as Ro

from . import fast, seek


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

    s = least_squares(lambda c: errors(c[None])[0], c, jac=slope, **how)
    return s.x, s.cost


@fast.instead(seek.body)
def body_camera(P, p, t, sz, f, w, h, c, wide, scale, most):
    """몸의 자리(P)가 사진 속 자리(p)에 오는 카메라와 그때의 틀린 정도. t: 자리마다의 무게, c: 시작하는 카메라"""
    g = lambda C: ((projs(P, C, f, w, h)[0] - p) / sz * t[:, None]).reshape(len(C), -1)
    return best_camera(g, c, loss="cauchy", f_scale=scale, x_scale=wide, max_nfev=most)


def face_errors(C, P, p, f, w, h, S, nose, near, eye, side):
    """카메라(C의 줄)마다 눈과 코(P, 코가 마지막)가 사진 속 자리(p)에서 어긋난 정도. S: 한 눈금(픽셀),
    nose: 사진 속 코의 너비(모르면 0), near: 거리 1에서 보일 코의 너비, eye: 하나만 보이는 눈이 어느 쪽인지(둘 다 보이면 0)"""
    u, z = projs(P, C, f, w, h)
    r = ((u - p) / S).reshape(len(C), -1)
    r[:, -2:] *= 0.8
    r = [r]
    if nose > 0:
        r.append((near / z[:, -1:] - nose) / S / 2.0)
    if eye != 0:  # 옆얼굴: 안 보이는 눈은 머리 뒤에 있어야 한다
        behind = -eye * turns(C[:, :3])[:, 2, :1]
        r.append(np.maximum(0, 0.55 - behind) * 4 + np.maximum(0, 0.90 - behind) * side)
    return np.concatenate(r, 1)


def height(C):
    """카메라(C의 줄)마다 얼굴을 내려다본 각도(도)"""
    p = -(C[:, None, 3:] @ turns(C[:, :3]))[:, 0] - np.array([0, -0.2, 0.33])
    return np.degrees(np.arcsin(p[:, 2] / np.linalg.norm(p, axis=1)))


@fast.instead(seek.face)
def face_camera(P, p, f, w, h, S, nose, near, eye, side, D, sine, tilt, two, c, wide, most):
    """얼굴을 찍은 카메라와 그때의 틀린 정도. face_errors가 받는 값에 이어, D: 있을 만한 거리,
    sine과 tilt: 얼굴이 기운 정도와 그것을 믿는 정도, two: 내려다본 각도를 믿는 정도"""

    def errors(C):
        return np.c_[
            face_errors(C, P, p, f, w, h, S, nose, near, eye, side),
            (C[:, 5] - D) / D * 1.5,
            (turns(C[:, :3])[:, 0, 2] - sine) * tilt,
            (height(C) - 8) / 20 * two,
        ]

    return best_camera(errors, c, loss="soft_l1", x_scale=wide, max_nfev=most)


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
        return body_camera(P3[::few], p2[::few], wt[::few], sz, f, w, h, c, x_, s, n)

    D = f * 0.5 / np.hypot(*(p2.max(0) - p2.min(0)))
    at = (np.median(p2, 0) - [w / 2, h / 2]) / f * D
    best = None
    few = max(len(P3) // 150, 1)  # 어느 쪽에서 찍었는지만 고를 때는 150점이면 된다
    for yaw in range(0, 360, 30):
        s = fit_(
            start(yaw, 12, 0, D, np.array([0, 0, 0.19])) + np.r_[0, 0, 0, at, 0], 0.35, 12, few
        )
        if s[0][5] > 0 and (best is None or s[1] < best[1]):
            best = s
    if best is None:
        return None, 9.0
    c = fit_(best[0], 0.25, 40)[0]
    e = np.hypot(*(proj(P3, c, f, w, h)[0] - p2).T) / sz
    return c, float(np.median(e[wt > 0.2])) if (wt > 0.2).sum() > 20 else 9.0
