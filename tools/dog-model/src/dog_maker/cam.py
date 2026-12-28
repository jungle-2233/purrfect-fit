import numpy as np
from scipy.optimize import least_squares
from scipy.spatial.transform import Rotation as Ro


# 카메라: x 오른쪽, y 아래, z 앞
def proj(P, c, f, w, h):
    q = Ro.from_rotvec(c[:3]).apply(P) + c[3:6]
    return np.stack([q[:, 0] / q[:, 2] * f + w / 2, q[:, 1] / q[:, 2] * f + h / 2], 1), q[:, 2]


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
