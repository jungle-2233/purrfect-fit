"""사진 속 코의 너비.
코를 가로지르는 어두운 폭은 밝은 얼굴에서는 잘 맞지만, 검은 얼굴에서는 못 재거나 둘레의 털까지 코로 잰다. 그래서 SigLIP이 본 머리의
특징으로 짐작한 너비와 함께 쓰고, 둘이 크게 다르면 짐작한 쪽을 따른다. 짐작하는 식은 사람이 눈으로 잰 코 143개에 맞췄다(data/nose_size.npz)"""

from pathlib import Path

import numpy as np
from scipy import ndimage as nd
from scipy.spatial.transform import Rotation as Ro

with np.load(Path(__file__).parent / "data" / "nose_size.npz") as _file:
    FIT = {k: _file[k].astype(float) for k in _file.files}


def guess(head):
    """머리 사진의 특징으로 짐작한 코 너비 / 두 눈 사이 거리"""
    return float(np.exp(head / np.linalg.norm(head) @ FIT["view"] + FIT["at"]))


def _dark(im, e, sp):
    """코를 가로지르는 줄마다 어두운 폭을 재서 넓은 쪽을 고른다(sp로 나눈 값). 벌린 입이나 콧수염 그늘과 이어져도 코 높이에서만 잰다"""
    r = 0.62 * sp
    S = 80
    g = np.linspace(-1, 1, S) * r
    X, Y = np.meshgrid(e[0] + g, e[1] + g)
    L = nd.gaussian_filter(nd.map_coordinates(im, [Y, X], order=1, mode="nearest"), 1.0)
    c = S // 2
    R = np.hypot(*np.meshgrid(np.linspace(-1, 1, S), np.linspace(-1, 1, S)))
    lo = np.percentile(L[R < 0.25], 15)
    hi = np.median(
        L[
            (np.abs(np.linspace(-1, 1, S))[None] > 0.62)
            & (np.abs(np.linspace(-1, 1, S))[:, None] < 0.45)
        ]
    )
    if hi - lo < 40:
        return None
    m = L < lo + 0.50 * (hi - lo)
    w = []
    for y in range(c - S // 6, c + S // 8):
        b = m[y]
        x = c
        if not b[x]:
            x = next((c + d for d in (-2, 2, -4, 4, -6, 6) if b[c + d]), None)
        if x is None:
            continue
        a = x
        while a > 0 and b[a - 1]:
            a -= 1
        z = x
        while z < S - 1 and b[z + 1]:
            z += 1
        w.append(z - a + 1 if a > 0 and z < S - 1 else np.nan)
    if len(w) < 6 or np.isfinite(w).mean() < 0.6:
        return None
    return float(np.nanpercentile(w, 75) * 2 * r / S / sp)


def size(job, C, usual, flat):
    """코 너비 / 두 눈 사이 거리. C: 얼굴이 보이는 사진들의 카메라. usual: 품종의 보통 값. flat: 얼굴이 납작한 강아지인지"""
    found = []
    for n, c in C.items():
        photo = job.read["photos"][n]
        p = photo["pt"]
        if len(p["eyes"] or []) != 2 or not p["nose"]:
            continue
        R = Ro.from_rotvec(c["cam"][:3]).as_matrix()
        yaw = np.arctan2(R[2, 0], R[2, 1])
        if abs(yaw) > np.radians(38):
            continue
        e = np.array([v[:2] for v in p["eyes"]])
        im = np.asarray(job.images[n].convert("L"), float)
        s = im.shape[1] / photo["size"][0]
        gap = np.hypot(*(e[1] - e[0])) / np.cos(yaw) * s
        dark = _dark(im, np.array(p["nose"][:2]) * s, gap)
        told = photo.get("nose")
        sure = 0.0
        if dark and 0.28 < dark < 0.75:
            off = np.log(dark * 1.04) - np.log(told or usual)
            sure = 2 / (1 + (off / 0.2) ** 4)
        elif not told:
            continue
        near = min(gap / 60, 1) * np.cos(yaw) ** 2
        found.append((near, np.log(told or usual) + (sure / (1 + sure) * off if sure else 0)))
    if not found:
        # 품종 표의 납작한 얼굴들은 코가 실제보다 크다
        return usual * (0.80 if flat else 1)
    w, x = np.array(found).T
    return float(np.exp(np.average(x, weights=w)))
